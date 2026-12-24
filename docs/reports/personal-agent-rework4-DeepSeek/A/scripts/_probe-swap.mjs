import { makeSeededPage, goHash, waitText, waitCompanion, setInput, clickText, FAKE_LOG } from './walk-lib.mjs';
import { sleep } from './cdp.mjs';
import { readFileSync, existsSync } from 'node:fs';

const readLog = () => {
  if (!existsSync(FAKE_LOG)) return [];
  const raw = readFileSync(FAKE_LOG, 'utf8').trim();
  return raw ? raw.split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};
const page = await makeSeededPage({ width: 1280, height: 800 });
try {
  await goHash(page, `/lessons/${page.data.lessonB}`, 700);
  await waitText(page, '第 1 讲 实数与邻域（合成）');
  await waitCompanion(page, 'AI 伴学');
  await fetch('http://127.0.0.1:6111/__reset', { method: 'POST' });
  await setInput(page, '[data-companion-input]', '帮我比较高等数学讲义和本讲对极限的定义。');
  await clickText(page, '发送', { exact: true, wait: 100 });
  await page.waitFor(() => {
    const c = document.querySelector('.companion');
    if (!c) return false;
    const hasStop = [...c.querySelectorAll('button')].some((b) => b.innerText.trim() === '停止');
    return !hasStop && !c.querySelector('.tool-row.is-running');
  }, { timeout: 15000, interval: 100, label: 'idle' });
  await sleep(400);
  const snap = await page.eval(`(() => {
    const c = document.querySelector('.companion');
    return {
      text: c.innerText,
      trail: [...c.querySelectorAll('.tool-row')].map((el) => ({ cls: el.className, text: el.innerText.replace(/\\s+/g, ' ').trim(), state: el.querySelector('.tool-state')?.innerText.trim() || '' })),
      sources: [...c.querySelectorAll('.source')].map((el) => el.innerText.replace(/\\s+/g, ' ').trim()),
      cards: [...c.querySelectorAll('.study-card')].map((el) => el.innerText.replace(/\\s+/g, ' ').trim())
    };
  })()`);
  console.log(JSON.stringify(snap, null, 2));
  console.log('logs', JSON.stringify(readLog(), null, 2));
} catch (e) {
  console.log('ERR', e.stack || e.message);
} finally {
  await page.close();
  process.exit(0);
}
