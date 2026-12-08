import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { NextResponse, type NextRequest } from 'next/server';
import {
  getCdnUrl,
  isValidReplayHeader,
  isValidReplayId,
  MAX_REPLAY_DOWNLOAD_BYTES,
  normalizeCdnOption,
  normalizeReplayId,
  resolveCdnCandidates,
  type ConcreteReplayCdn,
} from '@/lib/cdn';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CACHE_ROOT = path.join(process.cwd(), '.cache', 'replays');
const UPSTREAM_TIMEOUT_MS = 120_000;

function getCachePath(cdn: ConcreteReplayCdn, replayId: string): string {
  return path.join(CACHE_ROOT, cdn, replayId);
}

async function tryServeFromCache(
  candidates: ConcreteReplayCdn[],
  replayId: string,
): Promise<Response | null> {
  for (const cdn of candidates) {
    const filePath = getCachePath(cdn, replayId);
    try {
      const stat = await fsp.stat(filePath);
      if (!stat.isFile() || stat.size < 6) continue;

      const nodeStream = fs.createReadStream(filePath);
      const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
      return new Response(webStream, {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(stat.size),
          'X-Resolved-Cdn': cdn,
          'X-Cache': 'HIT',
          'Cache-Control': 'public, max-age=86400',
        },
      });
    } catch {
      // Cache miss
    }
  }
  return null;
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0]!;
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id: rawId } = await context.params;
  const replayId = normalizeReplayId(rawId ?? '');
  if (!isValidReplayId(replayId)) {
    return NextResponse.json(
      { error: '回放 ID 格式不正确（仅支持 1–32 位纯数字）。' },
      { status: 400 },
    );
  }

  const cdnParam = normalizeCdnOption(request.nextUrl.searchParams.get('cdn'));
  const candidates = resolveCdnCandidates(cdnParam);

  const cachedResponse = await tryServeFromCache(candidates, replayId);
  if (cachedResponse) return cachedResponse;

  let lastStatus = 404;
  let lastError = '回放文件不存在或尚未同步到服务器。';

  for (let i = 0; i < candidates.length; i++) {
    const cdn = candidates[i]!;
    const url = getCdnUrl(cdn, replayId);
    const hasNext = i + 1 < candidates.length;

    let upstream: Response;
    try {
      const timeoutSignal = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
      const signal =
        typeof AbortSignal.any === 'function'
          ? AbortSignal.any([request.signal, timeoutSignal])
          : request.signal;
      upstream = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal,
        headers: {
          'User-Agent': 'AstralParty.ReplayWeb/1.0',
        },
      });
    } catch (err) {
      if (request.signal.aborted) {
        return new Response(null, { status: 499 });
      }
      lastStatus = 502;
      lastError = err instanceof Error ? err.message : '连接官方回放服务器失败。';
      continue;
    }

    if (upstream.status === 404) {
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      lastStatus = 404;
      lastError = `在 ${cdn} 未找到回放 ${replayId}。`;
      if (hasNext) continue;
      return NextResponse.json({ error: lastError, cdn }, { status: 404 });
    }

    if (!upstream.ok || !upstream.body) {
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      lastStatus = upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502;
      lastError = `官方回放服务器返回 HTTP ${upstream.status} (${cdn})。`;
      if (hasNext) continue;
      return NextResponse.json({ error: lastError, cdn }, { status: lastStatus });
    }

    const contentLengthRaw = upstream.headers.get('content-length');
    const declaredLength = contentLengthRaw ? Number.parseInt(contentLengthRaw, 10) : NaN;
    if (Number.isFinite(declaredLength) && declaredLength > MAX_REPLAY_DOWNLOAD_BYTES) {
      try {
        await upstream.body.cancel();
      } catch {
        // ignore
      }
      return NextResponse.json(
        { error: '回放文件超过 512 MB 安全上限。' },
        { status: 413 },
      );
    }

    // Peek at least 6 bytes to verify replay frame header before streaming
    const reader = upstream.body.getReader();
    const initialChunks: Uint8Array[] = [];
    let initialBytes = 0;
    let streamDone = false;

    try {
      while (initialBytes < 6) {
        const { done, value } = await reader.read();
        if (done) {
          streamDone = true;
          break;
        }
        if (value && value.byteLength > 0) {
          initialChunks.push(value);
          initialBytes += value.byteLength;
        }
      }
    } catch (err) {
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      if (request.signal.aborted) {
        return new Response(null, { status: 499 });
      }
      return NextResponse.json(
        { error: err instanceof Error ? err.message : '读取上游回放数据流失败。' },
        { status: 502 },
      );
    }

    const headerProbe = concatChunks(initialChunks);
    if (!isValidReplayHeader(headerProbe)) {
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      if (hasNext) {
        lastStatus = 502;
        lastError = `${cdn} 返回的内容不是有效的回放二进制格式。`;
        continue;
      }
      return NextResponse.json(
        { error: '上游返回内容不是有效的回放帧数据（可能为错误页或空文件）。', cdn },
        { status: 502 },
      );
    }

    const finalPath = getCachePath(cdn, replayId);
    const partPath = `${finalPath}.${crypto.randomBytes(6).toString('hex')}.part`;
    let fileStream: fs.WriteStream | null = null;
    try {
      await fsp.mkdir(path.dirname(finalPath), { recursive: true });
      fileStream = fs.createWriteStream(partPath);
    } catch {
      fileStream = null;
    }

    const cleanupPart = async () => {
      if (fileStream) {
        try {
          fileStream.destroy();
        } catch {
          // ignore
        }
        fileStream = null;
      }
      try {
        await fsp.unlink(partPath);
      } catch {
        // ignore
      }
    };

    const finishPart = async () => {
      if (!fileStream) return;
      const ws = fileStream;
      fileStream = null;
      await new Promise<void>((resolve, reject) => {
        ws.on('finish', resolve);
        ws.on('error', reject);
        ws.end();
      });
      try {
        await fsp.rename(partPath, finalPath);
      } catch {
        try {
          await fsp.unlink(partPath);
        } catch {
          // ignore
        }
      }
    };

    let totalBytes = 0;

    const outStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          totalBytes += headerProbe.byteLength;
          if (totalBytes > MAX_REPLAY_DOWNLOAD_BYTES) {
            throw new Error('回放文件超过 512 MB 安全上限。');
          }
          fileStream?.write(headerProbe);
          controller.enqueue(headerProbe);

          if (!streamDone) {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (!value || value.byteLength === 0) continue;
              totalBytes += value.byteLength;
              if (totalBytes > MAX_REPLAY_DOWNLOAD_BYTES) {
                throw new Error('回放文件超过 512 MB 安全上限。');
              }
              fileStream?.write(value);
              controller.enqueue(value);
            }
          }

          await finishPart();
          controller.close();
        } catch (err) {
          await cleanupPart();
          try {
            await reader.cancel();
          } catch {
            // ignore
          }
          controller.error(err);
        }
      },
      async cancel() {
        await cleanupPart();
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
      },
    });

    const headers: Record<string, string> = {
      'Content-Type': 'application/octet-stream',
      'X-Resolved-Cdn': cdn,
      'X-Cache': 'MISS',
      'Cache-Control': 'public, max-age=86400',
    };
    if (Number.isFinite(declaredLength) && declaredLength > 0) {
      headers['Content-Length'] = String(declaredLength);
    }

    return new Response(outStream, { status: 200, headers });
  }

  return NextResponse.json({ error: lastError }, { status: lastStatus });
}
