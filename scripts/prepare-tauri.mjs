import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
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
const serverFiles = ['index.mjs', 'store.mjs', 'files.mjs', 'knowledge.mjs', 'models.mjs', 'deps.mjs', 'proxy.mjs', 'packs.json', 'file-tools.mjs'];
for (const existing of readdirSync(serverOutDir)) {
  if (!serverFiles.includes(existing)) {
    rmSync(join(serverOutDir, existing), { recursive: true, force: true });
  }
}
for (const file of serverFiles) {
  syncFile(join(root, 'server', file), join(serverOutDir, file));
}

console.log('Tauri sidecar 与服务端资源已就绪');
