// 电脑端前端动效 / 加载压力测试（只读本机 Dev 或预览地址，不修改产品数据、不联网上报）。
//
// 用法（先运行 node scripts/dev.mjs doctor 确认 Dev 已在运行）：
//   node tools/motion-stress.mjs
//   node tools/motion-stress.mjs --skins atlas,classic --cycles 3 --cpu 4
//   node tools/motion-stress.mjs --url http://127.0.0.1:5373 --out .agents/research/desktop-motion-stress
//
// 采集：冷启动、页签/侧栏指示器对齐与收敛、切页动画时长、慢速懒加载进度条对齐与空闲动画、
//       prefers-reduced-motion、高频连点/连续切页、4x CPU 降速与 DOM/堆增长。
// 输出：终端摘要 + <out>.json / <out>.md（默认 scripts/.cache/motion/<时间戳>）。
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { launch, until } from '../scripts/e2e/full-browser.mjs';

const DEFAULTS = {
  url: 'http://127.0.0.1:5373',
  skins: 'atlas,classic',
  cycles: '3',
  cpu: '4',
  out: ''
};

const METRIC_KEYS = ['LayoutCount', 'RecalcStyleCount', 'ScriptDuration', 'TaskDuration', 'JSHeapUsedSize', 'Nodes'];

const TOUR_IDS = [
  'home', 'reading', 'reader', 'spaces', 'spaceDetail', 'lesson', 'english', 'vocab',
  'words', 'exam', 'footprints', 'search', 'settings', 'notifications', 'convert', 'import', 'flashcards'
];

const ROUTES = {
  today: { hash: '#/', wait: '.today-page' },
  spaces: { hash: '#/spaces', wait: '[data-tour="spaces-head"]' },
  reading: { hash: '#/reading', wait: '.reading-home' },
  english: { hash: '#/english', wait: '.english-coach-page' },
  exam: { hash: '#/exam', wait: '.exam-main, .exam-home' },
  footprints: { hash: '#/footprints', wait: '[data-tour="footprints-page"]' },
  'ice-appearance': { hash: '#/ice-appearance', wait: '.ice-appearance-page' },
  notifications: { hash: '#/notifications', wait: '[data-tour="notif-head"]' },
  settings: { hash: '#/settings', wait: '[data-tour="settings-head"]' }
};

const SELECTORS = {
  readingTabs: '[data-motion="segmented-tabs"][aria-label="阅读空间分区"]',
  spacesTabs: '[data-motion="segmented-tabs"][aria-label="课程状态筛选"]',
  notifSections: '[data-motion="segmented-tabs"][aria-label="通知中心分区"]',
  notifFilters: '[data-motion="segmented-tabs"][aria-label="提醒状态筛选"]',
  footprintsTabs: '[data-motion="segmented-tabs"][aria-label="足迹空间"]',
  englishTabs: '[data-motion="segmented-tabs"][aria-label="英语空间"]',
  vocabTabs: '[data-motion="segmented-tabs"][data-tour="vocab-tabs"]',
  detailTabs: '[data-motion="segmented-tabs"][data-tour="space-detail-tabs"]',
  nav: '.side-nav [data-motion="animated-background"]'
};

function parseArgs(argv) {
  const out = { ...DEFAULTS };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      out[key] = next;
      i++;
    } else out[key] = '1';
  }
  return out;
}

// 每个新文档先写入跳过引导/更新说明/导览的本地状态，并挂上长任务 / 帧采样器。
function stressSetup(setup) {
  if (location.origin !== setup.origin) return;
  try {
    localStorage.setItem('learningos.dev.atlas', setup.atlas ? 'on' : 'off');
    localStorage.setItem('lo.theme', 'light');
    localStorage.setItem('lo.onboarding', JSON.stringify({ version: setup.onboardingVersion, done: true, path: 'read', at: 1 }));
    localStorage.setItem('lo.whatsNewSeen', setup.version);
    localStorage.setItem('lo.tourProgress.v1', JSON.stringify({ seen: setup.seenTours, homeVersion: setup.version }));
    sessionStorage.setItem('lo.airIntroPlayed', '1');
  } catch {}
  if (window.__loStress) return;
  try { performance.setResourceTimingBufferSize(4000); } catch {}
  const stress = (window.__loStress = {
    start: performance.now(),
    appReady: null,
    splashGone: null,
    longtasks: [],
    paints: {}
  });
  document.addEventListener('lo:app-ready', () => {
    if (stress.appReady == null) stress.appReady = Math.round(performance.now());
  }, { once: true });
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        stress.longtasks.push({ start: Math.round(entry.startTime), duration: Math.round(entry.duration) });
      }
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (stress.paints[entry.name] == null) stress.paints[entry.name] = Math.round(entry.startTime);
      }
    }).observe({ type: 'paint', buffered: true });
  } catch {}
  const splashTimer = setInterval(() => {
    if (stress.splashGone != null) { clearInterval(splashTimer); return; }
    if (!document.getElementById('lo-splash')) stress.splashGone = Math.round(performance.now());
  }, 30);
}

function summarizeLongTasks(tasks) {
  const durations = (tasks ?? []).map((t) => t.duration);
  const total = durations.reduce((a, b) => a + b, 0);
  const tbt = durations.reduce((a, b) => a + Math.max(0, b - 50), 0);
  return {
    count: durations.length,
    max: durations.length ? Math.max(...durations) : 0,
    total: Math.round(total),
    tbt: Math.round(tbt)
  };
}

function frameStats(stamps) {
  const gaps = [];
  for (let i = 1; i < stamps.length; i++) {
    const gap = stamps[i] - stamps[i - 1];
    if (gap > 0) gaps.push(gap);
  }
  if (!gaps.length) return null;
  const sorted = [...gaps].sort((a, b) => a - b);
  const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  return {
    frames: gaps.length,
    fps: +(1000 / avg).toFixed(1),
    avgMs: +avg.toFixed(2),
    p50: +pct(0.5).toFixed(2),
    p95: +pct(0.95).toFixed(2),
    max: +Math.max(...gaps).toFixed(2),
    jank: gaps.filter((gap) => gap > 33.4).length
  };
}

function round(n, digits = 2) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return +n.toFixed(digits);
}

async function metricsOf(page) {
  const { metrics } = await page.send('Performance.getMetrics');
  const out = {};
  for (const metric of metrics) if (METRIC_KEYS.includes(metric.name)) out[metric.name] = metric.value;
  return out;
}

async function forceGcHeap(page) {
  await page.js(`new Promise((resolve) => {
    if (typeof window.gc === 'function') window.gc();
    setTimeout(resolve, 80);
  })`);
  const m = await metricsOf(page);
  return { heapMB: m.JSHeapUsedSize != null ? round(m.JSHeapUsedSize / 1048576, 2) : null, nodes: m.Nodes != null ? Math.round(m.Nodes) : null };
}

function analyzeTabFrames(sample) {
  if (!sample?.frames?.length) return null;
  const frames = sample.frames.filter((f) => f.w > 0 && f.aw > 0);
  if (!frames.length) return null;
  const last = frames[frames.length - 1];
  const finalX = last.x;
  const finalY = last.y;
  const finalW = last.w;
  const finalH = last.h;
  let lastBad = -1;
  let maxLag = 0;
  let overshoot = 0;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const dx = Math.abs(f.x - finalX);
    const dy = Math.abs(f.y - finalY);
    const dw = Math.abs(f.w - finalW);
    const dh = Math.abs(f.h - finalH);
    if (dx > 0.5 || dy > 0.5 || dw > 0.5 || dh > 0.5) lastBad = i;
    maxLag = Math.max(maxLag, dx);
    if (finalX > frames[0].x + 1) overshoot = Math.max(overshoot, f.x - finalX);
    else if (finalX < frames[0].x - 1) overshoot = Math.max(overshoot, finalX - f.x);
  }
  const settleMs = lastBad < frames.length - 1 ? frames[lastBad + 1].t : null;
  return {
    settleMs,
    maxLagPx: round(maxLag, 1),
    overshootPx: round(Math.max(0, overshoot), 1),
    finalError: {
      dx: round(last.x - last.ax),
      dy: round(last.y - last.ay),
      dw: round(last.w - last.aw),
      dh: round(last.h - last.ah)
    },
    frameStats: frameStats(frames.map((f) => f.t)),
    longtasks: summarizeLongTasks(sample.longtasks)
  };
}

function analyzeNavFrames(sample) {
  if (!sample?.frames?.length) return null;
  const frames = sample.frames.filter((f) => f.h > 0 && f.ah > 0);
  if (!frames.length) return null;
  const last = frames[frames.length - 1];
  const finalY = last.y;
  const finalX = last.x;
  const finalW = last.w;
  const finalH = last.h;
  let lastBad = -1;
  let maxLag = 0;
  let overshoot = 0;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const dy = Math.abs(f.y - finalY);
    const dx = Math.abs(f.x - finalX);
    const dh = Math.abs(f.h - finalH);
    if (dy > 0.5 || dx > 0.5 || dh > 0.5 || Math.abs(f.w - finalW) > 0.5) lastBad = i;
    maxLag = Math.max(maxLag, dy);
    if (finalY > frames[0].y + 1) overshoot = Math.max(overshoot, f.y - finalY);
    else if (finalY < frames[0].y - 1) overshoot = Math.max(overshoot, finalY - f.y);
  }
  const settleMs = lastBad < frames.length - 1 ? frames[lastBad + 1].t : null;
  return {
    settleMs,
    maxLagPx: round(maxLag, 1),
    overshootPx: round(Math.max(0, overshoot), 1),
    finalError: {
      dx: round(last.x - last.ax),
      dy: round(last.y - last.ay),
      dw: round(last.w - last.aw),
      dh: round(last.h - last.ah)
    },
    frameStats: frameStats(frames.map((f) => f.t)),
    longtasks: summarizeLongTasks(sample.longtasks)
  };
}

function analyzeRouteFrames(sample) {
  if (!sample?.frames?.length) return { animated: false, frames: 0 };
  const frames = sample.frames;
  const hasStyle = (f) => Boolean((f.transform || '') || (f.opacity || '') || (f.willChange || ''));
  const firstIdx = frames.findIndex(hasStyle);
  if (firstIdx < 0) return { animated: false, frames: frames.length };
  let lastIdx = firstIdx;
  for (let i = firstIdx; i < frames.length; i++) if (hasStyle(frames[i])) lastIdx = i;
  const after = frames[lastIdx + 1];
  const active = frames.slice(firstIdx, lastIdx + 1);
  let maxTx = 0;
  let maxTy = 0;
  let minOpacity = 1;
  let maxScale = 1;
  let minScale = 1;
  let sawScale = false;
  for (const f of active) {
    const m = /translate3d\(([-\d.]+)px,\s*([-\d.]+)px/.exec(f.transform ?? '');
    if (m) {
      maxTx = Math.max(maxTx, Math.abs(Number(m[1])));
      maxTy = Math.max(maxTy, Math.abs(Number(m[2])));
    }
    if (f.opacity !== '' && f.opacity != null) minOpacity = Math.min(minOpacity, Number(f.opacity));
    const sm = /scale\(([-\d.]+)\)/.exec(f.transform ?? '');
    if (sm) {
      sawScale = true;
      maxScale = Math.max(maxScale, Number(sm[1]));
      minScale = Math.min(minScale, Number(sm[1]));
    }
  }
  const first = frames[firstIdx];
  const lastStyle = frames[lastIdx];
  return {
    animated: true,
    startDelayMs: round(first.t, 1),
    durationMs: after ? round(after.t - first.t, 1) : null,
    activeFrames: active.length,
    maxTranslateX: round(maxTx, 1),
    maxTranslateY: round(maxTy, 1),
    startOpacity: first.opacity === '' || first.opacity == null ? null : Number(first.opacity),
    minOpacity: round(minOpacity, 3),
    sawScale,
    minScale: sawScale ? round(minScale, 4) : 1,
    maxScale: sawScale ? round(maxScale, 4) : 1,
    finalInlineStyle: after ? { transform: after.transform, opacity: after.opacity, willChange: after.willChange } : { transform: lastStyle.transform, opacity: lastStyle.opacity, willChange: lastStyle.willChange },
    frameStats: frameStats(active.map((f) => f.t)),
    longtasks: summarizeLongTasks(sample.longtasks)
  };
}

async function setHashAndWait(page, hash, waitSelector, timeout = 20000) {
  await page.js(`location.hash = ${JSON.stringify(hash)}`);
  await until(() => page.js(`!!document.querySelector(${JSON.stringify(waitSelector)})`), `${hash} 视图`, timeout);
  await sleep(260);
}

async function skipOverlayIfPresent(page) {
  await page.eval(() => {
    const skip = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === '跳过');
    if (skip) { skip.click(); return true; }
    return false;
  });
  await sleep(200);
}

async function sampleTabSwitch(page, rootSelector, index, duration = 1200) {
  return page.eval((rootSelector, index, duration) => new Promise((resolve) => {
    const root = document.querySelector(rootSelector);
    if (!root) return resolve({ error: 'root-not-found' });
    const buttons = [...root.querySelectorAll('.motion-seg-btn')];
    const target = buttons[index];
    const thumb = root.querySelector('.motion-seg-thumb');
    if (!target || !thumb) return resolve({ error: 'target-not-found' });
    const t0Abs = performance.now();
    const t0 = t0Abs;
    const frames = [];
    target.click();
    const tick = () => {
      const now = performance.now();
      const tr = thumb.getBoundingClientRect();
      const ar = target.getBoundingClientRect();
      frames.push({
        t: +(now - t0).toFixed(1),
        x: +tr.x.toFixed(2), y: +tr.y.toFixed(2), w: +tr.width.toFixed(2), h: +tr.height.toFixed(2),
        ax: +ar.x.toFixed(2), ay: +ar.y.toFixed(2), aw: +ar.width.toFixed(2), ah: +ar.height.toFixed(2)
      });
      if (now - t0 < duration) requestAnimationFrame(tick);
      else resolve({
        frames,
        longtasks: window.__loStress.longtasks.filter((x) => x.start >= t0Abs)
      });
    };
    requestAnimationFrame(tick);
  }), rootSelector, index, duration);
}

async function sampleNavSwitch(page, index, duration = 1200) {
  return page.eval((rootSelector, index, duration) => new Promise((resolve) => {
    const root = document.querySelector(rootSelector);
    if (!root) return resolve({ error: 'root-not-found' });
    const items = [...root.querySelectorAll('.motion-nav-item')];
    const target = items[index];
    const indicator = root.querySelector('.motion-nav-indicator');
    if (!target || !indicator) return resolve({ error: 'target-not-found' });
    const t0Abs = performance.now();
    const t0 = t0Abs;
    const frames = [];
    target.click();
    const tick = () => {
      const now = performance.now();
      const ir = indicator.getBoundingClientRect();
      const active = root.querySelector('.motion-nav-item.is-active');
      const ar = active?.getBoundingClientRect();
      if (ar) {
        frames.push({
          t: +(now - t0).toFixed(1),
          x: +ir.x.toFixed(2), y: +ir.y.toFixed(2), w: +ir.width.toFixed(2), h: +ir.height.toFixed(2),
          ax: +ar.x.toFixed(2), ay: +ar.y.toFixed(2), aw: +ar.width.toFixed(2), ah: +ar.height.toFixed(2)
        });
      }
      if (now - t0 < duration) requestAnimationFrame(tick);
      else resolve({
        frames,
        hash: location.hash,
        longtasks: window.__loStress.longtasks.filter((x) => x.start >= t0Abs)
      });
    };
    requestAnimationFrame(tick);
  }), SELECTORS.nav, index, duration);
}

async function sampleRouteMotion(page, { targetSelector, toHash, clickSelector = '', duration = 800 }) {
  return page.eval(({ targetSelector, toHash, clickSelector, duration }) => new Promise((resolve) => {
    const t0Abs = performance.now();
    const t0 = t0Abs;
    const frames = [];
    const tick = () => {
      const now = performance.now();
      const node = document.querySelector(targetSelector);
      frames.push({
        t: +(now - t0).toFixed(1),
        transform: node?.style.transform ?? null,
        opacity: node?.style.opacity ?? null,
        willChange: node?.style.willChange ?? null,
        present: !!node
      });
      if (now - t0 < duration) requestAnimationFrame(tick);
      else resolve({
        frames,
        hash: location.hash,
        longtasks: window.__loStress.longtasks.filter((x) => x.start >= t0Abs)
      });
    };
    requestAnimationFrame(tick);
    if (clickSelector) document.querySelector(clickSelector)?.click();
    else if (location.hash !== toHash) location.hash = toHash;
  }), { targetSelector, toHash, clickSelector, duration });
}

async function waitForRest(page, rootSelector, timeout = 1600) {
  return page.eval((rootSelector, timeout) => new Promise((resolve) => {
    const root = document.querySelector(rootSelector);
    if (!root) return resolve(null);
    const isSeg = !!root.querySelector('.motion-seg-thumb');
    const thumb = root.querySelector(isSeg ? '.motion-seg-thumb' : '.motion-nav-indicator');
    const active = root.querySelector(isSeg ? '.motion-seg-btn.is-active' : '.motion-nav-item.is-active');
    if (!thumb || !active) return resolve(null);
    const t0 = performance.now();
    let lastKey = '';
    let stable = 0;
    const tick = () => {
      const tr = thumb.getBoundingClientRect();
      const key = [tr.x, tr.y, tr.width, tr.height].map((v) => v.toFixed(2)).join(',');
      if (key === lastKey) stable++;
      else { stable = 0; lastKey = key; }
      if (stable >= 3 || performance.now() - t0 > timeout) {
        resolve({ waitedMs: Math.round(performance.now() - t0), settled: stable >= 3 });
      } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), rootSelector, timeout);
}

async function measureAtRest(page, rootSelector) {
  await waitForRest(page, rootSelector);
  return page.eval((rootSelector) => {
    const root = document.querySelector(rootSelector);
    if (!root) return null;
    const thumb = root.querySelector('.motion-seg-thumb')?.getBoundingClientRect();
    const active = root.querySelector('.is-active')?.getBoundingClientRect();
    if (!thumb || !active) return null;
    const cs = getComputedStyle(root);
    return {
      root: { x: +root.getBoundingClientRect().x.toFixed(1), y: +root.getBoundingClientRect().y.toFixed(1) },
      dx: +(thumb.x - active.x).toFixed(2),
      dy: +(thumb.y - active.y).toFixed(2),
      dw: +(thumb.width - active.width).toFixed(2),
      dh: +(thumb.height - active.height).toFixed(2),
      gap: cs.gap,
      padding: cs.padding
    };
  }, rootSelector);
}

async function measureNavAtRest(page) {
  await waitForRest(page, SELECTORS.nav);
  return page.eval((rootSelector) => {
    const root = document.querySelector(rootSelector);
    if (!root) return null;
    const ind = root.querySelector('.motion-nav-indicator')?.getBoundingClientRect();
    const active = root.querySelector('.motion-nav-item.is-active')?.getBoundingClientRect();
    if (!ind || !active) return null;
    return {
      dx: +(ind.x - active.x).toFixed(2),
      dy: +(ind.y - active.y).toFixed(2),
      dw: +(ind.width - active.width).toFixed(2),
      dh: +(ind.height - active.height).toFixed(2)
    };
  }, SELECTORS.nav);
}

async function probeRouteLoad(page, hash, waitSelector, timeout = 15000) {
  return page.eval(({ hash, waitSelector, timeout }) => new Promise((resolve) => {
    const stress = window.__loStress;
    const t0 = performance.now();
    const frames = [];
    let barSeenAt = null;
    let barRect = null;
    let barAnimationName = null;
    let barGoneAt = null;
    let skeletonSeen = false;
    let contentAt = null;
    let oldViewPresentAtBar = null;
    location.hash = hash;
    const finish = () => {
      const barI = document.querySelector('.route-loading-bar i');
      const content = document.querySelector('.main-area .page, .main-area .v-page, .main-area .reading-home');
      let contentRect = null;
      if (content) {
        const r = content.getBoundingClientRect();
        const cs = getComputedStyle(content);
        contentRect = {
          left: +(r.left + parseFloat(cs.paddingLeft || '0')).toFixed(1),
          right: +(r.right - parseFloat(cs.paddingRight || '0')).toFixed(1),
          top: +r.top.toFixed(1)
        };
      }
      resolve({
        contentAt,
        totalMs: Math.round(performance.now() - t0),
        barSeenAt,
        barRect,
        barAnimationName,
        barGoneAt,
        barAnimationAfter: barI ? getComputedStyle(barI).animationName : null,
        barActiveAfter: !!document.querySelector('.route-loading-bar.is-active'),
        skeletonSeen,
        oldViewPresentAtBar,
        contentRect,
        frameStatsStamps: frames,
        longtasks: stress.longtasks.filter((x) => x.start >= t0)
      });
    };
    const tick = () => {
      const now = performance.now();
      frames.push(now - t0);
      const bar = document.querySelector('.route-loading-bar');
      const active = bar?.classList.contains('is-active');
      const content = document.querySelector(waitSelector);
      if (contentAt == null && content) contentAt = Math.round(now - t0);
      if (active && barSeenAt == null) {
        barSeenAt = Math.round(now - t0);
        const r = bar.getBoundingClientRect();
        barRect = { left: +r.left.toFixed(1), right: +r.right.toFixed(1), top: +r.top.toFixed(1), height: +r.height.toFixed(1) };
        const i = bar.querySelector('i');
        barAnimationName = i ? getComputedStyle(i).animationName : null;
        oldViewPresentAtBar = !!document.querySelector('.main-area .today-page, .main-area .reading-home, .main-area .page-head');
      }
      if (document.querySelector('[data-motion="page-loading"]')) skeletonSeen = true;
      if (barSeenAt != null && contentAt != null && barGoneAt == null && !active) barGoneAt = Math.round(now - t0);
      if (contentAt != null && (barGoneAt != null || now - t0 - contentAt > 450)) return finish();
      if (now - t0 > timeout) return finish();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), { hash, waitSelector, timeout });
}

async function runSkin({ executable, baseUrl, skin, cycles, cpuRate, seedData, version }) {
  const profile = await mkdtemp(join(tmpdir(), `lo-motion-${skin}-`));
  const errors = [];
  const browser = await launch(executable, profile, {
    headless: true,
    disableGpu: false,
    extraArgs: ['--no-proxy-server', '--js-flags=--expose-gc', '--disable-renderer-backgrounding', '--disable-background-timer-throttling']
  });
  try {
    const context = await browser.context();
    const seenTours = Object.fromEntries(TOUR_IDS.map((id) => [id, 1]));
    const setup = { origin: new URL(baseUrl).origin, atlas: skin === 'atlas', version, onboardingVersion: 3, seenTours };
    const page = await browser.page(context, { appOrigin: setup.origin }, errors);
    await page.viewport(1440, 900);
    await page.send('Performance.enable');
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: '(' + stressSetup.toString() + ')(' + JSON.stringify(setup) + ')'
    });

    // 0) 种入演示数据，让各页面有真实内容；再以全新文档冷启动。
    let seeded = false;
    if (seedData) {
      await page.navigate(baseUrl + '/#/');
      await until(() => page.js('!!window.__loStress && window.__loStress.appReady != null'), '种子页就绪', 90000);
      await skipOverlayIfPresent(page);
      seeded = await page.js(`import('/src/lib/beta-demo.ts').then((m) => m.seedBetaDemoData()).then((v) => !!v).catch((e) => 'ERROR: ' + (e?.message ?? e))`);
      if (typeof seeded === 'string') errors.push('seed ' + seeded);
      seeded = seeded === true;
      await page.navigate('about:blank');
      await until(() => page.js('location.href === "about:blank"'), '种子后清空页面');
    }
    await page.send('Network.clearBrowserCache');

    // 1) 冷启动
    await page.navigate(baseUrl + '/#/');
    await until(() => page.js('!!window.__loStress && window.__loStress.appReady != null && window.__loStress.splashGone != null'), '应用冷启动完成', 90000);
    await sleep(700);
    await skipOverlayIfPresent(page);
    const coldRaw = await page.eval(() => {
      const stress = window.__loStress;
      const nav = performance.getEntriesByType('navigation')[0];
      const resources = performance.getEntriesByType('resource');
      let transfer = 0;
      for (const entry of resources) transfer += entry.transferSize || 0;
      const animations = document.getAnimations().filter((a) => a.playState === 'running').map((a) => ({
        name: a.animationName || a.transitionProperty || 'animation',
        target: a.effect?.target?.className || a.effect?.target?.tagName || ''
      }));
      return {
        appReady: stress.appReady,
        splashGone: stress.splashGone,
        fcp: stress.paints['first-contentful-paint'] ?? null,
        nav: nav ? { dcl: Math.round(nav.domContentLoadedEventEnd), load: Math.round(nav.loadEventEnd) } : null,
        longtasks: stress.longtasks,
        resources: { count: resources.length, transferKB: Math.round(transfer / 1024) },
        dom: document.getElementsByTagName('*').length,
        appliedAtlas: document.querySelector('.app-shell')?.dataset.atlas ?? '(none)',
        runningAnimations: animations.slice(0, 12),
        runningAnimationCount: animations.length,
        loadingBarIdle: {
          animationName: getComputedStyle(document.querySelector('.route-loading-bar i')).animationName,
          playing: document.querySelector('.route-loading-bar i')?.getAnimations().length ?? 0
        }
      };
    });
    const idleFrames = await page.eval(() => new Promise((resolve) => {
      const stamps = [];
      const t0 = performance.now();
      const tick = (t) => {
        stamps.push(t);
        if (performance.now() - t0 < 500) requestAnimationFrame(tick);
        else resolve(stamps);
      };
      requestAnimationFrame(tick);
    }));
    const cold = {
      ...coldRaw,
      longtasks: summarizeLongTasks(coldRaw.longtasks),
      idleFrameStats: frameStats(idleFrames)
    };

    // 2) 慢速懒加载：网络限速后切到尚未加载的「消息提醒」，观察进度条、骨架与对齐。
    await page.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 300,
      downloadThroughput: 320 * 1024,
      uploadThroughput: 320 * 1024,
      connectionType: 'cellular3g'
    });
    await page.send('Network.setCacheDisabled', { cacheDisabled: true });
    const slowLoadRaw = await probeRouteLoad(page, ROUTES.notifications.hash, ROUTES.notifications.wait, 16000);
    // 等切页转场落稳后再量内容列，避免 transform/scale 污染对齐基准。
    await sleep(750);
    const slowContentRect = await page.eval(() => {
      const candidates = ['.main-area .page', '.main-area .v-page', '.main-area .reading-home']
        .map((sel) => document.querySelector(sel))
        .filter(Boolean);
      let best = null;
      for (const content of candidates) {
        const r = content.getBoundingClientRect();
        const cs = getComputedStyle(content);
        const rect = {
          left: +(r.left + parseFloat(cs.paddingLeft || '0')).toFixed(1),
          right: +(r.right - parseFloat(cs.paddingRight || '0')).toFixed(1),
          top: +r.top.toFixed(1)
        };
        if (!best || (r.width > 300)) best = rect;
      }
      return best;
    });
    await page.send('Network.emulateNetworkConditions', {
      offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1, connectionType: 'none'
    });
    await page.send('Network.setCacheDisabled', { cacheDisabled: false });
    const barAlign = slowLoadRaw.barRect && slowContentRect ? {
      leftDelta: round(slowLoadRaw.barRect.left - slowContentRect.left, 1),
      rightDelta: round(slowLoadRaw.barRect.right - slowContentRect.right, 1)
    } : null;
    const slowLoad = {
      contentMs: slowLoadRaw.contentAt,
      totalMs: slowLoadRaw.totalMs,
      barSeenMs: slowLoadRaw.barSeenAt,
      barGoneMs: slowLoadRaw.barGoneAt,
      barRect: slowLoadRaw.barRect,
      contentRect: slowContentRect,
      barAlign,
      barAnimationName: slowLoadRaw.barAnimationName,
      barAnimationAfter: slowLoadRaw.barAnimationAfter,
      barActiveAfter: slowLoadRaw.barActiveAfter,
      skeletonSeen: slowLoadRaw.skeletonSeen,
      oldViewKeptWhileLoading: slowLoadRaw.oldViewPresentAtBar,
      frameStats: frameStats(slowLoadRaw.frameStatsStamps),
      longtasks: summarizeLongTasks(slowLoadRaw.longtasks)
    };

    // 3) 预热所有路由，后续只测动效本身。
    for (const key of ['today', 'spaces', 'reading', 'english', 'exam', 'footprints', 'ice-appearance', 'settings', 'today']) {
      await setHashAndWait(page, ROUTES[key].hash, ROUTES[key].wait);
    }
    await sleep(400);

    // 4) 对齐与弹簧收敛：阅读页签、课程筛选页签、通知页签、侧栏导航。
    const align = { tabRests: {}, navRest: null, bottomTabs: null };
    await setHashAndWait(page, ROUTES.reading.hash, ROUTES.reading.wait);
    const readingTabRuns = [];
    const readingRestErrors = [];
    for (const index of [0, 1, 2, 1, 0]) {
      const sample = await sampleTabSwitch(page, SELECTORS.readingTabs, index, 1100);
      const analysis = analyzeTabFrames(sample);
      readingTabRuns.push({ index, ...analysis });
      if (analysis) readingRestErrors.push(Math.max(Math.abs(analysis.finalError.dx), Math.abs(analysis.finalError.dy), Math.abs(analysis.finalError.dw), Math.abs(analysis.finalError.dh)));
      await sleep(180);
    }
    align.tabRests.reading = { runs: readingTabRuns, restErrorPx: round(Math.max(0, ...readingRestErrors), 2) };

    await setHashAndWait(page, ROUTES.spaces.hash, ROUTES.spaces.wait);
    const spacesRest = await measureAtRest(page, SELECTORS.spacesTabs);
    const spacesRunSample = await sampleTabSwitch(page, SELECTORS.spacesTabs, 1, 1100);
    await sleep(180);
    const spacesRunFinal = await measureAtRest(page, SELECTORS.spacesTabs);
    const spacesRun2 = await sampleTabSwitch(page, SELECTORS.spacesTabs, 2, 1100);
    await sleep(180);
    align.tabRests.spaces = {
      initial: spacesRest,
      runs: [analyzeTabFrames(spacesRunSample), analyzeTabFrames(spacesRun2)],
      restErrorPx: spacesRunFinal ? round(Math.max(Math.abs(spacesRunFinal.dx), Math.abs(spacesRunFinal.dy), Math.abs(spacesRunFinal.dw), Math.abs(spacesRunFinal.dh)), 2) : null
    };

    await setHashAndWait(page, ROUTES.notifications.hash, ROUTES.notifications.wait);
    const notifRest = await measureAtRest(page, SELECTORS.notifSections);
    const notifRun = await sampleTabSwitch(page, SELECTORS.notifSections, 1, 1100);
    await sleep(180);
    const notifRest2 = await measureAtRest(page, SELECTORS.notifSections);
    align.tabRests.notifications = {
      initial: notifRest,
      run: analyzeTabFrames(notifRun),
      after: notifRest2,
      restErrorPx: notifRest2 ? round(Math.max(Math.abs(notifRest2.dx), Math.abs(notifRest2.dy), Math.abs(notifRest2.dw), Math.abs(notifRest2.dh)), 2) : null
    };

    // 足迹与英语页签：直接切 hash 后量静止对齐（验证 App 顶部 page-band 胶囊）。
    await setHashAndWait(page, ROUTES.footprints.hash, ROUTES.footprints.wait);
    const footprintsTab1 = await measureAtRest(page, SELECTORS.footprintsTabs);
    await setHashAndWait(page, '#/footprints?tab=notes', '[data-tour="footprints-page"]');
    const footprintsTab2 = await measureAtRest(page, SELECTORS.footprintsTabs);
    await setHashAndWait(page, ROUTES.english.hash, ROUTES.english.wait);
    const englishTabsRest = await measureAtRest(page, SELECTORS.englishTabs);
    align.tabRests.pageBand = {
      footprintsQuestions: footprintsTab1,
      footprintsNotes: footprintsTab2,
      english: englishTabsRest,
      restErrorPx: round(Math.max(
        0,
        ...[footprintsTab1, footprintsTab2, englishTabsRest].filter(Boolean).flatMap((x) => [Math.abs(x.dx), Math.abs(x.dy), Math.abs(x.dw), Math.abs(x.dh)])
      ), 2)
    };

    // 词本分区（WordSections）与课程详情四个模块页签：确认沿用同一胶囊公式后仍像素对齐。
    await setHashAndWait(page, '#/review', '.vocab');
    const vocabInitial = await measureAtRest(page, SELECTORS.vocabTabs);
    await page.eval((sel) => document.querySelectorAll(sel + ' .motion-seg-btn')[2]?.click(), SELECTORS.vocabTabs);
    await sleep(140);
    const vocabAfter = await measureAtRest(page, SELECTORS.vocabTabs);
    let detailInitial = null;
    let detailAfter = null;
    await setHashAndWait(page, ROUTES.spaces.hash, ROUTES.spaces.wait);
    const openedDetail = await page.eval(() => {
      const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('进入课程'));
      button?.click();
      return !!button;
    });
    if (openedDetail) {
      await until(() => page.js(`!!document.querySelector(${JSON.stringify(SELECTORS.detailTabs)})`), '课程详情页签', 12000);
      await sleep(220);
      detailInitial = await measureAtRest(page, SELECTORS.detailTabs);
      await page.eval((sel) => document.querySelectorAll(sel + ' .motion-seg-btn')[1]?.click(), SELECTORS.detailTabs);
      await sleep(140);
      detailAfter = await measureAtRest(page, SELECTORS.detailTabs);
    }
    const extraTabs = [vocabInitial, vocabAfter, detailInitial, detailAfter].filter(Boolean);
    align.tabRests.extra = {
      vocabInitial,
      vocabAfter,
      detailInitial,
      detailAfter,
      restErrorPx: extraTabs.length ? round(Math.max(0, ...extraTabs.flatMap((x) => [Math.abs(x.dx), Math.abs(x.dy), Math.abs(x.dw), Math.abs(x.dh)])), 2) : null
    };

    // 侧栏导航：连续切换 3 次并采样指示器。
    await setHashAndWait(page, ROUTES.today.hash, ROUTES.today.wait);
    const navRuns = [];
    for (const index of [1, 2, 0]) {
      const sample = await sampleNavSwitch(page, index, 1100);
      navRuns.push({ index, ...analyzeNavFrames(sample), hash: sample.hash });
      await sleep(220);
    }
    align.navRest = await measureNavAtRest(page);
    align.nav = {
      runs: navRuns,
      restErrorPx: align.navRest ? round(Math.max(Math.abs(align.navRest.dx), Math.abs(align.navRest.dy), Math.abs(align.navRest.dw), Math.abs(align.navRest.dh)), 2) : null
    };

    // 5) 切页转场：主页面前进 / 后退 / 同空间页签。
    await setHashAndWait(page, ROUTES.today.hash, ROUTES.today.wait);
    const forwardRaw = await sampleRouteMotion(page, { targetSelector: '.route-pane', toHash: ROUTES.spaces.hash, duration: 900 });
    await until(() => page.js('!!document.querySelector(\'[data-tour="spaces-head"]\')'), '前进到课程');
    await sleep(300);
    const backwardRaw = await sampleRouteMotion(page, { targetSelector: '.route-pane', toHash: ROUTES.today.hash, duration: 900 });
    await until(() => page.js('!!document.querySelector(".today-page")'), '后退到今天');
    await sleep(300);
    await setHashAndWait(page, ROUTES.footprints.hash, ROUTES.footprints.wait);
    const secondaryRaw = await sampleRouteMotion(page, {
      targetSelector: '.footprints > :not(.footprints-head)',
      clickSelector: `${SELECTORS.footprintsTabs} .motion-seg-btn:nth-of-type(2)`,
      toHash: '#/footprints?tab=notes',
      duration: 900
    });
    await sleep(300);
    const routeMotion = {
      forward: analyzeRouteFrames(forwardRaw),
      backward: analyzeRouteFrames(backwardRaw),
      secondary: analyzeRouteFrames(secondaryRaw)
    };

    // 6) prefers-reduced-motion
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await setHashAndWait(page, ROUTES.reading.hash, ROUTES.reading.wait);
    const reducedTabSample = await sampleTabSwitch(page, SELECTORS.readingTabs, 2, 420);
    const reducedTab = analyzeTabFrames(reducedTabSample);
    const reducedRouteRaw = await sampleRouteMotion(page, { targetSelector: '.route-pane', toHash: ROUTES.today.hash, duration: 500 });
    const reducedRoute = analyzeRouteFrames(reducedRouteRaw);
    await setHashAndWait(page, ROUTES.today.hash, ROUTES.today.wait);
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    const reducedMotion = { tab: reducedTab, route: reducedRoute };

    // 7) 窄窗（<900px）底部导航指示器对齐与收敛。
    await page.viewport(860, 820);
    await setHashAndWait(page, ROUTES.today.hash, ROUTES.today.wait);
    const bottomTabs = await page.eval(() => new Promise((resolve) => {
      const nav = document.querySelector('.bottom-tabs');
      const items = [...nav.querySelectorAll('.tab-item')];
      const indicator = nav.querySelector('.tab-indicator');
      if (!items[1] || !indicator) return resolve(null);
      const t0Abs = performance.now();
      const t0 = t0Abs;
      const frames = [];
      items[1].click();
      const tick = () => {
        const now = performance.now();
        const ir = indicator.getBoundingClientRect();
        const active = nav.querySelector('.tab-item.is-active')?.getBoundingClientRect();
        if (active) {
          frames.push({
            t: +(now - t0).toFixed(1),
            x: +(ir.x - active.x).toFixed(2),
            dx: +((ir.x + ir.width / 2) - (active.x + active.width / 2)).toFixed(2),
            w: +(ir.width - active.width).toFixed(2)
          });
        }
        if (now - t0 < 900) requestAnimationFrame(tick);
        else {
          const last = frames[frames.length - 1];
          let lastBad = -1;
          let maxLag = 0;
          for (let i = 0; i < frames.length; i++) {
            if (Math.abs(frames[i].dx - last.dx) > 0.5) lastBad = i;
            maxLag = Math.max(maxLag, Math.abs(frames[i].dx - last.dx));
          }
          resolve({
            settleMs: lastBad < frames.length - 1 ? frames[lastBad + 1].t : null,
            finalCenterDelta: last.dx,
            finalCellDelta: last.x,
            maxLagPx: +maxLag.toFixed(1),
            frameStats: null,
            samples: frames.filter((_, i) => i % 6 === 0 || i === frames.length - 1),
            longtasks: window.__loStress.longtasks.filter((x) => x.start >= t0Abs)
          });
        }
      };
      requestAnimationFrame(tick);
    }));
    align.bottomTabs = bottomTabs;
    await page.viewport(1440, 900);
    await setHashAndWait(page, ROUTES.today.hash, ROUTES.today.wait);
    await sleep(300);

    // 8) 内存基线（所有视图已加载）后做高频压力测试。
    const heapBefore = await forceGcHeap(page);

    await setHashAndWait(page, ROUTES.reading.hash, ROUTES.reading.wait);
    const rapidTabs = await page.eval(({ rootSelector, cycles }) => (async () => {
      const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
      const root = document.querySelector(rootSelector);
      const buttons = [...root.querySelectorAll('.motion-seg-btn')];
      const thumb = root.querySelector('.motion-seg-thumb');
      const seq = [];
      for (let i = 0; i < cycles; i++) seq.push(1, 2, 0, 2, 1, 0);
      const stamps = [];
      let running = true;
      const tick = (t) => { stamps.push(t); if (running) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      const t0 = performance.now();
      let clicks = 0;
      for (const index of seq) {
        buttons[index]?.click();
        clicks++;
        await sleepMs(55);
      }
      await sleepMs(700);
      running = false;
      const tr = thumb.getBoundingClientRect();
      const ar = root.querySelector('.is-active')?.getBoundingClientRect();
      return {
        clicks,
        t0,
        frameStamps: stamps,
        finalError: ar ? { dx: +(tr.x - ar.x).toFixed(2), dw: +(tr.width - ar.width).toFixed(2) } : null,
        activeIndex: buttons.findIndex((b) => b.classList.contains('is-active')),
        longtasks: window.__loStress.longtasks.filter((x) => x.start >= t0)
      };
    })(), { rootSelector: SELECTORS.readingTabs, cycles });

    await setHashAndWait(page, ROUTES.today.hash, ROUTES.today.wait);
    const rapidNav = await page.eval(({ rootSelector, cycles }) => (async () => {
      const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
      const root = document.querySelector(rootSelector);
      const items = [...root.querySelectorAll('.motion-nav-item')];
      const stamps = [];
      let running = true;
      const tick = (t) => { stamps.push(t); if (running) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      const t0 = performance.now();
      let clicks = 0;
      for (let round = 0; round < cycles; round++) {
        for (const item of items) {
          item.click();
          clicks++;
          await sleepMs(120);
        }
      }
      await sleepMs(700);
      running = false;
      const ind = root.querySelector('.motion-nav-indicator')?.getBoundingClientRect();
      const active = root.querySelector('.motion-nav-item.is-active')?.getBoundingClientRect();
      return {
        clicks,
        t0,
        frameStamps: stamps,
        hash: location.hash,
        finalError: ind && active ? { dx: +(ind.x - active.x).toFixed(2), dy: +(ind.y - active.y).toFixed(2), dh: +(ind.height - active.height).toFixed(2) } : null,
        longtasks: window.__loStress.longtasks.filter((x) => x.start >= t0)
      };
    })(), { rootSelector: SELECTORS.nav, cycles });

    const heapAfter = await forceGcHeap(page);
    const stress = {
      rapidTabs: {
        clicks: rapidTabs.clicks,
        durationMs: Math.round(rapidTabs.frameStamps.length ? rapidTabs.frameStamps[rapidTabs.frameStamps.length - 1] - rapidTabs.frameStamps[0] : 0),
        frameStats: frameStats(rapidTabs.frameStamps),
        finalError: rapidTabs.finalError,
        activeIndex: rapidTabs.activeIndex,
        longtasks: summarizeLongTasks(rapidTabs.longtasks)
      },
      rapidNav: {
        clicks: rapidNav.clicks,
        hash: rapidNav.hash,
        frameStats: frameStats(rapidNav.frameStamps),
        finalError: rapidNav.finalError,
        longtasks: summarizeLongTasks(rapidNav.longtasks)
      },
      memory: {
        baseHeapMB: heapBefore.heapMB,
        endHeapMB: heapAfter.heapMB,
        deltaHeapMB: heapBefore.heapMB != null && heapAfter.heapMB != null ? round(heapAfter.heapMB - heapBefore.heapMB, 2) : null,
        baseNodes: heapBefore.nodes,
        endNodes: heapAfter.nodes,
        deltaNodes: heapBefore.nodes != null && heapAfter.nodes != null ? heapAfter.nodes - heapBefore.nodes : null
      }
    };

    // 9) 4x CPU 降速下的动效收敛。
    await page.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
    await setHashAndWait(page, ROUTES.reading.hash, ROUTES.reading.wait);
    const cpuTabSample = await sampleTabSwitch(page, SELECTORS.readingTabs, 2, 1300);
    const cpuTab = analyzeTabFrames(cpuTabSample);
    await setHashAndWait(page, ROUTES.today.hash, ROUTES.today.wait);
    const cpuNavSample = await sampleNavSwitch(page, 1, 1300);
    const cpuNav = analyzeNavFrames(cpuNavSample);
    await sleep(350);
    const cpuRouteRaw = await sampleRouteMotion(page, { targetSelector: '.route-pane', toHash: ROUTES.reading.hash, duration: 1000 });
    const cpuRoute = analyzeRouteFrames(cpuRouteRaw);
    await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const cpuThrottled = { cpuRate, tab: cpuTab, nav: cpuNav, route: cpuRoute };

    // 10) 结束后的空闲动画检查（确认加载条不会在隐藏时持续跑动画）。
    await setHashAndWait(page, ROUTES.today.hash, ROUTES.today.wait);
    const idleLoading = await page.eval(() => {
      const barI = document.querySelector('.route-loading-bar i');
      return {
        barAnimationName: barI ? getComputedStyle(barI).animationName : null,
        barPlaying: barI?.getAnimations().length ?? 0,
        skeletonMounted: !!document.querySelector('[data-motion="page-loading"]'),
        runningAnimations: document.getAnimations().filter((a) => a.playState === 'running').length
      };
    });

    return {
      skin,
      seeded,
      cold,
      slowLoad,
      align,
      routeMotion,
      reducedMotion,
      stress,
      cpuThrottled,
      idleLoading,
      errors
    };
  } finally {
    await browser.shutdown().catch(() => {});
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

function evaluateCriteria(report) {
  const failures = [];
  const maxTab = Math.max(
    0,
    ...Object.values(report.skins).flatMap((s) => [
      s.align.tabRests.reading?.restErrorPx ?? 0,
      s.align.tabRests.spaces?.restErrorPx ?? 0,
      s.align.tabRests.notifications?.restErrorPx ?? 0,
      s.align.tabRests.pageBand?.restErrorPx ?? 0,
      s.align.tabRests.extra?.restErrorPx ?? 0
    ])
  );
  const maxNav = Math.max(0, ...Object.values(report.skins).map((s) => s.align.nav?.restErrorPx ?? 0));
  if (maxTab > 0.6) failures.push(`页签滑块对齐误差 ${maxTab}px > 0.6px`);
  if (maxNav > 0.6) failures.push(`侧栏指示器对齐误差 ${maxNav}px > 0.6px`);
  for (const [skin, s] of Object.entries(report.skins)) {
    for (const [key, list] of Object.entries({
      reading: s.align.tabRests.reading?.runs ?? [],
      spaces: s.align.tabRests.spaces?.runs ?? []
    })) {
      for (const run of list) {
        if (run?.settleMs == null || run.settleMs > 340) failures.push(`${skin} ${key} 页签弹簧收敛 ${run?.settleMs ?? '>1100'}ms > 340ms`);
      }
    }
    for (const run of s.align.nav?.runs ?? []) {
      if (run?.settleMs == null || run.settleMs > 340) failures.push(`${skin} 侧栏指示器收敛 ${run?.settleMs ?? '>1100'}ms > 340ms`);
    }
    const forward = s.routeMotion.forward;
    if (!forward.animated) failures.push(`${skin} 切页转场未触发`);
    else {
      if (forward.durationMs == null || forward.durationMs > 340) failures.push(`${skin} 切页转场 ${forward.durationMs ?? '>900'}ms > 340ms`);
      if (forward.maxTranslateX > 20) failures.push(`${skin} 切页位移 ${forward.maxTranslateX}px > 20px`);
      if (forward.sawScale) failures.push(`${skin} 切页仍带 scale 缩放`);
    }
    if (s.slowLoad.barAlign && (Math.abs(s.slowLoad.barAlign.leftDelta) > 1.5 || Math.abs(s.slowLoad.barAlign.rightDelta) > 1.5)) {
      failures.push(`${skin} 加载进度条与内容列左右偏差 ${s.slowLoad.barAlign.leftDelta}/${s.slowLoad.barAlign.rightDelta}px > 1.5px`);
    }
    if (s.idleLoading.barPlaying > 0 || s.idleLoading.barAnimationName !== 'none') failures.push(`${skin} 隐藏态加载条仍在运行动画`);
    if (s.reducedMotion.route.animated) failures.push(`${skin} reduced-motion 下切页仍位移`);
    if (s.reducedMotion.tab?.settleMs != null && s.reducedMotion.tab.settleMs > 50) failures.push(`${skin} reduced-motion 下页签未瞬时到位`);
    if (s.cpuThrottled.tab?.settleMs == null) failures.push(`${skin} 4x CPU 下页签未收敛`);
  }
  return { maxTabAlignErrorPx: round(maxTab, 2), maxNavAlignErrorPx: round(maxNav, 2), failures };
}

function buildMarkdown(report) {
  const lines = [];
  const criteria = report.criteria;
  lines.push('# Learning OS 桌面端动效 / 加载压力测试报告');
  lines.push('');
  lines.push(`- 时间：${report.meta.at}`);
  lines.push(`- 地址：${report.meta.url}（Dev 未压缩模块；绝对加载耗时只作同环境前后对比）`);
  lines.push(`- 视口：1440×900（另测 860×820 窄窗底部导航），prefers-reduced-motion: no-preference`);
  lines.push(`- 高频压力：页签连点 ${report.meta.cycles} 轮、侧栏连续切页 ${report.meta.cycles} 轮、CPU 降速 ${report.meta.cpuRate}x`);
  lines.push(`- 判定：${criteria.failures.length === 0 ? '全部通过 ✅' : `未通过 ${criteria.failures.length} 项 ❌`}`);
  lines.push('');
  lines.push('## 1. 总览');
  lines.push('');
  lines.push('| 皮肤 | 冷启动 app-ready | 首屏长任务 | 页签最大对齐误差 | 侧栏对齐误差 | 页签收敛 | 侧栏收敛 | 切页时长 / 位移 | 慢加载条偏差 L/R | 隐藏态加载条动画 | 连点后对齐误差 |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const [skin, s] of Object.entries(report.skins)) {
    const tabSettles = [
      ...(s.align.tabRests.reading?.runs ?? []),
      ...(s.align.tabRests.spaces?.runs ?? []),
      s.align.tabRests.notifications?.run
    ].map((r) => r?.settleMs).filter((v) => typeof v === 'number');
    const navSettles = (s.align.nav?.runs ?? []).map((r) => r?.settleMs).filter((v) => typeof v === 'number');
    const maxTabSkin = Math.max(
      s.align.tabRests.reading?.restErrorPx ?? 0,
      s.align.tabRests.spaces?.restErrorPx ?? 0,
      s.align.tabRests.notifications?.restErrorPx ?? 0,
      s.align.tabRests.pageBand?.restErrorPx ?? 0,
      s.align.tabRests.extra?.restErrorPx ?? 0
    );
    const f = s.routeMotion.forward;
    lines.push([
      skin,
      `${s.cold.appReady ?? '-'}ms`,
      `${s.cold.longtasks.count} 次 / 最大 ${s.cold.longtasks.max}ms`,
      `${round(maxTabSkin, 2)}px`,
      `${s.align.nav?.restErrorPx ?? '-'}px`,
      tabSettles.length ? `${Math.min(...tabSettles)}–${Math.max(...tabSettles)}ms` : '-',
      navSettles.length ? `${Math.min(...navSettles)}–${Math.max(...navSettles)}ms` : '-',
      f.animated ? `${f.durationMs ?? '-'}ms / ${f.maxTranslateX}px${f.sawScale ? ' / scale' : ''}` : '未触发',
      s.slowLoad.barAlign ? `${s.slowLoad.barAlign.leftDelta} / ${s.slowLoad.barAlign.rightDelta}px` : '-',
      `${s.idleLoading.barAnimationName} / ${s.idleLoading.barPlaying} 个运行中`,
      s.stress.rapidTabs.finalError ? `${s.stress.rapidTabs.finalError.dx}px / 宽 ${s.stress.rapidTabs.finalError.dw}px` : '-'
    ].join(' | ').replace(/^/, '| ').replace(/$/, ' |'));
  }
  lines.push('');
  if (criteria.failures.length) {
    lines.push('### 判定未通过项');
    lines.push('');
    for (const item of criteria.failures) lines.push(`- ${item}`);
    lines.push('');
  }
  for (const [skin, s] of Object.entries(report.skins)) {
    lines.push(`## 2. 皮肤 ${skin} 明细`);
    lines.push('');
    lines.push('### 2.1 冷启动与空闲');
    lines.push('');
    lines.push(`- app-ready ${s.cold.appReady ?? '-'}ms，启动图移除 ${s.cold.splashGone ?? '-'}ms，FCP ${s.cold.fcp ?? '-'}ms，DCL ${s.cold.nav?.dcl ?? '-'}ms，Load ${s.cold.nav?.load ?? '-'}ms`);
    lines.push(`- 首屏长任务 ${s.cold.longtasks.count} 次（最大 ${s.cold.longtasks.max}ms，TBT ${s.cold.longtasks.tbt}ms），DOM ${s.cold.dom} 节点，资源 ${s.cold.resources.count} 项 / ${s.cold.resources.transferKB}KB`);
    lines.push(`- 空闲帧率 ${s.cold.idleFrameStats?.fps ?? '-'}fps，P95 ${s.cold.idleFrameStats?.p95 ?? '-'}ms，最大 ${s.cold.idleFrameStats?.max ?? '-'}ms；运行中动画 ${s.cold.runningAnimationCount} 个；隐藏加载条动画 ${s.cold.loadingBarIdle.animationName}（${s.cold.loadingBarIdle.playing} 个）`);
    lines.push('');
    lines.push('### 2.2 慢速懒加载（320KB/s + 300ms 延迟 → 消息提醒）');
    lines.push('');
    lines.push(`- 进度条出现 ${s.slowLoad.barSeenMs ?? '-'}ms，内容挂载 ${s.slowLoad.contentMs ?? '-'}ms，进度条隐藏 ${s.slowLoad.barGoneMs ?? '-'}ms，总耗时 ${s.slowLoad.totalMs}ms`);
    lines.push(`- 进度条矩形 ${s.slowLoad.barRect ? `x ${s.slowLoad.barRect.left}–${s.slowLoad.barRect.right}, y ${s.slowLoad.barRect.top}, h ${s.slowLoad.barRect.height}` : '-'}；内容列 ${s.slowLoad.contentRect ? `x ${s.slowLoad.contentRect.left}–${s.slowLoad.contentRect.right}` : '-'}；偏差 ${s.slowLoad.barAlign ? `L ${s.slowLoad.barAlign.leftDelta}px / R ${s.slowLoad.barAlign.rightDelta}px` : '-'}`);
    lines.push(`- 加载中动画：激活态 ${s.slowLoad.barAnimationName ?? '-'}，结束后 ${s.slowLoad.barAnimationAfter ?? '-'}（active=${s.slowLoad.barActiveAfter}）；骨架 ${s.slowLoad.skeletonSeen ? '出现' : '未出现'}；加载时保留旧页 ${s.slowLoad.oldViewKeptWhileLoading ? '是' : '否'}；帧 ${s.slowLoad.frameStats ? `${s.slowLoad.frameStats.fps}fps / P95 ${s.slowLoad.frameStats.p95}ms` : '-'}；长任务 ${s.slowLoad.longtasks.count} 次`);
    lines.push('');
    lines.push('### 2.3 页签 / 侧栏对齐与收敛');
    lines.push('');
    lines.push('| 对象 | 最终 dx / dy / dw / dh (px) | 收敛 ms | 最大滞后 px | 过冲 px | 帧 P95 ms | 长任务 |');
    lines.push('|---|---|---|---|---|---|---|');
    const addRuns = (name, runs) => {
      for (const r of runs ?? []) {
        if (!r) continue;
        lines.push(`| ${name} #${r.index} | ${r.finalError.dx} / ${r.finalError.dy} / ${r.finalError.dw} / ${r.finalError.dh} | ${r.settleMs ?? '>采样'} | ${r.maxLagPx} | ${r.overshootPx} | ${r.frameStats?.p95 ?? '-'} | ${r.longtasks.count} 次 / 最大 ${r.longtasks.max}ms |`);
      }
    };
    addRuns('阅读页签', s.align.tabRests.reading?.runs);
    addRuns('课程筛选页签', s.align.tabRests.spaces?.runs);
    if (s.align.tabRests.notifications?.run) addRuns('通知分区页签', [{ index: 1, ...s.align.tabRests.notifications.run }]);
    addRuns('侧栏导航', s.align.nav?.runs);
    if (s.align.tabRests.pageBand) lines.push(`| App 顶部页签（静止） | footprints ${s.align.tabRests.pageBand.footprintsQuestions?.dx ?? '-'}/${s.align.tabRests.pageBand.footprintsQuestions?.dw ?? '-'}，notes ${s.align.tabRests.pageBand.footprintsNotes?.dx ?? '-'}/${s.align.tabRests.pageBand.footprintsNotes?.dw ?? '-'}，english ${s.align.tabRests.pageBand.english?.dx ?? '-'}/${s.align.tabRests.pageBand.english?.dw ?? '-'} | - | - | - | - | - |`);
    if (s.align.tabRests.extra) {
      const e = s.align.tabRests.extra;
      const fmt = (x) => x ? `${x.dx}/${x.dw}` : '未测到';
      lines.push(`| 词本 / 课程详情页签（静止） | 词本初态 ${fmt(e.vocabInitial)}，切后 ${fmt(e.vocabAfter)}；课程详情 ${fmt(e.detailInitial)} → ${fmt(e.detailAfter)} | - | - | - | - | - |`);
    }
    if (s.align.bottomTabs) lines.push(`| 窄窗底部导航 | 中心偏差 ${s.align.bottomTabs.finalCenterDelta} / 格差 ${s.align.bottomTabs.finalCellDelta} | ${s.align.bottomTabs.settleMs ?? '>采样'} | ${s.align.bottomTabs.maxLagPx} | - | - | ${summarizeLongTasks(s.align.bottomTabs.longtasks).count} 次 |`);
    lines.push('');
    lines.push('### 2.4 切页转场与 reduced-motion');
    lines.push('');
    for (const [key, name] of [['forward', '主页面前进'], ['backward', '主页面后退'], ['secondary', '同空间页签']]) {
      const r = s.routeMotion[key];
      lines.push(`- ${name}：${r.animated ? `延迟 ${r.startDelayMs}ms，持续 ${r.durationMs ?? '>采样'}ms，位移 X ${r.maxTranslateX}px / Y ${r.maxTranslateY}px，起始不透明度 ${r.startOpacity}，最小不透明度 ${r.minOpacity}，scale ${r.sawScale ? `${r.minScale}–${r.maxScale}` : '无'}` : '未触发动画'}${r.frameStats ? `；P95 ${r.frameStats.p95}ms，卡顿帧 ${r.frameStats.jank}` : ''}`);
    }
    lines.push(`- reduced-motion：页签收敛 ${s.reducedMotion.tab?.settleMs ?? '>采样'}ms，最终误差 ${s.reducedMotion.tab ? `${s.reducedMotion.tab.finalError.dx}/${s.reducedMotion.tab.finalError.dw}px` : '-'}；切页 ${s.reducedMotion.route.animated ? '仍有位移动画' : '无位移动画'}`);
    lines.push('');
    lines.push('### 2.5 高频压力与 4× CPU 降速');
    lines.push('');
    lines.push(`- 阅读页签连点：${s.stress.rapidTabs.clicks} 次 / ${s.stress.rapidTabs.durationMs}ms；${s.stress.rapidTabs.frameStats ? `${s.stress.rapidTabs.frameStats.fps}fps，P95 ${s.stress.rapidTabs.frameStats.p95}ms，最大 ${s.stress.rapidTabs.frameStats.max}ms，>33ms 卡顿 ${s.stress.rapidTabs.frameStats.jank} 帧` : '-'}；长任务 ${s.stress.rapidTabs.longtasks.count} 次 / 最大 ${s.stress.rapidTabs.longtasks.max}ms；末态对齐误差 ${s.stress.rapidTabs.finalError?.dx ?? '-'}/${s.stress.rapidTabs.finalError?.dw ?? '-'}px`);
    lines.push(`- 侧栏连续切页：${s.stress.rapidNav.clicks} 次，末态 ${s.stress.rapidNav.hash}；${s.stress.rapidNav.frameStats ? `${s.stress.rapidNav.frameStats.fps}fps，P95 ${s.stress.rapidNav.frameStats.p95}ms，最大 ${s.stress.rapidNav.frameStats.max}ms，卡顿 ${s.stress.rapidNav.frameStats.jank} 帧` : '-'}；长任务 ${s.stress.rapidNav.longtasks.count} 次 / 最大 ${s.stress.rapidNav.longtasks.max}ms；末态对齐误差 dy ${s.stress.rapidNav.finalError?.dy ?? '-'}px`);
    lines.push(`- 4× CPU 降速：页签收敛 ${s.cpuThrottled.tab?.settleMs ?? '-'}ms（P95 ${s.cpuThrottled.tab?.frameStats?.p95 ?? '-'}ms，长任务 ${s.cpuThrottled.tab?.longtasks.count ?? '-'} 次）；侧栏收敛 ${s.cpuThrottled.nav?.settleMs ?? '-'}ms（长任务 ${s.cpuThrottled.nav?.longtasks.count ?? '-'} 次）；切页 ${s.cpuThrottled.route.animated ? `${s.cpuThrottled.route.durationMs ?? '-'}ms / ${s.cpuThrottled.route.maxTranslateX}px` : '未触发'}`);
    lines.push(`- 内存 / DOM（GC 后）：堆 ${s.stress.memory.baseHeapMB} → ${s.stress.memory.endHeapMB}MB（净增 ${s.stress.memory.deltaHeapMB}MB）；节点 ${s.stress.memory.baseNodes} → ${s.stress.memory.endNodes}（净增 ${s.stress.memory.deltaNodes}）`);
    lines.push(`- 结束时隐藏加载条：${s.idleLoading.barAnimationName} / ${s.idleLoading.barPlaying} 个动画；骨架残留 ${s.idleLoading.skeletonMounted ? '是' : '否'}；常驻运行中动画 ${s.idleLoading.runningAnimations} 个`);
    lines.push(`- 运行时错误：${s.errors.length ? s.errors.join('；') : '无'}`);
    lines.push('');
  }
  return lines.join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const baseUrl = args.url.replace(/\/+$/, '');
  const executable = process.env.LO_CHROME || process.env.VERIFY_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const skins = args.skins.split(',').map((s) => s.trim()).filter(Boolean);
  const cycles = Math.max(1, Number(args.cycles) || 3);
  const cpuRate = Math.max(1, Number(args.cpu) || 4);
  const seedData = args.seed !== '0';
  const version = JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version ?? '0.0.0';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outBase = args.out ? resolve(args.out) : resolve('scripts/.cache/motion/' + stamp);
  const outJson = outBase.endsWith('.json') ? outBase : outBase + '.json';
  const outMd = outJson.replace(/\.json$/, '.md');

  console.log(`[motion-stress] 目标 ${baseUrl} · 皮肤 ${skins.join('/')} · 连点 ${cycles} 轮 · CPU ${cpuRate}x`);
  const skinData = {};
  for (const skin of skins) {
    console.log(`[motion-stress] 开始采集 ${skin} …`);
    const started = Date.now();
    skinData[skin] = await runSkin({ executable, baseUrl, skin, cycles, cpuRate, seedData, version });
    console.log(`[motion-stress] ${skin} 完成，用时 ${((Date.now() - started) / 1000).toFixed(1)}s`);
  }
  const report = {
    meta: { at: new Date().toISOString(), url: baseUrl, chrome: executable, cycles, cpuRate, appVersion: version },
    skins: skinData
  };
  report.criteria = evaluateCriteria(report);
  await mkdir(dirname(outJson), { recursive: true });
  await writeFile(outJson, JSON.stringify(report, null, 2));
  const markdown = buildMarkdown(report);
  await writeFile(outMd, markdown + '\n');
  console.log(markdown);
  console.log(`\n[motion-stress] JSON: ${outJson}\n[motion-stress] Markdown: ${outMd}`);
}

main().catch((error) => {
  console.error('[motion-stress] 失败：', error);
  process.exitCode = 1;
});
