// Build the desktop release files for Cloudflare R2 (local only; never uploads, never reads
// cloud credentials). Produces in release/desktop/:
//   LearningOS-<version>-x64-setup.exe
//   LearningOS-<version>-x64-setup.exe.sig
//   latest.json   (Tauri static updater manifest + size/sha256 for the download page)
//
// Normal use (after `npx tauri build --config src-tauri/tauri.release.conf.json`):
//   node scripts/release-desktop.mjs
// Optional flags (used for local testing or release ops):
//   --version <x.y.z>       override version (default: tauri.conf.json version)
//   --config <path>         tauri config to read version/endpoint from
//   --endpoint <url>        override the updater endpoint URL
//   --base-url <url>        override the download base directory (also backup_url when a primary mirror is set)
//   --primary-base-url <url> domestic/fast mirror base; when different from --base-url,
//                           url points to the mirror and backup_url keeps the base URL
//   --notes <text>          release notes (简体中文)
//   --notes-file <path>     read release notes from a file
//   --pub-date <rfc3339>    override publish date
//   --bundle-dir <dir>      where the signed installer + .sig live
//   --out-dir <dir>         output directory (default: release/desktop)
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_CONFIG = join(ROOT, 'src-tauri', 'tauri.conf.json');
const DEFAULT_BUNDLE_DIR = join(ROOT, 'src-tauri', 'target', 'release', 'bundle', 'nsis');
const DEFAULT_OUT_DIR = join(ROOT, 'release', 'desktop');

export function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      opts[key] = 'true';
    } else {
      opts[key] = value;
      i++;
    }
  }
  return opts;
}

export function computeFileInfo(filePath) {
  const bytes = readFileSync(filePath);
  return {
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex')
  };
}

/** Resolve the update endpoint from tauri.conf.json (or an explicit override) into a base URL. */
export function resolveEndpointBase(config, overrideEndpoint, overrideBaseUrl) {
  if (overrideBaseUrl) return overrideBaseUrl.replace(/\/+$/, '');
  const endpoint =
    overrideEndpoint ??
    config?.plugins?.updater?.endpoints?.[0] ??
    '';
  if (!endpoint) {
    throw new Error('没有找到更新地址：请在 tauri.conf.json 的 plugins.updater.endpoints[0] 填写，或用 --base-url 指定。');
  }
  const url = new URL(endpoint);
  return url.href.replace(/\/[^/]*$/, '').replace(/\/+$/, '');
}

/** Find the signed NSIS installer and its .sig in the bundle directory. */
export function findInstallerArtifacts(bundleDir, version) {
  if (!existsSync(bundleDir)) {
    throw new Error(`找不到安装包目录：${bundleDir}（请先执行 npx tauri build --config src-tauri/tauri.release.conf.json）`);
  }
  const files = readdirSync(bundleDir).filter((name) => /\.exe$/i.test(name));
  const setupFiles = files.filter((name) => /setup/i.test(name) && !/uninstall/i.test(name));
  const candidates = setupFiles.filter((name) => name.includes(version));
  const pool = candidates.length ? candidates : setupFiles;
  if (!pool.length) {
    throw new Error(`在 ${bundleDir} 中没有找到 x64 setup 安装包（例如 Learning OS_${version}_x64-setup.exe）。`);
  }
  pool.sort((a, b) => statSync(join(bundleDir, b)).mtimeMs - statSync(join(bundleDir, a)).mtimeMs);
  const installerName = pool[0];
  const installerPath = join(bundleDir, installerName);
  const sigPath = `${installerPath}.sig`;
  if (!existsSync(sigPath)) {
    throw new Error(`找不到签名文件：${sigPath}（需要带创建更新产物的配置构建并设置签名密钥）`);
  }
  return { installerPath, sigPath, installerName };
}

export function buildLatestJson({ version, notes, pubDate, signature, url, backupUrl, size, sha256 }) {
  return {
    version,
    notes,
    pub_date: pubDate,
    size,
    sha256,
    platforms: {
      'windows-x86_64': {
        signature,
        url,
        ...(backupUrl ? { backup_url: backupUrl } : {})
      }
    }
  };
}

export function releaseDesktop(options = {}) {
  const opts = options;
  const configPath = resolve(opts.config ?? DEFAULT_CONFIG);
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  const version = opts.version ?? config.version;
  if (!version) throw new Error(`无法从 ${configPath} 读取 version`);
  const bundleDir = resolve(opts.bundleDir ?? DEFAULT_BUNDLE_DIR);
  const outDir = resolve(opts.outDir ?? DEFAULT_OUT_DIR);
  const endpointBase = resolveEndpointBase(config, opts.endpoint, opts.baseUrl);
  const primaryBase = opts.primaryBaseUrl
    ? String(opts.primaryBaseUrl).replace(/\/+$/, '')
    : endpointBase;

  let notes = opts.notes;
  if (!notes && opts.notesFile) notes = readFileSync(resolve(opts.notesFile), 'utf8').trim();
  if (!notes) notes = `Learning OS ${version} 更新。`;
  const pubDate = opts.pubDate ?? new Date().toISOString();

  const { installerPath, sigPath, installerName } = findInstallerArtifacts(bundleDir, version);
  const signature = readFileSync(sigPath, 'utf8').trim();
  if (!signature) throw new Error(`签名文件为空：${sigPath}`);
  const { size, sha256 } = computeFileInfo(installerPath);

  const outputName = `LearningOS-${version}-x64-setup.exe`;
  const fileUrl = `${primaryBase}/${outputName}`;
  const backupUrl = primaryBase !== endpointBase ? `${endpointBase}/${outputName}` : undefined;
  const latest = buildLatestJson({
    version,
    notes,
    pubDate,
    signature,
    url: fileUrl,
    backupUrl,
    size,
    sha256
  });

  mkdirSync(outDir, { recursive: true });
  const outInstaller = join(outDir, outputName);
  const outSig = `${outInstaller}.sig`;
  if (resolve(installerPath) !== resolve(outInstaller)) copyFileSync(installerPath, outInstaller);
  if (resolve(sigPath) !== resolve(outSig)) copyFileSync(sigPath, outSig);
  writeFileSync(join(outDir, 'latest.json'), JSON.stringify(latest, null, 2) + '\n', 'utf8');

  return {
    version,
    installerName,
    outputName,
    outDir,
    latestPath: join(outDir, 'latest.json'),
    url: fileUrl,
    ...(backupUrl ? { backupUrl } : {}),
    size,
    sha256,
    signatureLength: signature.length
  };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  try {
    const result = releaseDesktop({
      config: opts.config,
      version: opts.version,
      bundleDir: opts['bundle-dir'],
      outDir: opts['out-dir'],
      endpoint: opts.endpoint,
      baseUrl: opts['base-url'],
      primaryBaseUrl: opts['primary-base-url'],
      notes: opts.notes,
      notesFile: opts['notes-file'],
      pubDate: opts['pub-date']
    });
    console.log(`已生成桌面更新文件（${result.version}）`);
    console.log(`  安装包：${basename(result.outputName)}（${result.size} 字节）`);
    console.log(`  SHA-256：${result.sha256}`);
    console.log(`  下载地址：${result.url}`);
    if (result.backupUrl) console.log(`  备用地址：${result.backupUrl}`);
    console.log(`  latest.json：${result.latestPath}`);
    console.log('脚本只生成文件，不会上传；请把该目录里的三样文件上传到 R2。');
  } catch (err) {
    console.error(`生成失败：${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}

const isDirectRun =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) main();
