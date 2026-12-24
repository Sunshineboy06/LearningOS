import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const tmp = path.join(process.env.TEMP, 'lo-accept-234-r5');
const stage = path.join(tmp, 'beta-check');
const targetDir = path.join(tmp, 'cargo-target-beta');

fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });

// Copy src-tauri (excluding target) and create minimal frontendDist stub so tauri build macro works offline
const copyDir = (src, dst) => {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (ent.name === 'target') continue;
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
};
copyDir(path.join(root, 'src-tauri'), path.join(stage, 'src-tauri'));
fs.mkdirSync(path.join(stage, 'dist'), { recursive: true });
fs.writeFileSync(path.join(stage, 'dist', 'index.html'), '<!doctype html><html><body>beta-stub</body></html>');

// Merge tauri.beta.conf.json over tauri.conf.json in staged copy only
const baseConf = JSON.parse(fs.readFileSync(path.join(stage, 'src-tauri', 'tauri.conf.json'), 'utf8'));
const betaConf = JSON.parse(fs.readFileSync(path.join(stage, 'src-tauri', 'tauri.beta.conf.json'), 'utf8'));
const merged = {
  ...baseConf,
  productName: betaConf.productName,
  identifier: betaConf.identifier,
  build: { ...baseConf.build, ...betaConf.build, frontendDist: '../dist' },
  app: betaConf.app,
  plugins: {
    ...baseConf.plugins,
    updater: { ...baseConf.plugins.updater, ...betaConf.plugins.updater }
  }
};
fs.writeFileSync(path.join(stage, 'src-tauri', 'tauri.conf.json'), JSON.stringify(merged, null, 2));

console.log('Beta staged endpoint:', merged.plugins.updater.endpoints);
console.log('Beta staged identifier:', merged.identifier);

const out = execFileSync(
  'cargo',
  ['check', '--release', '--locked', '--offline', '--manifest-path', path.join(stage, 'src-tauri', 'Cargo.toml'), '--target-dir', targetDir],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
);
console.log(out);
console.log('BETA_CARGO_CHECK_OK');
