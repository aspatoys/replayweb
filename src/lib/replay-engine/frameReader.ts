import type { ProtocolFrameRaw } from './types';

export const MAX_REPLAY_FILE_SIZE = 512 * 1024 * 1024;
export const MAX_REPLAY_PAYLOAD_SIZE = 64 * 1024 * 1024;

export function countFrames(bytes: Uint8Array): number {
  let offset = 0;
  let count = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  while (offset < bytes.length) {
    if (bytes.length - offset < 6) return 0;
    const cmdId = view.getInt16(offset, false);
    const payloadLength = view.getInt32(offset + 2, false);
    offset += 6;
    if (cmdId <= 0) return 0;
    if (payloadLength < 0 || payloadLength > MAX_REPLAY_PAYLOAD_SIZE) return 0;
    if (payloadLength > bytes.length - offset) return 0;
    offset += payloadLength;
    count++;
  }
  return count;
}

export function readFrames(
  bytes: Uint8Array,
  messageNameOf: (cmdId: number) => string,
): ProtocolFrameRaw[] {
  if (bytes.length === 0) {
    throw new Error('回放文件为空。');
  }
  if (bytes.length > MAX_REPLAY_FILE_SIZE) {
    throw new Error('回放文件超过 512 MB 安全限制。');
  }

  const frames: ProtocolFrameRaw[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;

  while (offset < bytes.length) {
    const frameOffset = offset;
    if (bytes.length - offset < 6) {
      throw new Error(
        `帧头被截断：offset=0x${offset.toString(16).toUpperCase()}，剩余 ${bytes.length - offset} 字节。`,
      );
    }

    const cmdId = view.getInt16(offset, false);
    const payloadLength = view.getInt32(offset + 2, false);
    offset += 6;

    if (cmdId <= 0) {
      throw new Error(`无效命令号 ${cmdId}：offset=0x${frameOffset.toString(16).toUpperCase()}。`);
    }
    if (payloadLength < 0 || payloadLength > MAX_REPLAY_PAYLOAD_SIZE) {
      throw new Error(
        `无效载荷长度 ${payloadLength}：帧 ${frames.length}，offset=0x${frameOffset.toString(16).toUpperCase()}。`,
      );
    }
    if (payloadLength > bytes.length - offset) {
      throw new Error(
        `帧载荷被截断：帧 ${frames.length}，需要 ${payloadLength} 字节，只剩 ${bytes.length - offset} 字节。`,
      );
    }

    const payload = bytes.subarray(offset, offset + payloadLength);
    frames.push({
      index: frames.length,
      offset: frameOffset,
      offsetText: `0x${frameOffset.toString(16).toUpperCase().padStart(8, '0')}`,
      cmdId,
      payloadLength,
      payload,
      messageName: messageNameOf(cmdId),
    });
    offset += payloadLength;
  }

  return frames;
}

export function formatSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'] as const;
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }
  const rounded = Math.round(value * 100) / 100;
  return `${rounded} ${units[index]}`;
}

export function formatUnixTime(seconds: number | bigint): string {
  const sec = typeof seconds === 'bigint' ? Number(seconds) : seconds;
  if (!Number.isFinite(sec) || sec <= 0) return '—';
  const date = new Date(sec * 1000);
  if (Number.isNaN(date.getTime())) return String(seconds);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatDurationSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

// Synchronous pure-TS SHA-256 (FIPS 180-4) so analyzeReplay runs identically in Node, Workers, and Vitest.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256HexUpper(data: Uint8Array): string {
  const bitLen = BigInt(data.length) * 8n;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Number((bitLen >> 32n) & 0xffffffffn), false);
  view.setUint32(paddedLen - 4, Number(bitLen & 0xffffffffn), false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const w15 = w[i - 15]!;
      const w2 = w[i - 2]!;
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).toUpperCase().padStart(8, '0'))
    .join('');
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunkSize)));
  }
  return btoa(binary);
}
