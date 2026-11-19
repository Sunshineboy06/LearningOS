import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { origin, until } from './full-browser.mjs';
import { aiUrl, translation, explanation, axeSource, resnet } from './full-fixtures.mjs';
import { registerM6 } from './m6-cases.mjs';

export const cases = [];
function add(id, operation, expected, run, options = {}) {
  cases.push({ id, operation, expected, run, options });
}

const sampleTitle = 'Why the Words You Look Up Are the Words You Keep';
const sentence = 'Psychologists call this kind of effortful retrieval a desirable difficulty, because the extra work helps memory rather than harming it.';
const second = 'Compare that with a word list.';
const toolbar = '[aria-label="选区操作"]';
const trans = '.translation-card';
const wordDialog = '.word-card[role="dialog"]';
const sampleTerms = ['memory', 'retrieval', 'dictionary'];
const longText = Array.from({ length: 11 }, (_, i) =>
  'Observation ' + (i + 1) + ' records how people study and remember unfamiliar words. ' +
  'The readers compared notes in their field diary and spent several minutes checking each example. ' +
  'They revisited the same questions after an interval and discussed the most helpful clues.').join('\n\n');

export async function home(p) {
  await p.app();
  await p.wait('#quick-import-input');
  await p.wait('.shelf, [aria-label="我的书架"] .empty-state');
}

async function route(p, hash, label) {
  await p.app(hash);
  await p.waitText('main .page-title', label);
}

async function read(p, title = sampleTitle) {
  await home(p);
  await p.click('.shelf button:has(h3)', title);
  await p.waitText('.article-title', title);
  await p.wait('[data-block-index]');
}

async function importText(p, content, title) {
  await home(p);
  if (title) {
    await p.click('.import-sub button', '带标题');
    await p.fill('#import-title', title);
    await p.fill('#import-textarea', content);
    await p.click('.import-expanded button[type=submit]');
  } else {
    await p.fill('#quick-import-input', content);
    await p.click('.import button[type=submit]');
  }
  await p.wait('.article-title');
  return p.text('.article-title');
}

async function save(p, word) {
  await p.word(word);
  await p.eval(async (selector) => {
    const animations = document.querySelector(selector).getAnimations();
    await Promise.allSettled(animations.filter((animation) =>
      Number.isFinite(animation.effect.getComputedTiming().endTime)).map((animation) => animation.finished));
  }, wordDialog);
  await p.click(wordDialog + ' .save-btn');
  await p.wait(wordDialog + ' .save-btn[aria-pressed=true]');
  await p.key('Escape');
  await until(async () => !await p.query(wordDialog), '关闭词卡');
}

async function configureAi(p) {
  await route(p, 'settings', '设置');
  await p.fill('#ai-base-url', aiUrl);
  await p.fill('#ai-api-key', 'test-key');
  await p.fill('#ai-model', 'local-fixture');
  await p.click('#ai-section button[type=submit]');
  await p.waitText('#ai-section [role=status]', '已保存');
}

async function beginTranslation(p, first = sentence, last) {
  const selected = await p.select(first, last);
  await p.click(toolbar + ' button', '翻译');
  await p.wait(trans + ', [aria-label="正在加载译文卡片"]');
  return selected;
}

async function readUntilDwell(p, index = 2) {
  await p.eval(async () => { await document.fonts.ready; });
  await p.eval((index) => {
    document.querySelector('[data-block-index="' + index + '"]')?.scrollIntoView({ block: 'end', behavior: 'instant' });
  }, index);
  await sleep(1880);
  return p.eval(() => Math.round(scrollY));
}

async function dashboard(p) {
  await home(p);
  await sleep(180);
  return p.eval(() => {
    const out = {};
    for (const el of document.querySelectorAll('.tiles .tile')) {
      out[el.querySelector('h2').innerText] = {
        number: el.querySelector('.num').innerText,
        sub: el.querySelector('.sub')?.innerText.trim(),
        ring: el.querySelector('.val')?.getAttribute('stroke-dasharray')
      };
    }
    out.week = document.querySelector('.show .side p b')?.innerText;
    return out;
  });
}

const number = (text) => Number((text ?? '').replace(/,/g, '').match(/\d+/)?.[0]);
const rubric = (d, name) => number(d[name]?.number);
const positive = (d) => number(d['今日目标']?.sub);

add('A01', '全新配置打开首页，记录书架、数据卡和动画，再刷新。', '只有一篇示例文章，初始统计为 0，空状态提示可见，动画运行，刷新后无重复。', async ({ page: p, check }) => {
  const initial = await dashboard(p);
  const state = await p.eval(() => ({
    titles: [...document.querySelectorAll('.shelf h3')].map((el) => el.innerText),
    reviewHint: [...document.querySelectorAll('.tiles .tile')].find((el) => el.querySelector('h2')?.innerText === '待复习')?.innerText,
    animations: document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName ?? 'Web Animation')
  }));
  check('示例文章', state.titles.length === 1 && state.titles[0] === sampleTitle, state.titles);
  check('空状态提示', /今日已完成|暂无待复习|没有.{0,5}待复习/.test(state.reviewHint), state.reviewHint);
  check('初始数据', ['今日目标', '连续阅读', '待复习', '本周新词'].every((name) => rubric(initial, name) === 0), initial);
  check('动画运行', state.animations.length > 0, state.animations);
  await p.send('Page.reload');
  await p.waitText('.shelf h3', sampleTitle);
  check('刷新幂等', await p.eval(() => document.querySelectorAll('.shelf h3').length) === 1, await p.text('[aria-label="我的书架"] h2'));
});

add('B01', '在首页粘贴一段英文并导入。', '阅读页出现，自动标题与正文正确。', async ({ page: p, check }) => {
  const content = 'Clouds move slowly above the quiet coast.';
  await home(p);
  await p.permissions();
  await p.click('#quick-import-input');
  await p.js('navigator.clipboard.writeText(' + JSON.stringify(content) + ')', true);
  await p.key('v', 2);
  await until(() => p.eval((content) => document.querySelector('#quick-import-input').value === content, content), '剪贴板粘贴');
  await p.click('.import button[type=submit]');
  await p.wait('.article-title');
  check('自动标题', (await p.text('.article-title')).includes(content), await p.text('.article-title'));
  check('正文', await p.text('[data-block-index]') === content, await p.text('[data-block-index]'));
});

add('B02', '展开带标题输入，粘贴两段英文并提交。', '标题正确，两个独立正文段按原顺序显示。', async ({ page: p, check }) => {
  const paragraphs = ['The first watch starts at dawn.', 'A fresh crew arrives before noon.'];
  await home(p);
  await p.permissions();
  await p.click('.import-sub button', '带标题');
  await p.fill('#import-title', 'Coast watch');
  await p.click('#import-textarea');
  await p.js('navigator.clipboard.writeText(' + JSON.stringify(paragraphs.join('\n\n')) + ')', true);
  await p.key('v', 2);
  await p.click('.import-expanded button[type=submit]');
  await p.wait('.article-title');
  const blocks = await p.eval(() => [...document.querySelectorAll('[data-block-index]')].map((el) => el.innerText));
  const title = await p.text('.article-title');
  check('带标题多段', title === 'Coast watch' && JSON.stringify(blocks) === JSON.stringify(paragraphs), { title, blocks });
});

for (const [id, file, title, excerpt] of [
  ['B03', 'coast.txt', 'coast', 'Storms reshape'],
  ['B04', 'coast.md', 'coast', 'Coastal research'],
  ['B05', 'coast.html', 'Coastline observations', 'Storms leave clear']
]) {
  add(id, '使用文件选择器打开 ' + file + '。', '导入后显示预期标题和正文。', async ({ page: p, check, fixtures }) => {
    await home(p);
    await p.file(join(fixtures, file));
    await p.wait('.article-title');
    const actual = { title: await p.text('.article-title'), body: await p.text('article[data-article], .reader-page article') };
    check('文件导入', actual.title === title && actual.body.includes(excerpt), actual);
  });
}

add('B06', '把本地 TXT 文件拖放到书架页面。', '拖放命中文件导入，自动进入阅读页。', async ({ page: p, check, fixtures }) => {
  await home(p);
  const data = { items: [], files: [join(fixtures, 'coast.txt')], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await p.send('Input.dispatchDragEvent', { type, x: 700, y: 220, data });
  }
  const title = await p.waitText('.article-title', 'coast');
  check('文件拖放', title === 'coast' && (await p.text('[data-block-index]')).includes('Storms reshape'), title);
});

for (const [id, file, hint, description] of [
  ['B07', null, '粘贴', '空输入'],
  ['B08', 'wrong.docx', 'PDF、TXT、MD', '不支持的 DOCX'],
  ['B09', 'large.txt', '50 MB', '50 MB 加 1 字节'],
  ['B10', 'scanned.pdf', '扫描版', '无文本层的纯图片 PDF'],
  ['B11', 'encrypted.pdf', '密码保护', '加密 PDF'],
  ['B12', 'corrupt.pdf', '无法读取 PDF', '损坏的 PDF']
]) {
  add(id, '从新书架提交' + description + '。', '显示相应中文错误，关闭加载状态，仍可操作书架。', async ({ page: p, check, fixtures }) => {
    await home(p);
    if (file) await p.file(join(fixtures, file));
    else await p.click('.import button[type=submit]');
    const message = await p.waitText('.import-wrap [role=alert]', hint, 7000);
    check('中文错误与恢复', /[\u4e00-\u9fff]/.test(message) && !await p.query('.import-status') && await p.query('.shelf'), message);
  });
}

for (const [id, url, label] of [
  ['B13', 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS', 'Cross-Origin Resource Sharing'],
  ['B14', 'https://www.bbc.com/news/articles/ck9d75x5wwwwo', 'Trump shakes hands']
]) {
  add(id, '在真实网站执行设置页生成的书签。', '新开导入窗，经 postMessage 进入阅读页，标题与正文有效。', async (ctx) => {
    const { page: p, check, browser, context, exceptions } = ctx;
    await route(p, 'settings', '设置');
    const code = await p.eval(() => document.querySelector('a[href^="javascript:"]').getAttribute('href').slice(11));
    const source = await browser.page(context, {}, []);
    let popup;
    try {
      try {
        await source.navigate(url);
        await source.waitText('h1', label, 14000);
        await until(() => source.eval((url) => document.readyState !== 'loading' &&
          (url.includes('mozilla.org')
            ? document.querySelector('main')?.innerText.includes('What requests use CORS?')
            : document.querySelectorAll('article p').length > 4), url), '原站正文加载完成', 15000);
      } catch (error) {
        ctx.skip('原站在当前浏览器不可用：' + error.message, source.documents);
        return;
      }
      const before = new Set((await browser.control.send('Target.getTargets')).targetInfos.map((t) => t.targetId));
      await source.js(code, true);
      const opened = await until(async () => (await browser.control.send('Target.getTargets')).targetInfos.find((t) =>
        t.type === 'page' && !before.has(t.targetId) && t.browserContextId === context
      ), '书签弹窗', 6500);
      popup = await browser.attach(opened.targetId, {}, exceptions, context);
      const title = await popup.waitText('.article-title', label, 22000);
      const blocks = await popup.eval(() => document.querySelectorAll('[data-block-index]').length);
      check('真实书签入口', blocks > 3, { title, blocks, responses: source.documents });
      await sleep(250);
      await popup.shot(ctx.evidence('reader'));
    } finally {
      popup?.close();
      source.close();
    }
  });
}

add('C01', '记录示例封面，阅读部分内容后返回，随后刷新书架。', '颜色稳定，未读标签变为非零百分比，继续阅读显示同一篇。', async ({ page: p, check }) => {
  await home(p);
  await p.wait('.shelf button:has(h3)');
  const cover = () => p.eval(() => {
    const el = document.querySelector('.shelf button:has(h3)');
    return [el.className, getComputedStyle(el).backgroundColor, getComputedStyle(el).backgroundImage];
  });
  const before = await cover();
  const unread = await p.text('.book .meta');
  await read(p);
  await readUntilDwell(p, 3);
  await p.click('[aria-label="返回书架"]');
  await p.wait('.shelf button:has(h3)');
  const readMeta = await p.text('.book .meta');
  const current = await p.text('.continue-title');
  await p.eval(() => { window.fullQaBeforeReload = true; });
  await p.send('Page.reload');
  await until(() => p.eval(() => !window.fullQaBeforeReload && !!document.querySelector('.shelf button:has(h3)')),
    '书架重载后显示新文档的封面');
  check('颜色稳定', JSON.stringify(before) === JSON.stringify(await cover()), { before, after: await cover() });
  check('阅读进度', /未读/.test(unread) && /[1-9]\d*%/.test(readMeta), { unread, readMeta, current });
  check('继续阅读目标', current === sampleTitle, current);
});

add('C02', '从继续阅读进入新读物，返回后尝试取消删除，再二次确认删除。', '取消后读物仍存在，确认后消失，继续阅读改指其他读物。', async ({ page: p, check }) => {
  await importText(p, longText, 'Coastal progress');
  await readUntilDwell(p, 5);
  await home(p);
  const old = await p.waitText('.continue-title', 'Coastal progress');
  await p.click('[aria-label="删除 Coastal progress"]');
  await p.wait('[aria-label="确认删除"]');
  check('需要二次确认', (await p.records('articleSummaries')).length === 2, await p.text('[aria-label="确认删除"]'));
  await p.click('.book-confirm button', '取消');
  check('取消保留', (await p.records('articleSummaries')).some((a) => a.title === 'Coastal progress'), await p.text('.shelf'));
  await p.click('[aria-label="删除 Coastal progress"]');
  await p.click('.book-confirm .btn-danger');
  const after = await p.waitText('.continue-title', sampleTitle);
  check('确认删除并切换', !(await p.records('articleSummaries')).some((a) => a.title === 'Coastal progress'), { old, after });
});

add('D01', '在 1280 和 375 px 滚动长文，经书架按钮或浏览器后退离页并重开，再加减字号并刷新。', '恢复误差不超过 2 px，离页不清零进度，字号持久化。', async ({ page: p, check, evidence }) => {
  for (const [width, motion, exit] of [
    [1280, 'no-preference', 'button'], [1280, 'reduce', 'history'],
    [375, 'no-preference', 'history'], [375, 'reduce', 'button']
  ]) {
    const name = width + '-' + exit;
    const articleTitle = 'Coastal reading ' + name;
    await p.viewport(width, width === 375 ? 812 : 900);
    await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: motion }] });
    await importText(p, longText, articleTitle);
    const y = await readUntilDwell(p, 5);
    const storedProgress = async () => (await p.records('articleSummaries')).find((row) => row.title === articleTitle)?.progress;
    const position = () => p.eval(() => ({
      width: innerWidth, y: Math.round(scrollY), maxScroll: document.documentElement.scrollHeight - innerHeight
    }));
    const before = await position();
    const progressBefore = await storedProgress();
    await p.shot(evidence(name + '-scroll-before'));
    if (exit === 'button') {
      // This invokes the actual back handler without scrolling the hidden toolbar into view.
      await p.eval(() => document.querySelector('[aria-label="返回书架"]').click());
    } else {
      const history = await p.send('Page.getNavigationHistory');
      const previous = history.entries.slice(0, history.currentIndex)
        .findLast(({ url }) => url === origin + '/#/' || url === origin + '/');
      if (!previous) throw new Error('浏览器没有书架历史条目');
      await p.send('Page.navigateToHistoryEntry', { entryId: previous.id });
    }
    await p.wait('.shelf');
    const progressAfterLeaving = await storedProgress();
    await read(p, articleTitle);
    await p.eval(async () => { await document.fonts.ready; });
    await sleep(350);
    const after = await position();
    await p.shot(evidence(name + '-scroll-restored'));
    check('阅读位置恢复 ' + name, y > 100 && before.width === width && after.width === width &&
      Math.abs(y - after.y) <= 2 && progressBefore > 0 && progressAfterLeaving === progressBefore,
      { y, restored: after.y, before, after, progressBefore, progressAfterLeaving, motion, exit });
  }
  const size = () => p.eval(() => document.querySelector('.reader-column').style.getPropertyValue('--reader-font-size'));
  const start = await size();
  await p.click('[aria-label="增大字号"]');
  const larger = await size();
  await p.click('[aria-label="减小字号"]');
  const smaller = await size();
  await p.click('[aria-label="增大字号"]');
  await p.send('Page.reload');
  await p.wait('.reader-column');
  const reloaded = await size();
  check('字号加减与持久', parseFloat(larger) > parseFloat(start) && smaller === start && reloaded === larger, { start, larger, smaller, reloaded });
});

add('D02', '打开阅读页，检查首字下沉、空闲动画以及 375/414/720/1280 顶栏。', '首字下沉生效，阅读页无运行中动画，各宽度顶栏单行且不溢出。', async ({ page: p, check, evidence }) => {
  await read(p);
  await sleep(400);
  await until(() => p.eval(() => !document.getAnimations().some((animation) =>
    animation.playState === 'running' && /^-ua-(view-transition|mix-blend)/.test(animation.animationName ?? ''))),
  '浏览器原生页面切换结束', 5000);
  const initial = await p.eval(() => {
    const initial = document.querySelector('.is-dropcap');
    const font = initial && getComputedStyle(initial, '::first-letter').fontSize;
    const body = initial && getComputedStyle(initial).fontSize;
    return { font, body, animations: document.getAnimations().filter((x) => x.playState === 'running').map((x) => x.animationName ?? 'Web Animation') };
  });
  check('首字下沉', parseFloat(initial.font) > parseFloat(initial.body) * 1.4, initial);
  check('阅读空闲无动画', initial.animations.length === 0, initial.animations);
  for (const width of [375, 414, 720, 1280]) {
    await p.viewport(width, 812);
    await p.eval(() => scrollTo({ top: 0, behavior: 'instant' }));
    await sleep(120);
    const row = await p.eval(() => {
      const boxes = [...document.querySelectorAll('.reader-topbar :is(button, .font-group, .tts-group)')]
        .map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
      const centers = boxes.map((r) => r.y + r.height / 2);
      const layout = document.documentElement.clientWidth;
      return { width: innerWidth, layout, scroll: document.documentElement.scrollWidth, centers,
        inside: boxes.length > 2 && boxes.every((r) => r.left >= -0.5 && r.right <= layout + 0.5 && r.top >= 0 && r.bottom <= innerHeight) };
    });
    check(width + 'px 顶栏', row.width === width && row.scroll === row.layout && row.inside && Math.max(...row.centers) - Math.min(...row.centers) < 9, row);
    await p.shot(evidence('width-' + width));
  }
});

const lexicon = "Memory may help. We went yesterday. Ava studies each evening. They don't hesitate. Her well-known story ends here. Zzqvnotlex remains unusual.";
for (const [id, token, answer] of [
  ['E01', 'Memory', 'memory'], ['E02', 'went', 'go'], ['E03', 'studies', 'study'],
  ['E04', "don't", "don't"], ['E05', 'well-known', 'well-known'], ['E06', 'Zzqvnotlex', null]
]) {
  add(id, '导入测试文章后点击 ' + token + '。', answer
    ? '识别完整词语，显示 ' + answer + ' 的释义，桌面卡片在视口内。'
    : '词库缺词时显示中文提示，卡片仍可关闭。', async ({ page: p, check }) => {
    await importText(p, lexicon, 'Lookup samples');
    const card = await p.word(token);
    const noEntry = card.text.includes('词库暂未收录');
    check('词形与结果', answer ? !noEntry && card.headword.toLowerCase() === answer : noEntry, { headword: card.headword, excerpt: card.text.slice(0, 205) });
    await sleep(230);
    const bounds = await p.eval((selector) => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, vw: innerWidth, vh: innerHeight };
    }, wordDialog);
    check('词卡在视口内', bounds.left >= 0 && bounds.top >= 0 && bounds.right <= bounds.vw + 1 && bounds.bottom <= bounds.vh + 1, bounds);
    await p.key('Escape');
    await until(async () => !await p.query(wordDialog), 'Esc 关闭词卡');
    check('Esc 关闭', true, '词卡 DOM 已移除');
  });
}

add('E07', '点击 went 后按 S 收藏，查看全文下划线，再取消收藏。', '词条按 go 收藏，go/went/going/goes/gone 全部有下划线，取消后消失。', async ({ page: p, check }) => {
  await importText(p, 'They go at sunrise. She went before noon. They are going now. He goes every day. She has gone home.', 'Saved forms');
  const opened = await p.word('went');
  await p.key('s');
  await p.wait('.save-btn[aria-pressed=true]');
  const ranges = () => p.eval(() => [...(CSS.highlights.get('lo-saved') ?? [])].map((range) => range.toString().toLowerCase()));
  await until(async () => (await ranges()).length, '收藏下划线');
  const marked = await ranges();
  check('S 收藏词头并标记所有词形', opened.headword === 'go' && ['go', 'went', 'going', 'goes', 'gone'].every((term) => marked.includes(term)), marked);
  await p.click('.save-btn[aria-pressed=true]');
  await until(async () => !(await ranges()).length, '取消下划线');
  check('取消收藏', (await p.records('words')).length === 0, await ranges());
});

add('E08', '375px 视口点击单词，随后将词卡拖柄下拉 110px。', '卡片为底部抽屉，向下拖动后关闭。', async ({ page: p, check, evidence }) => {
  await p.viewport(375, 812);
  await read(p);
  await p.word('memory');
  await sleep(260);
  const drawer = await p.eval((selector) => {
    const el = document.querySelector(selector);
    const handle = el.querySelector('.sheet-handle-area, .sheet-handle');
    const b = handle?.getBoundingClientRect();
    return { mobile: el.classList.contains('is-mobile'), bottom: el.getBoundingClientRect().bottom, height: innerHeight,
      handle: b && { x: b.left + b.width / 2, y: b.top + b.height / 2 } };
  }, wordDialog);
  check('移动端抽屉', drawer.mobile && Math.abs(drawer.bottom - drawer.height) <= 1, drawer);
  await p.shot(evidence('drawer'));
  if (!drawer.handle) throw new Error('词卡拖柄未找到');
  await p.drag(drawer.handle, { x: drawer.handle.x, y: drawer.handle.y + 110 });
  await until(async () => !await p.query(wordDialog), '下滑关闭词卡');
  check('下滑关闭', true, '词卡 DOM 已移除');
});

for (const [id, mode, summary] of [
  ['E09', 'success', '成功'],
  ['E10', '401', '密钥无效'],
  ['E11', 'timeout', '持续不响应，直到应用的 30 秒截止时间'],
  ['E12', 'non-json', '非 JSON'],
  ['E13', 'fenced', '代码块包装 JSON']
]) {
  add(id, '保存测试 AI 设置，点词后请求语境解释，假 AI 模式为' + summary + '。', /success|fenced/.test(mode)
    ? '显示固定解释、词性和用法提示。'
    : mode === 'timeout'
      ? '30 秒左右中止请求，显示中文超时提示，可再次请求并拿到释义。'
      : '退出加载并显示可理解的中文错误。', async ({ page: p, ai, check, evidence }) => {
    await configureAi(p);
    await read(p);
    await p.word('memory');
    ai.mode = mode;
    const sentBefore = ai.requests.filter((r) => r.type === 'context').length;
    await p.click(wordDialog + ' .ai-trigger');
    await until(() => ai.requests.filter((r) => r.type === 'context').length > sentBefore, '收到语境 POST');
    if (mode === 'timeout') {
      const time = performance.now();
      const request = ai.requests.findLast((r) => r.type === 'context');
      const error = await p.waitText(wordDialog + ' [role=alert]', '超时', 35_000).catch(() => '');
      const elapsedMs = Math.round(performance.now() - time);
      const loading = await p.query(wordDialog + ' .ai-loading');
      await p.shot(evidence('timeout'));
      const aborted = !!error && await until(() => request.aborted, '服务端收到超时取消', 2_000).catch(() => false);
      check('超过 30 秒后的错误反馈', !!error && !loading && aborted && elapsedMs >= 28_000,
        { elapsedMs, loading, error, aborted });
      if (error && !loading) {
        ai.mode = 'success';
        await p.click(wordDialog + ' .ai-trigger');
        const gloss = await p.waitText('.ai-meaning', explanation.meaning);
        const posts = ai.requests.filter((r) => r.type === 'context').length - sentBefore;
        check('超时后重试成功', !!gloss && posts === 2, { gloss, posts });
        await p.shot(evidence('retry'));
      }
    } else if (/success|fenced/.test(mode)) {
      await p.waitText('.ai-meaning', explanation.meaning);
      const output = await p.text('.ai-result');
      check('固定成功回包', [explanation.meaning, explanation.pos, explanation.note].every((x) => output.includes(x)), output);
    } else {
      const error = await p.waitText(wordDialog + ' [role=alert]', mode === '401' ? 'API 密钥无效' : '可读取的回复');
      check('中文错误', !await p.query('.ai-loading'), error);
    }
  }, { owner: '核心层', severity: '高' });
}

add('F01', '选句翻译，核对译文和难点，关闭后再次翻译同句。', '标明 AI 来源，第二次命中缓存，假 AI 的翻译 POST 只有一次。', async ({ page: p, ai, check }) => {
  await configureAi(p);
  await read(p);
  const requestCount = () => ai.requests.filter((x) => x.type === 'translation').length;
  const before = requestCount();
  const selection = await beginTranslation(p);
  const result = await p.waitText(trans + ' .translated-text', translation.translation);
  const note = await p.text(trans + ' .notes-list');
  const source = await p.text(trans + ' .engine-meta');
  check('译文、难点及来源', selection === sentence && result === translation.translation && note.includes(translation.notes[0]) && source.includes('AI 翻译'), { result, note, source });
  await p.click(trans + ' .close-btn');
  await beginTranslation(p);
  const meta = await p.waitText(trans + ' .engine-meta', '已缓存');
  check('缓存无重复 POST', requestCount() - before === 1, { meta, postDelta: requestCount() - before });
});

add('F02', '鼠标从上一段指定句拖到下一段首句，点击翻译。', '跨段文本完整送达，仅请求一次并正常出译文。', async ({ page: p, ai, check }) => {
  await configureAi(p);
  await read(p);
  const selection = await beginTranslation(p, sentence, second);
  await p.waitText('.translated-text', translation.translation);
  const input = JSON.parse(ai.requests.findLast((r) => r.type === 'translation').input);
  check('跨段请求主体', selection.startsWith(sentence) && selection.endsWith(second) && /\n/.test(selection) && input.text === selection, { selection, input });
});

for (const [id, code, hint] of [
  ['F03', '429', '请求太频繁'], ['F04', '500', 'AI 服务暂时不可用']
]) {
  add(id, '用假 AI 返回 HTTP ' + code + '，出现错误后将服务切回成功并点重试。', '显示中文错误和服务商提示，重试后显示译文。', async ({ page: p, ai, check }) => {
    await configureAi(p);
    await read(p);
    ai.mode = code;
    await beginTranslation(p);
    const error = await p.waitText(trans + ' [role=alert]', hint);
    check('中文错误及服务信息', error.includes(code), error);
    ai.mode = 'success';
    await p.click(trans + ' button.btn-main', '重试');
    const result = await p.waitText('.translated-text', translation.translation);
    check('重试成功', result === translation.translation, result);
  });
}

add('F05', '让本地翻译请求持续等待，加载时关闭卡片。', '卡片立即关闭，假服务观测到取消，缓存没有写入。', async ({ page: p, ai, check }) => {
  await configureAi(p);
  await read(p);
  ai.mode = 'timeout';
  await beginTranslation(p);
  const request = await until(() => ai.requests.findLast((r) => r.type === 'translation'), '等待中的翻译请求');
  const start = performance.now();
  await p.click(trans + ' .close-btn');
  await until(async () => !await p.query(trans), '关闭译文卡');
  const closedMs = performance.now() - start;
  await until(() => request.aborted, '服务端收到取消');
  check('取消与缓存', closedMs < 1000 && request.aborted && (await p.records('translations')).length === 0, { closedMs: Math.round(closedMs), request });
});

add('F06', '选句后复制原文，再翻译并复制译文，通过 Clipboard API 回读。', '剪贴板分别与所选原句和译文完全一致。', async ({ page: p, check }) => {
  await configureAi(p);
  await read(p);
  await p.permissions();
  await p.js('navigator.clipboard.writeText("")', true);
  const selected = await p.select(sentence);
  await p.click(toolbar + ' button', '复制');
  const original = await until(async () => {
    const text = await p.js('navigator.clipboard.readText()', true);
    return text && text;
  }, '剪贴板原文');
  await p.click(toolbar + ' button', '翻译');
  await p.waitText('.translated-text', translation.translation);
  await p.click(trans + ' button.btn-main', '复制译文');
  const translated = await until(async () => {
    const text = await p.js('navigator.clipboard.readText()', true);
    return text !== original && text;
  }, '剪贴板译文');
  check('剪贴板原文', original === selected && selected === sentence, original);
  check('剪贴板译文', translated === translation.translation, translated);
});

add('G01', '收藏三个词，核对逆序列表，分别以词头、中文义项和例句搜索，再筛选考试标签。', '最新收藏在前，三种搜索和标签过滤准确。', async ({ page: p, check }) => {
  await read(p);
  for (const word of sampleTerms) await save(p, word);
  await route(p, 'words', '词本');
  await p.wait('.word-list');
  const words = () => p.eval(() => [...document.querySelectorAll('.word-headword')].map((el) => el.innerText.trim()));
  check('列表倒序', JSON.stringify(await words()) === JSON.stringify([...sampleTerms].reverse()), await words());
  for (const [query, wanted] of [['retrieval', 'retrieval'], ['记忆', 'memory'], ['Most readers treat', 'dictionary']]) {
    await p.fill('#word-search', query);
    await sleep(95);
    const matched = await words();
    check('搜索 ' + query, matched.includes(wanted) && matched.length < sampleTerms.length, matched);
  }
  await p.fill('#word-search', '');
  const label = await p.text('.filter-chips button:nth-child(2)');
  await p.click('.filter-chips button:nth-child(2)');
  const filtered = await p.eval((label) => [...document.querySelectorAll('.word-list .word-card')].map((card) => ({
    word: card.querySelector('.word-headword').innerText.trim(),
    hasTag: [...card.querySelectorAll('.exam-chip')].some((tag) => tag.innerText.trim() === label)
  })), label);
  check('按考试标签筛选', filtered.length > 0 && filtered.every((x) => x.hasTag), { label, filtered });
});

add('G02', '收藏一词，在词本展开原句并回到来源文章，再移除并按撤销。', '原句和来源可见，点击能跳回原文章，撤销恢复词条与语境。', async ({ page: p, check }) => {
  await read(p);
  const expectedHash = await p.eval(() => location.hash);
  await save(p, 'memory');
  await route(p, 'words', '词本');
  await p.click('.word-headword', 'memory');
  const context = await p.waitText('.context-sentence', 'memory');
  await p.click('.context-source');
  await p.waitText('.article-title', sampleTitle);
  const actualHash = await p.eval(() => location.hash);
  check('来源句与返回', expectedHash === actualHash && context.includes('Psychologists'), { context, actualHash });
  await route(p, 'words', '词本');
  await p.click('[aria-label="从词本移除 memory"]');
  await p.wait('.undo-btn');
  check('移除成功', (await p.records('words')).length === 0, await p.text('.undo-toast'));
  await p.click('.undo-btn');
  await p.waitText('.word-headword', 'memory');
  const records = await p.records('words');
  check('撤销恢复数据', records.length === 1 && records[0].contexts.length === 1, records.map((r) => [r.word, r.contexts.length]));
});

add('H01', '收藏三词，Space 翻面，按 1、2、3 评分完成。拨时后一词重新评分为 4。', '初始 3 条、可查看四个间隔，评分后逐条减少，完成显示下次到期，首页与角标同步，未来再次到期。', async ({ page: p, check }) => {
  await p.clock('2026-11-18T10:00:00+08:00');
  await read(p);
  for (const word of sampleTerms) await save(p, word);
  let current = await dashboard(p);
  check('评分前待复习', rubric(current, '待复习') === 3, current['待复习']);
  await route(p, 'review', '复习');
  await p.wait('.review-card');
  check('初始队列与角标', (await p.text('.due-counter')).includes('3') && (await p.text('.pill-nav a[href="#/review"] .count')) === '3', await p.text('.due-counter'));
  const history = [];
  for (let rating = 1; rating <= 3; rating++) {
    const word = await p.text('.review-card .hw');
    await p.key(' ');
    await p.wait('.rating-grid');
    const intervals = await p.eval(() => [...document.querySelectorAll('.rate-interval')].map((el) => el.innerText.trim()));
    check('Space 和四个评分间隔 ' + word, intervals.length === 4 && intervals.every((x) => /\d/.test(x)), intervals);
    await p.key(String(rating));
    if (rating < 3) await p.waitText('.due-counter', String(3 - rating));
    else await p.wait('.done-card');
    history.push({ word, rating, remaining: await p.text('.due-counter') });
  }
  const done = await p.text('.done-card');
  check('完成与下次到期', done.includes('复习了 3 个词') && done.includes('下一次复习时间'), { history, done });
  current = await dashboard(p);
  check('首页与角标归零', rubric(current, '待复习') === 0 && !await p.query('.pill-nav a[href="#/review"] .count'), current['待复习']);
  await p.clock('2027-05-18T10:00:00+08:00', 'review');
  await p.waitText('.due-counter', '3');
  check('未来重新到期', (await p.text('.due-counter')).includes('3'), await p.text('.due-counter'));
  await p.key(' ');
  await p.wait('.rating-grid');
  await p.key('4');
  await p.waitText('.due-counter', '2');
  check('按 4 评分', (await p.text('.due-counter')).includes('2'), await p.text('.due-counter'));
});

add('I01', '将浏览器时间设在周六，阅读并收藏。调整目标，拨过日界、再读并拨过周一。', '阅读量、连续阅读和新词准确累积，目标环更新。午夜仅归零今日，周一归零本周，历史仍保留。', async ({ page: p, check }) => {
  await p.clock('2026-11-21T23:55:00+08:00');
  await read(p);
  await save(p, 'memory');
  await readUntilDwell(p, 3);
  const sat = await dashboard(p);
  check('周六阅读和收藏', positive(sat) > 0 && rubric(sat, '连续阅读') === 1 && rubric(sat, '本周新词') === 1 &&
    number(sat.week) === positive(sat), sat);
  await route(p, 'settings', '设置');
  await p.click('.goal-chips button', '500 词');
  const goal = await dashboard(p);
  check('目标环及分母', goal['今日目标'].sub.includes('/ 500') &&
    goal['今日目标'].ring !== sat['今日目标'].ring, goal['今日目标']);
  await p.clock('2026-11-22T00:05:00+08:00');
  const midnight = await dashboard(p);
  check('跨午夜今天归零且本周保留', positive(midnight) === 0 && rubric(midnight, '连续阅读') === 1 &&
    rubric(midnight, '本周新词') === 1 && number(midnight.week) === number(sat.week), midnight);
  await importText(p, longText, 'Sunday coastal reading');
  await readUntilDwell(p, 2);
  const sunday = await dashboard(p);
  check('周日继续累积', positive(sunday) > 0 && rubric(sunday, '连续阅读') === 2 &&
    number(sunday.week) === number(sat.week) + positive(sunday), sunday);
  await p.clock('2026-11-23T00:01:00+08:00');
  const monday = await dashboard(p);
  const days = await p.records('readingDays');
  check('周一周数据归零且历史保留', positive(monday) === 0 && number(monday.week) === 0 &&
    rubric(monday, '本周新词') === 0 && rubric(monday, '连续阅读') === 2 && days.length === 2, { monday, days });
});

add('J01', '逐个切换晨雾、书房、薄荷、晴紫，刷新捕获第一个动画帧。', '配色立即切换并持久化，首帧已应用所选主题。', async ({ page: p, check }) => {
  await route(p, 'settings', '设置');
  const states = [];
  for (const [label, id] of [['晨雾', 'mist'], ['书房', ''], ['薄荷', 'mint'], ['晴紫', 'violet']]) {
    await p.click('.theme-btn', label);
    const state = await p.eval(() => ({
      theme: document.documentElement.dataset.theme, stored: localStorage.getItem('lo.theme'),
      active: document.querySelector('.theme-btn[aria-pressed=true] .theme-name').innerText,
      paper: getComputedStyle(document.documentElement).getPropertyValue('--paper').trim()
    }));
    states.push(state);
    check('即时配色 ' + label, state.theme === id && state.stored === id && state.active === label, state);
  }
  await p.send('Page.reload');
  await p.waitText('h1', '设置');
  const firstFrame = await until(() => p.eval(() => self.fullQa.firstFrame), '首帧主题');
  check('主题刷新和首帧', firstFrame.theme === 'violet' &&
    new Set(states.map((x) => x.paper)).size === 4 && await p.eval(() => document.documentElement.dataset.theme) === 'violet', firstFrame);
});

function colorReadability() {
  const heading = document.querySelector('main h1');
  if (!heading) return null;
  const css = getComputedStyle(document.documentElement);
  const probe = document.createElement('span');
  probe.style.color = 'var(--paper)';
  document.body.append(probe);
  const fg = getComputedStyle(heading).color;
  const bg = getComputedStyle(probe).color;
  probe.remove();
  const luma = (rgb) => {
    const values = rgb.match(/\d+(?:\.\d+)?/g).slice(0, 3).map((x) => {
      const t = Number(x) / 255;
      return t <= 0.04045 ? t / 12.92 : ((t + 0.055) / 1.055) ** 2.4;
    });
    return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
  };
  const values = [luma(fg), luma(bg)].sort((a, b) => b - a);
  return { heading: heading.innerText, fg, bg, paper: css.getPropertyValue('--paper').trim(),
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    contrast: Number(((values[0] + 0.05) / (values[1] + 0.05)).toFixed(2)),
    horizontalOverflow: document.documentElement.scrollWidth > innerWidth };
}

add('J02', '模拟深色系统主题，查看书架、词本、复习、设置、阅读、导入页。', '各页正文可见，标题与纸面配色清晰，无横向溢出。', async ({ page: p, check, evidence }) => {
  await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  for (const [hash, title] of [['', '今天读点什么'], ['words', '词本'], ['review', '复习'], ['settings', '设置'], ['read', sampleTitle], ['import', '正在接收文章']]) {
    if (hash === 'read') await read(p);
    else if (hash === '') await home(p);
    else if (hash === 'import') { await p.app(hash); await p.waitText('main h1', title); }
    else await route(p, hash, title);
    await sleep(280);
    const actual = await p.eval(colorReadability);
    check('深色 ' + (hash || 'library'), actual?.dark && actual.contrast >= 4.5 && !actual.horizontalOverflow, actual);
    await p.shot(evidence('dark-' + (hash || 'library')));
  }
});

add('J03', '注入两种系统音色，检查英文列表并试听，再检查书签生成地址。', '英文音色可选择，试听调用 SpeechSynthesis，书签指向当前应用的导入页。', async ({ page: p, check }) => {
  await route(p, 'settings', '设置');
  await p.wait('#voice-select option[value="fixture-en"]');
  const choices = await p.eval(() => [...document.querySelectorAll('#voice-select option')].map((el) => el.innerText.trim()));
  check('可选英文音色', choices.some((x) => x.includes('Fixture English')) && !choices.some((x) => x.includes('Fixture Mandarin')), choices);
  await p.click('#voice-heading ~ * button, .voice-controls button', '试听');
  const speech = await until(() => p.eval(() => self.fullQa.speech.find((entry) => entry.name === 'speak')), '试听调用');
  check('试听', speech.voice === 'fixture-en' && speech.text.includes('Reading'), speech);
  const bookmarklet = await p.eval(() => document.querySelector('a[href^="javascript:"]').getAttribute('href'));
  check('书签地址与发送协议', bookmarklet.startsWith('javascript:') && bookmarklet.includes(origin + '/#/import') &&
    bookmarklet.includes('learningos:import'), bookmarklet.slice(0, 220));
}, { speech: true });

add('K01', '朗读、暂停、继续、调速、停止，再朗读后离开阅读页。', '调用 speak，当前段落高亮，pause/resume/cancel 和语速正确，离页取消。', async ({ page: p, check }) => {
  await read(p);
  await p.eval(async () => { await document.fonts.ready; });
  await sleep(320);
  const speech = () => p.eval(() => self.fullQa.speech);
  await p.click('.tts-toggle-btn');
  await sleep(450);
  const first = (await speech()).find((x) => x.name === 'speak');
  const highlight = await p.eval(() => [...(CSS.highlights.get('lo-reading') ?? [])].map((r) => r.toString().slice(0, 65)));
  const playingState = await p.eval(() => ({
    button: document.querySelector('.tts-toggle-btn')?.innerText,
    highlighted: document.querySelector('.is-reading')?.dataset.blockIndex,
    error: document.querySelector('.tts-error')?.innerText
  }));
  check('开始朗读和高亮', first?.rate === 1 && playingState.highlighted === '0' && highlight.length === 1,
    { first, highlight, playingState, calls: await speech() });
  if (playingState.button !== '暂停') {
    check('暂停、继续、调速、停止及离页', false, '无法进入持续朗读态，未能执行这些后续操作');
    return;
  }
  await p.click('.tts-toggle-btn');
  await p.waitText('.tts-toggle-btn', '继续');
  await p.click('.tts-toggle-btn');
  await p.waitText('.tts-toggle-btn', '暂停');
  check('暂停与继续', (await speech()).some((x) => x.name === 'pause') && (await speech()).some((x) => x.name === 'resume'), await speech());
  await p.click('.rate-pill', '1.2');
  const latest = await until(() => p.eval(() => self.fullQa.speech.findLast((x) => x.name === 'speak' && x.rate === 1.2)), '1.2 倍语速');
  check('语速切换', latest.rate === 1.2, latest);
  await p.click('[aria-label="停止朗读"]');
  await until(async () => !await p.query('.is-reading'), '停止高亮');
  check('停止', (await speech()).at(-1).name === 'cancel', (await speech()).at(-1));
  await p.click('.tts-toggle-btn');
  const count = (await speech()).filter((x) => x.name === 'cancel').length;
  await p.click('[aria-label="返回书架"]');
  await home(p);
  const after = (await speech()).filter((x) => x.name === 'cancel').length;
  check('离开阅读页取消朗读', after === count + 1, { before: count, after });
}, { speech: true });

add('L01', '保存词条、完成一次复习、留下阅读记录和设置，退出浏览器并使用原用户目录重启。', '重新打开可读出相同词条、FSRS 到期时间、阅读记录、主题和本地假 AI 设置。', async (ctx) => {
  let p = ctx.page;
  await read(p);
  await save(p, 'memory');
  await readUntilDwell(p, 3);
  await route(p, 'review', '复习');
  await p.wait('.review-card');
  await p.key(' ');
  await p.wait('.rating-grid');
  await p.key('3');
  await p.wait('.done-card');
  await configureAi(p);
  await p.click('.theme-btn', '薄荷');
  async function snapshot(p) {
    const words = (await p.records('words')).map((w) => ({ word: w.word, due: w.srs.due, contexts: w.contexts.length }));
    const reading = await p.records('readingRecords');
    const settings = await p.eval(() => ({
      theme: document.documentElement.dataset.theme,
      ai: JSON.parse(localStorage.getItem('lo.ai') ?? 'null')
    }));
    return { words, reading, settings };
  }
  const before = await snapshot(p);
  p = await ctx.reopen();
  await home(p);
  const after = await snapshot(p);
  ctx.check('关闭浏览器后持久化', before.words[0]?.word === 'memory' && before.words[0].due > Date.now() &&
    before.reading.length > 0 && before.settings.theme === 'mint' && before.settings.ai?.apiKey === 'test-key' &&
    JSON.stringify(before) === JSON.stringify(after), {
      words: after.words, records: after.reading, theme: after.settings.theme,
      ai: { baseUrl: after.settings.ai?.baseUrl, model: after.settings.ai?.model, hasKey: !!after.settings.ai?.apiKey }
    });
}, { persistent: true });

async function tabTo(p, selector, attempts = 45) {
  for (let i = 0; i <= attempts; i++) {
    const item = await p.eval((selector) => {
      const el = document.activeElement;
      if (!el?.matches(selector)) return null;
      const css = getComputedStyle(el);
      return { focused: el.getAttribute('aria-label') ?? el.innerText, focusVisible: el.matches(':focus-visible'),
        outline: [css.outlineStyle, css.outlineWidth, css.outlineColor], shadow: css.boxShadow };
    }, selector);
    if (item) return item;
    await p.key('Tab');
  }
  return null;
}

add('M01', '用键盘打开文章、聚焦正文，逐词和换段，查词后关闭词卡，回到书架并切到词本。', '正文焦点可见，方向键移动词光标，Enter 打开选中词，Esc 关闭词卡并还原原词焦点。', async ({ page: p, check, evidence }) => {
  await home(p);
  const focus = await tabTo(p, '.shelf button:has(h3)');
  check('键盘聚焦书封并显示焦点', focus?.focusVisible && (focus.outline[0] !== 'none' || focus.shadow !== 'none'), focus);
  if (!focus) throw new Error('Tab 未到达示例文章');
  await p.shot(evidence('focus'));
  await p.key('Enter');
  await p.waitText('.article-title', sampleTitle);
  check('键盘打开文章', true, await p.text('.article-title'));
  const prose = await tabTo(p, 'article.reader-article', 22);
  check('正文可聚焦且有可见焦点', prose?.focusVisible && prose.outline[0] !== 'none' && parseFloat(prose.outline[1]) > 0, prose);
  if (!prose) throw new Error('Tab 未到达阅读正文');
  const cursor = () => p.eval(() => {
    const range = [...(CSS.highlights.get('lo-kb-word') ?? [])][0];
    if (!range) return null;
    return {
      word: range.toString(),
      block: Number(range.startContainer.parentElement.closest('[data-block-index]')?.dataset.blockIndex),
      offset: range.startOffset,
      focused: document.activeElement?.matches('article.reader-article') ?? false,
      announcement: document.querySelector('.reader-page [aria-live="polite"][aria-atomic="true"]')?.textContent.trim()
    };
  });
  const first = await cursor();
  const hint = await p.text('.kb-hint');
  check('初始词光标、播报区域与操作提示', first?.word && first.announcement?.includes(first.word) && hint.includes('Enter'), { first, hint });
  await p.key('ArrowRight');
  const right = await cursor();
  await p.key('ArrowLeft');
  const left = await cursor();
  await p.key('ArrowDown');
  const down = await cursor();
  await p.key('ArrowUp');
  const up = await cursor();
  check('方向键逐词和换段', first && right?.block === first.block && right.offset > first.offset &&
    left?.offset === first.offset && down?.block === first.block + 1 && down.offset === 0 &&
    up?.block === first.block && up.offset === 0, { first, right, left, down, up });
  await p.key('ArrowRight');
  const selected = await cursor();
  await p.key('Enter');
  await p.wait('#word-card-headword');
  const sense = await p.waitText(wordDialog + ' .senses', '读');
  const headword = await p.text('#word-card-headword');
  const card = await p.text(wordDialog);
  check('仅键盘查词', selected?.word && (headword.toLowerCase() === selected.word.toLowerCase() ||
    card.includes('由 ' + selected.word + ' 变形而来')), { selected, headword, sense });
  await p.shot(evidence('keyboard-card'));
  await p.key('Escape');
  await until(async () => !await p.query(wordDialog), '键盘 Esc 关闭');
  const restored = await cursor();
  check('Esc 后回到原词焦点', restored?.focused && restored.word === selected?.word && restored.offset === selected?.offset, restored);
  await p.shot(evidence('keyboard-restored'));
  const back = await tabTo(p, '[aria-label="返回书架"]', 30);
  if (!back) throw new Error('Tab 未到达返回书架按钮');
  await p.key('Enter');
  await p.wait('#quick-import-input');
  const menu = await tabTo(p, '.pill-nav a[href="#/words"]');
  if (!menu) throw new Error('Tab 未到达词本导航');
  await p.key('Enter');
  await p.waitText('main .page-title', '词本');
  check('键盘导航切页', true, { back, menu });
}, { owner: '界面', severity: '中' });

function themeContrast() {
  const probe = document.createElement('span');
  document.body.append(probe);
  const color = (token) => {
    probe.style.color = 'var(' + token + ')';
    return getComputedStyle(probe).color;
  };
  const luminance = (rgb) => {
    const channels = rgb.match(/\d+(?:\.\d+)?/g).slice(0, 3).map((value) => {
      const t = Number(value) / 255;
      return t <= 0.04045 ? t / 12.92 : ((t + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  };
  const pairs = [
    ['--ink-2', '--paper'], ['--ink-3', '--card'], ['--ink-3', '--paper'], ['--ink-3', '--green-wash'],
    ['--brass-ink', '--card'], ['--green-800', '--green-wash'], ['--green-700', '--paper-2'], ['--btn-fg', '--btn-bg']
  ];
  const ratios = pairs.map(([fg, bg]) => {
    const foreground = color(fg);
    const background = color(bg);
    const a = luminance(foreground);
    const b = luminance(background);
    return { fg, bg, foreground, background, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
  });
  probe.remove();
  return {
    theme: document.documentElement.dataset.theme,
    mode: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    ratios
  };
}

function rgbChannels(color) {
  return color.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/)?.slice(1).map(Number);
}

function contrastRatio(foreground, background) {
  const luminance = (channels) => channels.reduce((sum, channel, index) => {
    const value = channel / 255;
    const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][index];
  }, 0);
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

async function controlContrast(p, selector) {
  const sample = await p.eval(async (selector) => {
    const el = document.querySelector(selector);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    await Promise.allSettled(el.getAnimations().map((animation) => animation.finished));
    const style = getComputedStyle(el);
    return { text: el.innerText, hovered: el.matches(':hover'), foreground: style.color, background: style.backgroundColor };
  }, selector);
  const fg = rgbChannels(sample.foreground);
  const bg = rgbChannels(sample.background);
  return { ...sample, ratio: fg && bg ? contrastRatio(fg, bg) : null };
}

async function shelfCountPixelContrast(p, selector) {
  const probe = await p.eval((selector) => {
    const el = document.querySelector(selector);
    if (!el || !/^\d+\s*篇$/.test(el.innerText.trim())) return null;
    const { color, textShadow, opacity } = getComputedStyle(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    const { top, right, bottom, left } = range.getBoundingClientRect();
    if (textShadow !== 'none' || opacity !== '1' || top < 0 || left < 0 || right > innerWidth || bottom > innerHeight) return null;
    const rect = { x: Math.ceil(left), y: Math.ceil(top), right: Math.floor(right), bottom: Math.floor(bottom) };
    if (rect.x >= rect.right || rect.y >= rect.bottom) return null;
    const originalColor = el.style.getPropertyValue('color');
    const originalPriority = el.style.getPropertyPriority('color');
    el.style.setProperty('color', 'transparent', 'important');
    return { color, rect, originalColor, originalPriority, width: innerWidth, height: innerHeight };
  }, selector);
  if (!probe) return null;
  const samples = [];
  try {
    const foreground = rgbChannels(probe.color);
    if (!foreground) return null;
    for (let frame = 0; frame < 3; frame++) {
      const shot = await p.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      const pixels = await p.eval(async (base64, bounds) => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + base64;
        await image.decode();
        if (image.width !== bounds.width || image.height !== bounds.height) return [];
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const { x, y, right, bottom } = bounds.rect;
        const data = context.getImageData(x, y, right - x, bottom - y).data;
        const palette = new Set();
        for (let i = 0; i < data.length; i += 4) palette.add(data[i] * 65536 + data[i + 1] * 256 + data[i + 2]);
        return [...palette];
      }, shot.data, probe);
      if (!pixels.length) return null;
      const ratios = pixels.map((pixel) => contrastRatio(foreground, [pixel >> 16, (pixel >> 8) & 255, pixel & 255]));
      samples.push(Math.min(...ratios));
      if (frame < 2) await sleep(90);
    }
    return { foreground: probe.color, samples, minimum: Math.min(...samples) };
  } finally {
    await p.eval((selector, originalColor, originalPriority) => {
      const el = document.querySelector(selector);
      if (originalColor) el.style.setProperty('color', originalColor, originalPriority);
      else el.style.removeProperty('color');
    }, selector, probe.originalColor, probe.originalPriority);
  }
}

async function reviewAxeFindings(p, violations) {
  const disposition = [];
  for (const { id, impact, nodes } of violations) {
    if (!['critical', 'serious'].includes(impact)) continue;
    for (const { target } of nodes) {
      let evidence;
      if (id === 'color-contrast' && target.length === 1 && target[0] === '.os') {
        const logotype = await p.eval(() => {
          const mark = document.querySelector('.os');
          const link = mark?.closest('a.logo');
          return mark?.innerText.trim() === 'OS' && link?.innerText.replace(/\s+/g, ' ').trim() === 'Learning OS' &&
            link.getAttribute('href') === '#/';
        });
        if (logotype) evidence = { method: 'WCAG 2.2 SC 1.4.3 logotype exception' };
      } else if (id === 'color-contrast' && target.length === 1 && target[0] === '.section-heading > small') {
        const sampled = await shelfCountPixelContrast(p, target[0]);
        if (sampled?.minimum >= 4.5) evidence = { method: 'rendered-background-pixels', ...sampled };
      }
      disposition.push({ id, impact, target, resolved: !!evidence, evidence });
    }
  }
  return disposition;
}

add('M02', '在八种配色组合扫描五页，核对篇数标注和词条标签，测量收藏前后按钮的默认和悬停色值。', '适用的文字对比度至少 4.5∶1，页面无未解决的 serious 或 critical 级别违规。', async ({ page: p, check, cache, evidence }) => {
  const engine = await axeSource(cache);
  for (const mode of ['light', 'dark']) {
    await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] });
    for (const [name, id] of [['晨雾', 'mist'], ['书房', ''], ['薄荷', 'mint'], ['晴紫', 'violet']]) {
      await route(p, 'settings', '设置');
      await p.click('.theme-btn', name);
      const theme = await p.eval(themeContrast);
      const combination = (id || 'study') + '-' + mode;
      check('色对 ' + combination, theme.theme === id && theme.mode === mode && theme.ratios.every(({ ratio }) => ratio >= 4.5), theme);
      for (const [hash, label] of [['settings', '设置'], ['', '书架'], ['words', '词本'], ['review', '复习'], ['read', '阅读']]) {
        if (hash === 'read') await read(p);
        else if (!hash) await home(p);
        else if (hash !== 'settings') await route(p, hash, label);
        await p.eval(async () => { await document.fonts.ready; });
        await sleep(325);
        if (!await p.eval(() => !!self.axe?.run)) await p.js(engine + '\n;void 0;');
        const result = await p.eval(async () => {
          const data = await self.axe.run();
          const findings = (rule) => ({
            id: rule.id, impact: rule.impact,
            nodes: rule.nodes.map((node) => ({ target: node.target, summary: node.failureSummary }))
          });
          return {
            version: data.testEngine.version, passedRules: data.passes.length,
            violations: data.violations.map(findings),
            incompleteContrast: data.incomplete.filter((rule) => rule.id === 'color-contrast').map(findings)
          };
        });
        const disposition = await reviewAxeFindings(p, result.violations);
        const passed = disposition.every(({ resolved }) => resolved);
        check('axe ' + combination + ' ' + label, passed, { ...result, disposition });
        if (!hash || !passed) await p.shot(evidence(combination + '-' + (hash || 'library')));
      }
      await home(p);
      const unsavedButton = '.entry-btn:not(.is-saved)';
      const savedButton = '.entry-btn.is-saved:not(:disabled)';
      await p.wait(unsavedButton);
      await p.eval(async () => { await document.fonts.ready; });
      await sleep(325);
      await p.pointer('mouseMoved', { x: 6, y: 6 });
      await p.point(unsavedButton);
      const uncollected = await controlContrast(p, unsavedButton);
      const tag = await controlContrast(p, '.entry-tab');
      await p.pointer('mouseMoved', await p.point(unsavedButton));
      await p.wait(unsavedButton + ':hover');
      const uncollectedHover = await controlContrast(p, unsavedButton);
      if (uncollectedHover.ratio < 4.5) await p.shot(evidence(combination + '-entry-hover'));
      await p.click(unsavedButton);
      await p.wait(savedButton);
      await p.pointer('mouseMoved', await p.point(savedButton));
      await p.wait(savedButton + ':hover');
      const collectedHover = await controlContrast(p, savedButton);
      await p.pointer('mouseMoved', { x: 6, y: 6 });
      const collected = await controlContrast(p, savedButton);
      check('书架控件默认态 ' + combination, !uncollected.hovered && !collected.hovered &&
        [uncollected, collected, tag].every(({ ratio }) => ratio >= 4.5),
        { uncollected, collected, tag });
      check('书架按钮悬停态 ' + combination, uncollectedHover.hovered && collectedHover.hovered &&
        [uncollectedHover, collectedHover].every(({ ratio }) => ratio >= 4.5), { uncollectedHover, collectedHover });
      await p.shot(evidence(combination + '-entry-saved'));
      await route(p, 'words', '词本');
      await p.click('button[aria-label^="从词本移除 "]');
      await until(async () => (await p.records('words')).length === 0, '清理测试收藏');
    }
  }
}, { owner: '界面', severity: '中' });

add('N01', '书架前台空闲采样 10 秒。', '记录实际帧率、长任务和渲染主线程忙碌比例。', async ({ page: p, check }) => {
  await home(p);
  await sleep(450);
  await p.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await p.send('Performance.getMetrics')).metrics.map((item) => [item.name, item.value]));
  const before = await metrics();
  const sample = await p.eval(() => new Promise((resolve) => {
    const start = performance.now();
    const initial = !document.hidden;
    const long = [];
    const observer = new PerformanceObserver((list) => long.push(...list.getEntries().map((e) => e.duration)));
    observer.observe({ entryTypes: ['longtask'] });
    let frames = 0;
    function next() {
      frames++;
      const elapsed = performance.now() - start;
      if (elapsed < 10000) requestAnimationFrame(next);
      else { observer.disconnect(); resolve({ elapsed, frames, long, initial, final: !document.hidden }); }
    }
    requestAnimationFrame(next);
  }));
  const after = await metrics();
  const fps = sample.frames * 1000 / sample.elapsed;
  const cpu = (after.TaskDuration - before.TaskDuration) / (after.Timestamp - before.Timestamp) * 100;
  check('首页 10 秒性能采样', sample.initial && sample.final && Number.isFinite(cpu) && fps > 0, {
    ms: Math.round(sample.elapsed), fps: Number(fps.toFixed(1)), cpuPercent: Number(cpu.toFixed(2)), longTasks: sample.long
  });
});

add('N02', '从文件输入导入官方 arXiv ResNet PDF。', '进入阅读页，标题正确并记录页面解析耗时。', async ({ page: p, check, cache }) => {
  const file = await resnet(cache);
  await home(p);
  const start = performance.now();
  await p.file(file);
  const title = await p.waitText('.article-title', 'Deep Residual Learning', 10000);
  const blocks = await p.eval(() => document.querySelectorAll('[data-block-index]').length);
  check('真实 PDF', blocks > 100, { title, blocks, ms: Math.round(performance.now() - start) });
});

add('N03', '按 tools/accept.mjs 的入口引用与 gzip 方式测量生产构建。', '首屏 JS 不超过 90 kB gzip。', async ({ check, bundle }) => {
  check('首屏 gzip 字节数', bundle.bytes > 0 && bundle.bytes <= 90000, bundle);
});

add('N04', '各路由预热后反复切页 20 次，每 5 次记录一次主动 GC 后 JS 堆。', '记录堆内存趋势，没有持续上升的迹象。', async ({ page: p, check }) => {
  await home(p);
  const stages = [['words', '词本'], ['review', '复习'], ['settings', '设置'], ['', '']];
  // Warm each lazy route twice so first-use allocations cannot skew the baseline.
  for (const [hash, label] of [...stages, ...stages]) {
    if (hash) await route(p, hash, label);
    else await home(p);
  }
  await p.send('HeapProfiler.enable');
  const sample = async (switches) => {
    await sleep(290);
    await p.send('HeapProfiler.collectGarbage');
    return { switches, usedBytes: (await p.send('Runtime.getHeapUsage')).usedSize };
  };
  const points = [await sample(0)];
  for (let i = 0; i < 20; i++) {
    const [hash, label] = stages[i % stages.length];
    if (hash) await route(p, hash, label);
    else await home(p);
    if ((i + 1) % 5 === 0) points.push(await sample(i + 1));
  }
  const drift = points.at(-1).usedBytes - points[0].usedBytes;
  const rising = points.slice(1).every((point, i) => point.usedBytes > points[i].usedBytes);
  check('切页后堆趋势', !rising || drift < 0.5 * 1024 * 1024, { points, drift, rising });
});

registerM6(add, { home, route, read, configureAi, beginTranslation, sampleTitle, wordDialog });

add('O01', '汇总当前浏览器 A–N 和 P–R 应用页面的未捕获异常。', 'CDP Runtime.exceptionThrown 为 0 条。', async ({ check, browserExceptions }) => {
  check('全程未捕获错误', browserExceptions.length === 0, browserExceptions);
}, { noTab: true });
