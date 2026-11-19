import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { build, preview } from 'vite';
import { launch, until } from './full-browser.mjs';
import { mockAi, translation } from './full-fixtures.mjs';

const viewports = [
  [1280, 900, 'no-preference'], [1280, 900, 'reduce'], [1280, 720, 'no-preference'], [375, 667, 'no-preference']
];
const anchors = [
  { band: 'top', word: 'dictionary', phrase: 'Dictionary entries' },
  { band: 'middle', word: 'memory', phrase: 'Memory helps' },
  { band: 'bottom', word: 'retrieval', phrase: 'makes new' }
];
const padding = (count) => Array.from({ length: count }, () =>
  'An observer walks along a quiet path and notes what changes along the way.').join('\n\n');
const article = [padding(12), 'Dictionary entries show how a word changes across many contexts.', padding(8),
  'Memory helps learners build strong connections between ideas.', padding(8),
  'Retrieval practice makes new knowledge easier to recall.', padding(12)].join('\n\n');
const wordCard = '.word-card[role="dialog"]';
const translationCard = '.translation-card[role="dialog"]';
const cache = resolve('scripts/.cache/verify-S2b');
await mkdir(cache, { recursive: true });
const directory = await mkdtemp(join(cache, 'geometry-'));
const outDir = resolve(process.argv[2] ?? join(directory, 'build'));
const result = { cases: [], errors: [] };
let app;
let ai;

async function prepare(page, origin) {
  await page.navigate(origin + '/#/settings');
  await page.fill('#ai-base-url', ai.baseUrl);
  await page.fill('#ai-api-key', 'test-key');
  await page.fill('#ai-model', 'local-fixture');
  await page.click('#ai-section button[type=submit]');
  await page.navigate(origin + '/#/');
  await page.fill('#quick-import-input', article);
  await page.click('.import button[type=submit]');
  await page.wait('[data-block-index]');
  await page.eval(async () => { await document.fonts.ready; });
}

async function anchorAt(page, text, y, select) {
  return page.eval((text, y, select) => {
    for (const block of document.querySelectorAll('[data-block-index]')) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const index = node.textContent.toLowerCase().indexOf(text.toLowerCase());
        if (index < 0) continue;
        const box = (offset, length) => {
          const range = document.createRange();
          range.setStart(node, index + offset);
          range.setEnd(node, index + offset + length);
          return range.getBoundingClientRect();
        };
        const rect = box(0, text.length);
        scrollBy({ top: rect.y + rect.height / 2 - y, behavior: 'instant' });
        const first = box(0, 1);
        const last = box(text.length - 1, 1);
        const center = box(Math.floor(text.length / 2), 1);
        const point = { x: center.x + center.width / 2, y: center.y + center.height / 2 };
        const hit = block.contains(document.elementFromPoint(point.x, point.y));
        if (select && hit) {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + text.length);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
        }
        return {
          point, viewWidth: innerWidth, viewHeight: innerHeight,
          start: { x: first.left + 0.3, y: first.y + first.height / 2 },
          end: { x: last.right - 0.3, y: last.y + last.height / 2 },
          hit
        };
      }
    }
    return null;
  }, text, y, select);
}

async function bounds(page, selector, controlSelector) {
  return page.eval(async (selector, controlSelector) => {
    const card = document.querySelector(selector);
    await Promise.allSettled(card.getAnimations().filter((animation) =>
      Number.isFinite(animation.effect.getComputedTiming().endTime)).map((animation) => animation.finished));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const rect = card.getBoundingClientRect();
    const control = card.querySelector(controlSelector);
    const button = control.getBoundingClientRect();
    const tag = getComputedStyle(card, '::before');
    return {
      card: rect.toJSON(), control: button.toJSON(),
      tagTop: card.matches('.is-desktop') && tag.content !== 'none' ? rect.top + parseFloat(tag.top) : null,
      clickable: control.contains(document.elementFromPoint(button.x + button.width / 2, button.y + button.height / 2)),
      viewport: { width: innerWidth, height: innerHeight }, layout: card.matches('.is-desktop') ? 'desktop' : 'sheet'
    };
  }, selector, controlSelector);
}

function assertBounds(measured, width, height) {
  assert.deepEqual(measured.viewport, { width, height }, '浏览器实际视口与目标尺寸不同');
  for (const box of [measured.card, measured.control]) {
    assert.ok(box.width > 0 && box.height > 0 && box.left >= -0.5 && box.top >= -0.5 &&
      box.right <= width + 0.5 && box.bottom <= height + 0.5, '卡片或操作按钮超出视口');
  }
  assert.ok(measured.tagTop === null || measured.tagTop >= -0.5, '顶部角标超出视口');
  assert.equal(measured.clickable, true, '操作按钮中心无法点击');
}

async function exercise(page, name, width, height, motion, anchor, kind) {
  const key = [name, width + 'x' + height, motion, kind, anchor.band].join('-');
  const item = { key, width, height, motion, kind, band: anchor.band, target: kind === 'word' ? anchor.word : anchor.phrase };
  result.cases.push(item);
  try {
    const readingBottom = await page.eval(() => {
      const nav = document.querySelector('.bottom-tabs')?.getBoundingClientRect();
      return nav?.height && nav.bottom >= innerHeight - 1 ? nav.top : innerHeight;
    });
    item.readingBottom = readingBottom;
    const targetY = anchor.band === 'top' ? 104 : anchor.band === 'middle' ? height / 2 : readingBottom - 19;
    const useRange = kind === 'translation' && anchor.band === 'bottom';
    const target = await until(async () => {
      item.anchor = await anchorAt(page, item.target, targetY, useRange);
      return item.anchor?.hit && item.anchor;
    }, '正文触发点可命中');
    assert.ok(Math.abs(target.point.y - targetY) <= 3, '实际触发坐标偏离预定区域');
    if (anchor.band === 'bottom') {
      assert.ok(readingBottom - target.point.y <= 22, '底部触发点离可交互阅读区底边超过 22 px');
      assert.ok(target.viewHeight - target.point.y <= (width === 375 ? 82 : 22), '底部触发点离窗口底边过远');
    }

    if (kind === 'word') {
      await page.clickAt(target.point);
      await page.waitText(wordCard + ' h2', anchor.word);
      await page.wait(wordCard + ' .save-btn');
      item.bounds = await bounds(page, wordCard, '.save-btn');
      await page.shot(join(directory, key + '.png'));
      assertBounds(item.bounds, width, height);
      await page.click(wordCard + ' .save-btn');
      await page.wait(wordCard + ' .save-btn[aria-pressed=true]');
      await page.click(wordCard + ' .save-btn');
      await page.wait(wordCard + ' .save-btn[aria-pressed=false]');
      item.savedAndRemoved = true;
      await page.click(wordCard + ' .close-btn');
    } else {
      // A drag near the lower desktop edge can auto-scroll Chromium and extend the selection.
      if (!useRange) await page.drag(target.start, target.end);
      item.selection = useRange ? 'range' : 'drag';
      const selected = await page.eval(() => getSelection().toString().trim());
      assert.equal(selected, anchor.phrase, '未选中预定译文触发词组');
      await page.click('[aria-label="选区操作"] button', '翻译');
      await page.waitText(translationCard + ' .translated-text', translation.translation);
      item.bounds = await bounds(page, translationCard, '.close-btn');
      await page.shot(join(directory, key + '.png'));
      assertBounds(item.bounds, width, height);
      await page.click(translationCard + ' .close-btn');
    }
    await until(async () => !await page.query(wordCard + ', ' + translationCard), '实际点击关闭卡片');
    item.pass = true;
  } catch (error) {
    item.error = error.message;
    await page.shot(join(directory, key + '-failure.png')).catch(() => {});
    await page.key('Escape');
    await page.eval(() => getSelection()?.removeAllRanges());
  }
  console.log(key, item.pass ? '通过' : item.error);
}

try {
  delete process.env.LO_API;
  if (!process.argv[2]) await build({ configLoader: 'runner', build: { outDir } });
  app = await preview({ configLoader: 'runner', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  const origin = 'http://127.0.0.1:' + app.httpServer.address().port;
  ai = await mockAi({ appOrigin: origin, port: 0 });
  for (const [name, executable] of [
    ['chrome', process.env.VERIFY_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'],
    ['edge', process.env.VERIFY_EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']
  ]) {
    const browser = await launch(executable, await mkdtemp(join(directory, name + '-profile-')));
    try {
      const page = await browser.page(await browser.context(), { appOrigin: origin }, result.errors);
      console.log(name, browser.version.product);
      await prepare(page, origin);
      for (const [width, height, motion] of viewports) {
        await page.viewport(width, height);
        await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: motion }] });
        for (const kind of ['word', 'translation']) {
          for (const anchor of anchors) await exercise(page, name, width, height, motion, anchor, kind);
        }
      }
      page.close();
    } finally {
      await browser.shutdown();
    }
  }
} catch (error) {
  result.errors.push(error.stack);
  console.error(error.message);
} finally {
  app?.httpServer.closeAllConnections();
  await Promise.allSettled([app?.close(), ai?.close()]);
  await writeFile(join(directory, 'results.json'), JSON.stringify(result, null, 2) + '\n');
  console.log('证据目录：' + directory);
}
if (result.errors.length || result.cases.length !== 48 || result.cases.some((item) => !item.pass)) process.exitCode = 1;
