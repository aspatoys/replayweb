import { describe, expect, it } from 'vitest';
import {
  getCdnUrl,
  isValidReplayHeader,
  isValidReplayId,
  normalizeCdnOption,
  resolveCdnCandidates,
} from '../cdn';

describe('cdn helpers', () => {
  it('validates replay IDs strictly as 1-32 ASCII digits', () => {
    expect(isValidReplayId('1794194752305153')).toBe(true);
    expect(isValidReplayId('  12345  ')).toBe(true);
    expect(isValidReplayId('')).toBe(false);
    expect(isValidReplayId('../secret')).toBe(false);
    expect(isValidReplayId('12345abc')).toBe(false);
    expect(isValidReplayId('1'.repeat(33))).toBe(false);
  });

  it('normalizes CDN options and resolves Auto fallback order', () => {
    expect(normalizeCdnOption(null)).toBe('Auto');
    expect(normalizeCdnOption('invalid')).toBe('Auto');
    expect(normalizeCdnOption('jpprod')).toBe('JpProd');
    expect(resolveCdnCandidates('Auto')).toEqual(['CnProd', 'JpProd']);
    expect(resolveCdnCandidates('CnDev')).toEqual(['CnDev']);
  });

  it('builds official Feimo CDN URLs', () => {
    expect(getCdnUrl('CnProd', '1794194752305153')).toBe(
      'https://sereplaycn.feimogames.com/prod/1794194752305153',
    );
    expect(getCdnUrl('JpProd', '1794194752305153')).toBe(
      'https://sereplayjp.feimogames.com/prod/1794194752305153',
    );
    expect(getCdnUrl('CnDev', '123')).toBe('https://sereplaycn.feimogames.com/dev/123');
    expect(getCdnUrl('JpDev', '123')).toBe('https://sereplayjp.feimogames.com/dev/123');
    expect(() => getCdnUrl('CnProd', 'bad/id')).toThrow();
  });

  it('validates 6-byte big-endian replay frame headers and rejects HTML error pages', () => {
    const valid = new Uint8Array(6);
    const dv = new DataView(valid.buffer);
    dv.setInt16(0, 1003, false);
    dv.setInt32(2, 1024, false);
    expect(isValidReplayHeader(valid)).toBe(true);

    // HTML "<!DOCT" -> cmdId = 0x3C21 (15393), payloadLength = 0x444F4354 (> 1 GB -> rejected!)
    const html = new TextEncoder().encode('<!DOCTYPE html>');
    expect(isValidReplayHeader(html)).toBe(false);

    // Short buffer
    expect(isValidReplayHeader(new Uint8Array([0, 1, 2]))).toBe(false);
  });
});
