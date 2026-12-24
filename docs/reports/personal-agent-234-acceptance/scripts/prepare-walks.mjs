import fs from 'node:fs';
import path from 'node:path';

const REPO = process.cwd();
const ACC = path.join(REPO, 'docs/reports/personal-agent-234-acceptance');

function copyAndPatch(srcDir, dstDir, replacements) {
  fs.rmSync(dstDir, { recursive: true, force: true });
  fs.mkdirSync(dstDir, { recursive: true });
  for (const name of fs.readdirSync(srcDir)) {
    const src = path.join(srcDir, name);
    if (!fs.statSync(src).isFile()) continue;
    let text = fs.readFileSync(src, 'utf8');
    for (const [from, to] of replacements) {
      text = text.replaceAll(from, to);
    }
    fs.writeFileSync(path.join(dstDir, name), text, 'utf8');
  }
}

// 1. W1-W9 / WA1-WA3 / WR5 from personal-agent-retest5-Codex/walk/
copyAndPatch(
  path.join(REPO, 'docs/reports/personal-agent-retest5-Codex/walk'),
  path.join(ACC, 'walk'),
  [
    ['5441', '5560'],
    ['6141', '5561'],
    ['9471', '5562'],
    ['lo-agent-codex-r5', 'lo-accept-234']
  ]
);

// 2. P234 / D1 from personal-agent-234-DeepSeek-A/scripts/
copyAndPatch(
  path.join(REPO, 'docs/reports/personal-agent-234-DeepSeek-A/scripts'),
  path.join(ACC, 'walk-p234'),
  [
    ['5530', '5560'],
    ['5531', '5561'],
    ['5532', '5562'],
    ['lo-agent-deepseek-a234', 'lo-accept-234']
  ]
);

// 3. Coach B01-B08 from personal-agent-234-DeepSeek-B/scripts/
copyAndPatch(
  path.join(REPO, 'docs/reports/personal-agent-234-DeepSeek-B/scripts'),
  path.join(ACC, 'walk-coach'),
  [
    ['5540', '5560'],
    ['5541', '5561'],
    ['5542', '5562'],
    ['lo-agent-deepseek-234-b', 'lo-accept-234']
  ]
);

// 4. Dict UI Q04-Q07 from personal-agent-234-DeepSeek-C/scripts/
copyAndPatch(
  path.join(REPO, 'docs/reports/personal-agent-234-DeepSeek-C/scripts'),
  path.join(ACC, 'walk-dict-ui'),
  [
    ['5550', '5560'],
    ['5553', '5562'],
    ['5558', '5568'],
    ['5559', '5569'],
    ['lo-dict-c', 'lo-accept-234-dict-ui']
  ]
);

// Ensure EVIDENCE parent path works properly for walk-lib/walk-coach/verify-dictionary-ui
// Note: walk-lib.mjs uses dirname(dirname(fileURLToPath(import.meta.url))), which resolves to ACC!
// To keep JSON outputs separated cleanly per suite, create a tiny subfolder check? No, their filenames are unique:
// results-walk*.json, results-p234.json, results-d1.json, results-walk-coach.json, ui-dictionary-report.json.
console.log('Prepared isolated walk script copies under', ACC);
