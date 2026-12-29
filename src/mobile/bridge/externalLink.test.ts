import { afterEach, describe, expect, it } from 'vitest';
import { androidBridge } from './index';
import { sanitizeExternalLinkUrl } from './externalLink';

afterEach(() => {
  delete window.__LO_ANDROID__;
});

describe('sanitizeExternalLinkUrl', () => {
  it('accepts http, https and mailto links without credentials', () => {
    expect(sanitizeExternalLinkUrl('https://example.com/a?b=1#c')).toBe('https://example.com/a?b=1#c');
    expect(sanitizeExternalLinkUrl('  http://192.168.1.5:5202/doc  ')).toBe('http://192.168.1.5:5202/doc');
    expect(sanitizeExternalLinkUrl('mailto:study@example.com')).toBe('mailto:study@example.com');
  });

  it('rejects unsafe schemes, credentials, control chars and oversized URLs', () => {
    expect(sanitizeExternalLinkUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExternalLinkUrl('data:text/html,hi')).toBeNull();
    expect(sanitizeExternalLinkUrl('file:///etc/passwd')).toBeNull();
    expect(sanitizeExternalLinkUrl('https://user:pass@example.com/')).toBeNull();
    expect(sanitizeExternalLinkUrl('mailto:')).toBeNull();
    expect(sanitizeExternalLinkUrl('https://example.com/a\nb')).toBeNull();
    expect(sanitizeExternalLinkUrl(`https://example.com/${'a'.repeat(2100)}`)).toBeNull();
    expect(sanitizeExternalLinkUrl('')).toBeNull();
    expect(sanitizeExternalLinkUrl(null)).toBeNull();
  });
});

describe('androidBridge.openExternal', () => {
  it('returns false without a native shell and for unsafe URLs', () => {
    expect(androidBridge.openExternal('https://example.com')).toBe(false);
    const calls: string[] = [];
    window.__LO_ANDROID__ = {
      openExternalUrl: (url: string) => {
        calls.push(url);
        return true;
      }
    };
    expect(androidBridge.openExternal('javascript:alert(1)')).toBe(false);
    expect(calls).toEqual([]);
    expect(androidBridge.openExternal('https://example.com/doc')).toBe(true);
    expect(calls).toEqual(['https://example.com/doc']);
  });

  it('returns false when the native call throws', () => {
    window.__LO_ANDROID__ = {
      openExternalUrl: () => {
        throw new Error('no browser');
      }
    };
    expect(androidBridge.openExternal('https://example.com')).toBe(false);
  });
});
