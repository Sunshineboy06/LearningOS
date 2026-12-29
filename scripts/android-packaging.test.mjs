// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = (path) => readFileSync(join(ROOT, path));
const readText = (path) => read(path).toString('utf8');

function elfHeader(path) {
  const bytes = read(path);
  return { cls: bytes[4], machine: bytes[18] | (bytes[19] << 8) };
}

describe('Android 双架构安装包', () => {
  it('Gradle 分别产出 arm64-v8a 与 armeabi-v7a，不产出 universal APK', () => {
    const gradle = readText('android-shell/app/build.gradle');
    expect(gradle).not.toMatch(/ndk\s*\{\s*abiFilters/);
    expect(gradle).toMatch(
      /splits\s*\{[\s\S]*?abi\s*\{[\s\S]*?enable\s*=?\s*true[\s\S]*?include\s+'arm64-v8a',\s*'armeabi-v7a'[\s\S]*?universalApk\s*=?\s*false/
    );
  });

  it('两个 ABI 都内置对应架构的 EasyTier 原生库', () => {
    expect(elfHeader('android-shell/app/src/main/jniLibs/arm64-v8a/libeasytier_core.so')).toEqual({
      cls: 2,
      machine: 183
    });
    expect(elfHeader('android-shell/app/src/main/jniLibs/armeabi-v7a/libeasytier_core.so')).toEqual({
      cls: 1,
      machine: 40
    });
  });

  it('官网更新清单与下载区分别列出两个架构', () => {
    const latest = JSON.parse(readText('website/public/android/latest.json'));
    expect(latest.variants.map((item) => item.arch)).toEqual(['arm64-v8a', 'armeabi-v7a']);
    const html = readText('website/android/index.html');
    expect(html).toContain('data-android-variant="arm64-v8a"');
    expect(html).toContain('data-android-variant="armeabi-v7a"');
  });
});
