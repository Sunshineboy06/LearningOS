// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import {
  MAX_BUNDLE_BYTES,
  MAX_TOTAL_BUNDLE_BYTES,
  buildAndroidBundle,
  createManifest,
  isForbiddenDesktopAsset,
  isStaticDataAsset,
  normalizeBundlePath,
  scanBundle,
  signManifestBytes,
  syncShellBundle,
  verifyManifestSignature,
  writeManifest
} from './build-android-bundle.mjs';
import { SKY_BACKDROPS, prepareAndroidAssets } from './prepare-android-assets.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const REAL_DIST = join(ROOT, 'dist-android');

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function tempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function walk(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full, base));
    else if (st.isFile()) out.push(relative(base, full).replaceAll('\\', '/'));
  }
  return out;
}

function hasSharp() {
  try {
    createRequire(import.meta.url)('sharp');
    return true;
  } catch {
    return false;
  }
}

function hasFfmpeg() {
  const result = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore', windowsHide: true });
  return !result.error;
}

describe('T18 Android 独立构建：路径规范化与桌面资产隔离', () => {
  it('规范化路径为正斜杠并拒绝越界 / 绝对路径', () => {
    expect(normalizeBundlePath('assets\\main-abc.js')).toBe('assets/main-abc.js');
    expect(normalizeBundlePath('./ice/./academy.webp')).toBe('ice/academy.webp');
    expect(normalizeBundlePath('/dict-pack//base.json.gz')).toBe('dict-pack/base.json.gz');
    expect(normalizeBundlePath('a/./c')).toBe('a/c');
    expect(() => normalizeBundlePath('')).toThrow();
    expect(() => normalizeBundlePath('../etc/passwd')).toThrow();
    expect(() => normalizeBundlePath('assets/../../secret')).toThrow();
    expect(() => normalizeBundlePath('C:/Windows/win.ini')).toThrow();
    expect(() => normalizeBundlePath('//server/share/a')).toThrow();
  });

  it('判定并拒绝桌面端重资产（.ogg / ort-wasm / .woff2）', () => {
    expect(isForbiddenDesktopAsset('ice/voice/chat_01.ogg')).toBe(true);
    expect(isForbiddenDesktopAsset('assets/hello.ogg')).toBe(true);
    expect(isForbiddenDesktopAsset('ort/ort-wasm-simd-threaded.jsep.wasm')).toBe(true);
    expect(isForbiddenDesktopAsset('assets/ort-wasm-simd.wasm')).toBe(true);
    expect(isForbiddenDesktopAsset('assets/Inter-var.woff2')).toBe(true);
    expect(isForbiddenDesktopAsset('ice/academy.webp')).toBe(false);
    expect(isForbiddenDesktopAsset('assets/index-abc.js')).toBe(false);
    expect(isForbiddenDesktopAsset('dict-pack/base.json.gz')).toBe(false);
  });

  it('扫描目录生成排序清单，并输出符合 AndroidBundleManifest 的 manifest.json', () => {
    const dir = tempDir('lo-android-manifest-');
    try {
      mkdirSync(join(dir, 'assets'), { recursive: true });
      writeFileSync(join(dir, 'index.html'), '<!doctype html><html></html>');
      writeFileSync(join(dir, 'assets', 'app.js'), 'console.log("lo")');
      writeFileSync(join(dir, 'ice-idle.webp'), Buffer.from([1, 2, 3, 4]));

      const files = scanBundle(dir);
      expect(files.map((f) => f.path)).toEqual(['assets/app.js', 'ice-idle.webp', 'index.html']);
      const appEntry = files.find((f) => f.path === 'assets/app.js');
      expect(appEntry.size).toBe(Buffer.byteLength('console.log("lo")'));
      expect(appEntry.sha256).toBe(sha256(Buffer.from('console.log("lo")')));

      const builtAt = 1798500000000;
      const { manifest, manifestBytes, signed } = writeManifest(dir, {
        root: ROOT,
        builtAt,
        bundleVersion: '319.1.5-m.20261229.1',
        minShellVersionCode: 3,
        notes: 'T18 test',
        files
      });
      expect(signed).toBe(false);
      expect(manifest).toMatchObject({
        schemaVersion: 1,
        bundleVersion: '319.1.5-m.20261229.1',
        minShellVersionCode: 3,
        builtAt,
        notes: 'T18 test'
      });
      expect(manifest.files.map((f) => f.path)).toEqual(['assets/app.js', 'ice-idle.webp', 'index.html']);
      expect(manifest.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256))).toBe(true);
      expect(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))).toEqual(manifest);
      expect(manifestBytes.toString('utf8')).toBe(JSON.stringify(manifest, null, 2));
      expect(existsSync(join(dir, 'manifest.sig'))).toBe(false);

      // 重复扫描时 manifest.json 自身不会进入清单
      expect(scanBundle(dir).map((f) => f.path)).toEqual(['assets/app.js', 'ice-idle.webp', 'index.html']);
      // 缺少 index.html 必须失败
      expect(() => createManifest([{ path: 'assets/app.js', size: 1, sha256: '0'.repeat(64) }])).toThrow(/index\.html/);
      // 非法 sha256 / 尺寸必须失败
      expect(() => createManifest([{ path: 'index.html', size: 1, sha256: 'xyz' }])).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writeManifest 拒绝混入桌面垃圾文件', () => {
    const dir = tempDir('lo-android-forbidden-');
    try {
      writeFileSync(join(dir, 'index.html'), '<html></html>');
      mkdirSync(join(dir, 'ice', 'voice'), { recursive: true });
      writeFileSync(join(dir, 'ice', 'voice', 'chat_01.ogg'), 'ogg');
      expect(() => writeManifest(dir, { root: ROOT })).toThrow(/desktop-only/);
      rmSync(join(dir, 'ice'), { recursive: true, force: true });
      writeFileSync(join(dir, 'font.woff2'), 'font');
      expect(() => writeManifest(dir, { root: ROOT })).toThrow(/desktop-only/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('Ed25519 临时测试密钥对签发与验签（篡改即失败）', () => {
    const dir = tempDir('lo-android-sign-');
    try {
      writeFileSync(join(dir, 'index.html'), '<!doctype html><html></html>');
      const { publicKey, privateKey } = generateKeyPairSync('ed25519');
      const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

      const { manifestBytes, signed } = writeManifest(dir, {
        root: ROOT,
        files: scanBundle(dir),
        privateKeyPem: privatePem
      });
      expect(signed).toBe(true);
      const sigBase64 = readFileSync(join(dir, 'manifest.sig'), 'utf8').trim();
      expect(Buffer.from(sigBase64, 'base64')).toHaveLength(64);
      expect(verifyManifestSignature(manifestBytes, sigBase64, publicPem)).toBe(true);

      // 篡改 manifest 原始字节后验签必须失败
      const tampered = Buffer.from(manifestBytes.toString('utf8').replace('"schemaVersion": 1', '"schemaVersion": 2'), 'utf8');
      expect(tampered.equals(manifestBytes)).toBe(false);
      expect(verifyManifestSignature(tampered, sigBase64, publicPem)).toBe(false);
      // 用另一对公钥验签失败
      const other = generateKeyPairSync('ed25519');
      const otherPublic = other.publicKey.export({ type: 'spki', format: 'pem' }).toString();
      expect(verifyManifestSignature(manifestBytes, sigBase64, otherPublic)).toBe(false);

      // 不提供私钥时必须清除旧签名，避免残留无效 manifest.sig
      const second = writeManifest(dir, { root: ROOT, files: scanBundle(dir) });
      expect(second.signed).toBe(false);
      expect(existsSync(join(dir, 'manifest.sig'))).toBe(false);

      // 直接调用签名工具也验证确定性（Ed25519 签名确定）
      const again = signManifestBytes(manifestBytes, privatePem);
      expect(again).toBe(sigBase64);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('syncShellBundle 覆盖同步到原生壳 assets/www 且清掉旧残留文件', () => {
    const base = tempDir('lo-android-shell-');
    try {
      const bundle = join(base, 'dist-android');
      const shell = join(base, 'android-shell', 'app', 'src', 'main', 'assets', 'www');
      mkdirSync(join(bundle, 'assets'), { recursive: true });
      writeFileSync(join(bundle, 'index.html'), '<!doctype html>');
      writeFileSync(join(bundle, 'assets', 'index.js'), 'export {};');
      writeFileSync(join(bundle, 'manifest.json'), '{}');
      mkdirSync(shell, { recursive: true });
      writeFileSync(join(shell, 'stale.txt'), 'old');
      const target = syncShellBundle(bundle, shell);
      expect(target).toBe(resolve(shell));
      expect(walk(shell)).toEqual(['assets/index.js', 'index.html', 'manifest.json']);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});

describe('T18 轻资产准备：Ice 3 形象 6 动作 / 词典紧包 / 精简 CMap', () => {
  it('裁压 Ice 3 形象 6 动作、打包词典并只保留中英文 CMap', async () => {
    const outDir = tempDir('lo-android-assets-');
    try {
      const report = await prepareAndroidAssets({ root: ROOT, outDir, log: () => {} });
      const files = walk(outDir);

      // Ice 3 形象（与 IceFloatingOrb.svelte 路径一致）
      expect(files).toContain('ice/ice-avatar.png');
      expect(files).toContain('ice/academy.webp');
      expect(files).toContain('ice/listen.webp');
      for (const skin of ['ice/ice-avatar.png', 'ice/academy.webp', 'ice/listen.webp']) {
        expect(statSync(join(outDir, skin)).size).toBeLessThan(30 * 1024);
      }

      // 6 个核心动作（sharp 可用时全部裁压到 160px 宽，单文件 ~20KB，总 Ice < 600 KB）
      if (hasSharp()) {
        for (const mood of ['idle', 'listen', 'think', 'talk', 'nod', 'jump']) {
          const rel = `ice/motion/${mood}.webp`;
          expect(files).toContain(rel);
          expect(statSync(join(outDir, rel)).size).toBeLessThan(80 * 1024);
        }
      }
      expect(report.ice.bytes).toBeLessThan(600 * 1024);

      // 晴空云海 4 时段 WebP 总计 <= 120 KB（无 sharp/ffmpeg 时报告 0 字节，不误判）
      const skyFiles = files.filter((f) => /^sky\/[^/]+\.webp$/.test(f));
      const skyBytes = skyFiles.reduce((sum, f) => sum + statSync(join(outDir, f)).size, 0);
      expect(skyBytes).toBeLessThanOrEqual(120 * 1024);
      expect(report.sky.bytes).toBe(skyBytes);
      if (hasSharp() || hasFfmpeg()) {
        expect(skyFiles.sort()).toEqual(SKY_BACKDROPS.map((item) => item.output).sort());
      }

      // 词典紧包：base.tsv.gz.bin 为 gzip 紧凑 TSV，解压后保留查词字段且剥离英文释义与冗余词形
      expect(files).toContain('dict-pack/base.tsv.gz.bin');
      expect(files).toContain('dict-pack/ext.json.gz.bin');
      expect(files).toContain('dict-pack/ranked.txt.gz.bin');
      // AAPT2 会解压并去掉 .gz 后缀，任何以 .gz 结尾的 assets 都会在 APK 内损坏 gzip 文件
      expect(files.some((f) => /\.gz$/i.test(f))).toBe(false);
      const compactBytes = readFileSync(join(outDir, 'dict-pack', 'base.tsv.gz.bin'));
      expect(compactBytes[0]).toBe(0x1f);
      expect(compactBytes[1]).toBe(0x8b);
      const lines = gunzipSync(compactBytes).toString('utf8').split('\n');
      expect(lines[0]).toBe('#LO-DICT-BASE-V1');
      expect(lines[1].startsWith('#tags\t')).toBe(true);
      expect(lines[2].startsWith('#pos\t')).toBe(true);
      const foldedIndex = lines.indexOf('#F');
      const entriesIndex = lines.indexOf('#E');
      expect(foldedIndex).toBeGreaterThan(0);
      expect(entriesIndex).toBeGreaterThan(foldedIndex);
      expect(entriesIndex - foldedIndex - 1).toBeGreaterThan(10000);
      const entryLines = lines.slice(entriesIndex + 1);
      expect(entryLines.length).toBeGreaterThan(50000);
      const andLine = entryLines.find((line) => line.startsWith('and\t'));
      const columns = andLine.split('\t');
      expect(columns).toHaveLength(5);
      expect(columns[1].length).toBeGreaterThan(0);
      expect(columns[4].length).toBeGreaterThan(0);
      const packMeta = JSON.parse(readFileSync(join(outDir, 'dict-pack', 'meta.json'), 'utf8'));
      expect(packMeta).toMatchObject({ format: 'lo-dict-pack', version: 1, encoding: 'gzip' });
      expect(packMeta.basePack).toMatchObject({ path: 'base.tsv.gz.bin', encoding: 'tsv-v1' });
      expect(packMeta.strippedFields).toEqual(['enSenses', 'extraForms']);
      const ext = JSON.parse(gunzipSync(readFileSync(join(outDir, 'dict-pack', 'ext.json.gz.bin'))).toString('utf8'));
      expect(Object.keys(ext.entries).length).toBeGreaterThan(1000);
      expect(files).toContain('dict-pack/LICENSE-ECDICT.txt');

      // 精简 CMap：保留中英文基础，排除日/韩与 ort-wasm
      expect(files).toContain('pdfjs/cmaps/UniGB-UTF16-H.bcmap');
      expect(files).toContain('pdfjs/cmaps/GBK-EUC-H.bcmap');
      expect(files).toContain('pdfjs/cmaps/UniCNS-UCS2-H.bcmap');
      expect(files).toContain('pdfjs/cmaps/H.bcmap');
      expect(files.some((f) => /UniJIS|Adobe-Japan1|RKSJ/.test(f))).toBe(false);
      expect(files.some((f) => /UniKS|KSC|Adobe-Korea1/.test(f))).toBe(false);
      expect(report.pdfjs.bytes).toBeLessThan(260 * 1024);

      // 任何桌面垃圾文件都不允许出现
      expect(files.some((f) => f.endsWith('.ogg'))).toBe(false);
      expect(files.some((f) => /(^|\/)voice\//.test(f))).toBe(false);
      expect(files.some((f) => /ort-wasm/i.test(f))).toBe(false);
      expect(files.some((f) => /\.woff2?$/i.test(f))).toBe(false);
      expect(files.some((f) => /air-sky|atlas-today/.test(f))).toBe(false);
      expect(files).not.toContain('sw.js');
      expect(files).not.toContain('manifest.webmanifest');
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 30000);

  it('buildAndroidBundle(skipBuild) 串联资产生成、manifest 与签名', async () => {
    const dir = tempDir('lo-android-bundle-');
    const outDir = join(dir, 'dist-android');
    try {
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, 'index.html'), '<!doctype html><html><body><div id="app"></div></body></html>');
      mkdirSync(join(outDir, 'assets'), { recursive: true });
      writeFileSync(join(outDir, 'assets', 'index.js'), 'export {};');
      const { privateKey, publicKey } = generateKeyPairSync('ed25519');
      const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

      const result = await buildAndroidBundle({
        root: ROOT,
        outDir,
        skipBuild: true,
        privateKeyPem: privatePem,
        manifestOptions: { bundleVersion: '319.1.5-m.20261229.1', minShellVersionCode: 1, builtAt: 1798500000000 },
        maxBytes: 100 * 1024 * 1024,
        log: () => {}
      });
      expect(result.signed).toBe(true);
      const manifest = JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8'));
      expect(manifest.schemaVersion).toBe(1);
      expect(manifest.bundleVersion).toBe('319.1.5-m.20261229.1');
      expect(manifest.files.some((f) => f.path === 'index.html')).toBe(true);
      expect(manifest.files.some((f) => f.path === 'ice/academy.webp')).toBe(true);
      expect(manifest.files.some((f) => f.path === 'dict-pack/base.tsv.gz.bin')).toBe(true);
      expect(manifest.files.map((f) => f.path)).toEqual([...manifest.files.map((f) => f.path)].sort());
      for (const entry of manifest.files) {
        const bytes = readFileSync(join(outDir, entry.path));
        expect(entry.size).toBe(bytes.length);
        expect(entry.sha256).toBe(sha256(bytes));
      }
      const sig = readFileSync(join(outDir, 'manifest.sig'), 'utf8').trim();
      expect(verifyManifestSignature(readFileSync(join(outDir, 'manifest.json')), sig, publicPem)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30000);
});

describe('Z4 体积预算与静态数据资产分类守门', () => {
  it('核心包 / 全包预算常量与静态离线数据分类符合红线', () => {
    expect(MAX_BUNDLE_BYTES).toBe(Math.floor(3.5 * 1024 * 1024));
    expect(MAX_TOTAL_BUNDLE_BYTES).toBe(Math.floor(10.0 * 1024 * 1024));
    for (const staticAsset of [
      'dict-pack/base.tsv.gz.bin',
      'pdfjs/cmaps/UniGB-UCS2-H.bcmap',
      'assets/pdf.worker.min-abc.mjs',
      'assets/pdf-CSBJaSV9.js',
      'assets/word-index-abc.js',
      'assets/cet4-syllabus-1-abc.js',
      'assets/cet6-full-2-abc.js',
      'assets/kaoyan-frequency-abc.js',
      'assets/toefl-core-abc.js',
      'assets/ielts-core-abc.js'
    ]) {
      expect(isStaticDataAsset(staticAsset), staticAsset).toBe(true);
    }
    for (const coreAsset of [
      'index.html',
      'assets/index-abc.js',
      'assets/MobileTodayView-abc.js',
      'sky/day.webp',
      'ice/academy.webp'
    ]) {
      expect(isStaticDataAsset(coreAsset), coreAsset).toBe(false);
    }
  });

  it('buildAndroidBundle(skipBuild) 超过核心包预算时立即拒绝', async () => {
    const dir = tempDir('lo-android-budget-');
    const outDir = join(dir, 'dist-android');
    try {
      mkdirSync(join(outDir, 'assets'), { recursive: true });
      writeFileSync(join(outDir, 'index.html'), '<!doctype html><html></html>');
      writeFileSync(join(outDir, 'assets', 'index.js'), 'x'.repeat(4096));
      await expect(
        buildAndroidBundle({ root: ROOT, outDir, skipBuild: true, maxBytes: 1024, log: () => {} })
      ).rejects.toThrow(/exceeds budget/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30000);
});

const realManifestPath = join(REAL_DIST, 'manifest.json');
describe.skipIf(!existsSync(realManifestPath))('T18 实际产物 dist-android/', () => {
  it('体量 < 3.5 MB、隔离桌面资产且 manifest 校验通过', () => {
    const manifest = JSON.parse(readFileSync(realManifestPath, 'utf8'));
    expect(manifest.schemaVersion).toBe(1);
    expect(typeof manifest.bundleVersion).toBe('string');
    expect(manifest.files.some((f) => f.path === 'index.html')).toBe(true);
    const paths = manifest.files.map((f) => f.path);
    expect(paths).toEqual([...paths].sort());
    let total = 0;
    let coreTotal = 0;
    for (const entry of manifest.files) {
      expect(isForbiddenDesktopAsset(entry.path)).toBe(false);
      const bytes = readFileSync(join(REAL_DIST, entry.path));
      expect(entry.size).toBe(bytes.length);
      expect(entry.sha256).toBe(sha256(bytes));
      total += bytes.length;
      if (!isStaticDataAsset(entry.path)) coreTotal += bytes.length;
    }
    expect(coreTotal).toBeLessThan(3.5 * 1024 * 1024);
    expect(total).toBeLessThan(10.0 * 1024 * 1024);
    const allFiles = walk(REAL_DIST);
    expect(allFiles.some((f) => f.endsWith('.ogg'))).toBe(false);
    expect(allFiles.some((f) => /(^|\/)voice\//.test(f))).toBe(false);
    expect(allFiles.some((f) => /ort-wasm/i.test(f))).toBe(false);
    expect(allFiles.some((f) => /\.woff2?$/i.test(f))).toBe(false);
    expect(allFiles.some((f) => /air-sky|atlas-today/.test(f))).toBe(false);
  });
});
