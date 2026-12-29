// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
