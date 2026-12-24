import { makeSeededPage, setViewport, goHash } from './walk-lib.mjs';
import { sleep } from './cdp.mjs';
import { writeFileSync } from 'node:fs';
const out = process.env.LO_OUT_DIR || '.';
const page = await makeSeededPage({ width: 1280, height: 800 });
await page.eval(`(async () => {
  const lib = await import('/src/lib/index.ts');
  for (const word of ['address', 'judgment', 'wil', 'APP', 'record']) {
    const r = await lib.lookup(word);
    if (r.entry) await lib.saveWord(r.entry, { articleId: 'probe-narrow', articleTitle: 'Probe', sentence: 'Synthetic sentence for ' + word });
  }
})()`);
await setViewport(page, 819, 614, 1.25);
await goHash(page, '/words', 900);
await sleep(700);
if (await page.eval(`Boolean(document.querySelector('[aria-label="关闭更新说明"]'))`)) {
  await page.eval(`document.querySelector('[aria-label="关闭更新说明"]').click()`);
  await sleep(600);
}
const info = await page.eval(`(() => {
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), bottom: +r.bottom.toFixed(1) }; };
  const top = document.querySelector('.compact-top');
  const logo = document.querySelector('.logo-ball');
  const pill = document.querySelector('.tool-pill');
  const cards = [...document.querySelectorAll('.card, .saved-word-card, .word-card, .row, article, li')].filter((el) => (el.innerText || '').includes('APP') || (el.innerText || '').includes('address'));
  const first = cards[0];
  const wordHead = first ? [...first.querySelectorAll('*')].find((el) => (el.textContent || '').trim().toLowerCase() === 'app' || (el.textContent || '').trim().toLowerCase() === 'address') : null;
  return {
    vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio, scrollY, docH: document.documentElement.scrollHeight,
    top: rect(top), topPos: top ? getComputedStyle(top).position : null, topBg: top ? getComputedStyle(top).backgroundColor : null,
    logo: rect(logo), pill: rect(pill),
    first: rect(first), firstCls: first?.className || null, firstText: first ? (first.innerText || '').slice(0, 80) : null,
    wordHead: rect(wordHead), wordHeadText: wordHead ? wordHead.textContent : null,
    main: rect(document.querySelector('main')),
    body: rect(document.body),
    firstHeader: document.querySelector('.compact-top')?.nextElementSibling?.tagName || null
  };
})()`);
console.log(JSON.stringify(info, null, 2));
await page.screenshot(`${out}/_probe-narrow-words.png`);
// Reload fresh /words to see unscrolled layout
await goHash(page, '/', 400);
await goHash(page, '/words', 900);
await sleep(500);
const info2 = await page.eval(`(() => {
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), bottom: +r.bottom.toFixed(1) }; };
  const top = document.querySelector('.compact-top');
  const cards = [...document.querySelectorAll('*')].filter((el) => el.children.length < 15 && (el.innerText || '').startsWith('APP') && el.getBoundingClientRect().width > 250);
  return { scrollY, top: rect(top), logo: rect(document.querySelector('.logo-ball')), card: rect(cards[cards.length - 1]), main: rect(document.querySelector('main')), docH: document.documentElement.scrollHeight };
})()`);
console.log('INFO2', JSON.stringify(info2, null, 2));
await page.screenshot(`${out}/_probe-narrow-words-fresh.png`);
const scrolled = await page.eval(`(() => {
  const card = [...document.querySelectorAll('.word-card')].find((el) => (el.innerText || '').startsWith('APP'));
  if (!card) return null;
  const r = card.getBoundingClientRect();
  window.scrollTo(0, window.scrollY + r.top - 12);
  const rr = card.getBoundingClientRect();
  const logo = document.querySelector('.logo-ball').getBoundingClientRect();
  return { scrollY, cardTop: rr.top, logoBottom: logo.bottom, logoRight: logo.right, cardHeaderTop: rr.top + 18 };
})()`);
await sleep(400);
const overlap = await page.eval(`(() => {
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x:+r.x.toFixed(1), y:+r.y.toFixed(1), w:+r.width.toFixed(1), h:+r.height.toFixed(1) }; };
  const card = [...document.querySelectorAll('.word-card')].find((el) => (el.innerText || '').startsWith('APP'));
  const head = card ? [...card.querySelectorAll('*')].find((el) => (el.textContent || '').trim() === 'APP' && el.children.length === 0) : null;
  const logo = document.querySelector('.logo-ball');
  const lr = logo.getBoundingClientRect(); const hr = head?.getBoundingClientRect();
  const intersect = hr ? !(lr.right < hr.left || lr.left > hr.right || lr.bottom < hr.top || lr.top > hr.bottom) : false;
  return { scrollY, logo: rect(logo), head: rect(head), intersect, top: rect(document.querySelector('.compact-top')) };
})()`);
console.log('SCROLLED', JSON.stringify(scrolled), 'OVERLAP', JSON.stringify(overlap));
await page.screenshot(`${out}/_probe-narrow-words-scrolled.png`);
await page.close();
process.exit(0);
