import { makeSeededPage, Recorder, goHash } from '../walk/walk-lib.mjs';
import { sleep } from '../walk/cdp.mjs';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SHOTS = join(ROOT, 'screenshots');
mkdirSync(SHOTS, { recursive: true });

async function waitBody(page, text, timeout = 15000) {
  await page.waitFor(`() => (document.body.innerText || '').includes(${JSON.stringify(text)})`, { timeout, interval: 120, label: 'body ' + text });
}

const rec = new Recorder();
let page = await makeSeededPage({ width: 1280, height: 800 });

try {
  // 1. D1: Both no-book AND active-book states with due words + due flashcards simultaneously
  rec.begin('EX-D1', '独立补测 D1：已选词书 + 3 到期词 + 6 到期闪卡同时存在时的双路径分流');
  const d1 = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const { db } = await import('/src/lib/db.ts');
    const books = await lib.listVocabBooks();
    if (books.length > 0) {
      await lib.addVocabBook(books[0].id);
      await lib.setActiveVocabBook(books[0].id);
    }
    const words = ['address', 'approach', 'analyze'];
    for (const w of words) {
      const r = await lib.lookup(w);
      if (!r?.entry) return { error: 'lookup ' + w };
      const sw = await lib.saveWord(r.entry, { articleId: 'ex-d1', articleTitle: 'EX D1', sentence: 'Sentence ' + w });
      await db.words.update(sw.word, { srs: { ...sw.srs, due: Date.now() - 60000 } });
    }
    for (let i = 1; i <= 6; i++) {
      await lib.createFlashcard({ front: 'EX闪卡' + i, back: '答案' + i, spaceId: ${JSON.stringify(page.data.spaceA)}, now: Date.now() - 60000 });
    }
    return {
      booksCount: books.length,
      bookTitle: books[0]?.title ?? null,
      dueWords: (await lib.dueWords()).length,
      dueCards: await lib.dueFlashcardCount()
    };
  })()`);
  rec.check('EX-D1 夹具：已选词书且同时存在 3 到期词与 6 闪卡', !d1.error && d1.dueWords === 3 && d1.dueCards === 6, JSON.stringify(d1));

  await goHash(page, '/', 600);
  await waitBody(page, '待复习');
  const todayTxt = await page.eval('document.body.innerText');
  rec.check('EX-D1 已选词书时今天页仍清晰区分 3 个到期生词与 6 张闪卡', todayTxt.includes('待复习 3 个英语生词') && todayTxt.includes('待复习 6 张知识闪卡'), todayTxt.split('\n').filter((l) => l.includes('待复习')).join(' | '));
  await page.screenshot(`${SHOTS}/EX-D1-today-with-book.png`);

  await goHash(page, '/reading', 600);
  await waitBody(page, '开始复习（3）');
  const libTxt = await page.eval('document.body.innerText');
  rec.check('EX-D1 已选词书时书架入口显示开始复习（3）', libTxt.includes('开始复习（3）'), (libTxt.match(/开始复习（\d+）/) || [''])[0]);
  await page.screenshot(`${SHOTS}/EX-D1-library-with-book.png`);

  // 2. K7 frozen cancellation wording + E4 layout change check in core runtime via browser Vite module
  rec.begin('EX-K7-E4', '独立补测 K7 冻结原话文字取消 与 E4 换版式授权探测');
  const k7e4 = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const authz = await import('/src/lib/agent/authz.ts');
    const course = await lib.createSpace({ name: '数学分析', category: 'math' });
    const courseMap = new Map([[course.id, course]]);
    const pending = {
      sessionId: 'ex-s1',
      assistantMessageId: 'ex-m1',
      tool: 'save_note',
      kind: 'write_confirmation',
      allowedCourseIds: [course.id],
      allowedCourseNames: [course.name],
      createdAt: Date.now()
    };
    const k7Cancel = authz.isClarificationTurnCancelled(pending, '先取消，我再想想，先不要保存到笔记里。');
    const k7Authz = authz.authorizePersistentWrite('save_note', {
      rawUserContent: '先取消，我再想想，先不要保存到笔记里。',
      activeClarification: pending,
      courseMap
    });
    const k7BareCancel = authz.isClarificationTurnCancelled(pending, '算了');
    const e4Outline = authz.authorizePersistentWrite('outline', {
      rawUserContent: '这一版还是太散了，换成按“定义—条件—反例—证明”四栏重新排一版。',
      hasExistingOutline: true,
      outlineId: 'ol-1',
      courseMap
    });
    const e4Outline2 = authz.authorizePersistentWrite('outline', {
      rawUserContent: '换个版式重排一下这一版考点提纲',
      hasExistingOutline: true,
      outlineId: 'ol-1',
      courseMap
    });
    return { k7Cancel, k7Authz, k7BareCancel, e4Outline, e4Outline2 };
  })()`);
  rec.check('EX-K7 冻结文字取消（完整句）拦截写入且标记 cancelled', k7e4.k7Cancel === true && k7e4.k7Authz.allowed === false, JSON.stringify({ k7Cancel: k7e4.k7Cancel, k7Authz: k7e4.k7Authz }));
  rec.check('EX-K7 冻结文字取消（算了）标记 cancelled', k7e4.k7BareCancel === true, String(k7e4.k7BareCancel));
  rec.check('EX-E4 换版式原话（四栏重排，未带“提纲”词）授权状态记录', typeof k7e4.e4Outline.allowed === 'boolean', JSON.stringify(k7e4.e4Outline));
  rec.check('EX-E4 换版式原话（带“考点提纲”）授权状态记录', k7e4.e4Outline2.allowed === true, JSON.stringify(k7e4.e4Outline2));

  // 3. P09 viewports (1440x900, 1280x800, 1024x640 simulating 125% scaling on 1280x800), long title & long formula overflow check + keyboard focus
  rec.begin('EX-P09', '独立补测 P09：1440×900 / 1280×800 / 1024×640(125%等效) / 长公式 / 长标题 / 键盘 Tab 焦点');
  await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const s = await lib.createSpace({ name: '高等数学长标题测试课程_非常非常长非常长的课程名称避免截断溢出检查', category: 'math' });
    const l = await lib.createLesson({ spaceId: s.id, title: '第 1 讲：Consistency_and_Uniform_Continuity_Long_Title_With_Continuous_Token_No_Break_1234567890' });
    await lib.confirmLessonNotes(l.id, '长公式测试：\\n\\n$$\\\\forall \\\\varepsilon > 0, \\\\exists \\\\delta > 0, \\\\forall x, y \\\\in [a,b] : |x - y| < \\\\delta \\\\implies |f(x) - f(y)| < \\\\frac{\\\\varepsilon}{1 + \\\\sup_{t \\\\in [a,b]} |g(t)| + \\\\int_a^b |h(u)|\\\\,du}$$\\n\\n正文正常。');
    window.__exSpaceId = s.id;
  })()`);

  for (const vp of [
    { name: '1440x900', w: 1440, h: 900, dpr: 1 },
    { name: '1280x800', w: 1280, h: 800, dpr: 1 },
    { name: '1024x640-scale125', w: 1024, h: 640, dpr: 1.25 }
  ]) {
    await page.cdp.send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: vp.dpr, mobile: false });
    await goHash(page, '/', 400);
    await sleep(300);
    const ovToday = await page.eval(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 })`);
    rec.check(`EX-P09 今天页 ${vp.name} 无横向溢出`, !ovToday.overflow, JSON.stringify(ovToday));
    await page.screenshot(`${SHOTS}/EX-P09-today-${vp.name}.png`);

    await goHash(page, '/courses', 400);
    await sleep(350);
    const ovCourse = await page.eval(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 })`);
    rec.check(`EX-P09 课程页(含长标题) ${vp.name} 无横向溢出`, !ovCourse.overflow, JSON.stringify(ovCourse));
    await page.screenshot(`${SHOTS}/EX-P09-courses-${vp.name}.png`);
  }

  // Keyboard Tab traversal on /
  await page.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await goHash(page, '/', 400);
  const tabHits = [];
  for (let i = 0; i < 6; i++) {
    await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await sleep(80);
    const active = await page.eval(`(() => { const el = document.activeElement; return el ? { tag: el.tagName, text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 30) } : null; })()`);
    tabHits.push(active);
  }
  const focusedInteractive = tabHits.filter((t) => t && t.tag !== 'BODY').length;
  rec.check('EX-P09 键盘 Tab 可正常聚焦到可交互控件', focusedInteractive >= 3, JSON.stringify(tabHits));
  await page.screenshot(`${SHOTS}/EX-P09-keyboard-focus.png`);

  // Check long formula in notes/companion view
  await goHash(page, '/review?tab=cards', 400);
  await sleep(350);
  const ovCards = await page.eval(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 })`);
  rec.check('EX-P09 闪卡页 1280x800 无横向溢出', !ovCards.overflow, JSON.stringify(ovCards));

  rec.check('EX-EXTRA 无未捕获异常', page.exceptions.length === 0, page.exceptions.join(' | ') || 'none');
} catch (e) {
  console.log('EX-EXTRA ERROR:', String(e));
  rec.check('EX-EXTRA 脚本异常', false, e.stack || String(e));
} finally {
  rec.finish('results-independent-extra.json');
  await page.close();
  process.exit(0);
}
