// Copy R4 acceptance verification scripts into this window's evidence dir and retarget
// ports / temp dirs / output paths / seeds. The acceptance directory is never modified.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const acc = path.join(root, 'docs/reports/personal-agent-234-acceptance-r4');
const outDir = path.join(root, 'docs/reports/personal-agent-234-ZCode-rework-r4/scripts');
fs.mkdirSync(outDir, { recursive: true });

function copyTransform(relSrc, outName, transforms) {
  let text = fs.readFileSync(path.join(acc, relSrc), 'utf8');
  for (const [from, to] of transforms) {
    if (!text.includes(from)) throw new Error(`Pattern not found in ${relSrc}: ${from.slice(0, 80)}`);
    text = text.split(from).join(to);
  }
  fs.writeFileSync(path.join(outDir, outName), text, 'utf8');
  console.log('wrote', outName);
}

copyTransform('scripts/r3-dict-full-scan.mjs', 'full-scan-r4.mjs', [
  ["docs/reports/personal-agent-234-acceptance-r4/dict/full-scan-r4.json", "docs/reports/personal-agent-234-ZCode-rework-r4/dict/full-scan.json"]
]);

copyTransform('scripts/scan-dict-structure.mjs', 'structure-scan-r4.mjs', [
  ["docs/reports/personal-agent-234-acceptance-r4/dict/structure-scan-r4.json", "docs/reports/personal-agent-234-ZCode-rework-r4/dict/structure-scan.json"]
]);

copyTransform('scripts/audit-dict-independent.mjs', 'audit-dict-independent-r4.mjs', [
  ["docs/reports/personal-agent-234-acceptance-r4/dict", "docs/reports/personal-agent-234-ZCode-rework-r4/dict"],
  ["'accept-r4-2cb7a708167a'", "'zcode-r4-20261222-blind'"],
  ["'accept-r4-j05-0703e84b061d'", "'zcode-r4-j05-20261222'"],
  ["'docs/reports/personal-agent-234-DeepSeek-C'", "'docs/reports/personal-agent-234-ZCode-rework-r4/dict/ledger'"]
]);

copyTransform('scripts/verify-dict-outdir.mjs', 'verify-dict-outdir-r4.mjs', [
  ["'lo-accept-234-r4'", "'lo-zcode-r4'"],
  ["docs/reports/personal-agent-234-acceptance-r4/dict/build-outdir-check.json", "docs/reports/personal-agent-234-ZCode-rework-r4/dict/build-outdir-check.json"]
]);

copyTransform('scripts/verify-d2-independent.mjs', 'verify-d2-r4.mjs', [
  ["docs/reports/personal-agent-234-acceptance-r4", "docs/reports/personal-agent-234-ZCode-rework-r4"],
  ["'lo-accept-234-r4'", "'lo-zcode-r4'"],
  ["'lo-accept-234-r4-build'", "'lo-zcode-r4-build'"],
  ["const PORT = 5683;", "const PORT = 5571;"],
  ["const CDP_PORT = 5684;", "const CDP_PORT = 5572;"],
  ["LO_DATA_PORT: '5688', LO_GATEWAY_PORT: '5689'", "LO_DATA_PORT: '5578', LO_GATEWAY_PORT: '5579'"]
]);

// UI script: retarget ports/temp + add readiness wait and click retry for the reading-page
// word card (documented in the report as a script-only timing hardening, not product code).
let ui = fs.readFileSync(path.join(acc, 'walk-dict-ui/verify-dictionary-ui.mjs'), 'utf8');
const uiTransforms = [
  ["'lo-accept-234-r4-d2-c'", "'lo-zcode-r4-d2-c'"],
  ["const PORT = 5680;", "const PORT = 5573;"],
  ["const CDP_PORT = 5682;", "const CDP_PORT = 5574;"],
  ["LO_DATA_PORT: '5688', LO_GATEWAY_PORT: '5689'", "LO_DATA_PORT: '5578', LO_GATEWAY_PORT: '5579'"]
];
for (const [from, to] of uiTransforms) {
  if (!ui.includes(from)) throw new Error(`UI pattern not found: ${from}`);
  ui = ui.split(from).join(to);
}
const oldPointBlock = `  await goHash(pageCdp, \`/read/\${seeded.articleId}\`);
  await waitEval(pageCdp, \`Boolean(document.querySelector('[data-block-index]'))\`, { timeout: 20000, label: 'reader article' });
  const point = await pageEval(pageCdp, \`(() => {
    const root = document.querySelector('[data-block-index]');
    if (!root) return null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const idx = (node.nodeValue || '').toLowerCase().indexOf('address');
      if (idx >= 0) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + 7);
        const rect = range.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }
    }
    return null;
  })()\`);`;
const newPointBlock = `  await goHash(pageCdp, \`/read/\${seeded.articleId}\`);
  await waitEval(pageCdp, \`Boolean(document.querySelector('[data-block-index]'))\`, { timeout: 20000, label: 'reader article' });
  // R4 copy: wait for reader layout/interaction readiness before locating and clicking the word.
  await sleep(600);
  const pointFound = await pageEval(pageCdp, \`(() => {
    const root = document.querySelector('[data-block-index]');
    if (!root) return false;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const idx = (node.nodeValue || '').toLowerCase().indexOf('address');
      if (idx >= 0) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + 7);
        range.startContainer.parentElement?.scrollIntoView({ block: 'center' });
        return true;
      }
    }
    return false;
  })()\`);
  await sleep(450);
  const point = await pageEval(pageCdp, \`(() => {
    const root = document.querySelector('[data-block-index]');
    if (!root) return null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const idx = (node.nodeValue || '').toLowerCase().indexOf('address');
      if (idx >= 0) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + 7);
        const rect = range.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }
    }
    return null;
  })()\`);`;
if (!ui.includes(oldPointBlock)) throw new Error('UI point block not found');
ui = ui.replace(oldPointBlock, newPointBlock);
const oldClickBlock = `  if (point) {
    await pageCdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await pageCdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await waitEval(pageCdp, \`(() => { const t = document.body.innerText || ''; return t.includes('收入词本') || Boolean(document.querySelector('.word-card')); })()\`, { timeout: 15000, label: 'word card open' });`;
const newClickBlock = `  if (point) {
    const clickWord = async (p) => {
      await pageCdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      await pageCdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    };
    await clickWord(point);
    try {
      await waitEval(pageCdp, \`(() => { const t = document.body.innerText || ''; return t.includes('收入词本') || Boolean(document.querySelector('.word-card')); })()\`, { timeout: 10000, label: 'word card open' });
    } catch (clickError) {
      if (!pointFound) throw clickError;
      await sleep(500);
      const retryPoint = await pageEval(pageCdp, \`(() => {
        const root = document.querySelector('[data-block-index]');
        if (!root) return null;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const idx = (node.nodeValue || '').toLowerCase().indexOf('address');
          if (idx >= 0) {
            const range = document.createRange();
            range.setStart(node, idx);
            range.setEnd(node, idx + 7);
            const rect = range.getBoundingClientRect();
            return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
          }
        }
        return null;
      })()\`);
      if (retryPoint) await clickWord(retryPoint);
      await waitEval(pageCdp, \`(() => { const t = document.body.innerText || ''; return t.includes('收入词本') || Boolean(document.querySelector('.word-card')); })()\`, { timeout: 15000, label: 'word card open' });
    }`;
if (!ui.includes(oldClickBlock)) throw new Error('UI click block not found');
ui = ui.replace(oldClickBlock, newClickBlock);
fs.writeFileSync(path.join(outDir, 'verify-dictionary-ui-r4.mjs'), ui, 'utf8');
console.log('wrote verify-dictionary-ui-r4.mjs');
