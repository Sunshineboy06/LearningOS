const MAX_EXTERNAL_URL_LENGTH = 2048;

export function sanitizeExternalLinkUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value || value.length > MAX_EXTERNAL_URL_LENGTH) return null;
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'mailto:') {
    return null;
  }
  if (parsed.protocol !== 'mailto:' && (parsed.username || parsed.password || !parsed.hostname)) {
    return null;
  }
  if (parsed.protocol === 'mailto:' && !parsed.pathname) return null;
  return parsed.href;
}
