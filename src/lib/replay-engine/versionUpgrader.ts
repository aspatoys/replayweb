const CMD_GAME_FINISH = 1016;
const VERSION_FIELD_NUMBER = 12;
const FRAME_HEADER_LENGTH = 6;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');

export interface VersionReadResult {
  ok: boolean;
  version: string;
  error: string;
}

export interface VersionUpgradeResult {
  ok: boolean;
  upgraded: Uint8Array;
  oldVersion: string;
  error: string;
}

function readVarint(
  data: Uint8Array,
  state: { offset: number },
): { ok: true; value: bigint } | { ok: false; error: string } {
  let value = 0n;
  let shift = 0n;
  while (true) {
    if (state.offset >= data.length) {
      return { ok: false, error: 'protobuf varint 被截断。' };
    }
    const current = data[state.offset++]!;
    if (shift === 63n && current > 1) {
      return { ok: false, error: 'protobuf varint 溢出。' };
    }
    value |= BigInt(current & 0x7f) << shift;
    if ((current & 0x80) === 0) {
      return { ok: true, value };
    }
    shift += 7n;
    if (shift >= 64n) {
      return { ok: false, error: 'protobuf varint 过长。' };
    }
  }
}

function encodeVarint(value: number): Uint8Array {
  const bytes: number[] = [];
  let v = BigInt(value);
  while (v >= 0x80n) {
    bytes.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  bytes.push(Number(v & 0x7fn));
  return new Uint8Array(bytes);
}

function readKey(
  payload: Uint8Array,
  state: { offset: number },
): { ok: true; fieldNumber: number; wireType: number } | { ok: false; error: string } {
  const res = readVarint(payload, state);
  if (!res.ok) return res;
  const fieldNumber = Number(res.value >> 3n);
  const wireType = Number(res.value & 7n);
  if (fieldNumber <= 0) {
    return { ok: false, error: 'protobuf 字段号非法。' };
  }
  return { ok: true, fieldNumber, wireType };
}

function skipValue(
  payload: Uint8Array,
  state: { offset: number },
  wireType: number,
): { ok: true; valueStart: number; valueLength: number } | { ok: false; error: string } {
  switch (wireType) {
    case 0: {
      const r = readVarint(payload, state);
      if (!r.ok) return r;
      return { ok: true, valueStart: 0, valueLength: 0 };
    }
    case 1:
      if (payload.length - state.offset < 8) {
        return { ok: false, error: 'protobuf fixed64 字段被截断。' };
      }
      state.offset += 8;
      return { ok: true, valueStart: 0, valueLength: 0 };
    case 2: {
      const lenRes = readVarint(payload, state);
      if (!lenRes.ok) return lenRes;
      const len = Number(lenRes.value);
      if (lenRes.value > 0x7fffffffn || len > payload.length - state.offset) {
        return { ok: false, error: 'protobuf 长度字段越界。' };
      }
      const valueStart = state.offset;
      state.offset += len;
      return { ok: true, valueStart, valueLength: len };
    }
    case 5:
      if (payload.length - state.offset < 4) {
        return { ok: false, error: 'protobuf fixed32 字段被截断。' };
      }
      state.offset += 4;
      return { ok: true, valueStart: 0, valueLength: 0 };
    default:
      return { ok: false, error: `不支持的 protobuf wire type ${wireType}（不支持 group）。` };
  }
}

function readNextFrame(
  bytes: Uint8Array,
  view: DataView,
  state: { offset: number },
): { ok: true; cmdId: number; payload: Uint8Array } | { ok: false; error: string } {
  if (bytes.length - state.offset < FRAME_HEADER_LENGTH) {
    return { ok: false, error: `回放帧头被截断（offset=${state.offset}）。` };
  }
  const cmdId = view.getInt16(state.offset, false);
  const payloadLength = view.getInt32(state.offset + 2, false);
  state.offset += FRAME_HEADER_LENGTH;
  if (payloadLength < 0 || payloadLength > bytes.length - state.offset) {
    return {
      ok: false,
      error: `回放帧负载长度非法（cmdId=${cmdId}, length=${payloadLength}, remaining=${bytes.length - state.offset}）。`,
    };
  }
  const payload = bytes.subarray(state.offset, state.offset + payloadLength);
  state.offset += payloadLength;
  return { ok: true, cmdId, payload };
}

function readVersionField(payload: Uint8Array): VersionReadResult {
  const state = { offset: 0 };
  let version = '';
  let found = false;

  while (state.offset < payload.length) {
    const key = readKey(payload, state);
    if (!key.ok) return { ok: false, version: '', error: key.error };
    const skipped = skipValue(payload, state, key.wireType);
    if (!skipped.ok) return { ok: false, version: '', error: skipped.error };

    if (key.fieldNumber === VERSION_FIELD_NUMBER) {
      if (key.wireType !== 2) {
        return {
          ok: false,
          version: '',
          error: `1016.Version 的 wire type 不是 string（实际 ${key.wireType}）。`,
        };
      }
      version = textDecoder.decode(
        payload.subarray(skipped.valueStart, skipped.valueStart + skipped.valueLength),
      );
      found = true;
    }
  }

  if (!found) {
    return { ok: false, version: '', error: '1016 结算帧里没有 Version 字段。' };
  }
  return { ok: true, version, error: '' };
}

function patchVersionField(
  payload: Uint8Array,
  targetBytes: Uint8Array,
): { ok: true; patched: Uint8Array; oldVersion: string } | { ok: false; error: string } {
  const chunks: Uint8Array[] = [];
  const state = { offset: 0 };
  let oldVersion = '';
  let found = false;

  while (state.offset < payload.length) {
    const fieldStart = state.offset;
    const key = readKey(payload, state);
    if (!key.ok) return key;

    if (key.wireType === 2) {
      const lengthStart = state.offset;
      const lenRes = readVarint(payload, state);
      if (!lenRes.ok) return lenRes;
      const valueLength = Number(lenRes.value);
      if (lenRes.value > 0x7fffffffn || valueLength > payload.length - state.offset) {
        return { ok: false, error: '1016.Version 字段长度越界。' };
      }
      const valueStart = state.offset;
      if (key.fieldNumber === VERSION_FIELD_NUMBER) {
        oldVersion = textDecoder.decode(payload.subarray(valueStart, valueStart + valueLength));
        chunks.push(payload.subarray(fieldStart, lengthStart));
        chunks.push(encodeVarint(targetBytes.length));
        chunks.push(targetBytes);
        found = true;
      } else {
        chunks.push(payload.subarray(fieldStart, valueStart + valueLength));
      }
      state.offset += valueLength;
      continue;
    }

    const skipped = skipValue(payload, state, key.wireType);
    if (!skipped.ok) return skipped;
    chunks.push(payload.subarray(fieldStart, state.offset));
  }

  if (!found) {
    return { ok: false, error: '1016 结算帧里没有 Version 字段。' };
  }

  return { ok: true, patched: concatUint8Arrays(chunks), oldVersion };
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function tryReadReplayVersion(bytes: Uint8Array): VersionReadResult {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const state = { offset: 0 };
  let found = false;
  let version = '';

  while (state.offset < bytes.length) {
    const frame = readNextFrame(bytes, view, state);
    if (!frame.ok) return { ok: false, version: '', error: frame.error };
    if (frame.cmdId !== CMD_GAME_FINISH || frame.payload.length === 0) continue;
    const read = readVersionField(frame.payload);
    if (!read.ok) return read;
    version = read.version;
    found = true;
  }

  if (!found) {
    return { ok: false, version: '', error: '回放里没有可读取的 1016 结算帧。' };
  }
  return { ok: true, version, error: '' };
}

export function tryUpgradeReplayVersion(
  bytes: Uint8Array,
  targetVersion: string,
): VersionUpgradeResult {
  if (!targetVersion || !targetVersion.trim()) {
    return { ok: false, upgraded: new Uint8Array(0), oldVersion: '', error: '目标版本为空。' };
  }

  const targetBytes = textEncoder.encode(targetVersion);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const state = { offset: 0 };
  const chunks: Uint8Array[] = [];
  let oldVersion = '';
  let patchedCount = 0;

  while (state.offset < bytes.length) {
    const frame = readNextFrame(bytes, view, state);
    if (!frame.ok) {
      return { ok: false, upgraded: new Uint8Array(0), oldVersion: '', error: frame.error };
    }

    let payload = frame.payload;
    if (frame.cmdId === CMD_GAME_FINISH && payload.length > 0) {
      const patched = patchVersionField(payload, targetBytes);
      if (!patched.ok) {
        return { ok: false, upgraded: new Uint8Array(0), oldVersion: '', error: patched.error };
      }
      payload = patched.patched;
      oldVersion = patched.oldVersion;
      patchedCount++;
    }

    const header = new Uint8Array(FRAME_HEADER_LENGTH);
    const headerView = new DataView(header.buffer);
    headerView.setInt16(0, frame.cmdId, false);
    headerView.setInt32(2, payload.length, false);
    chunks.push(header, payload);
  }

  if (patchedCount === 0) {
    return {
      ok: false,
      upgraded: new Uint8Array(0),
      oldVersion: '',
      error: '回放里没有可升级的 1016 结算帧。',
    };
  }

  return {
    ok: true,
    upgraded: concatUint8Arrays(chunks),
    oldVersion,
    error: '',
  };
}

function parseDottedVersion(raw: string): number[] | null {
  const parts = raw.split('.');
  if (parts.length < 2 || parts.length > 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    nums.push(Number(p));
  }
  return nums;
}

function compareDotted(a: number[], b: number[]): number {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return 0;
}

export function compareGameVersion(left: string, right: string): number {
  const lp = left.split('-');
  const rp = right.split('-');
  if (lp.length === 2 && rp.length === 2) {
    const la = parseDottedVersion(lp[0]!);
    const lr = parseDottedVersion(lp[1]!);
    const ra = parseDottedVersion(rp[0]!);
    const rr = parseDottedVersion(rp[1]!);
    if (la && lr && ra && rr) {
      const cmpApp = compareDotted(la, ra);
      return cmpApp !== 0 ? cmpApp : compareDotted(lr, rr);
    }
  }
  return left.toLowerCase().localeCompare(right.toLowerCase());
}
