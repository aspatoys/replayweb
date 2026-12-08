import {
  createFileRegistry,
  fromBinary,
  toJsonString,
  type DescField,
  type DescMessage,
  type FileRegistry,
  type Message,
} from '@bufbuild/protobuf';
import { FileDescriptorSetSchema } from '@bufbuild/protobuf/wkt';
import protocolMetaJson from './generated/protocol-meta.json';
import type { ProtocolFrameRaw, ProtocolMetaBundle } from './types';

export const PROTOCOL_META = protocolMetaJson as ProtocolMetaBundle;

export const MESSAGE_TYPES: Record<number, string> = Object.fromEntries(
  Object.entries(PROTOCOL_META.messageTypes).map(([k, v]) => [Number(k), v]),
);

const CSHARP_ENUMS = PROTOCOL_META.csharpEnums;
const textDecoder = new TextDecoder('utf-8');

export interface ProtoObj {
  readonly raw: Record<string, unknown>;
  readonly desc: DescMessage;
  readonly bytes?: Uint8Array;
}

export interface ProtoMapEntry {
  readonly key: string;
  readonly value: unknown;
  readonly valueDesc?: DescMessage;
}

function normalizeLookupKey(name: string): string {
  return name.replace(/_/g, '').toLowerCase();
}

function pascalFromCamel(name: string): string {
  if (!name) return '';
  return name[0]!.toUpperCase() + name.slice(1);
}

const fieldLookupCache = new WeakMap<DescMessage, Map<string, DescField>>();
const fieldByNumberCache = new WeakMap<DescMessage, Map<number, DescField>>();
const oneofLookupCache = new WeakMap<DescMessage, Map<string, string>>();

function getFieldMap(desc: DescMessage): Map<string, DescField> {
  let map = fieldLookupCache.get(desc);
  if (map) return map;
  map = new Map<string, DescField>();
  for (const field of desc.fields) {
    map.set(field.localName.toLowerCase(), field);
    map.set(normalizeLookupKey(field.name), field);
    map.set(normalizeLookupKey(field.jsonName), field);
  }
  fieldLookupCache.set(desc, map);
  return map;
}

function getFieldByNumberMap(desc: DescMessage): Map<number, DescField> {
  let map = fieldByNumberCache.get(desc);
  if (map) return map;
  map = new Map<number, DescField>();
  for (const field of desc.fields) {
    map.set(field.number, field);
  }
  fieldByNumberCache.set(desc, map);
  return map;
}

function getOneofCaseMap(desc: DescMessage): Map<string, string> {
  let map = oneofLookupCache.get(desc);
  if (map) return map;
  map = new Map<string, string>();
  for (const oneof of desc.oneofs) {
    map.set(`${oneof.localName.toLowerCase()}case`, oneof.localName);
    map.set(`${normalizeLookupKey(oneof.name)}case`, oneof.localName);
  }
  oneofLookupCache.set(desc, map);
  return map;
}

function resolveField(desc: DescMessage, name: string): DescField | undefined {
  const map = getFieldMap(desc);
  return map.get(name.toLowerCase()) ?? map.get(normalizeLookupKey(name));
}

function readRawField(obj: ProtoObj, field: DescField): unknown {
  if (field.oneof) {
    const oneofVal = obj.raw[field.oneof.localName] as
      | { case?: string; value?: unknown }
      | undefined;
    if (!oneofVal || oneofVal.case !== field.localName) return undefined;
    return oneofVal.value;
  }
  return obj.raw[field.localName];
}

function readVarint(bytes: Uint8Array, state: { offset: number }): bigint | null {
  let value = 0n;
  let shift = 0n;
  while (state.offset < bytes.length) {
    const b = bytes[state.offset++]!;
    value |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) return value;
    shift += 7n;
    if (shift >= 64n) return null;
  }
  return null;
}

function skipWireValue(
  bytes: Uint8Array,
  state: { offset: number },
  wireType: number,
): { ok: true; start: number; end: number } | { ok: false } {
  const start = state.offset;
  switch (wireType) {
    case 0: {
      const v = readVarint(bytes, state);
      return v === null ? { ok: false } : { ok: true, start, end: state.offset };
    }
    case 1:
      if (bytes.length - state.offset < 8) return { ok: false };
      state.offset += 8;
      return { ok: true, start, end: state.offset };
    case 2: {
      const len = readVarint(bytes, state);
      if (len === null || len < 0n) return { ok: false };
      const n = Number(len);
      if (n > bytes.length - state.offset) return { ok: false };
      const valStart = state.offset;
      state.offset += n;
      return { ok: true, start: valStart, end: state.offset };
    }
    case 5:
      if (bytes.length - state.offset < 4) return { ok: false };
      state.offset += 4;
      return { ok: true, start, end: state.offset };
    default:
      return { ok: false };
  }
}

/**
 * Strips top-level wire fields whose wire type conflicts with a singular numeric/enum field
 * in the current schema (e.g. old replays where MovePointBuffS2C field #2 was length-delimited
 * Attrs instead of sfixed32 movePoint). Matches Google.Protobuf C# unknown-wire-type skipping.
 */
function stripMismatchedSingularWireFields(desc: DescMessage, payload: Uint8Array): Uint8Array | null {
  const byNum = getFieldByNumberMap(desc);
  const chunks: Uint8Array[] = [];
  const state = { offset: 0 };
  let stripped = false;

  while (state.offset < payload.length) {
    const fieldStart = state.offset;
    const tag = readVarint(payload, state);
    if (tag === null) return null;
    const fieldNumber = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    if (fieldNumber <= 0) return null;

    const skipped = skipWireValue(payload, state, wireType);
    if (!skipped.ok) return null;

    const field = byNum.get(fieldNumber);
    const isSingularNumericOrEnum =
      field !== undefined &&
      ((field.fieldKind === 'scalar' && field.scalar !== 9 && field.scalar !== 12) ||
        field.fieldKind === 'enum');

    if (isSingularNumericOrEnum && wireType === 2) {
      stripped = true;
      continue;
    }

    chunks.push(payload.subarray(fieldStart, state.offset));
  }

  if (!stripped) return null;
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

function decodeMapKeyFromEntry(entryBytes: Uint8Array, mapKeyScalar: number): string | null {
  const state = { offset: 0 };
  const view = new DataView(entryBytes.buffer, entryBytes.byteOffset, entryBytes.byteLength);
  while (state.offset < entryBytes.length) {
    const tag = readVarint(entryBytes, state);
    if (tag === null) return null;
    const fieldNumber = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    const skipped = skipWireValue(entryBytes, state, wireType);
    if (!skipped.ok) return null;
    if (fieldNumber !== 1) continue;

    if (wireType === 2 && mapKeyScalar === 9) {
      return textDecoder.decode(entryBytes.subarray(skipped.start, skipped.end));
    }
    if (wireType === 5) {
      // sfixed32 (15) or fixed32 (7)
      const val =
        mapKeyScalar === 15
          ? view.getInt32(skipped.start, true)
          : view.getUint32(skipped.start, true);
      return String(val);
    }
    if (wireType === 1) {
      // sfixed64 (16) or fixed64 (6)
      const val =
        mapKeyScalar === 16
          ? view.getBigInt64(skipped.start, true)
          : view.getBigUint64(skipped.start, true);
      return val.toString();
    }
    if (wireType === 0) {
      const s = { offset: skipped.start };
      const rawVarint = readVarint(entryBytes, s);
      if (rawVarint === null) return null;
      if (mapKeyScalar === 8) return rawVarint !== 0n ? 'true' : 'false';
      if (mapKeyScalar === 17 || mapKeyScalar === 18) {
        // sint32 / sint64 zigzag
        const zz = (rawVarint >> 1n) ^ -(rawVarint & 1n);
        return zz.toString();
      }
      if (mapKeyScalar === 5 || mapKeyScalar === 3) {
        // int32 / int64 signed two's complement
        const signed = rawVarint >= 0x8000000000000000n ? rawVarint - 0x10000000000000000n : rawVarint;
        return signed.toString();
      }
      return rawVarint.toString();
    }
  }
  // Proto3 default key when omitted from wire entry
  if (mapKeyScalar === 9) return '';
  if (mapKeyScalar === 8) return 'false';
  return '0';
}

function extractMapKeysInWireOrder(
  parentBytes: Uint8Array,
  targetFieldNumber: number,
  mapKeyScalar: number,
): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  const state = { offset: 0 };

  while (state.offset < parentBytes.length) {
    const tag = readVarint(parentBytes, state);
    if (tag === null) break;
    const fieldNumber = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    const skipped = skipWireValue(parentBytes, state, wireType);
    if (!skipped.ok) break;

    if (fieldNumber === targetFieldNumber && wireType === 2) {
      const entrySlice = parentBytes.subarray(skipped.start, skipped.end);
      const key = decodeMapKeyFromEntry(entrySlice, mapKeyScalar);
      if (key !== null && !seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    }
  }
  return keys;
}

function extractSubmessageBytesList(
  parentBytes: Uint8Array,
  targetFieldNumber: number,
): Uint8Array[] {
  const slices: Uint8Array[] = [];
  const state = { offset: 0 };
  while (state.offset < parentBytes.length) {
    const tag = readVarint(parentBytes, state);
    if (tag === null) break;
    const fieldNumber = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    const skipped = skipWireValue(parentBytes, state, wireType);
    if (!skipped.ok) break;
    if (fieldNumber === targetFieldNumber && wireType === 2) {
      slices.push(parentBytes.subarray(skipped.start, skipped.end));
    }
  }
  return slices;
}

function concatSlices(slices: Uint8Array[]): Uint8Array | undefined {
  if (slices.length === 0) return undefined;
  if (slices.length === 1) return slices[0]!;
  let total = 0;
  for (const s of slices) total += s.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const s of slices) {
    out.set(s, pos);
    pos += s.length;
  }
  return out;
}

export function pGet(target: ProtoObj | ProtoMapEntry | null | undefined, name: string): unknown {
  if (!target) return undefined;
  if ('key' in target && !('desc' in target)) {
    const lower = name.toLowerCase();
    if (lower === 'key') return target.key;
    if (lower === 'value') {
      if (target.value && target.valueDesc && typeof target.value === 'object') {
        return { raw: target.value as Record<string, unknown>, desc: target.valueDesc } satisfies ProtoObj;
      }
      return target.value;
    }
    return undefined;
  }

  const obj = target as ProtoObj;
  const oneofProp = getOneofCaseMap(obj.desc).get(normalizeLookupKey(name));
  if (oneofProp) {
    const oneofVal = obj.raw[oneofProp] as { case?: string } | undefined;
    return oneofVal?.case ? pascalFromCamel(oneofVal.case) : 'None';
  }

  const field = resolveField(obj.desc, name);
  if (!field) return undefined;
  const val = readRawField(obj, field);
  if (val === undefined || val === null) return undefined;

  if (field.fieldKind === 'message') {
    const subBytes = obj.bytes
      ? concatSlices(extractSubmessageBytesList(obj.bytes, field.number))
      : undefined;
    return {
      raw: val as Record<string, unknown>,
      desc: field.message,
      bytes: subBytes,
    } satisfies ProtoObj;
  }
  if (field.fieldKind === 'list') {
    const arr = Array.isArray(val) ? val : [];
    if (field.listKind === 'message') {
      const slices = obj.bytes ? extractSubmessageBytesList(obj.bytes, field.number) : [];
      return arr.map((item, idx) => ({
        raw: item as Record<string, unknown>,
        desc: field.message,
        bytes: slices[idx],
      }) satisfies ProtoObj);
    }
    return arr;
  }
  if (field.fieldKind === 'map') {
    const record = val as Record<string, unknown>;
    const valueDesc = field.mapKind === 'message' ? field.message : undefined;
    const rawKeys = Object.keys(record);
    if (obj.bytes && rawKeys.length > 1) {
      const wireKeys = extractMapKeysInWireOrder(obj.bytes, field.number, field.mapKey);
      if (wireKeys.length > 0) {
        const result: ProtoMapEntry[] = [];
        const emitted = new Set<string>();
        for (const k of wireKeys) {
          if (Object.prototype.hasOwnProperty.call(record, k)) {
            emitted.add(k);
            result.push({ key: k, value: record[k], valueDesc });
          }
        }
        for (const k of rawKeys) {
          if (!emitted.has(k)) {
            result.push({ key: k, value: record[k], valueDesc });
          }
        }
        return result;
      }
    }
    return Object.entries(record).map(([key, value]) => ({
      key,
      value,
      valueDesc,
    }) satisfies ProtoMapEntry);
  }
  return val;
}

export function pObj(target: ProtoObj | ProtoMapEntry | null | undefined, name: string): ProtoObj | null {
  const val = pGet(target, name);
  if (val && typeof val === 'object' && 'raw' in val && 'desc' in val) {
    return val as ProtoObj;
  }
  return null;
}

export function pText(target: ProtoObj | ProtoMapEntry | null | undefined, name: string): string {
  if (!target) return '';
  if ('key' in target && !('desc' in target)) {
    const val = pGet(target, name);
    return val === undefined || val === null ? '' : String(val);
  }

  const obj = target as ProtoObj;
  const oneofProp = getOneofCaseMap(obj.desc).get(normalizeLookupKey(name));
  if (oneofProp) {
    const oneofVal = obj.raw[oneofProp] as { case?: string } | undefined;
    return oneofVal?.case ? pascalFromCamel(oneofVal.case) : 'None';
  }

  const field = resolveField(obj.desc, name);
  if (!field) return '';
  const val = readRawField(obj, field);
  if (val === undefined || val === null) return '';

  if (field.fieldKind === 'enum') {
    const numStr = String(val);
    const clrMap = CSHARP_ENUMS[field.enum.typeName];
    if (clrMap && clrMap[numStr] !== undefined) {
      return clrMap[numStr]!;
    }
    const enumVal = field.enum.values.find((v) => v.number === Number(val));
    return enumVal ? enumVal.name : numStr;
  }

  return String(val);
}

export function pInt(target: ProtoObj | ProtoMapEntry | null | undefined, name: string): number {
  const val = pGet(target, name);
  if (val === undefined || val === null) return 0;
  if (typeof val === 'number') {
    const t = Math.trunc(val);
    return t === 0 ? 0 : t;
  }
  if (typeof val === 'bigint') {
    const n = Number(val);
    return n === 0 ? 0 : n;
  }
  const parsed = Number.parseInt(String(val), 10);
  return Number.isFinite(parsed) ? (parsed === 0 ? 0 : parsed) : 0;
}

export function pBig(target: ProtoObj | ProtoMapEntry | null | undefined, name: string): bigint {
  const val = pGet(target, name);
  if (val === undefined || val === null) return 0n;
  if (typeof val === 'bigint') return val;
  if (typeof val === 'number') return Number.isFinite(val) ? BigInt(Math.trunc(val)) : 0n;
  const str = String(val).trim();
  if (!str) return 0n;
  try {
    return BigInt(str);
  } catch {
    return 0n;
  }
}

export function pBool(target: ProtoObj | ProtoMapEntry | null | undefined, name: string): boolean {
  const val = pGet(target, name);
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') return val.toLowerCase() === 'true';
  return Boolean(val);
}

export function pBytes(target: ProtoObj | ProtoMapEntry | null | undefined, name: string): Uint8Array {
  const val = pGet(target, name);
  if (val instanceof Uint8Array) return val;
  return new Uint8Array(0);
}

export function pItems<T = unknown>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

export function toJsonId(v: bigint): number | string {
  if (v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER)) {
    const n = Number(v);
    return n === 0 ? 0 : n;
  }
  return v.toString();
}

export function idKey(v: bigint): string {
  return v.toString();
}

export class GameProtocolContext {
  private readonly registry: FileRegistry;
  private readonly messageDescCache = new Map<string, DescMessage | null>();

  constructor(descriptorSetBytes: Uint8Array) {
    const fds = fromBinary(FileDescriptorSetSchema, descriptorSetBytes);
    this.registry = createFileRegistry(fds);
  }

  getMessageDescriptor(typeName: string): DescMessage | null {
    if (this.messageDescCache.has(typeName)) {
      return this.messageDescCache.get(typeName) ?? null;
    }
    const candidates = [typeName];
    if (typeName.startsWith('party.')) {
      candidates.push(typeName.slice('party.'.length));
    }
    let found: DescMessage | null = null;
    for (const candidate of candidates) {
      found = this.registry.getMessage(candidate) ?? null;
      if (found) break;
    }
    this.messageDescCache.set(typeName, found);
    return found;
  }

  decode(typeName: string, payload: Uint8Array): ProtoObj {
    const desc = this.getMessageDescriptor(typeName);
    if (!desc) {
      throw new Error(`找不到协议类型 ${typeName}。`);
    }
    try {
      const raw = fromBinary(desc, payload) as unknown as Record<string, unknown>;
      return { raw, desc, bytes: payload };
    } catch (err) {
      const cleaned = stripMismatchedSingularWireFields(desc, payload);
      if (cleaned) {
        const raw = fromBinary(desc, cleaned) as unknown as Record<string, unknown>;
        return { raw, desc, bytes: cleaned };
      }
      throw err;
    }
  }

  tryDecode(cmdId: number, payload: Uint8Array): ProtoObj | null {
    const typeName = MESSAGE_TYPES[cmdId];
    if (!typeName || payload.length === 0) return null;
    try {
      return this.decode(typeName, payload);
    } catch {
      return null;
    }
  }

  messageName(cmdId: number): string {
    const typeName = MESSAGE_TYPES[cmdId];
    if (!typeName) return `CMD ${cmdId}`;
    const lastDot = typeName.lastIndexOf('.');
    return lastDot >= 0 ? typeName.slice(lastDot + 1) : typeName;
  }

  formatFrame(frame: ProtocolFrameRaw): string {
    if (frame.payload.length === 0) return '（空载荷）';
    const decoded = this.tryDecode(frame.cmdId, frame.payload);
    if (decoded) {
      try {
        const json = toJsonString(decoded.desc, decoded.raw as unknown as Message, {
          registry: this.registry,
          prettySpaces: 2,
        });
        return json || '（已解码，无可显示字段）';
      } catch {
        return '（已解码，无可显示字段）';
      }
    }

    const shown = frame.payload.subarray(0, Math.min(4096, frame.payload.length));
    const grouped: string[] = [];
    for (let i = 0; i < shown.length; i++) {
      grouped.push(shown[i]!.toString(16).toUpperCase().padStart(2, '0'));
    }
    const hex = grouped.join(' ');
    return frame.payload.length > shown.length
      ? `未注册的消息类型。原始十六进制（前 ${shown.length} 字节）：\n${hex}\n\n已省略 ${(frame.payload.length - shown.length).toLocaleString()} 字节。`
      : `未注册的消息类型。原始十六进制：\n${hex}`;
  }
}
