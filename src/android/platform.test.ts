import { afterEach, describe, expect, it } from 'vitest';
import {
  applyAndroidRootAttributes,
  isAndroidUserAgent,
  resolveAndroidFormFactor
} from './platform';

describe('Android platform helpers', () => {
  afterEach(() => {
    applyAndroidRootAttributes(false, 'phone');
  });

  it('detects Android user agents accurately without matching desktop', () => {
    expect(isAndroidUserAgent('Mozilla/5.0 (Linux; Android 15; Pixel Tablet) AppleWebKit/537.36')).toBe(true);
    expect(isAndroidUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36')).toBe(false);
  });

  it('sets and cleans up root dataset attributes cleanly', () => {
    applyAndroidRootAttributes(true, 'tablet-landscape');
    expect(document.documentElement.dataset.platform).toBe('android');
    expect(document.documentElement.dataset.androidForm).toBe('tablet-landscape');

    applyAndroidRootAttributes(false, 'phone');
    expect(document.documentElement.dataset.platform).toBeUndefined();
    expect(document.documentElement.dataset.androidForm).toBeUndefined();
  });

  it('handles edge viewport values safely', () => {
    expect(resolveAndroidFormFactor(NaN)).toBe('phone');
    expect(resolveAndroidFormFactor(0)).toBe('phone');
    expect(resolveAndroidFormFactor(600)).toBe('tablet-portrait');
    expect(resolveAndroidFormFactor(840)).toBe('tablet-landscape');
  });
});
