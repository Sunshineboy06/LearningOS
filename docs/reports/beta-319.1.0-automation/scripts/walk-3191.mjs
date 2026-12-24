// Browser-level acceptance walk for 319.1.0 (isolated Vite + headless Chromium + seeded IndexedDB).
// Evidence screenshots and results.json are written under docs/reports/beta-319.1.0-automation/evidence.
import { newPage, sleep } from './cdp.mjs';
import {
  BASE, EVIDENCE, Recorder, makeSeededPage, waitApp, goHash, clickText, clickSel, setInput, waitText
} from './walk-lib.mjs';

const rec = new Recorder();

function freshPre(whatsNew = '319.1.0') {
  return `(() => {
    try {
      localStorage.setItem('lo.onboarding', JSON.stringify({ version: 2, done: true, path: 'course', at: Date.now() }));
      localStorage.setItem('lo.whatsNewSeen', ${JSON.stringify(whatsNew)});
      localStorage.setItem('lo.companion.enabled', '1');
      sessionStorage.setItem('lo.airIntroPlayed', '1');
    } catch (e) {}
  })();`;
}

async function freshPage(whatsNew = '319.1.0') {
  const page = await newPage({ width: 1440, height: 900 });
  await page.addPreScript(freshPre(whatsNew));
  await page.goto(BASE);
  await waitApp(page);
  return page;
}

async function clickRoleTab(page, label) {
  const ok = await page.eval(`(() => {
    const el = [...document.querySelectorAll('[role="tab"]')].find(e => (e.innerText || '').replace(/\\s+/g, ' ').includes(${JSON.stringify(label)}));
    if (!el) return false;
    el.click();
    return true;
  })()`);
  if (!ok) throw new Error(`role tab not found: ${label}`);
}

async function group(id, title, fn) {
  rec.begin(id, title);
  try {
    await fn();
  } catch (error) {
    rec.check('分组执行完成', false, String(error?.stack || error));
  }
}

// G1: version, first-launch update notes, About card, no auto home tour after closing notes.
await group('G1', '版本 319.1.0、首次更新说明与设置关于', async () => {
  const page = await freshPage('319.0.7');
  try {
    await page.waitFor(() => document.querySelector('.wn-kicker')?.textContent?.includes('319.1.0')
      || (document.body.innerText || '').includes('更新说明 · 319.1.0'), { timeout: 15000, label: 'update notes 319.1.0' });
    const text = await page.eval(`document.body.innerText`);
    rec.check('首次启动显示 319.1.0 更新说明', text.includes('更新说明 · 319.1.0') && text.includes('Ice 个人管家全面升级、记忆画像与体验整改'), 'title shown');
    const sections = ['Ice 个人管家：更快、更能干、可续接', '记忆画像与提炼', '阅读、导入与学习浏览器', '图示与文档生成', '英语 Coach 与语音', '体验整改与设置'];
    rec.check('更新说明包含六段主题', sections.every((s) => text.includes(s)), sections.join(' / '));
    await rec.shot(page, 'G1-01-update-notes');
    const clicked = await page.eval(`(() => {
      const b = document.querySelector('.wn-foot [data-autofocus]');
      if (!b) return false;
      b.click();
      return true;
    })()`);
    await sleep(900);
    const closed = await page.eval(`!document.querySelector('.wn-kicker') && !document.querySelector('.wn-sections')`);
    rec.check('确认后关闭更新说明', clicked && closed, 'closed');
    await sleep(1500);
    const tour = await page.eval(`Boolean(document.querySelector('dialog.tour-dialog[open]'))`);
    rec.check('关闭更新说明后不自动播放主页导览', !tour, `tourOpen=${tour}`);
    await goHash(page, '/settings?tab=about', 800);
    const about = await page.eval(`document.body.innerText`);
    rec.check('设置›关于显示 319.1.0 与最新更新说明', about.includes('319.1.0') && about.includes('Ice 个人管家：更快、更能干、可续接'), 'about shows 319.1.0');
    await rec.shot(page, 'G1-02-about');
  } finally {
    await page.close();
  }
});

// G2: no automatic tours on first visits; manual tour starts paused and can auto-play on demand.
await group('G2', '导览不自动弹出、手动导览默认暂停', async () => {
  const page = await freshPage('319.1.0');
  try {
    const autoOpened = [];
    for (const route of ['/today', '/spaces', '/reading', '/english', '/exam', '/footprints']) {
      await goHash(page, route, 750);
      await sleep(450);
      const open = await page.eval(`Boolean(document.querySelector('dialog.tour-dialog[open]'))`);
      if (open) autoOpened.push(route);
    }
    rec.check('首访六个一级页面不自动弹出任何导览', autoOpened.length === 0, `autoOpened=${autoOpened.join(',') || 'none'}`);
    await goHash(page, '/today', 700);
    await clickSel(page, '[data-tour="today-tour-replay"]', 0, 500);
    await page.waitFor(`() => Boolean(document.querySelector('dialog.tour-dialog[open]'))`, { timeout: 6000, label: 'manual tour opens' });
    const s1 = await page.eval(`({
      step: document.querySelector('.tour-step-count')?.textContent?.trim() || '',
      title: document.querySelector('#guide-title')?.textContent?.trim() || '',
      auto: document.querySelector('.tour-auto')?.textContent?.trim() || '',
      total: document.querySelectorAll('.tour-dot').length
    })`);
    await sleep(2200);
    const s2 = await page.eval(`({
      step: document.querySelector('.tour-step-count')?.textContent?.trim() || '',
      title: document.querySelector('#guide-title')?.textContent?.trim() || ''
    })`);
    rec.check('手动打开导览默认暂停（等待 2.2 秒不翻页）', s1.step === s2.step && s1.title === s2.title && s1.total > 1, JSON.stringify({ before: s1, after: s2 }));
    rec.check('手动导览提供「自动演示」按钮', s1.auto.includes('自动演示') && !s1.auto.includes('自动演示中'), s1.auto);
    await rec.shot(page, 'G2-01-manual-tour');
    await clickSel(page, '.tour-auto', 0, 300);
    const s3 = await page.eval(`({
      auto: document.querySelector('.tour-auto')?.textContent?.trim() || '',
      pressed: document.querySelector('.tour-auto')?.getAttribute('aria-pressed')
    })`);
    rec.check('点击「自动演示」后进入自动播放状态', s3.auto.includes('自动演示中') && s3.pressed === 'true', JSON.stringify(s3));
    await clickSel(page, '.tour-close', 0, 350);
    rec.check('可关闭手动导览', await page.eval(`!document.querySelector('dialog.tour-dialog[open]')`), 'closed');
  } finally {
    await page.close();
  }
});

// G3–G7 share one seeded page (course A/B, lessons, articles, exam plans, wrong questions).
const page = await makeSeededPage({ width: 1440, height: 900 });
const d = page.data;
try {
  // G3: Today import entry, one-time import hint, real .ppt import through file input, bookshelf.
  await group('G3', '今日页导入入口、一次性提示、老版 .ppt 导入与书架', async () => {
    await goHash(page, '/today', 750);
    await waitText(page, '接着来').catch(() => {});
    const today = await page.eval(`document.body.innerText`);
    rec.check('今日页显示「接着来」区块', today.includes('接着来'), 'today has 接着来');
    const clickedImport = await page.eval(`(() => {
      const b = [...document.querySelectorAll('button')].find((e) => (e.innerText || '').includes('添加资料 / 导入'));
      if (!b) return false;
      b.click();
      return true;
    })()`);
    await sleep(800);
    const hash1 = await page.eval(`location.hash`);
    const importText = await page.eval(`document.body.innerText`);
    rec.check('今日页「添加资料 / 导入」进入阅读导入面板', clickedImport && hash1.includes('/reading?tab=import') && importText.includes('导入资料'), hash1);
    await page.waitFor(`() => Boolean(document.querySelector('[data-import-hint]'))`, { timeout: 5000, label: 'import hint first visit' }).catch(() => {});
    const hint = await page.eval(`({
      has: Boolean(document.querySelector('[data-import-hint]')),
      key: localStorage.getItem('lo.reading.importHint.v1'),
      text: document.querySelector('[data-import-hint]')?.innerText || ''
    })`);
    rec.check('首次进入导入页显示一次性提示并记住已读', hint.has && hint.key === '1' && hint.text.includes('点右上角'), `key=${hint.key}`);
    await rec.shot(page, 'G3-01-import-hint');
    await clickText(page, '知道了', { exact: true });
    await sleep(250);
    rec.check('点「知道了」后提示立即隐藏', await page.eval(`!document.querySelector('[data-import-hint]')`), 'hidden');
    await goHash(page, '/reading', 450);
    await goHash(page, '/reading?tab=import', 600);
    rec.check('再次进入导入页不再显示提示', await page.eval(`!document.querySelector('[data-import-hint]') && localStorage.getItem('lo.reading.importHint.v1') === '1'`), 'not shown again');

    const setFile = await page.eval(`(async () => {
      const mod = await import('/src/lib/import/fixtures/legacyPpt.ts');
      const buf = mod.buildLegacyPptFixture();
      const input = document.querySelector('#reading-import-file');
      if (!input) return { ok: false, reason: 'no file input' };
      const file = new File([buf], '合成老版课件.ppt', { type: 'application/vnd.ms-powerpoint' });
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, accept: input.accept, size: file.size };
    })()`);
    rec.check('导入文件控件接受 .ppt 并收到合成文件', setFile.ok && setFile.accept.includes('.ppt') && setFile.size > 0, JSON.stringify(setFile));
    await page.waitFor(`() => location.hash.includes('#/read/')`, { timeout: 20000, label: 'reader opened after ppt import' });
    await sleep(900);
    const imported = await page.eval(`(async () => {
      const { db } = await import('/src/lib/db.ts');
      const rows = await db.articleSummaries.toArray();
      const a = rows.find((r) => r.title.includes('旧版') || r.title.includes('合成老版课件'));
      if (!a) return { found: false, titles: rows.map((r) => r.title) };
      const pages = await db.materialPages.where('articleId').equals(a.id).toArray();
      const art = await db.articles.get(a.id);
      return {
        found: true, id: a.id, title: a.title, kind: a.kind, sourceType: a.sourceType,
        blocks: art?.blocks?.length ?? 0,
        pages: pages.map((p) => ({ page: p.page, text: (p.text || '').slice(0, 100) })),
        readerText: (document.body.innerText || '').slice(0, 500)
      };
    })()`);
    rec.check(
      '.ppt 经真实文件控件导入为可分页课件（kind=pptx、两页文本）',
      imported.found && imported.kind === 'pptx' && imported.pages.length >= 2
        && imported.pages.some((p) => p.text.includes('第一条结论')) && imported.pages.some((p) => p.text.includes('Legacy bullet')),
      JSON.stringify({ title: imported.title, kind: imported.kind, pages: imported.pages })
    );
    rec.check('导入后进入阅读器并看到课件内容', /旧版|第一条结论|Legacy bullet/.test(imported.readerText || ''), (imported.readerText || '').replace(/\s+/g, ' ').slice(0, 120));
    await rec.shot(page, 'G3-02-ppt-reader');

    await goHash(page, '/reading?tab=shelf', 950);
    await waitText(page, '我的书架').catch(() => {});
    const shelf = await page.eval(`({
      shelf: Boolean(document.querySelector('[data-reading-section="shelf"]')),
      search: Boolean(document.querySelector('#reading-shelf-search')),
      browser: Boolean(document.querySelector('[data-tour="reading-browser"]')),
      englishLink: Boolean(document.querySelector('a[href="#/reading?tab=shelf&folder=english"]')),
      grid: Boolean(document.querySelector('.shelf')),
      text: (document.body.innerText || '').slice(0, 300)
    })`);
    rec.check('阅读空间默认书架，含搜索、学习浏览器、英语资料入口', shelf.shelf && shelf.search && shelf.browser && shelf.englishLink && shelf.grid, JSON.stringify({ ...shelf, text: undefined }));
    await rec.shot(page, 'G3-03-shelf');
    await setInput(page, '#reading-shelf-search', '极限');
    await sleep(550);
    const searched = await page.eval(`document.body.innerText`);
    rec.check('书架整架搜索能过滤资料', searched.includes('极限课件') && (searched.includes('搜索结果') || searched.includes('份')), 'search shows 极限课件');
    await setInput(page, '#reading-shelf-search', '');
    await goHash(page, '/reading?tab=shelf&folder=english', 650);
    const enFolder = await page.eval(`document.body.innerText`);
    rec.check('「英语资料」文件夹可直达', enFolder.includes('英语资料'), 'english folder opened');
  });

  // G4: Knowledge base raw note visible as 待整理 and promoted to knowledge.
  await group('G4', '知识库「待整理」可见并一键整理为知识', async () => {
    const noteId = await page.eval(`(async () => {
      const lib = await import('/src/lib/index.ts');
      const n = await lib.createNote({ layer: 'raw', title: '待整理测试笔记', markdown: '问答存进知识库的原始内容。', spaceId: ${JSON.stringify(d.spaceA)} });
      return n.id;
    })()`);
    await goHash(page, '/footprints?tab=notes', 900);
    await waitText(page, '待整理').catch(() => {});
    const listed = await page.eval(`(() => {
      const text = document.body.innerText || '';
      return { hasChip: text.includes('待整理'), hasNote: text.includes('待整理测试笔记'), hint: text.includes('从问答存进知识库的内容先放在「待整理」') };
    })()`);
    rec.check('知识库出现「待整理」筛选并列出原始笔记', listed.hasChip && listed.hasNote && listed.hint, JSON.stringify(listed));
    await rec.shot(page, 'G4-01-raw-note');
    await page.eval(`(() => {
      const b = [...document.querySelectorAll('button')].find((e) => (e.innerText || '').trim() === '待整理');
      if (!b) throw new Error('待整理 chip missing');
      b.click();
    })()`);
    await sleep(400);
    const filtered = await page.eval(`document.body.innerText`);
    rec.check('「待整理」筛选保留该笔记', filtered.includes('待整理测试笔记'), 'visible under 待整理');
    await page.eval(`(() => {
      const b = [...document.querySelectorAll('button.v-row')].find((e) => (e.innerText || '').includes('待整理测试笔记'));
      if (!b) throw new Error('note row missing');
      b.click();
    })()`);
    await sleep(700);
    const detail = await page.eval(`document.body.innerText`);
    rec.check('原始笔记详情提供「整理为知识」入口与说明', detail.includes('整理为知识') && detail.includes('先放在「待整理」'), 'detail actions present');
    await clickText(page, '整理为知识', { exact: true });
    await sleep(900);
    const after = await page.eval(`(async () => {
      const { db } = await import('/src/lib/db.ts');
      const n = await db.knowledgeNotes.get(${JSON.stringify(noteId)});
      return { layer: n?.layer, notice: (document.body.innerText || '').includes('已整理为知识') };
    })()`);
    rec.check('点「整理为知识」后笔记层级变为 knowledge', after.layer === 'knowledge' && after.notice, JSON.stringify(after));
    await rec.shot(page, 'G4-02-promoted');
  });

  // G5: Memory center tabs, conflict evidence, learner profile.
  await group('G5', '记忆中心白话页签、冲突证据与学习者画像', async () => {
    await page.eval(`(async () => {
      const lib = await import('/src/lib/index.ts');
      const sp = ${JSON.stringify(d.spaceA)};
      await lib.createMemory({ spaceId: sp, category: 'preference', content: '希望讲解简短概括', evidence: '原句一', status: 'confirmed' });
      await lib.createMemory({ spaceId: sp, category: 'preference', content: '不要简短概括，希望详细展开讲解', evidence: '原句二', status: 'candidate' });
      await lib.createMemory({ spaceId: sp, category: 'identity', content: '大二数学专业学生', evidence: '我是大二数学专业的', status: 'confirmed' });
      await lib.createMemory({ spaceId: sp, category: 'goal', content: '期末高数考到85分', evidence: '目标是85分', status: 'confirmed' });
    })()`);
    await goHash(page, `/footprints?tab=memory&space=${encodeURIComponent(d.spaceA)}`, 1100);
    await waitText(page, '已记住').catch(() => {});
    const tabs = await page.eval(`[...document.querySelectorAll('[role="tab"]')].map((e) => (e.innerText || '').replace(/\\s+/g, ' ').trim())`);
    const wanted = ['已记住', '待确认', '不再使用', '和之前不一致', '画像', '高级'];
    rec.check('记忆中心页签为白话项并包含画像', wanted.every((w) => tabs.some((t) => t.startsWith(w))), tabs.join(' | '));
    await rec.shot(page, 'G5-01-memory-tabs');
    await clickRoleTab(page, '和之前不一致');
    await sleep(600);
    const conflictText = await page.eval(`document.querySelector('#mc-panel')?.innerText || document.body.innerText`);
    rec.check(
      '冲突页展示双方证据原句及之前的记录/新的说法',
      conflictText.includes('原句一') && conflictText.includes('原句二') && conflictText.includes('之前的记录') && conflictText.includes('新的说法'),
      conflictText.replace(/\s+/g, ' ').slice(0, 240)
    );
    await rec.shot(page, 'G5-02-conflict');
    await clickRoleTab(page, '画像');
    await sleep(700);
    const profileText = await page.eval(`document.querySelector('#mc-panel')?.innerText || document.body.innerText`);
    rec.check(
      '画像页展示六栏与已记录证据，并提供刷新画像',
      ['身份背景', '学习目标', '学习偏好', '学习习惯', '易混概念', '英语学习证据'].every((s) => profileText.includes(s))
        && profileText.includes('大二数学专业学生') && profileText.includes('期末高数考到85分') && profileText.includes('刷新画像'),
      profileText.replace(/\s+/g, ' ').slice(0, 260)
    );
    await rec.shot(page, 'G5-03-profile');
    const memBody = await page.eval(`document.body.innerText`);
    rec.check('记忆中心提供「从全部对话提炼记忆」与「AI 整理记忆」入口', memBody.includes('从全部对话提炼记忆') && memBody.includes('AI 整理记忆'), 'both entries visible');
  });

  // G6: English entry/listening, voice settings, AI settings (advanced collapsed + HFUT preset + context window).
  await group('G6', '英语入口/听力工作台与设置页语音、AI4S 平台、上下文窗口', async () => {
    await goHash(page, '/english', 900);
    const en = await page.eval(`({
      text: document.body.innerText || '',
      hasLink: [...document.querySelectorAll('a')].some((a) => a.getAttribute('href') === '#/reading?tab=shelf&folder=english' && (a.innerText || '').includes('英语阅读'))
    })`);
    rec.check('英语页提供「英语阅读」入口指向阅读英语资料', en.hasLink && en.text.includes('英语阅读'), 'english reading link');
    await rec.shot(page, 'G6-01-english');
    await goHash(page, '/english?tab=listening', 1100);
    const listen = await page.eval(`document.body.innerText`);
    rec.check(
      '英语听力工作台显示五阶梯或听写/难句入口',
      (['盲听', '英文字幕', '双语对照', '逐句精听', '跟读复述'].filter((s) => listen.includes(s)).length >= 3) || (listen.includes('精听') && listen.includes('跟读')),
      'listening UI visible'
    );

    await goHash(page, '/settings?tab=reading', 1000);
    const voice = await page.eval(`document.body.innerText`);
    rec.check('设置›阅读与语音展示 LJSpeech 与 Kokoro，且不再有英式 Cori', voice.includes('LJSpeech') && voice.includes('Kokoro') && voice.includes('自然语音') && !/Cori/i.test(voice), 'voice options updated');
    await rec.shot(page, 'G6-02-voice-settings');

    await goHash(page, '/settings?tab=ai', 1000);
    const ai0 = await page.eval(`({
      advOpen: document.querySelector('details.advanced')?.open,
      text: document.body.innerText || ''
    })`);
    rec.check('设置›AI「高级」默认折叠', ai0.advOpen === false, `advOpen=${ai0.advOpen}`);
    await page.eval(`(() => {
      const s = [...document.querySelectorAll('summary')].find((e) => (e.textContent || '').includes('自己填 API Key'));
      if (s) s.click();
    })()`);
    await sleep(350);
    const preset = await page.eval(`(() => {
      const b = [...document.querySelectorAll('.preset-chip')].find((e) => (e.innerText || '').includes('合肥工业大学'));
      if (!b) return false;
      b.click();
      return true;
    })()`);
    await sleep(400);
    const ai1 = await page.eval(`document.body.innerText`);
    rec.check(
      '常用平台提供「合肥工业大学 AI4S 平台」一键填入并说明校园网/VPN',
      preset && ai1.includes('合肥工业大学 AI4S') && ai1.includes('校园网') && ai1.includes('http://172.31.243.207/v1'),
      'HFUT preset applied with hint'
    );
    await rec.shot(page, 'G6-03-ai-hfut');
    await page.eval(`(() => {
      const s = document.querySelector('details.advanced > summary');
      if (s) s.click();
    })()`);
    await sleep(500);
    const ai2 = await page.eval(`({ open: document.querySelector('details.advanced')?.open, text: document.body.innerText || '' })`);
    rec.check('展开「高级」后可见「上下文窗口」配置', ai2.open === true && ai2.text.includes('上下文窗口'), `open=${ai2.open}`);
  });

  // G7: Empty course card/knowledge/materials cleanup and no review_due notifications.
  await group('G7', '空课程卡、空知识点、资料主栏去 Z-Library 与通知降噪', async () => {
    const emptySpaceId = await page.eval(`(async () => {
      const lib = await import('/src/lib/index.ts');
      const s = await lib.createSpace({ name: '空课程检查', category: 'math' });
      return s.id;
    })()`);
    await goHash(page, '/spaces', 950);
    const card = await page.eval(`(() => {
      const c = [...document.querySelectorAll('article.space-card')].find((e) => (e.innerText || '').includes('空课程检查'));
      return { found: Boolean(c), text: c ? (c.innerText || '').replace(/\\s+/g, ' ').slice(0, 320) : '' };
    })()`);
    rec.check('空课程卡不显示待办/到期/错题零值和更新日期', card.found && !/待办任务|到期闪卡|未解错题|更新于/.test(card.text), JSON.stringify(card));
    await rec.shot(page, 'G7-01-empty-course');
    await goHash(page, `/spaces/${encodeURIComponent(emptySpaceId)}?tab=knowledge`, 950);
    const kp = await page.eval(`document.body.innerText`);
    rec.check(
      '空知识点页显示空态引导，不显示「共 0 个知识点」或空筛选条',
      kp.includes('还没有知识点') && !kp.includes('共 0 个知识点') && !kp.includes('已掌握 0'),
      kp.replace(/\s+/g, ' ').slice(0, 220)
    );
    await rec.shot(page, 'G7-01-empty-knowledge');
    await goHash(page, `/spaces/${encodeURIComponent(emptySpaceId)}?tab=materials`, 950);
    const mats = await page.eval(`document.body.innerText`);
    rec.check(
      '课程资料主栏不再出现 Z-Library，保留上传/关联/浏览网页入口',
      !mats.includes('Z-Library') && mats.includes('上传新资料') && mats.includes('浏览网页资料'),
      'materials clean'
    );
    await rec.shot(page, 'G7-02-course-materials');
    const notif = await page.eval(`(async () => {
      const lib = await import('/src/lib/index.ts');
      const { db } = await import('/src/lib/db.ts');
      await lib.createFlashcard({ front: '通知测试卡', back: '背面', spaceId: ${JSON.stringify(d.spaceA)} });
      await lib.refreshNotifications(Date.now());
      const rows = await db.notifications.toArray();
      const review = rows.filter((n) => String(n.type || '').startsWith('review_due'));
      return { review: review.length, unread: await lib.unreadNotificationCount(), totalRows: rows.length };
    })()`);
    rec.check('到期闪卡不新增 review_due 通知', notif.review === 0, JSON.stringify(notif));
  });
} finally {
  await page.close();
  rec.finish('results.json');
}

const failed = rec.results.flatMap((r) => r.checks.filter((c) => !c.pass).map((c) => `${r.id}: ${c.name} :: ${c.detail}`));
if (failed.length) console.log('\nFAILED CHECKS:\n' + failed.join('\n'));
console.log(`\nCHECK TOTALS: ${rec.results.reduce((n, r) => n + r.checks.length, 0)} total, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
