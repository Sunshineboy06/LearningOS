import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tauriDir = join(root, 'src-tauri');
const binariesDir = join(tauriDir, 'binaries');
const serverOutDir = join(tauriDir, 'resources', 'server');
const targetTriple = 'x86_64-pc-windows-msvc';

function syncFile(src, dest) {
  if (!existsSync(src)) {
    throw new Error(`找不到依赖文件：${src}`);
  }
  mkdirSync(dirname(dest), { recursive: true });
  if (existsSync(dest)) {
    const a = statSync(src);
    const b = statSync(dest);
    if (a.size === b.size && Math.abs(a.mtimeMs - b.mtimeMs) < 1000) {
      return false;
    }
  }
  copyFileSync(src, dest);
  return true;
}

const nodeSrc = process.execPath;
const nodeDest = join(binariesDir, `node-${targetTriple}.exe`);
syncFile(nodeSrc, nodeDest);

const gatewaySrc = join(root, 'launcher', 'LearningOS.exe');
const gatewayDest = join(binariesDir, `LearningOS-${targetTriple}.exe`);
syncFile(gatewaySrc, gatewayDest);

mkdirSync(serverOutDir, { recursive: true });
const serverFiles = [
  'index.mjs', 'store.mjs', 'companion.mjs', 'p2p.mjs', 'files.mjs', 'knowledge.mjs', 'models.mjs', 'deps.mjs', 'proxy.mjs', 'packs.json',
  'file-tools.mjs', 'kokoro.mjs', 'kokoro-worker.mjs', 'pronunciation-worker.mjs', 'sensevoice.mjs', 'sensevoice-worker.mjs', 'sensevoice-dsp.mjs',
  'android-bundle.mjs', 'discovery.mjs'
];
for (const existing of readdirSync(serverOutDir)) {
  if (!serverFiles.includes(existing) && existing !== 'node_modules') {
    rmSync(join(serverOutDir, existing), { recursive: true, force: true });
  }
}
for (const file of serverFiles) {
  syncFile(join(root, 'server', file), join(serverOutDir, file));
}

// Keep Tauri debug sidecar server directory in sync when it already exists, so restarting Dev picks up server edits immediately.
const debugServerDir = join(tauriDir, 'target', 'debug', 'server');
if (existsSync(debugServerDir)) {
  for (const file of serverFiles) {
    syncFile(join(root, 'server', file), join(debugServerDir, file));
  }
}

// Optional EasyTier P2P runtime binaries (placed under src-tauri/binaries/ for desktop P2P companion)
const easyTierOptional = ['easytier-core.exe', 'Packet.dll', 'wintun.dll', 'WinDivert64.sys'];
for (const binFile of easyTierOptional) {
  const src = join(binariesDir, binFile);
  if (existsSync(src)) {
    syncFile(src, join(tauriDir, 'target', 'debug', binFile));
  }
}

// Kokoro natural-voice runtime: only the Windows binding, ORT core, common JS API and the
// Apache-2.0 phonemizer are needed by server/kokoro-worker.mjs. DirectML.dll is not loaded by
// CPU inference and stays out of the installer.
const runtimeDir = join(serverOutDir, 'node_modules');
rmSync(runtimeDir, { recursive: true, force: true });
function copyRuntime(pkg, from, to) {
  const src = join(root, 'node_modules', pkg, from);
  const dest = join(runtimeDir, pkg, to);
  if (!existsSync(src)) throw new Error(`找不到运行时依赖：${src}`);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true });
}
copyRuntime('onnxruntime-node', 'package.json', 'package.json');
copyRuntime('onnxruntime-node', 'dist', 'dist');
copyRuntime('onnxruntime-node', 'bin/napi-v3/win32/x64/onnxruntime_binding.node', 'bin/napi-v3/win32/x64/onnxruntime_binding.node');
copyRuntime('onnxruntime-node', 'bin/napi-v3/win32/x64/onnxruntime.dll', 'bin/napi-v3/win32/x64/onnxruntime.dll');
copyRuntime('onnxruntime-common', 'package.json', 'package.json');
copyRuntime('onnxruntime-common', 'dist', 'dist');
copyRuntime('phonemizer', 'package.json', 'package.json');
copyRuntime('phonemizer', 'LICENSE', 'LICENSE');
copyRuntime('phonemizer', 'dist/phonemizer.js', 'dist/phonemizer.js');

console.log('Tauri sidecar 与服务端资源已就绪');
