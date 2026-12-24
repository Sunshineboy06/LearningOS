import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const repo = process.cwd();
const pub = path.join(repo, 'public/dict');
const out = path.join(os.tmpdir(), 'lo-claude-r3', 'dict-outdir');
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
function treeHash(dir) {
  const files = [];
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else files.push(path.relative(dir, p).replaceAll('\\', '/'));
    }
  };
  walk(dir);
  files.sort();
  const h = createHash('sha256');
  for (const f of files) h.update(`${f}\t${sha(fs.readFileSync(path.join(dir, f)))}\n`);
  return { count: files.length, hash: h.digest('hex') };
}
const before = treeHash(pub);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.dirname(out), { recursive: true });
const started = Date.now();
execFileSync(process.execPath, ['scripts/build-dict.mjs', '--out-dir', out], { cwd: repo, stdio: 'pipe' });
const ms = Date.now() - started;
const after = treeHash(pub);
const outTree = treeHash(out);
const meta = JSON.parse(fs.readFileSync(path.join(out, 'meta.json'), 'utf8'));
const shardOk = 'abcdefghijklmnopqrstuvwxyz'.split('').every((ch) => {
  const f = path.join(out, `${ch}.json`);
  return fs.existsSync(f) && sha(fs.readFileSync(f)) === meta.shardHashes?.[`${ch}.json`];
});
const result = {
  before,
  after,
  publicUnchanged: before.hash === after.hash && before.count === after.count,
  outDir: out,
  outTree,
  hasLicense: fs.existsSync(path.join(out, 'LICENSE-ECDICT.txt')),
  baseHashMetaOk: shardOk,
  metaEntryCount: meta.entryCount,
  ms
};
fs.writeFileSync(path.join(repo, 'docs/reports/personal-agent-234-Claude-dict-rework-r3/dict/build-outdir-check.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
fs.rmSync(out, { recursive: true, force: true });
process.exit(result.publicUnchanged && result.hasLicense && result.baseHashMetaOk ? 0 : 1);