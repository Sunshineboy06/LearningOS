import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { build } from 'vite';
import { origin, until } from './full-browser.mjs';
import { aiUrl } from './full-fixtures.mjs';

const polishCases = [];
function add(id, operation, expected, run, options = {}) {
  polishCases.push({ id, operation, expected, run, options });
}
export { polishCases };

const paragraphs = [
  'Researchers photograph the changing coastline at dawn and compare each image with notes from the previous visit.',
  'The notebooks record tides, recent storms and the positions of the wooden stakes placed along the shore.',
  'Careful measurements let volunteers distinguish temporary changes in the sand from lasting signs of erosion.'
];
const title = 'A coast in pictures';
const picturePage = (base) => '<!doctype html><meta charset="utf-8"><title>' + title + '</title><main><article><h1>' + title + '</h1>' +
  paragraphs.map((p, i) => `<figure><picture><source srcset="${base}/image/${i}-large"><img src="${base}/image/${i}" alt="Coastline photograph"></picture></figure><p>${p}</p>`).join('') +
  `<iframe src="${base}/frame"></iframe></article></main>`;

export async function preparePolish(directory, outDir) {
  const assetRequests = [];
  const server = createServer((request, response) => {
    if (request.url === '/article') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(picturePage(base));
    } else if (request.method === 'POST' && request.url === '/v1/chat/completions') {
      request.resume();
      const exercise = { kind: 'choice', prompt: 'What did the volunteers record?', options: ['recent storms', 'mountain heights'], answer: 0 };
      const content = JSON.stringify({ exercises: [exercise, exercise, exercise] });
      const valid = request.headers.authorization === 'Bearer test-key';
      response.writeHead(valid ? 200 : 401, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(valid ? { choices: [{ message: { content } }] } : { error: { message: 'fixture HTTP 401' } }));
    } else {
      assetRequests.push(request.url);
      response.writeHead(404, { 'Cache-Control': 'no-store' }).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const close = () => {
    server.closeAllConnections();
    return new Promise((done) => server.close(done));
  };
  try {
    await Promise.all([
      writeFile(join(directory, 'invalid-encoding.txt'), Buffer.from([0x46, 0x72, 0x61, 0x6e, 0xe7, 0x61, 0x69, 0x73])),
      writeFile(join(directory, 'utf16-notes.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(paragraphs.join('\r\n\r\n'), 'utf16le')])),
      writeFile(join(directory, 'picture-page.html'), picturePage(base)),
      build({ configFile: false, publicDir: false, base: './', logLevel: 'error', build: {
        outDir: join(outDir, 'polish-qa'), target: 'es2022',
        lib: { entry: resolve('scripts/e2e/polish-P1-browser-entry.ts'), formats: ['es'], fileName: () => 'core.js' }
      } })
    ]);
    return { base, assetRequests, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function home(p) {
  await p.app();
  await p.wait('.shelf h3');
}

async function article(p, content, heading) {
  await home(p);
  await p.click('.import-sub button', '带标题');
  await p.fill('#import-title', heading);
  await p.fill('#import-textarea', content);
  await p.click('.import-expanded button[type=submit]');
  await p.waitText('.article-title', heading, 10000);
}

const importCore = 'import("./polish-qa/core.js")';

async function shot(p, path) {
  // Let the route's document view transition finish before capturing its state.
  await sleep(380);
  await p.eval(async () => { await document.fonts.ready; });
  await p.shot(path);
}

add('X01', '全新配置从导航打开词本和复习，查看空状态与设置隐私入口。', '空状态说明操作，隐私页可以到达。', async ({ page: p, evidence, check }) => {
  await home(p);
  await shot(p, evidence('start'));
  await p.click('a[href="#/words"]');
  check('词本空状态', !!await p.waitText('main', '还没有收藏任何单词'), await p.text('main'));
  await shot(p, evidence('empty-words'));
  await p.click('a[href="#/review"]');
  check('复习空状态', !!await p.waitText('main', '词本里还没有单词'), await p.text('main'));
  await p.click('a[href="#/settings"]');
  await p.waitText('#account-section', '本机使用');
  const controls = await p.eval(() => [...document.querySelectorAll('main a, main button')].map((el) => el.innerText.trim()));
  check('本机账号说明', (await p.text('#account-section')).includes('只保存在这台设备上'), await p.text('#account-section'));
  check('本机用户的隐私页入口', controls.some((label) => label.includes('隐私说明')), controls.filter((value) => /隐私|导出|备份/.test(value)));
  await shot(p, evidence('local-settings'));
  await p.eval(() => document.querySelector('#ai-section .privacy-note').scrollIntoView({ block: 'center' }));
  await shot(p, evidence('ai-privacy-note'));
  await p.app('privacy');
  check('隐私资料页可直接访问', !!await p.waitText('main', 'Learning OS 隐私说明'), await p.text('main'));
  await shot(p, evidence('privacy-page'));
});

add('X02', '在首页快速输入框用 Ctrl+V 粘贴三段英文并导入。', '阅读页保留段落与单词间空格。', async ({ page: p, check, evidence }) => {
  await home(p);
  await p.permissions();
  await p.click('#quick-import-input');
  await p.js('navigator.clipboard.writeText(' + JSON.stringify(paragraphs.join('\n\n')) + ')', true);
  await p.key('v', 2);
  await p.click('.import button[type=submit]');
  await p.wait('.article-title');
  const blocks = await p.eval(() => [...document.querySelectorAll('[data-block-index]')].map((el) => el.innerText));
  check('三段保留', JSON.stringify(blocks) === JSON.stringify(paragraphs), blocks);
  await shot(p, evidence('quick-paste'));
}, { owner: '界面' });

add('X03', '从文件选择器导入不是 UTF-8 的单字节 TXT。', '识别不了编码时中文说明重存步骤，书架不新增损坏文章。', async ({ page: p, fixtures, check, evidence }) => {
  await home(p);
  await p.file(join(fixtures, 'invalid-encoding.txt'));
  await p.wait('.article-title, .import-wrap [role=alert]');
  const actual = { body: await p.text('[data-block-index]'), message: await p.text('.import-wrap [role=alert]'), shelf: await p.query('.shelf') };
  await shot(p, evidence('encoding'));
  check('错误清楚且未打开乱码文章', actual.shelf && actual.message.includes('UTF-8') && !actual.body, actual);
}, { owner: '核心' });

add('X04', '导入带 BOM 的 UTF-16 文本。', '三个可读段落，标题取文件名。', async ({ page: p, fixtures, check }) => {
  await home(p);
  await p.file(join(fixtures, 'utf16-notes.txt'));
  await p.wait('.article-title, .import-wrap [role=alert]');
  const actual = await p.eval(() => [...document.querySelectorAll('[data-block-index]')].map((el) => el.innerText));
  check('UTF-16 自动解码', (await p.text('.article-title')) === 'utf16-notes' && JSON.stringify(actual) === JSON.stringify(paragraphs), actual);
}, { owner: '核心' });

add('X05', '选择含图片、picture 和 iframe 的 HTML 文件。', '只有正文和标题进入阅读页，导入阶段不请求网页的嵌入资源。', async ({ page: p, fixtures, polishFixture, check, evidence }) => {
  await home(p);
  polishFixture.assetRequests.length = 0;
  await p.file(join(fixtures, 'picture-page.html'));
  await p.waitText('.article-title', title);
  const actual = { body: await p.text('.reader-article'), resources: polishFixture.assetRequests.slice() };
  check('正文完整', paragraphs.every((value) => actual.body.includes(value)), actual.body);
  check('无嵌入资源请求', actual.resources.length === 0, actual.resources);
  await shot(p, evidence('reader'));
});

add('X06', '在不同端口的图片文章上运行设置页生成的小书签。', '常规书签握手打开导入窗，保留原文出处和正文，出处可点回。', async ({ page: p, polishFixture, browser, context, exceptions, check, evidence }) => {
  await p.app('settings');
  const link = 'a[href^="javascript:"]';
  await p.wait(link);
  const code = await p.eval((link) => document.querySelector(link).getAttribute('href').slice(11), link);
  const sourcePage = await browser.page(context, {}, []);
  let popup;
  try {
    await sourcePage.navigate(polishFixture.base + '/article');
    await sourcePage.waitText('h1', title);
    const before = new Set((await browser.control.send('Target.getTargets')).targetInfos.map((target) => target.targetId));
    await sourcePage.js(code, true);
    const opened = await until(async () => (await browser.control.send('Target.getTargets')).targetInfos.find((target) =>
      target.type === 'page' && !before.has(target.targetId) && target.browserContextId === context), '书签弹窗', 6500);
    popup = await browser.attach(opened.targetId, {}, exceptions, context);
    await popup.waitText('.article-title', title, 12000);
    const actual = await popup.eval(() => ({
      text: document.querySelector('.reader-article').innerText,
      originLabel: document.querySelector('.article-origin')?.innerText,
      links: [...document.querySelectorAll('main a')].map((el) => el.href)
    }));
    const stored = await popup.js(`(async () => (await (await ${importCore}).listArticles()).find((item) => item.title === ${JSON.stringify(title)})?.source)()`);
    check('跨源书签保留正文与出处', paragraphs.every((value) => actual.text.includes(value)) && stored === polishFixture.base + '/article', { ...actual, stored });
    check('阅读页出处可以回到原文', actual.links.includes(stored), { label: actual.originLabel, links: actual.links });
    await shot(popup, evidence('bookmarklet-reader'));
  } finally {
    popup?.close();
    sourcePage.close();
  }
});

add('X07', '粘贴共 240 段长文，在 375 px 连续滚动并查看正文末段。', '全文可达，记录节点数、滚动范围和 12 帧最长间隔。', async ({ page: p, check, evidence }) => {
  const content = Array.from({ length: 240 }, (_, index) => `Section ${index + 1}. ${paragraphs.join(' ')}`).join('\n\n');
  await p.viewport(375, 812);
  await p.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await article(p, content, 'Long coastal survey');
  const actual = await p.eval(async () => {
    await document.fonts.ready;
    const count = document.querySelectorAll('[data-block-index]').length;
    const distance = document.documentElement.scrollHeight - innerHeight;
    const raf = () => new Promise((done) => requestAnimationFrame(done));
    let previous = await raf();
    const gaps = [];
    for (let i = 1; i <= 12; i++) {
      scrollTo({ top: distance * i / 12, behavior: 'instant' });
      const next = await raf();
      gaps.push(next - previous);
      previous = next;
    }
    return { count, distance, y: scrollY, width: document.documentElement.scrollWidth, view: innerWidth,
      last: [...document.querySelectorAll('[data-block-index]')].at(-1)?.innerText.slice(0, 50), maxFrameGapMs: Math.round(Math.max(...gaps)) };
  });
  check('长文可到末段且无横向溢出', actual.count === 240 && actual.y >= actual.distance - 2 && actual.width === actual.view && actual.last.startsWith('Section 240.'), actual);
  await shot(p, evidence('last-paragraph'));
});

add('X08', '导入两段中文，没有英文单词。', '原文完整可阅读，记录缺少英文能力提示的实际表现。', async ({ page: p, check, evidence }) => {
  await article(p, '潮水带走了沙子。\n\n第二天，观察员回到海岸。', '海岸记录');
  const actual = await p.eval(() => ({
    text: document.querySelector('.reader-article').innerText,
    meta: document.querySelector('main').innerText.split('\n').filter((s) => /单词|个词|英文/.test(s)).slice(0, 8)
  }));
  check('非英文原文保留', actual.text.includes('潮水带走了沙子。') && actual.text.includes('第二天，观察员回到海岸。'), actual);
  await shot(p, evidence('non-english'));
});

add('X09', '写入 121 个测试词，再用词本搜索、展开其中一条，检查复习队列。', '显示 121 条，搜索唯一目标，重复收藏只保留一份，复习计数一致。', async ({ page: p, check, evidence }) => {
  await home(p);
  const stored = await p.js(`(async () => {
    const core = await ${importCore};
    const [sample] = await core.listArticles();
    const context = { articleId: sample.id, articleTitle: sample.title, sentence: 'The team saved field notes.' };
    const item = (word) => ({ word, senses: [{ pos: 'n.', meaning: '测试释义' }], tags: [], forms: [word] });
    for (let i = 1; i <= 121; i++) await core.saveWord(item('fixture' + i), context);
    await core.saveWord(item('FIXTURE121'), context);
    return { count: (await core.listSavedWords()).length, due: await core.dueCount(), contexts: (await core.getSavedWord('fixture121')).contexts.length };
  })()`);
  const start = performance.now();
  await p.click('a[href="#/words"]');
  await p.waitText('.page-title', '121 词');
  await until(() => p.eval(() => document.querySelectorAll('main .word-list > li').length === 121), '121 条词本记录');
  const listMs = Math.round(performance.now() - start);
  await p.fill('#word-search', 'fixture121');
  await p.click('.word-headword', 'fixture121');
  const actual = { ...stored, listMs, matches: await p.eval(() => document.querySelectorAll('main .word-list > li').length),
    context: await p.text('.context-sentence'), editable: await p.eval(() => [...document.querySelectorAll('main button')].some((el) => /编辑|修改释义/.test(el.innerText + el.getAttribute('aria-label')))) };
  check('去重、搜索、语境及复习计数', actual.count === 121 && actual.due === 121 && actual.contexts === 1 && actual.matches === 1 && actual.context.includes('field notes'), actual);
  await shot(p, evidence('large-wordbook'));
});

add('X10', '设置填入同一个本机假上游，分别测试无效假密钥和 test-key。', '失败时明确提示密钥无效，同一设置可恢复到成功。', async ({ page: p, check }) => {
  await p.app('settings');
  await p.fill('#ai-base-url', aiUrl);
  await p.fill('#ai-model', 'local-fixture');
  await p.fill('#ai-api-key', 'invalid-test-key');
  await p.click('#ai-section button', '测试连接');
  const denied = await p.waitText('#ai-section [role=alert]', '密钥无效');
  await p.fill('#ai-api-key', 'test-key');
  await p.click('#ai-section button', '测试连接');
  const success = await p.waitText('#ai-section [role=status]', '连接测试成功');
  check('401 与恢复', Boolean(denied && success), { denied, success });
});

add('X11', '把接口地址误填为相对路径后点测试连接。', '说明应填写完整的 HTTP/HTTPS 地址，页面不发出相对路径请求。', async ({ page: p, check, evidence }) => {
  await p.app('settings');
  await p.fill('#ai-base-url', 'mistyped-provider/v1');
  await p.fill('#ai-model', 'local-fixture');
  await p.fill('#ai-api-key', 'test-key');
  await p.click('#ai-section button', '测试连接');
  const notice = await until(() => p.text('#ai-section [role=alert]'), '地址错误提示');
  const recorded = await p.eval(() => performance.getEntriesByType('resource').some((entry) => entry.name.includes('/mistyped-provider/v1/chat/completions')));
  await shot(p, evidence('bad-url'));
  check('明确提示且没有实际请求', /HTTP.*地址|地址.*HTTP/i.test(notice) && !recorded, { notice, recorded });
}, { owner: '核心' });

add('X12', '导入文章并点击三个词收藏。若阅读页未接入练习，用同源测试模块调用练习 API。', '收藏词可出题；错答、改答、持久化、删除均有效。', async ({ page: p, check, evidence }) => {
  await article(p, 'Memory improves with regular effort. Retrieval helps readers remember the lesson. A dictionary explains unfamiliar words.', 'Practice field notes');
  for (const word of ['Memory', 'Retrieval', 'dictionary']) {
    await p.word(word);
    await p.click('.word-card .save-btn');
    await p.wait('.word-card .save-btn[aria-pressed=true]');
    await p.key('Escape');
    await until(async () => !await p.query('.word-card[role=dialog]'), '关闭词卡');
  }
  const visible = await p.eval(() => [...document.querySelectorAll('main button')].filter((el) => /练习|出题/.test(el.innerText)).map((el) => el.innerText.trim()));
  const actual = await p.js(`(async () => {
    const core = await ${importCore};
    const article = (await core.listArticles()).find((item) => item.title === 'Practice field notes');
    const { savedInArticle } = await core.exerciseAvailability(article.id);
    const set = await core.generateExercises(article.id, { source: 'words', kinds: ['gapfill'], count: 3 });
    const [first] = set.exercises;
    const wrong = await core.checkAnswer(set.id, first.id, ['mismatch']);
    const right = await core.checkAnswer(set.id, first.id, [first.blanks[0].answer]);
    const results = await core.listResults(set.id);
    const sets = await core.listExerciseSets(article.id);
    await core.deleteExerciseSet(set.id);
    return { savedInArticle, questions: set.exercises.length, wrong: wrong.score, right: right.score, results: results.length,
      latest: results[0].score, sets: sets.length, remainingSets: (await core.listExerciseSets(article.id)).length,
      remainingResults: (await core.listResults(set.id)).length };
  })()`);
  check('浏览器核心练习闭环', actual.savedInArticle === 3 && actual.questions === 3 && actual.wrong === 0 &&
    actual.right === 1 && actual.results === 1 && actual.latest === 1 && actual.sets === 1 &&
    actual.remainingSets === 0 && actual.remainingResults === 0, { ...actual, visible });
  await shot(p, evidence('practice-reader'));
});

add('X13', '以应用内存账号夹具登录，打开隐私说明，退出选保留本机数据。', '可以登录并退出，书架与词本保留。', async ({ page: p, check }) => {
  await home(p);
  await p.js(`(async () => {
    const core = await ${importCore};
    await core.saveWord({word:'retention', senses:[{pos:'n.',meaning:'保持'}],tags:[],forms:['retention']},{sentence:'Retention matters.'});
    localStorage.setItem('lo.dev.fakeAccount', '1');
  })()`);
  await p.send('Page.reload');
  await p.wait('.shelf h3');
  await p.click('a[href="#/settings"]');
  await p.click('#account-section button', '登录');
  await p.fill('#account-login-username', 'polish_local');
  await p.fill('#account-login-password', 'test-key');
  await p.click('#account-section button[type=submit]', '登录');
  await p.waitText('#account-section', '已开启多设备云端同步');
  await p.click('#account-section a[href="#/privacy"]');
  await p.waitText('main', 'Learning OS 隐私说明');
  await p.app('settings');
  await p.click('#account-section button', '退出登录');
  await p.click('[role=dialog] button', '保留本机数据并退出');
  await p.waitText('#account-section', '本机学习数据已保留');
  await p.click('a[href="#/words"]');
  check('退出后保留词条', !!await p.waitText('.word-headword', 'retention'), await p.text('.word-headword'));
  await p.click('a[href="#/"]');
  check('退出后保留示例', !!await p.wait('.shelf h3'), await p.text('.shelf h3'));
});

add('X14', '通过浏览器原生语音列表试播示例文章。', '记录当前系统是否有英文语音及朗读控件反馈。', async ({ page: p, check, evidence }) => {
  await home(p);
  await p.click('.shelf button:has(h3)');
  await p.wait('[data-block-index]');
  const native = await p.eval(() => ({ supported: !!globalThis.speechSynthesis,
    englishVoices: globalThis.speechSynthesis?.getVoices().filter((voice) => /^en\b/i.test(voice.lang)).map((voice) => voice.name) }));
  await p.click('button[aria-label^="朗读文章"]');
  await until(() => p.eval(() => speechSynthesis.speaking || document.querySelector('main [role=alert]')?.innerText), '语音反馈', 2500).catch(() => {});
  const feedback = await p.text('main [role=alert]');
  const speaking = await p.eval(() => speechSynthesis.speaking);
  check('原生语音可观测反馈', native.supported && (speaking || !!feedback), { ...native, speaking, feedback });
  await shot(p, evidence('native-voice'));
});

add('X15', '按 zlib level 6 复核生产入口脚本。', '入口 JS gzip 不超过 85,000 B。', async ({ check, bundle }) => {
  check('gzip ≤ 85,000 B', bundle.bytes <= 85000, bundle);
});

add('X16', '对照设置页 AI 数据说明与隐私页。', '两处均说明部分请求会由同源服务转发。', async ({ page: p, check, evidence }) => {
  await p.app('settings');
  const note = await p.waitText('#ai-section .privacy-note', 'API Key');
  await p.eval(() => document.querySelector('#ai-section .privacy-note').scrollIntoView({ block: 'center' }));
  await shot(p, evidence('settings-copy'));
  await p.app('privacy');
  const notice = await p.waitText('main', '服务器转发');
  check('AI 路由说明一致', /转发/.test(note), { note, privacy: notice.split('\n').find((line) => line.includes('服务器转发')) });
}, { owner: '界面' });

add('X17', '连续导入两篇文章，再逐一删除直到书架为空，刷新。', '默认按导入时间倒序；空状态可再导入，刷新后不再补回已删除的示例。', async ({ page: p, check, evidence }) => {
  await article(p, paragraphs[0], 'Coastal images');
  await article(p, paragraphs[1], 'Coastal notebooks');
  await home(p);
  await until(() => p.eval(() => document.querySelectorAll('.shelf h3').length === 3), '书架包含三篇文章');
  const actual = await p.eval(() => [...document.querySelectorAll('.shelf h3')].map((el) => el.innerText));
  check('倒序显示', actual[0] === 'Coastal notebooks' && actual[1] === 'Coastal images', actual);
  for (const name of actual) {
    await p.click(`[aria-label=${JSON.stringify('删除 ' + name)}]`);
    await p.click('.book-confirm .btn-danger:enabled');
    await until(() => p.eval((name) => ![...document.querySelectorAll('.shelf h3')].some((el) => el.innerText === name), name),
      '书架删除 ' + name);
  }
  await p.waitText('[aria-label="我的书架"] .empty-state', '书架还是空的');
  await p.send('Page.reload');
  const empty = await p.waitText('[aria-label="我的书架"] .empty-state', '书架还是空的');
  check('空书架持久且可导入', await p.query('#quick-import-input'), empty);
  await shot(p, evidence('empty-library'));
});

add('X18', '配置本机假上游，在浏览器调用练习 API 生成单选题并判分。', '有效的原文选项可判分；强制返回 401 后无新题组。', async ({ page: p, polishFixture, check }) => {
  await article(p, paragraphs.join('\n\n'), 'Coastal AI exercise');
  const actual = await p.js(`(async () => {
    const core = await ${importCore};
    const article = (await core.listArticles()).find((item) => item.title === 'Coastal AI exercise');
    const settings = { baseUrl: ${JSON.stringify(polishFixture.base + '/v1')}, model: 'local-fixture' };
    core.setAiSettings({ ...settings, apiKey: 'test-key' });
    const options = { source: 'ai', kinds: ['choice'], count: 3 };
    const set = await core.generateExercises(article.id, options);
    const result = await core.checkAnswer(set.id, set.exercises[0].id, 0);
    core.setAiSettings({ ...settings, apiKey: 'invalid-test-key' });
    let denial;
    try { await core.generateExercises(article.id, options); }
    catch (error) { denial = { code: error.code, status: error.status }; }
    return { source: set.source, kinds: set.exercises.map((item) => item.kind), correct: result.correct,
      denial, sets: (await core.listExerciseSets(article.id)).length };
  })()`);
  check('假上游出题和 401', actual.source === 'ai' && actual.kinds.join() === 'choice,choice,choice' &&
    actual.correct && actual.denial?.status === 401 && actual.sets === 1, actual);
});

add('X20', '检查原生英文音色，设置此前保存的在线音色，再点击朗读。', '设置只列本地音色，旧在线偏好会回落到本机音色。', async ({ page: p, check, evidence }) => {
  await p.app('settings');
  await p.wait('#voice-select:enabled');
  const actual = await p.eval(() => {
    const english = speechSynthesis.getVoices().filter((voice) => /^en[-_]/i.test(voice.lang));
    const online = english.filter((voice) => !voice.localService);
    const select = document.querySelector('#voice-select');
    const listed = [...select.options].map((option) => option.value);
    const preference = online.find((voice) => /natural/i.test(voice.name)) ?? online[0];
    if (preference) {
      localStorage.setItem('lo.voice', preference.voiceURI);
      if (listed.includes(preference.voiceURI)) select.value = preference.voiceURI;
    }
    // Observe the voice selected by the app without forwarding the utterance to any service.
    speechSynthesis.speak = ({ voice }) => { window.polishVoice = { name: voice?.name, local: voice?.localService }; };
    select.scrollIntoView({ block: 'center' });
    return { online: online.length, local: english.length - online.length,
      visibleOnline: online.filter((voice) => listed.includes(voice.voiceURI)).length, preference: preference?.name };
  });
  await shot(p, evidence('voice-selection'));
  await home(p);
  await p.click('.shelf button:has(h3)');
  await p.wait('[data-block-index]');
  await p.click('button[aria-label^="朗读文章"]');
  const used = await until(() => p.eval(() => globalThis.polishVoice), '捕获浏览器语音调用');
  check('真实音色列表和旧偏好回落', actual.local > 0 && actual.visibleOnline === 0 && used.local === true, { ...actual, used });
}, { owner: '核心' });

add('X21', '模拟浏览器只有在线英文音色，打开文章并点击朗读。', '不把文章交给在线音色，阅读页提示添加本机英文语音。', async ({ page: p, check, evidence }) => {
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (speechSynthesis) {
      speechSynthesis.getVoices = () => [{ name: 'Fixture Online Natural', lang: 'en-US', voiceURI: 'online', localService: false }];
      window.polishSpeakCalls = 0;
      speechSynthesis.speak = () => { window.polishSpeakCalls++; };
    }
  ` });
  await home(p);
  await p.click('.shelf button:has(h3)');
  await p.wait('[data-block-index]');
  await p.click('button[aria-label^="朗读文章"]');
  const notice = await p.waitText('main [role=alert]', '本机英文语音');
  check('可见错误提示且没有发声调用', !!notice && await p.eval(() => window.polishSpeakCalls) === 0, notice);
  await shot(p, evidence('no-local-voice'));
}, { owner: '核心' });

add('X19', '汇总本轮页面异常。', '所有页面没有未捕获异常。', async ({ check, browserExceptions }) => {
  check('未捕获异常为 0', browserExceptions.length === 0, browserExceptions);
}, { noTab: true });
