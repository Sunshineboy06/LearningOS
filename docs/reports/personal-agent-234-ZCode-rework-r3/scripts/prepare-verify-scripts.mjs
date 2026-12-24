import fs from 'node:fs';
import path from 'node:path';

const rework = 'docs/reports/personal-agent-234-ZCode-rework-r3';
const acc = 'docs/reports/personal-agent-234-acceptance-r3/scripts';

let s = fs.readFileSync(path.join(acc, 'verify-dict-outdir.mjs'), 'utf8');
s = s.replace("path.join(os.tmpdir(), 'lo-accept-234-r3', 'dict-outdir')", "path.join(os.tmpdir(), 'lo-zcode-r3', 'dict-outdir')");
s = s.replace("path.join(repo, 'docs/reports/personal-agent-234-acceptance-r3/dict/build-outdir-check.json')", "path.join(repo, 'docs/reports/personal-agent-234-ZCode-rework-r3/dict/build-outdir-check.json')");
fs.writeFileSync(path.join(rework, 'scripts/verify-dict-outdir-r3.mjs'), s);

let d = fs.readFileSync(path.join(acc, 'verify-d2-independent.mjs'), 'utf8');
d = d.replace("path.join(REPO, 'docs/reports/personal-agent-234-acceptance-r3')", "path.join(REPO, 'docs/reports/personal-agent-234-ZCode-rework-r3')");
d = d.replace("path.join(os.tmpdir(), 'lo-accept-234-r3', 'd2-independent')", "path.join(os.tmpdir(), 'lo-zcode-r3', 'd2-independent')");
d = d.replace("path.join(os.tmpdir(), 'lo-accept-234-r3-build', 'dist-prod')", "path.join(os.tmpdir(), 'lo-zcode-r3-build', 'dist-prod')");
d = d.replace('const PORT = 5583;', 'const PORT = 5571;').replace('const CDP_PORT = 5584;', 'const CDP_PORT = 5572;');
d = d.replace("LO_DATA_PORT: '5588', LO_GATEWAY_PORT: '5589'", "LO_DATA_PORT: '5578', LO_GATEWAY_PORT: '5579'");
fs.writeFileSync(path.join(rework, 'scripts/verify-d2-r3.mjs'), d);

let u = fs.readFileSync('docs/reports/personal-agent-234-ZCode-rework-r2/scripts/verify-dictionary-ui-r2.mjs', 'utf8');
u = u.replace("path.join(os.tmpdir(), 'lo-zcode-r2', 'ui')", "path.join(os.tmpdir(), 'lo-zcode-r3', 'ui')");
fs.writeFileSync(path.join(rework, 'scripts/verify-dictionary-ui-r3.mjs'), u);

console.log('prepared', fs.readdirSync(path.join(rework, 'scripts')).length);
