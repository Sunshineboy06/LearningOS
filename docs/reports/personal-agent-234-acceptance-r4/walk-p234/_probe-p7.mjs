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
  await sleep(400);
}
const page = await makeSeededPage({ width: 1280, height: 800 });
try {
  await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    await lib.createNote({ layer: 'knowledge', title: 'Epsilon Cancel Note', markdown: 'Epsilon-delta definition for a limit in analysis.', spaceId: ${JSON.stringify(page.data.spaceB)} });
  })()`);
  await goHash(page, `/lessons/${page.data.lesson1}`, 700);
  await waitText(page, '第 3 讲 极限（合成）');
  await waitCompanion(page, 'AI 伴学');
  await fetch('http://127.0.0.1:5681/__reset', { method: 'POST' });
  await setInput(page, '[data-companion-input]', '查一下数学分析的旧笔记，把那段交给英语 Coach 精读，明天提醒先不用建。');
  await clickText(page, '发送', { exact: true, wait: 100 });
  await waitIdle(page, 30000);
  await sleep(800);
  console.log('snapshot', await page.eval(`(() => { const c=document.querySelector('.companion'); return { text: c?.innerText?.slice(-700), trail: [...c.querySelectorAll('.tool-row')].map(e=>e.innerText), cards:[...c.querySelectorAll('.study-card')].map(e=>e.innerText), errors:[...c.querySelectorAll('.alert-error')].map(e=>e.innerText) }; })()`));
  console.log('logs', log().map((l) => ({ msgs: l.messageCount, notes: l.hasNotesSearchSuccess, coach: l.hasCoachSuccess, plan: l.hasPlanSuccess, fail: l.hasHostFailure })));
  const tasks = await page.eval(`(async () => { const lib = await import('/src/lib/index.ts'); return JSON.parse(JSON.stringify(await lib.listStudyTasks(${JSON.stringify(page.data.spaceA)}))); })()`);
  console.log('tasks', tasks.length);
  console.log('exceptions', page.exceptions);
} catch (e) {
  console.log('ERR', e.stack || e.message);
  console.log('state', await page.eval(`({ hash: location.hash, body: document.body.innerText.slice(0,600) })`));
} finally {
  await page.close();
  process.exit(0);
}
