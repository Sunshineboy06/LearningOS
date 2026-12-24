import { makeSeededPage, goHash, waitCompanion } from './walk-lib.mjs';

const page = await makeSeededPage({ width: 1280, height: 800 });
try {
  await goHash(page, '/lessons/' + page.data.lesson1, 700);
  await waitCompanion(page, 'AI 伴学');
  const info = await page.eval(`(() => ({
    hash: location.hash,
    title: document.title,
    hasCompanion: Boolean(document.querySelector('.companion')),
    hasInput: Boolean(document.querySelector('[data-companion-input]')),
    bodyLen: (document.body.innerText || '').length
  }))()`);
  console.log(JSON.stringify({ ok: true, info, data: Object.keys(page.data).length }));
} finally {
  await page.close();
  process.exit(0);
}
