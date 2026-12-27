// 全链路前端性能基线：冷启动 / 路由切换 / 滚动帧率 / 内存与 DOM 增长。
// 只用本机无头 Chrome + CDP（复用 full-browser.mjs），不引入任何依赖，也不向外部上报数据。
//
// 用法（先确保 Dev 或预览服务已启动）：
//   node scripts/e2e/perf-benchmark.mjs --url http://127.0.0.1:5373
//   node scripts/e2e/perf-benchmark.mjs --skins atlas,classic --rounds 3 --leak 10
//   node scripts/e2e/perf-benchmark.mjs --url http://127.0.0.1:5373 --gpu 0   # 关 GPU（软件合成）
// 输出：终端摘要 + scripts/.cache/perf/<时间戳>.json / .md（--out 可指定路径）
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { launch, until } from './full-browser.mjs';

const DEFAULTS = {
  url: 'http://127.0.0.1:5373',
  skins: 'atlas,classic',
  rounds: '3',
  leak: '8',
  scroll: '1',
  gpu: '1',
  seed: '1',
  out: ''
};

const METRIC_KEYS = [
  'LayoutCount', 'RecalcStyleCount', 'LayoutDuration', 'RecalcStyleDuration',
  'ScriptDuration', 'TaskDuration', 'JSHeapUsedSize', 'JSHeapTotalSize', 'Nodes', 'Documents', 'Frames'
];
const DURATION_KEYS = new Set(['LayoutDuration', 'RecalcStyleDuration', 'ScriptDuration', 'TaskDuration']);

// 主路由：选择器只用于判断目标视图已经挂载。
const ROUTES = [
  { key: 'today', name: '今天', hash: '#/', wait: '.today-page' },
  { key: 'spaces', name: '课程', hash: '#/spaces', wait: '[data-tour="spaces-head"]' },
  { key: 'reading', name: '阅读', hash: '#/reading', wait: '.reading-home' },
  { key: 'english', name: '英语', hash: '#/english', wait: '.english-coach-page' },
  { key: 'exam', name: '备考', hash: '#/exam', wait: '.exam-main, .exam-home' },
  { key: 'footprints', name: '足迹', hash: '#/footprints', wait: '[data-tour="footprints-page"]' },
  { key: 'ice-appearance', name: 'Ice 形象', hash: '#/ice-appearance', wait: '.ice-appearance-page' },
  { key: 'settings', name: '设置', hash: '#/settings', wait: '[data-tour="settings-head"]' }
];
const SCROLL_ROUTES = ['today', 'spaces', 'reading', 'english', 'footprints'];

const TOUR_IDS = [
  'home', 'reading', 'reader', 'spaces', 'spaceDetail', 'lesson', 'english', 'vocab',
  'words', 'exam', 'footprints', 'search', 'settings', 'notifications', 'convert', 'import', 'flashcards'
];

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

// 每个新文档先跑：写入跳过引导/更新说明/功能导览的 localStorage，并挂上性能采集器。
function perfSetup(setup) {
  if (location.origin !== setup.origin) return;
  try {
    localStorage.setItem('learningos.dev.atlas', setup.atlas ? 'on' : 'off');
    localStorage.setItem('lo.theme', 'light');
    localStorage.setItem('lo.onboarding', JSON.stringify({ version: setup.onboardingVersion, done: true, path: 'read', at: 1 }));
    localStorage.setItem('lo.whatsNewSeen', setup.version);
    localStorage.setItem('lo.tourProgress.v1', JSON.stringify({ seen: setup.seenTours, homeVersion: setup.version }));
    sessionStorage.setItem('lo.airIntroPlayed', '1');
  } catch {}
  if (window.__loPerf) return;
  // Dev serves hundreds of unbundled modules; raise the resource timing buffer so totals stay accurate.
  try { performance.setResourceTimingBufferSize(4000); } catch {}
  const perf = (window.__loPerf = {
    start: performance.now(),
    appReady: null,
    splashGone: null,
    longtasks: [],
    paints: {}
  });
  document.addEventListener('lo:app-ready', () => {
    if (perf.appReady == null) perf.appReady = Math.round(performance.now());
  }, { once: true });
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        perf.longtasks.push({ start: Math.round(entry.startTime), duration: Math.round(entry.duration) });
      }
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (perf.paints[entry.name] == null) perf.paints[entry.name] = Math.round(entry.startTime);
      }
    }).observe({ type: 'paint', buffered: true });
  } catch {}
  const splashTimer = setInterval(() => {
    if (perf.splashGone != null) { clearInterval(splashTimer); return; }
    if (!document.getElementById('lo-splash')) perf.splashGone = Math.round(performance.now());
  }, 30);
  perf.sampleFrames = (duration) => new Promise((resolveFrames) => {
    const stamps = [];
    const t0 = performance.now();
    const step = (t) => {
      stamps.push(t);
      if (performance.now() - t0 < duration) requestAnimationFrame(step);
      else resolveFrames(stamps);
    };
    requestAnimationFrame(step);
  });
}

async function metricsOf(page) {
  const { metrics } = await page.send('Performance.getMetrics');
  const out = {};
  for (const metric of metrics) if (METRIC_KEYS.includes(metric.name)) out[metric.name] = metric.value;
  return out;
}

function metricDelta(before, after) {
  const delta = {};
  for (const key of METRIC_KEYS) {
    if (before[key] == null || after[key] == null) continue;
    const value = after[key] - before[key];
    delta[key] = DURATION_KEYS.has(key) ? +(value * 1000).toFixed(1) : Math.round(value);
  }
  return delta;
}

function summarizeLongTasks(tasks) {
  const durations = tasks.map((t) => t.duration);
  const total = durations.reduce((a, b) => a + b, 0);
  const tbt = durations.reduce((a, b) => a + Math.max(0, b - 50), 0);
  return {
    count: durations.length,
    max: durations.length ? Math.max(...durations) : 0,
    total,
    tbt
  };
}

function frameStats(stamps) {
  const gaps = [];
  for (let i = 1; i < stamps.length; i++) gaps.push(stamps[i] - stamps[i - 1]);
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

async function collectLoad(page) {
  return page.js(`(() => {
    const perf = window.__loPerf;
    const nav = performance.getEntriesByType('navigation')[0];
    const resources = performance.getEntriesByType('resource');
    const byType = { js: 0, css: 0, img: 0, font: 0, other: 0, count: resources.length, transfer: 0, decoded: 0 };
    const slow = [];
    const api = [];
    for (const entry of resources) {
      const name = entry.name.split('?')[0];
      const ext = (name.match(/\\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
      const size = entry.transferSize || 0;
      byType.transfer += size;
      byType.decoded += entry.decodedBodySize || 0;
      if (/^(js|mjs|cjs|ts|tsx|jsx|svelte)$/.test(ext)) byType.js += size;
      else if (ext === 'css') byType.css += size;
      else if (/^(webp|png|jpe?g|gif|avif|svg|ico)$/.test(ext)) byType.img += size;
      else if (/^(woff2?|ttf|otf)/.test(ext)) byType.font += size;
      else byType.other += size;
      const path = new URL(entry.name).pathname;
      if (/^\\/(api|gw)\\//.test(path)) api.push({ path, ms: Math.round(entry.duration), status: entry.responseStatus || 0 });
      if (entry.duration > 400) slow.push({ path, ms: Math.round(entry.duration), type: entry.initiatorType });
    }
    slow.sort((a, b) => b.ms - a.ms);
    const memory = performance.memory;
    let glRenderer = '';
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      glRenderer = gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'no-webgl';
    } catch (error) {
      glRenderer = 'error';
    }
    return {
      glRenderer,
      appReady: perf.appReady,
      splashGone: perf.splashGone,
      paints: perf.paints,
      nav: nav ? {
        ttfb: Math.round(nav.responseStart),
        domInteractive: Math.round(nav.domInteractive),
        dcl: Math.round(nav.domContentLoadedEventEnd),
        load: Math.round(nav.loadEventEnd),
        domComplete: Math.round(nav.domComplete)
      } : null,
      longtasks: perf.longtasks,
      resources: byType,
      slow: slow.slice(0, 12),
      api,
      heap: memory ? { used: memory.usedJSHeapSize, total: memory.totalJSHeapSize } : null,
      dom: document.getElementsByTagName('*').length,
      scrollHeight: document.documentElement.scrollHeight,
      viewport: { width: innerWidth, height: innerHeight },
      appliedAtlas: document.querySelector('.app-shell')?.dataset.atlas ?? '(none)'
    };
  })()`);
}

// 在页面内计时：设置 hash → 等到目标视图选择器出现 → 再等两帧绘制。
async function switchRoute(page, route, timeout = 20000) {
  const result = await page.js(`new Promise((resolve) => {
    const hash = ${JSON.stringify(route.hash)};
    const selector = ${JSON.stringify(route.wait)};
    const t0 = performance.now();
    if (location.hash !== hash) location.hash = hash;
    const deadline = t0 + ${timeout};
    const painted = () => requestAnimationFrame(() => requestAnimationFrame(() => {
      const t1 = performance.now();
      resolve({ ms: Math.round(t1 - t0), start: Math.round(t0), end: Math.round(t1) });
    }));
    (function check() {
      if (document.querySelector(selector)) return painted();
      if (performance.now() > deadline) { resolve({ ms: null, start: Math.round(t0), end: Math.round(performance.now()) }); return; }
      requestAnimationFrame(check);
    })();
  })`);
  return result;
}

async function measureRouteSwitch(page, route) {
  const before = await metricsOf(page);
  const timing = await switchRoute(page, route);
  const after = await metricsOf(page);
  const perf = await page.js(`window.__loPerf ? window.__loPerf.longtasks : []`);
  const longtasks = (perf ?? []).filter((t) => t.start >= timing.start && t.start <= timing.end);
  return {
    route: route.key,
    name: route.name,
    ms: timing.ms,
    longtasks: summarizeLongTasks(longtasks),
    delta: metricDelta(before, after)
  };
}

async function measureScroll(page, duration = 1500) {
  await page.js('window.scrollTo(0, 0)');
  await sleep(80);
  const sampling = page.js(`window.__loPerf.sampleFrames(${duration})`);
  await sleep(140);
  const startY = await page.js('window.scrollY');
  const endAt = performance.now() + duration - 220;
  while (performance.now() < endAt) {
    await page.pointer('mouseWheel', { x: 640, y: 460 }, { deltaX: 0, deltaY: 170 });
    await sleep(16);
  }
  const stamps = await sampling;
  const endY = await page.js('window.scrollY');
  const scrollable = await page.js('document.documentElement.scrollHeight - innerHeight > 40');
  return {
    ...frameStats(stamps),
    scrolledBy: Math.round(endY - startY),
    scrollable
  };
}

async function forceGcHeap(page) {
  await page.js(`new Promise((resolve) => {
    if (typeof window.gc === 'function') window.gc();
    setTimeout(resolve, 80);
  })`);
  const metrics = await metricsOf(page);
  return { heapUsed: metrics.JSHeapUsedSize ?? null, nodes: metrics.Nodes ?? null };
}

async function runSkin({ executable, baseUrl, skin, rounds, leakRounds, scrollEnabled, gpu, seedData, version }) {
  const profile = await mkdtemp(join(tmpdir(), `lo-perf-${skin}-`));
  const errors = [];
  const browser = await launch(executable, profile, {
    headless: true,
    disableGpu: !gpu,
    extraArgs: ['--no-proxy-server', '--js-flags=--expose-gc', '--disable-renderer-backgrounding', '--disable-background-timer-throttling']
  });
  try {
    const context = await browser.context();
    const seenTours = Object.fromEntries(TOUR_IDS.map((id) => [id, 1]));
    const setup = {
      origin: new URL(baseUrl).origin,
      atlas: skin === 'atlas',
      version,
      onboardingVersion: 3,
      seenTours
    };
    const page = await browser.page(context, { appOrigin: setup.origin }, errors);
    await page.viewport(1280, 720);
    await page.send('Performance.enable');
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: '(' + perfSetup.toString() + ')(' + JSON.stringify(setup) + ')'
    });

    // 0) 在全新 profile 里种一份 Beta 演示数据（仅 Dev 可用），让各页面有真实内容可渲染/滚动。
    let seeded = false;
    if (seedData) {
      await page.navigate(baseUrl + '/#/');
      await until(() => page.js('!!window.__loPerf && window.__loPerf.appReady != null'), '种子页就绪', 90000);
      seeded = await page.js(`import('/src/lib/beta-demo.ts').then((m) => m.seedBetaDemoData()).then((v) => !!v).catch((e) => 'ERROR: ' + (e?.message ?? e))`);
      if (typeof seeded === 'string') errors.push('seed ' + seeded);
      seeded = seeded === true;
      // 让下一次加载成为真正的全新文档（同一 URL 直接 navigate 可能只是同文档跳转）。
      await page.navigate('about:blank');
      await until(() => page.js('location.href === "about:blank"'), '种子后清空页面');
    }
    await page.send('Network.clearBrowserCache');

    // 1) 冷启动
    await page.navigate(baseUrl + '/#/');
    await until(() => page.js('!!window.__loPerf && window.__loPerf.appReady != null && window.__loPerf.splashGone != null'),
      '应用就绪（lo:app-ready 与启动图移除）', 90000);
    await sleep(700);
    const raw = await collectLoad(page);
    const idleStamps = await page.js('window.__loPerf.sampleFrames(500)');
    const idle = frameStats(idleStamps);
    const cold = {
      idleFps: idle?.fps ?? null,
      glRenderer: raw.glRenderer,
      viewport: raw.viewport,
      appReady: raw.appReady,
      splashGone: raw.splashGone,
      fcp: raw.paints['first-contentful-paint'] ?? null,
      fp: raw.paints['first-paint'] ?? null,
      nav: raw.nav,
      longtasks: summarizeLongTasks(raw.longtasks),
      resources: raw.resources,
      slow: raw.slow,
      api: raw.api,
      heap: raw.heap,
      dom: raw.dom,
      scrollHeight: raw.scrollHeight,
      appliedAtlas: raw.appliedAtlas
    };

    // 2) 路由切换（多轮）
    const routeStats = new Map(ROUTES.map((route) => [route.key, []]));
    for (let round = 1; round <= rounds; round++) {
      for (const route of ROUTES) {
        const result = await measureRouteSwitch(page, route);
        routeStats.get(route.key).push({ round, ...result });
      }
    }
    const routes = ROUTES.map((route) => {
      const samples = routeStats.get(route.key);
      const valid = samples.map((s) => s.ms).filter((ms) => typeof ms === 'number');
      const sorted = [...valid].sort((a, b) => a - b);
      return {
        key: route.key,
        name: route.name,
        samples,
        median: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
        min: sorted.length ? sorted[0] : null,
        max: sorted.length ? sorted[sorted.length - 1] : null,
        firstRoundMs: samples[0]?.ms ?? null
      };
    });

    // 3) 滚动帧率
    const scroll = {};
    if (scrollEnabled) {
      for (const key of SCROLL_ROUTES) {
        const route = ROUTES.find((r) => r.key === key);
        await switchRoute(page, route);
        await sleep(350);
        scroll[key] = { name: route.name, ...(await measureScroll(page, 1500)) };
      }
    }
    // 4) 内存 / DOM 泄漏压测
    const cycle = ['today', 'spaces', 'reading', 'english', 'exam', 'footprints', 'ice-appearance', 'today'];
    await switchRoute(page, ROUTES[0]);
    await sleep(400);
    await forceGcHeap(page); // 丢弃预热噪声
    let leak = null;
    if (leakRounds > 0) {
      for (const key of cycle) await switchRoute(page, ROUTES.find((r) => r.key === key));
      await switchRoute(page, ROUTES[0]);
      await sleep(400);
      const base = await forceGcHeap(page);
      for (let round = 0; round < leakRounds; round++) {
        for (const key of cycle) await switchRoute(page, ROUTES.find((r) => r.key === key));
      }
      await switchRoute(page, ROUTES[0]);
      await sleep(600);
      const end = await forceGcHeap(page);
      leak = {
        rounds: leakRounds,
        gcAvailable: await page.js('typeof window.gc === "function"'),
        baseHeapMB: base.heapUsed != null ? +(base.heapUsed / 1048576).toFixed(2) : null,
        endHeapMB: end.heapUsed != null ? +(end.heapUsed / 1048576).toFixed(2) : null,
        deltaHeapMB: base.heapUsed != null && end.heapUsed != null ? +((end.heapUsed - base.heapUsed) / 1048576).toFixed(2) : null,
        baseNodes: base.nodes,
        endNodes: end.nodes,
        deltaNodes: base.nodes != null && end.nodes != null ? end.nodes - base.nodes : null
      };
    }

    return { skin, seeded, cold, routes, scroll, leak, errors };
  } finally {
    await browser.shutdown().catch(() => {});
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

function buildMarkdown(report) {
  const lines = [];
  lines.push('# Learning OS 性能基线报告');
  lines.push('');
  lines.push(`- 时间：${report.meta.at}
- 地址：${report.meta.url}
- 浏览器：${report.meta.chrome}
- GPU：${report.meta.gpu ? '开启' : '关闭（软件合成）'}（WebGL：${Object.values(report.skins)[0]?.cold?.glRenderer || '-'}）
- 视口：1280×720，prefers-reduced-motion: no-preference
- 路由轮次：${report.meta.rounds}，泄漏压测轮次：${report.meta.leakRounds}
- 说明：Dev 模式加载未压缩源码模块（首屏资源体积不能直接与正式包对比，请用构建后的 chunk 体积）；帧率受无头 Chrome 的 vsync 影响，请看空闲帧率一列与相对差值。`);
  lines.push('');
  lines.push('## 1. 冷启动');
  lines.push('');
  lines.push('| 皮肤 | lo:app-ready | 启动图移除 | FCP | DCL | Load | 首屏长任务(次/最大ms/TBT) | 首屏资源(KB) | 空闲帧率 | 应用皮肤 |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const [skin, data] of Object.entries(report.skins)) {
    const c = data.cold;
    const lt = c.longtasks;
    lines.push(`| ${skin} | ${c.appReady ?? '-'}ms | ${c.splashGone ?? '-'}ms | ${c.fcp ?? '-'}ms | ${c.nav?.dcl ?? '-'}ms | ${c.nav?.load ?? '-'}ms | ${lt.count}/${lt.max}/${lt.tbt} | ${(c.resources.transfer / 1024).toFixed(0)} | ${c.idleFps ?? '-'}fps | ${c.appliedAtlas} |`);
  }
  lines.push('');
  lines.push('## 2. 路由切换（hash 设置 → 视图挂载并绘制，取中位数)');
  lines.push('');
  lines.push('| 路由 | ' + Object.keys(report.skins).join(' | ') + ' | 说明 |');
  lines.push('|---|' + Object.keys(report.skins).map(() => '---|').join('') + '---|');
  for (const route of Object.values(report.skins)[0]?.routes ?? []) {
    const cells = Object.values(report.skins).map((data) => {
      const row = data.routes.find((r) => r.key === route.key);
      return row ? `${row.median ?? '-'}ms（首轮 ${row.firstRoundMs ?? '-'}ms）` : '-';
    });
    lines.push(`| ${route.name} | ${cells.join(' | ')} | 首轮含懒加载模块 |`);
  }
  lines.push('');
  lines.push('## 3. 滚动帧率（每次 1.5s 滚轮采样）');
  lines.push('');
  lines.push('| 页面 | 皮肤 | FPS | P95 帧间隔 | 最大帧间隔 | >33ms 卡顿帧 | 实际滚动 px |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const [skin, data] of Object.entries(report.skins)) {
    for (const [key, value] of Object.entries(data.scroll ?? {})) {
      if (!value) continue;
      lines.push(`| ${value.name} | ${skin} | ${value.fps} | ${value.p95}ms | ${value.max}ms | ${value.jank} | ${value.scrolledBy}${value.scrollable ? '' : '（不可滚动）'} |`);
    }
  }
  lines.push('');
  lines.push('## 4. 内存 / DOM 增长（GC 后）');
  lines.push('');
  lines.push('| 皮肤 | 轮次 | 基线堆 MB | 结束堆 MB | 净增 MB | 基线节点 | 结束节点 | 净增节点 |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const [skin, data] of Object.entries(report.skins)) {
    const leak = data.leak;
    if (!leak) continue;
    lines.push(`| ${skin} | ${leak.rounds} | ${leak.baseHeapMB ?? '-'} | ${leak.endHeapMB ?? '-'} | ${leak.deltaHeapMB ?? '-'} | ${leak.baseNodes ?? '-'} | ${leak.endNodes ?? '-'} | ${leak.deltaNodes ?? '-'} |`);
  }
  lines.push('');
  const errorLines = [];
  for (const [skin, data] of Object.entries(report.skins)) {
    for (const error of data.errors) errorLines.push(`- ${skin}: ${error}`);
  }
  if (errorLines.length) {
    lines.push('## 错误');
    lines.push('');
    lines.push(...errorLines);
    lines.push('');
  }
  return lines.join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const baseUrl = args.url.replace(/\/+$/, '');
  const executable = process.env.LO_CHROME || process.env.VERIFY_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const skins = args.skins.split(',').map((s) => s.trim()).filter(Boolean);
  const rounds = Math.max(1, Number(args.rounds) || 3);
  const leakRounds = Math.max(0, Number(args.leak) || 0);
  const gpu = args.gpu !== '0';
  const scrollEnabled = args.scroll !== '0';
  const seedData = args.seed !== '0';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outBase = args.out ? resolve(args.out) : resolve('scripts/.cache/perf/' + stamp + '.json');
  const outJson = outBase.endsWith('.json') ? outBase : outBase + '.json';
  const outMd = outJson.replace(/\.json$/, '.md');

  console.log(`[perf] 目标 ${baseUrl} · 皮肤 ${skins.join('/')} · 路由 ${rounds} 轮 · 泄漏压测 ${leakRounds} 轮 · GPU ${gpu ? '开' : '关'}`);
  const version = JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version ?? '0.0.0';

  const skinData = {};
  for (const skin of skins) {
    console.log(`[perf] 开始采集 ${skin} …`);
    const started = Date.now();
    skinData[skin] = await runSkin({ executable, baseUrl, skin, rounds, leakRounds, scrollEnabled, gpu, seedData, version });
    console.log(`[perf] ${skin} 完成，用时 ${((Date.now() - started) / 1000).toFixed(1)}s`);
  }

  const report = {
    meta: {
      at: new Date().toISOString(),
      url: baseUrl,
      chrome: executable,
      gpu,
      rounds,
      leakRounds,
      appVersion: version
    },
    skins: skinData
  };
  await mkdir(dirname(outJson), { recursive: true });
  await writeFile(outJson, JSON.stringify(report, null, 2));
  const markdown = buildMarkdown(report);
  await writeFile(outMd, markdown + '\n');
  console.log(markdown);
  console.log(`\n[perf] JSON: ${outJson}\n[perf] Markdown: ${outMd}`);
}

main().catch((error) => {
  console.error('[perf] 失败：', error);
  process.exitCode = 1;
});
