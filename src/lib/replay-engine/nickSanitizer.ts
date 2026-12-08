const UBB_TAGS = [
  'b', 'i', 'u', 's', 'sup', 'sub', 'font', 'size', 'color', 'url', 'img', 'align', 'li',
  'b1', 'strike', 'shadow', 'outline', 'glow', 'gradient',
];

function isHexDigit(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
}

function isLetter(ch: string): boolean {
  return /\p{L}/u.test(ch);
}

function isWhitespace(ch: string): boolean {
  return /\s/.test(ch);
}

function isControl(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return c < 0x20 || (c >= 0x7f && c <= 0x9f);
}

function isHexColorSpec(spec: string): boolean {
  const parts = spec.split(',');
  if (parts.length < 1 || parts.length > 4) return false;
  for (const rawPart of parts) {
    const part = rawPart.startsWith('#') ? rawPart.slice(1) : rawPart;
    if (part.length !== 3 && part.length !== 6 && part.length !== 8) return false;
    for (let i = 0; i < part.length; i++) {
      if (!isHexDigit(part[i]!)) return false;
    }
  }
  return true;
}

function looksLikeUbbTag(inner: string): boolean {
  if (inner.length === 0) return false;
  if (inner === '-' || inner === '/#') return true;

  const body = inner[0] === '/' ? inner.slice(1) : inner;
  if (body.length === 0) return false;

  if (body[0] === '#') {
    const hexOrName = body.slice(1);
    if (hexOrName.length === 0) return inner[0] === '/';
    if (hexOrName.toLowerCase() === 'color') return true;
    return isHexColorSpec(hexOrName);
  }

  if (!isLetter(body[0]!)) return false;

  const eq = body.indexOf('=');
  const tag = (eq >= 0 ? body.slice(0, eq) : body).toLowerCase();
  return UBB_TAGS.includes(tag);
}

function looksLikeTruncatedUbbTag(rest: string, atStart: boolean): boolean {
  if (rest.length === 0) return false;

  const name = rest[0] === '/' ? rest.slice(1) : rest;
  if (name.startsWith('#')) {
    const tail = name.slice(1);
    if (tail.length === 0 || !(atStart || tail.length >= 3)) return false;
    for (let i = 0; i < tail.length; i++) {
      const ch = tail[i]!;
      if (!isHexDigit(ch) && ch !== ',' && ch !== '#') return false;
    }
    return true;
  }

  const eq = name.indexOf('=');
  const tag = (eq >= 0 ? name.slice(0, eq) : name).toLowerCase();

  if (eq >= 0 || rest[0] === '/') {
    return UBB_TAGS.some((t) => t.startsWith(tag) || tag.startsWith(t));
  }

  if (!atStart) return false;
  return UBB_TAGS.some((t) => t.startsWith(tag) || tag.startsWith(t));
}

export function stripUbbTags(raw: string | null | undefined): string {
  if (!raw) return '';

  let out = '';
  let index = 0;
  while (index < raw.length) {
    const ch = raw[index]!;
    if ((ch === '[' || ch === '<') && index + 1 < raw.length) {
      const closeChar = ch === '[' ? ']' : '>';
      const end = raw.indexOf(closeChar, index + 1);
      if (end < 0) {
        if (ch === '[') {
          const rest = raw.slice(index + 1);
          if (looksLikeTruncatedUbbTag(rest, out.length === 0)) {
            break;
          }
        }
      } else if (end > index && end - index <= 40) {
        const inner = raw.slice(index + 1, end);
        const nested = raw.indexOf(ch, index + 1);
        const hasWs = /\s/.test(inner);
        if ((nested < 0 || nested > end) && inner.length > 0 && !hasWs && looksLikeUbbTag(inner)) {
          index = end + 1;
          continue;
        }
      }
    }

    out += ch;
    index++;
  }

  return out;
}

function collapseWhitespace(text: string): string {
  if (!text) return '';
  let out = '';
  let pendingSpace = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (isWhitespace(ch)) {
      pendingSpace = out.length > 0;
      continue;
    }
    if (isControl(ch)) continue;
    if (pendingSpace) {
      out += ' ';
      pendingSpace = false;
    }
    out += ch;
  }
  return out.trim();
}

export function cleanNickname(raw: string | null | undefined): string {
  return collapseWhitespace(stripUbbTags(raw));
}
