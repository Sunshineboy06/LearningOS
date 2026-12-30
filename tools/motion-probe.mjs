import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { launch, until } from '../scripts/e2e/full-browser.mjs';

const executable = process.env.LO_CHROME || process.env.VERIFY_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const baseUrl = 'http://127.0.0.1:5373';
const profile = await mkdtemp(join(tmpdir(), 'lo-motion-probe-'));
const errors = [];
const browser = await launch(executable, profile, {
  headless: true,
  disableGpu: false,
  extraArgs: ['--no-proxy-server', '--disable-renderer-backgrounding', '--disable-background-timer-throttling']
});
try {
  const context = await browser.context();
  const seen = Object.fromEntries(['home','reading','reader','spaces','spaceDetail','lesson','english','vocab','words','exam','footprints','search','settings','notifications','convert','import','flashcards'].map((id) => [id, 1]));
  const setup = { origin: new URL(baseUrl).origin, atlas: true, version: '319.1.5', onboardingVersion: 3, seenTours: seen };
  const page = await browser.page(context, { appOrigin: setup.origin }, errors);
  await page.viewport(1440, 900);
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      if (location.origin !== ${JSON.stringify(setup.origin)}) return;
      localStorage.setItem('learningos.dev.atlas', 'on');
      localStorage.setItem('lo.theme', 'light');
      localStorage.setItem('lo.onboarding', JSON.stringify({ version: 3, done: true, path: 'read', at: 1 }));
      localStorage.setItem('lo.whatsNewSeen', '319.1.5');
      localStorage.setItem('lo.tourProgress.v1', JSON.stringify({ seen: ${JSON.stringify(seen)}, homeVersion: '319.1.5' }));
      sessionStorage.setItem('lo.airIntroPlayed', '1');
    })();`
  });
  await page.navigate(baseUrl + '/#/');
  await until(() => page.js('!!document.querySelector(".app-shell")'), 'app shell', 60000);
  await sleep(2500);
  // dismiss onboarding if still open
  await page.js(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === '跳过'); b?.click(); return !!b; })()`);
  await sleep(1000);

  async function sampleTransition(hash, selector, duration = 800) {
    return page.js(`new Promise((resolve) => {
      const t0 = performance.now();
      const samples = [];
      if (location.hash !== ${JSON.stringify(hash)}) location.hash = ${JSON.stringify(hash)};
      const tick = () => {
        const el = document.querySelector(${JSON.stringify(selector)});
        const thumb = document.querySelector('.motion-seg-thumb');
        const ind = document.querySelector('[data-motion="animated-background"] .motion-nav-indicator');
        const rect = el?.getBoundingClientRect();
        const thumbRect = thumb?.getBoundingClientRect();
        const active = document.querySelector('.motion-seg-btn.is-active')?.getBoundingClientRect();
        samples.push({
          t: +(performance.now() - t0).toFixed(1),
          transform: el?.style.transform ?? null,
          opacity: el?.style.opacity ?? null,
          activeIndex: [...document.querySelectorAll('.motion-seg-btn')].findIndex(b => b.classList.contains('is-active')),
          thumbStyle: thumb?.style.transform ?? null,
          thumbX: thumbRect ? +thumbRect.x.toFixed(1) : null,
          activeX: active ? +active.x.toFixed(1) : null,
          indStyle: ind?.style.transform ?? null
        });
        if (performance.now() - t0 < ${duration}) requestAnimationFrame(tick);
        else resolve(samples.filter((_, i) => i % 4 === 0 || i === samples.length - 1));
      };
      requestAnimationFrame(tick);
    })`);
  }

  const reading = await sampleTransition('#/reading', '.route-pane', 700);
  console.log('READING TRANSITION');
  console.log(JSON.stringify(reading, null, 2));

  await sleep(600);
  const tabs = await page.js(`new Promise((resolve) => {
    const t0 = performance.now();
    const root = document.querySelector('[data-motion="segmented-tabs"]');
    const thumb = root.querySelector('.motion-seg-thumb');
    const samples = [];
    root.querySelector('[data-tab="discover"]')?.click();
    const tick = () => {
      const tr = thumb.getBoundingClientRect();
      const ar = root.querySelector('.is-active')?.getBoundingClientRect();
      samples.push({ t: +(performance.now() - t0).toFixed(1), transform: thumb.style.transform, thumbX: +tr.x.toFixed(1), thumbW: +tr.width.toFixed(1), activeX: ar ? +ar.x.toFixed(1) : null, activeW: ar ? +ar.width.toFixed(1) : null });
      if (performance.now() - t0 < 900) requestAnimationFrame(tick);
      else resolve(samples.filter((_, i) => i % 4 === 0 || i === samples.length - 1));
    };
    requestAnimationFrame(tick);
  })`);
  console.log('READING TABS');
  console.log(JSON.stringify(tabs, null, 2));

  const nav = await page.js(`new Promise((resolve) => {
    const t0 = performance.now();
    const ind = document.querySelector('[data-motion="animated-background"] .motion-nav-indicator');
    const samples = [];
    location.hash = '#/spaces';
    const tick = () => {
      const ir = ind.getBoundingClientRect();
      const item = document.querySelector('.side-nav .motion-nav-item.is-active')?.getBoundingClientRect();
      samples.push({ t: +(performance.now() - t0).toFixed(1), style: ind.style.transform, y: +ir.y.toFixed(1), activeY: item ? +item.y.toFixed(1) : null });
      if (performance.now() - t0 < 900) requestAnimationFrame(tick);
      else resolve(samples.filter((_, i) => i % 4 === 0 || i === samples.length - 1));
    };
    requestAnimationFrame(tick);
  })`);
  console.log('SIDEBAR NAV');
  console.log(JSON.stringify(nav, null, 2));
  console.log('ERRORS', errors);
} finally {
  await browser.shutdown().catch(() => {});
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
