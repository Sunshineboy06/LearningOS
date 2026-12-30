// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findEasytierBinary } from '../server/p2p.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function serverRuntimeImports(entry) {
  const seen = new Set();
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file) || !/\.(mjs|json)$/.test(file)) continue;
    seen.add(file);
    if (!file.endsWith('.mjs')) continue;
    const source = readFileSync(join(ROOT, 'server', file), 'utf8');
    for (const match of source.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)) {
      if (!seen.has(match[1])) stack.push(match[1]);
    }
  }
  return [...seen].sort();
}

function preparedServerFiles() {
  const source = readFileSync(join(ROOT, 'scripts', 'prepare-tauri.mjs'), 'utf8');
  const block = source.match(/const serverFiles = \[([\s\S]*?)\];/);
  if (!block) throw new Error('prepare-tauri.mjs 中未找到 serverFiles 列表');
  return new Set([...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]));
}

describe('prepare-tauri 服务端运行时清单', () => {
  it('覆盖 server/index.mjs 的全部本地依赖，避免打包副本缺文件无法启动', () => {
    const required = serverRuntimeImports('index.mjs');
    const prepared = preparedServerFiles();
    const missing = required.filter((file) => !prepared.has(file));
    expect(missing).toEqual([]);
  });

  it('清单中的每个文件都真实存在于 server/', () => {
    const prepared = preparedServerFiles();
    for (const file of prepared) {
      expect(() => readFileSync(join(ROOT, 'server', file))).not.toThrow();
    }
  });
});

describe('桌面安装包内置跨网组件（EasyTier）', () => {
  const required = ['easytier-core.exe', 'Packet.dll', 'wintun.dll', 'WinDivert64.sys'];

  it('tauri.conf.json 将 EasyTier 运行时与 DLL 打到安装根目录', () => {
    const conf = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'));
    const resources = conf.bundle?.resources ?? {};
    for (const file of required) {
      expect(resources[`binaries/${file}`]).toBe(file);
    }
  });

  it('已安装目录结构（server/ 同级根目录）下 findEasytierBinary 能定位组件', () => {
    const dir = mkdtempSync(join(os.tmpdir(), 'lo-easytier-layout-'));
    try {
      const binName = process.platform === 'win32' ? 'easytier-core.exe' : 'easytier-core';
      mkdirSync(join(dir, 'server'), { recursive: true });
      writeFileSync(join(dir, 'server', 'index.mjs'), '');
      writeFileSync(join(dir, binName), '');
      const found = findEasytierBinary({ dataRoot: join(dir, 'data'), moduleDir: join(dir, 'server') });
      expect(resolve(found ?? '')).toBe(resolve(dir, binName));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
