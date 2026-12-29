#!/usr/bin/env node
/**
 * Learning OS 工程卫生与善后自检脚本（只读，不修改任何文件）
 *
 * 检查项：
 * 1. 版本号五处同步（package.json / Cargo.toml / tauri.conf.json / APP_VERSION / RELEASE_NOTES[0]）
 * 2. 常见错路由与禁用静态 hash 前缀（如 #/reader/）
 * 3. 前端零生产引用废弃 Svelte 组件（排除显式测试 Harness / 调试实验室）
 * 4. 根目录多余 HTML 原型文件（仅允许 index.html / pet.html / panel.html）
 * 5. 打包字体依赖是否在前端实际使用，且已登记于 THIRD_PARTY_LICENSES.txt 并具备免费商用许可
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const errors = [];
const warnings = [];

function walk(dir, filter = () => true, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (['node_modules', '.git', 'dist', 'target', 'release', 'legacy'].includes(ent.name)) continue;
      walk(full, filter, out);
    } else if (filter(full)) {
      out.push(full);
    }
  }
  return out;
}

const rel = (p) => path.relative(ROOT, p).replaceAll('\\', '/');

// 1. 版本五处同步检查
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const tauriConf = JSON.parse(fs.readFileSync(path.join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8'));
const cargoToml = fs.readFileSync(path.join(ROOT, 'src-tauri/Cargo.toml'), 'utf8');
const cargoVer = /^version\s*=\s*"([^"]+)"/m.exec(cargoToml)?.[1] ?? '';
const rnSrc = fs.readFileSync(path.join(ROOT, 'src/components/settings/releaseNotes.ts'), 'utf8');
const appVer = /APP_VERSION\s*=\s*'([^']+)'/.exec(rnSrc)?.[1] ?? '';
const firstNoteVer = /RELEASE_NOTES[\s\S]*?version:\s*'([^']+)'/.exec(rnSrc)?.[1] ?? '';

const versions = {
  'package.json': pkg.version,
  'src-tauri/tauri.conf.json': tauriConf.version,
  'src-tauri/Cargo.toml': cargoVer,
  'releaseNotes.ts APP_VERSION': appVer,
  'releaseNotes.ts RELEASE_NOTES[0]': firstNoteVer
};
const uniqueVers = new Set(Object.values(versions));
if (uniqueVers.size !== 1 || !pkg.version) {
  errors.push(`版本号不一致：${JSON.stringify(versions)}`);
}

// 2. 扫描生产代码（不含测试与 harness）
const allSrcFiles = walk(path.join(ROOT, 'src'), (f) => /\.(ts|js|svelte|css)$/.test(f));
const prodFiles = allSrcFiles.filter(
  (f) => !/\.(test|spec)\.(ts|js)$/.test(f) && !f.endsWith('test-setup.ts') && !f.endsWith('.d.ts')
);
const prodContent = new Map(prodFiles.map((f) => [f, fs.readFileSync(f, 'utf8')]));

// 2a. 禁止的失效路由模式
const badRouteRegex = /#\/reader\//;
for (const [f, txt] of prodContent) {
  const lines = txt.split(/\r?\n/);
  lines.forEach((line, i) => {
    if (badRouteRegex.test(line)) {
      errors.push(`发现失效路由 #/reader/（应为 #/read/）：${rel(f)}:${i + 1}`);
    }
  });
}

// 2b. 检查零生产引用的 .svelte 组件（排除测试 Harness/Stub 及仅 DEV 可用的 GlassLab 组件）
const allowedUnreferenced = new Set([
  'src/views/GlassLabView.svelte',
  'src/components/glass/GlassButton.svelte',
  'src/components/glass/GlassSearch.svelte',
  'src/components/glass/GlassSegmented.svelte'
]);
const svelteComponents = walk(path.join(ROOT, 'src/components'), (f) => f.endsWith('.svelte'));
for (const cf of svelteComponents) {
  const r = rel(cf);
  if (allowedUnreferenced.has(r) || /(?:Harness|Stub)\.svelte$/.test(r)) continue;
  const base = path.basename(cf);
  let referenced = false;
  for (const [f, txt] of prodContent) {
    if (f !== cf && !/(?:Harness|Stub)\.svelte$/.test(f) && txt.includes(base)) {
      referenced = true;
      break;
    }
  }
  if (!referenced) {
    errors.push(`检测到零生产引用的前端组件（请确认是否已废弃）：${r}`);
  }
}

// 3. 根目录 HTML 白名单检查（防止设计原型稿误留根目录）
const allowedRootHtml = new Set(['index.html', 'pet.html', 'panel.html', 'android.html']);
for (const ent of fs.readdirSync(ROOT, { withFileTypes: true })) {
  if (ent.isFile() && ent.name.endsWith('.html') && !allowedRootHtml.has(ent.name)) {
    errors.push(`仓库根目录发现非入口 HTML 文件（原型稿请移入 legacy/）：${ent.name}`);
  }
}

// 4. 字体依赖使用率与开源许可合规检查
const licenseDocPath = path.join(ROOT, 'THIRD_PARTY_LICENSES.txt');
const publicLicenseDocPath = path.join(ROOT, 'public/THIRD_PARTY_LICENSES.txt');
const licenseDoc = fs.existsSync(licenseDocPath) ? fs.readFileSync(licenseDocPath, 'utf8') : '';
if (!licenseDoc || !fs.existsSync(publicLicenseDocPath)) {
  errors.push('缺少 THIRD_PARTY_LICENSES.txt 或 public/THIRD_PARTY_LICENSES.txt');
}
const combinedProdText = [...prodContent.values()].join('\n');
const allowedFontLicenses = new Set(['OFL-1.1', 'MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC']);

for (const dep of Object.keys(pkg.dependencies ?? {})) {
  if (!dep.startsWith('@fontsource') && !dep.includes('webfont') && !dep.includes('font')) continue;
  if (!combinedProdText.includes(dep)) {
    errors.push(`package.json 中存在前端未导入的字体依赖：${dep}`);
  }
  if (licenseDoc && !licenseDoc.includes(dep)) {
    errors.push(`字体依赖未登记在 THIRD_PARTY_LICENSES.txt 中：${dep}`);
  }
  const depPkgPath = path.join(ROOT, 'node_modules', dep, 'package.json');
  if (fs.existsSync(depPkgPath)) {
    const depPkg = JSON.parse(fs.readFileSync(depPkgPath, 'utf8'));
    if (!allowedFontLicenses.has(depPkg.license)) {
      warnings.push(`字体包 ${dep} 许可证为 ${depPkg.license}，请人工确认商用授权`);
    }
  }
}

// 输出结果
console.log('=== Learning OS Hygiene Check ===');
console.log(`版本同步：${pkg.version}（5 处一致：${uniqueVers.size === 1 ? '是' : '否'}）`);
if (warnings.length > 0) {
  console.log('\n[警告]');
  for (const w of warnings) console.log(`  - ${w}`);
}
if (errors.length > 0) {
  console.error('\n[失败项]');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log('所有工程卫生检查通过（0 errors）。');
