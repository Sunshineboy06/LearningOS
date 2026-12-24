import { makeSeededPage, goHash, waitText, waitCompanion, setInput, clickText } from './walk-lib.mjs';
import { sleep } from './cdp.mjs';

async function waitIdle(page, timeout = 30000) {
  await page.waitFor(() => {
    const c = document.querySelector('.companion');
    if (!c) return true;
    const hasStop = [...c.querySelectorAll('button')].some((b) => b.innerText.trim() === '停止');
    return !hasStop && !c.querySelector('.tool-row.is-running');
  }, { timeout, interval: 80, label: 'idle' });
  await sleep(500);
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
  await page.waitFor(() => document.body.innerText.includes('梳理考点') || document.body.innerText.includes('刷新一版') || document.body.innerText.includes('查看考点梳理'), { timeout: 15000, interval: 120, label: 'ready' });
  await setInput(page, '[data-companion-input]', '生成考点梳理');
  await clickText(page, '发送', { exact: true, wait: 100 });
  await waitCompanion(page, '已生成考点梳理', { timeout: 20000 });
  await waitIdle(page, 20000);
  console.log('after first', await page.eval(`document.querySelector('.companion')?.innerText?.slice(-500)`));
  await setInput(page, '[data-companion-input]', '这一版太概括，保留前两节，把条件与反例放在一起，再出两道证明题让我先做。');
  await clickText(page, '发送', { exact: true, wait: 100 });
  await waitIdle(page, 20000);
  await sleep(500);
  console.log('after second', await page.eval(`({ text: document.querySelector('.companion')?.innerText?.slice(-900), trail:[...document.querySelectorAll('.tool-row')].map(e=>e.innerText), errors:[...document.querySelectorAll('.alert-error')].map(e=>e.innerText) })`));
  const sheets = await page.eval(`(async () => { const lib = await import('/src/lib/index.ts'); return JSON.parse(JSON.stringify(await lib.listExamSheets(${JSON.stringify(planId)}))); })()`);
  console.log('sheets', sheets.length, sheets.map((s) => s.markdown.slice(0, 30)));
  console.log('exceptions', page.exceptions);
} catch (e) {
  console.log('ERR', e.stack || e.message);
  console.log('body', await page.eval(`document.body.innerText.slice(0, 800)`));
} finally {
  await page.close();
  process.exit(0);
}
