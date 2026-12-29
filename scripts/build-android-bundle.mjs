#!/usr/bin/env node
/**
 * Learning OS Android v2 独立前端包构建：
 *   1. vite build --config vite.android.config.ts  -> dist-android/（单入口 android.html，publicDir:false）
 *   2. prepareAndroidAssets()  -> Ice 裁压 / 词典紧包 / 精简 PDF CMap
 *   3. 扫描 dist-android/ 生成 manifest.json（AndroidBundleManifest，按 path 严格排序）
 *   4. 若设置 LO_ANDROID_OTA_KEY_FILE（仓库外 Ed25519 私钥 PEM 路径）则输出 manifest.sig
 *      （Base64 的 64 字节 Ed25519 签名，签发对象为 manifest.json 原始 UTF-8 字节；绝不打印私钥）
 *   5. --sync-shell 同步 dist-android/ 到 android-shell/app/src/main/assets/www/
 */
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prepareAndroidAssets } from './prepare-android-assets.mjs';

export const ANDROID_OUT_DIR = 'dist-android';
export const SHELL_BUNDLE_DIR = 'android-shell/app/src/main/assets/www';
export const MAX_BUNDLE_BYTES = Math.floor(3.5 * 1024 * 1024);
export const MAX_TOTAL_BUNDLE_BYTES = Math.floor(10.0 * 1024 * 1024);
export const MANIFEST_SCHEMA_VERSION = 1;

/** 静态离线数据包（词典包、内置词书分片、PDF.js 运行时），热更差分时几乎永不变动。 */
export function isStaticDataAsset(relPath) {
  const p = normalizeBundlePath(relPath).toLowerCase();
  if (p.startsWith('dict-pack/') || p.startsWith('pdfjs/')) return true;
  if (/^assets\/(?:pdf\.worker|pdf-|word-index-|cet[46]-|kaoyan-|toefl-|ielts-)/.test(p)) return true;
  return false;
}

export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * 规范化 bundle 内相对路径：统一正斜杠、去除前导 ./ 与 /、折叠重复斜杠，
 * 拒绝绝对路径、盘符、空路径与任何 `..` 路径穿越。
 */
export function normalizeBundlePath(rawPath) {
  if (typeof rawPath !== 'string') throw new TypeError('bundle path must be a string');
  if (rawPath.includes('\0')) throw new Error('invalid bundle path: contains NUL');
  let normalized = rawPath.replaceAll('\\', '/').trim();
  if (!normalized) throw new Error('empty bundle path');
  if (/^[a-zA-Z]:/.test(normalized) || normalized.startsWith('//')) {
    throw new Error(`absolute bundle path not allowed: ${rawPath}`);
  }
  normalized = normalized.replace(/^(?:\.\/)+/, '').replace(/^\/+/, '');
  const segments = normalized.split('/');
  const out = [];
  for (const segment of segments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') throw new Error(`bundle path traversal rejected: ${rawPath}`);
    out.push(segment);
  }
  const result = out.join('/');
  if (!result) throw new Error('empty bundle path');
  return result;
}

/** 桌面端重资产 / 不该进入安卓包的文件判定（T18 红线）。 */
export function isForbiddenDesktopAsset(relPath) {
  const normalized = normalizeBundlePath(relPath).toLowerCase();
  if (normalized.startsWith('ice/voice/') || normalized.endsWith('.ogg')) return true;
  if (normalized.includes('ort-wasm') || normalized.startsWith('ort/')) return true;
  if (/\.woff2?$/.test(normalized)) return true;
  return false;
}

/** 扫描 bundle 目录，排除 manifest.json / manifest.sig，返回按 path 字典序排列的清单。 */
export function scanBundle(outDir) {
  const root = resolve(outDir);
  if (!existsSync(root)) throw new Error(`bundle directory not found: ${root}`);
  const files = [];
  const walk = (dir) => {
    const names = readdirSync(dir).sort();
    for (const name of names) {
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
        continue;
      }
      if (!st.isFile()) continue;
      const path = normalizeBundlePath(relative(root, full));
      if (path === 'manifest.json' || path === 'manifest.sig') continue;
      const bytes = readFileSync(full);
      files.push({ path, size: bytes.length, sha256: sha256Hex(bytes) });
    }
  };
  walk(root);
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return files;
}

export function formatBundleVersionStamp(builtAt, stamp = '1') {
  const d = new Date(builtAt);
  const pad = (n) => String(n).padStart(2, '0');
  const datePart = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
  return `${datePart}.${stamp}`;
}

export function defaultBundleVersion(root = resolve(fileURLToPath(new URL('..', import.meta.url))), builtAt = Date.now()) {
  if (process.env.LO_ANDROID_BUNDLE_VERSION) return process.env.LO_ANDROID_BUNDLE_VERSION;
  let appVersion = '0.0.0';
  try {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    if (typeof pkg.version === 'string' && pkg.version) appVersion = pkg.version;
  } catch {
    // ignore
  }
  return `${appVersion}-m.${formatBundleVersionStamp(builtAt, process.env.LO_ANDROID_BUILD_STAMP ?? '1')}`;
}

export function createManifest(files, options = {}) {
  const builtAt = options.builtAt ?? Date.now();
  const root = options.root ?? resolve(fileURLToPath(new URL('..', import.meta.url)));
  const bundleVersion = options.bundleVersion ?? defaultBundleVersion(root, builtAt);
  const minShellVersionCode = Number(options.minShellVersionCode ?? process.env.LO_ANDROID_MIN_SHELL_VERSION_CODE ?? 1);
  if (!Number.isInteger(minShellVersionCode) || minShellVersionCode < 1) {
    throw new Error('minShellVersionCode must be a positive integer');
  }
  const normalized = files.map((file) => ({
    path: normalizeBundlePath(file.path),
    size: Number(file.size),
    sha256: String(file.sha256).toLowerCase()
  }));
  for (const file of normalized) {
    if (!Number.isInteger(file.size) || file.size < 0) throw new Error(`invalid size for ${file.path}`);
    if (!/^[0-9a-f]{64}$/.test(file.sha256)) throw new Error(`invalid sha256 for ${file.path}`);
  }
  normalized.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (!normalized.some((file) => file.path === 'index.html')) throw new Error('bundle manifest must include index.html');
  const manifest = {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    bundleVersion,
    minShellVersionCode,
    builtAt,
    ...(options.notes ? { notes: String(options.notes) } : {}),
    files: normalized
  };
  return manifest;
}

export function signManifestBytes(manifestBytes, privateKey) {
  const key = typeof privateKey === 'string' ? createPrivateKey(privateKey) : privateKey;
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error('LO_ANDROID_OTA_KEY_FILE must contain an Ed25519 private key');
  }
  const signature = sign(null, manifestBytes, key);
  if (signature.length !== 64) throw new Error('unexpected Ed25519 signature length');
  return signature.toString('base64');
}

export function verifyManifestSignature(manifestBytes, signatureBase64, publicKey) {
  try {
    const key = typeof publicKey === 'string' ? createPublicKey(publicKey) : publicKey;
    if (key.asymmetricKeyType !== 'ed25519') return false;
    const signature = Buffer.from(signatureBase64, 'base64');
    if (signature.length !== 64) return false;
    return verify(null, manifestBytes, key, signature);
  } catch {
    return false;
  }
}

/**
 * 写入 manifest.json（不包含自身与 manifest.sig）。提供 privateKey Pem 时同步写入 manifest.sig，
 * 否则删除可能遗留的旧签名。
 */
export function writeManifest(outDir, options = {}) {
  const root = resolve(outDir);
  const files = options.files ?? scanBundle(root);
  const forbidden = files.filter((file) => isForbiddenDesktopAsset(file.path));
  if (forbidden.length > 0) {
    throw new Error(`desktop-only assets leaked into android bundle: ${forbidden.map((f) => f.path).join(', ')}`);
  }
  const manifest = createManifest(files, options);
  const manifestJson = JSON.stringify(manifest, null, 2);
  const manifestBytes = Buffer.from(manifestJson, 'utf8');
  writeFileSync(join(root, 'manifest.json'), manifestBytes);
  const sigPath = join(root, 'manifest.sig');
  let signed = false;
  if (options.privateKeyPem) {
    const signature = signManifestBytes(manifestBytes, options.privateKeyPem);
    writeFileSync(sigPath, signature, 'utf8');
    signed = true;
  } else {
    rmSync(sigPath, { force: true });
  }
  return { manifest, manifestBytes, signed };
}

export function syncShellBundle(outDir, shellDir = join(resolve(outDir, '..'), SHELL_BUNDLE_DIR)) {
  const source = resolve(outDir);
  if (!existsSync(source)) throw new Error(`bundle directory not found: ${source}`);
  const target = resolve(shellDir);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true });
  return target;
}

export async function buildAndroidBundle({
  root = resolve(fileURLToPath(new URL('..', import.meta.url))),
  outDir = join(root, ANDROID_OUT_DIR),
  skipBuild = false,
  syncShell = false,
  shellDir,
  privateKeyPem,
  manifestOptions = {},
  maxBytes = MAX_BUNDLE_BYTES,
  log = (message) => console.log(message)
} = {}) {
  if (!skipBuild) {
    const viteBin = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
    if (!existsSync(viteBin)) throw new Error(`vite not found at ${viteBin}`);
    log('[android-bundle] 运行 vite build --config vite.android.config.ts ...');
    const result = spawnSync(process.execPath, [viteBin, 'build', '--config', 'vite.android.config.ts'], {
      cwd: root,
      stdio: 'inherit',
      windowsHide: true
    });
    if (result.status !== 0) {
      throw new Error(`android vite build failed with exit code ${result.status ?? 'unknown'}`);
    }
  }
  const assetReport = await prepareAndroidAssets({ root, outDir, log });
  const files = scanBundle(outDir);
  if (!files.some((file) => file.path === 'index.html')) {
    throw new Error('android bundle is missing index.html');
  }
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  const coreBytes = files
    .filter((file) => !isStaticDataAsset(file.path))
    .reduce((sum, file) => sum + file.size, 0);
  const maxTotalBytes = Math.max(maxBytes, MAX_TOTAL_BUNDLE_BYTES);
  if (coreBytes > maxBytes) {
    throw new Error(
      `android bundle exceeds budget: core ${coreBytes} bytes > ${maxBytes} bytes (${(coreBytes / 1048576).toFixed(2)} MB)`
    );
  }
  if (totalBytes > maxTotalBytes) {
    throw new Error(
      `android bundle exceeds total budget: ${totalBytes} bytes > ${maxTotalBytes} bytes (${(totalBytes / 1048576).toFixed(2)} MB)`
    );
  }
  const builtAt = manifestOptions.builtAt ?? Date.now();
  const { manifest, manifestBytes, signed } = writeManifest(outDir, {
    ...manifestOptions,
    root,
    builtAt,
    files,
    privateKeyPem
  });
  const shellPath = syncShell ? syncShellBundle(outDir, shellDir ?? join(root, SHELL_BUNDLE_DIR)) : null;
  log(
    `[android-bundle] 完成：${files.length} 文件，核心代码 ${(coreBytes / 1024).toFixed(1)} KB ` +
      `(${(coreBytes / 1048576).toFixed(2)} MB / 上限 ${(maxBytes / 1048576).toFixed(1)} MB)，` +
      `含词典/词书/PDF 离线包总计 ${(totalBytes / 1048576).toFixed(2)} MB`
  );
  log(
    `[android-bundle] manifest.json：bundleVersion=${manifest.bundleVersion}，` +
      `minShellVersionCode=${manifest.minShellVersionCode}，签名=${signed ? '已输出 manifest.sig' : '未提供私钥（跳过签名）'}`
  );
  if (shellPath) log(`[android-bundle] 已同步到 ${relative(root, shellPath).replaceAll('\\', '/')}`);
  return { outDir, files, totalBytes, manifest, manifestBytes, signed, assetReport, shellPath };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const args = process.argv.slice(2);
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const skipBuild = args.includes('--skip-build');
  const syncShell = args.includes('--sync-shell');
  let privateKeyPem;
  const keyFile = process.env.LO_ANDROID_OTA_KEY_FILE;
  if (keyFile) {
    const keyPath = resolve(keyFile);
    if (!existsSync(keyPath)) {
      console.error(`[android-bundle] 找不到 LO_ANDROID_OTA_KEY_FILE 指向的私钥文件: ${keyPath}`);
      process.exit(1);
    }
    privateKeyPem = readFileSync(keyPath, 'utf8');
  }
  buildAndroidBundle({
    root,
    skipBuild,
    syncShell,
    privateKeyPem,
    manifestOptions: {
      notes: process.env.LO_ANDROID_BUNDLE_NOTES || undefined
    }
  }).catch((error) => {
    console.error('[android-bundle] 失败:', error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
