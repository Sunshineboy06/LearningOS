import { makeSeededPage, setViewport, goHash, waitText, waitCompanion, setInput, clickText } from './walk-lib.mjs';
import { sleep } from './cdp.mjs';

const page = await makeSeededPage({ width: 1280, height: 800 });
try {
  await setViewport(page, 1152, 720);
  await goHash(page, `/lessons/${page.data.lesson1}`, 600);
  await waitText(page, '第 3 讲 极限（合成）');
  await waitCompanion(page, 'AI 伴学');
  await setInput(page, '[data-companion-input]', '这一步为什么能换序？');
  await clickText(page, '发送', { exact: true, wait: 100 });
  await waitCompanion(page, '能换序的前提', { timeout: 20000 });
  await sleep(600);
  console.log('after K1', await page.eval(`({ hasInput: Boolean(document.querySelector('[data-companion-input]')), hash: location.hash })`));
  await setInput(page, '[data-companion-input]', '这里的第二个等号怎么来的？');
  await page.eval(`(() => {
    const el = document.querySelector('[data-companion-input]');
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  })()`);
  await waitCompanion(page, '第二个等号只是把它改写成导数的记号', { timeout: 20000 });
  await sleep(500);
  console.log('after reply', await page.eval(`({ hash: location.hash, hasCompanion: Boolean(document.querySelector('.companion')), hasInput: Boolean(document.querySelector('[data-companion-input]')), body: document.querySelector('.companion')?.innerText?.slice(0, 200) })`));
  console.log('exceptions', page.exceptions);
} catch (e) {
  console.log('ERR', e.stack || e.message);
  console.log('state', await page.eval(`({ hash: location.hash, hasCompanion: Boolean(document.querySelector('.companion')), html: document.body.innerText.slice(0, 400) })`));
  console.log('exceptions', page.exceptions);
} finally {
  await page.close();
  process.exit(0);
}
