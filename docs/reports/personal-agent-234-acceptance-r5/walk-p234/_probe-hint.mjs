import { makeSeededPage, setViewport, goHash, waitCompanion } from './walk-lib.mjs';
import { sleep } from './cdp.mjs';
const out = process.env.LO_OUT_DIR || '.';
const page = await makeSeededPage({ width: 1280, height: 800 });
const lessonId = page.data.lesson1;
await goHash(page, `/lessons/${lessonId}`, 800);
await waitCompanion(page, 'AI 伴学', { timeout: 15000 });
await setViewport(page, 819, 614, 1.25);
await sleep(500);
const info = await page.eval(`(() => {
  const el = document.querySelector('.ctx-line');
  const c = document.querySelector('.companion');
  if (!el) return { missing: true, text: (document.querySelector('.composer')?.innerText || '').slice(-200) };
  const r = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  return {
    text: el.textContent,
    title: el.getAttribute('title'),
    overflow: getComputedStyle(document.documentElement).overflowX,
    lineCountApprox: Math.round(r.height / parseFloat(style.lineHeight)),
    rect: { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), bottom: +r.bottom.toFixed(1) },
    scrollW: el.scrollWidth, clientW: el.clientWidth, scrollH: el.scrollHeight, clientH: el.clientHeight,
    whiteSpace: style.whiteSpace, overflow: style.overflow, textOverflow: style.textOverflow, overflowWrap: style.overflowWrap,
    comp: c ? (() => { const cr = c.getBoundingClientRect(); return { x:+cr.x.toFixed(1), w:+cr.width.toFixed(1), bottom:+cr.bottom.toFixed(1) }; })() : null,
    vw: innerWidth, vh: innerHeight
  };
})()`);
console.log(JSON.stringify(info, null, 2));
await page.screenshot(`${out}/_probe-hint-125.png`);
await setViewport(page, 1280, 800, 1);
await sleep(400);
const info2 = await page.eval(`(() => { const el = document.querySelector('.ctx-line'); if (!el) return null; const r = el.getBoundingClientRect(); return { text: el.textContent, w:+r.width.toFixed(1), h:+r.height.toFixed(1), scrollW: el.scrollWidth, clientW: el.clientWidth }; })()`);
console.log('1280', JSON.stringify(info2));
await page.screenshot(`${out}/_probe-hint-1280.png`);
await page.close();
process.exit(0);
