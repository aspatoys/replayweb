export type ReplayCdnOption = 'Auto' | 'CnProd' | 'JpProd' | 'CnDev' | 'JpDev';
export type ConcreteReplayCdn = Exclude<ReplayCdnOption, 'Auto'>;

export const MAX_REPLAY_DOWNLOAD_BYTES = 512 * 1024 * 1024; // 512 MB
export const MAX_FRAME_PAYLOAD_BYTES = 64 * 1024 * 1024; // 64 MB

export const CDN_OPTIONS: readonly ReplayCdnOption[] = [
  'Auto',
  'CnProd',
  'JpProd',
  'CnDev',
  'JpDev',
] as const;

const CDN_BASE_URLS: Record<ConcreteReplayCdn, string> = {
  CnProd: 'https://sereplaycn.feimogames.com/prod',
  JpProd: 'https://sereplayjp.feimogames.com/prod',
  CnDev: 'https://sereplaycn.feimogames.com/dev',
  JpDev: 'https://sereplayjp.feimogames.com/dev',
};

const REPLAY_ID_PATTERN = /^\d{1,32}$/;

export function normalizeReplayId(raw: string): string {
  return raw.trim();
}

export function isValidReplayId(raw: string): boolean {
  return REPLAY_ID_PATTERN.test(normalizeReplayId(raw));
}

export function normalizeCdnOption(raw: string | null | undefined): ReplayCdnOption {
  if (!raw) return 'Auto';
  const trimmed = raw.trim();
  if ((CDN_OPTIONS as readonly string[]).includes(trimmed)) {
    return trimmed as ReplayCdnOption;
  }
  const lower = trimmed.toLowerCase();
  for (const opt of CDN_OPTIONS) {
    if (opt.toLowerCase() === lower) return opt;
  }
  return 'Auto';
}

export function resolveCdnCandidates(cdn: ReplayCdnOption): ConcreteReplayCdn[] {
  if (cdn === 'Auto') return ['CnProd', 'JpProd'];
  return [cdn];
}

export function getCdnUrl(cdn: ConcreteReplayCdn, replayId: string): string {
  const cleanId = normalizeReplayId(replayId);
  if (!REPLAY_ID_PATTERN.test(cleanId)) {
    throw new Error(`Invalid replay ID: ${replayId}`);
  }
  return `${CDN_BASE_URLS[cdn]}/${cleanId}`;
}

export function isValidReplayHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 6) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const cmdId = view.getInt16(0, false);
  const payloadLength = view.getInt32(2, false);
  return cmdId > 0 && payloadLength >= 0 && payloadLength <= MAX_FRAME_PAYLOAD_BYTES;
}
