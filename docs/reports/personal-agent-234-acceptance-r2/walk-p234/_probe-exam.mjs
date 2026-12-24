import { makeSeededPage, goHash, waitText, waitCompanion, setInput, clickText, FAKE_LOG } from './walk-lib.mjs';
import { sleep } from './cdp.mjs';
import { readFileSync, existsSync } from 'node:fs';

const log = () => {
  if (!existsSync(FAKE_LOG)) return [];
  const raw = readFileSync(FAKE_LOG, 'utf8').trim();
  return raw ? raw.split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};
async function waitIdle(page, timeout = 30000) {
  await page.waitFor(() => {
    const c = document.querySelector('.companion');
    if (!c) return true;
    const hasStop = [...c.querySelectorAll('button')].some((b) => b.innerText.trim() === '停止');
    return !hasStop && !c.querySelector('.tool-row.is-running');
  }, { timeout, interval: 80, label: 'idle' });
  await sleep(300);
}
const page = await makeSeededPage({ width: 1280, height: 800 });
try {
  const planId = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const p = await lib.createExamPlan({ title: 'P01阶段联考（合成）', date: '2099-05-01', kind: 'final', spaceIds: [${JSON.stringify(page.data.spaceA)}], scopeText: '极限与证明', stage: 'outline' });
    return p.id;
  })()`);
  await goHash(page, `/exam/${planId}`, 700);
  await waitText(page, 'P01阶段联考（合成）');
  await waitCompanion(page, '备考问答');
  await sleep(1000);
  console.log('body hint', await page.eval(`document.querySelector('.companion')?.innerText?.slice(0,300)`));
  await fetch('http://127.0.0.1:5561/__reset', { method: 'POST' });
  await setInput(page, '[data-companion-input]', '生成考点梳理');
  await clickText(page, '发送', { exact: true, wait: 100 });
  await waitIdle(page, 20000);
  await sleep(800);
  console.log('snapshot', await page.eval(`(() => { const c=document.querySelector('.companion'); return { text: c?.innerText?.slice(0,1200), trail: [...c.querySelectorAll('.tool-row')].map(e=>e.innerText), cards:[...c.querySelectorAll('.study-card')].map(e=>e.innerText), errors:[...c.querySelectorAll('.alert-error')].map(e=>e.innerText) }; })()`));
  console.log('logs', log().map((l) => ({ cat: l.category, msgs: l.messageCount, write: l.hasHostWriteSuccess, fail: l.hasHostFailure })));
  const sheets = await page.eval(`(async () => { const lib = await import('/src/lib/index.ts'); return JSON.parse(JSON.stringify(await lib.listExamSheets(${JSON.stringify(planId)}))); })()`);
  console.log('sheets', sheets.map((s) => ({ kind: s.kind, title: s.title, md: s.markdown.slice(0, 40) })));
  console.log('exceptions', page.exceptions);
} catch (e) {
  console.log('ERR', e.stack || e.message);
  console.log('state', await page.eval(`({ hash: location.hash, body: document.body.innerText.slice(0,600) })`));
} finally {
  await page.close();
  process.exit(0);
}
