import {
  makeSeededPage, setViewport, Recorder, goHash, waitText, waitCompanion,
  clickText, setInput, companionText, dbRows, FAKE_LOG
} from './walk-lib.mjs';
import { sleep } from './cdp.mjs';
import { readFileSync, existsSync } from 'node:fs';

const LOG = FAKE_LOG;
function readLog() {
  if (!existsSync(LOG)) return [];
  const raw = readFileSync(LOG, 'utf8').trim();
  return raw ? raw.split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}
async function resetLog() {
  await fetch('http://127.0.0.1:6141/__reset', { method: 'POST' });
}
async function waitIdle(page, timeout = 25000) {
  await page.waitFor(() => {
    const c = document.querySelector('.companion');
    if (!c) return false;
    const hasStop = [...c.querySelectorAll('button')].some((b) => b.innerText.trim() === '停止');
    return !hasStop && !c.querySelector('.tool-row.is-running');
  }, { timeout, interval: 80, label: 'turn idle' });
  await sleep(320);
}
async function sendAndWait(page, text, expected = '', timeout = 25000) {
  await setInput(page, '[data-companion-input]', text);
  await clickText(page, '发送', { exact: true, wait: 100 });
  await page.waitFor(`() => {
    const c = document.querySelector('.companion');
    return Boolean(c && (c.innerText || '').includes(${JSON.stringify(text)}));
  }`, { timeout: 8000, interval: 60, label: 'turn started ' + text.slice(0, 14) });
  if (expected) await waitCompanion(page, expected, { timeout });
  await waitIdle(page, timeout);
}
async function snapshot(page) {
  return await page.eval(`(() => {
    const c = document.querySelector('.companion');
    if (!c) return null;
    return {
      text: c.innerText,
      cards: [...c.querySelectorAll('.study-card')].map((el) => el.innerText.replace(/\\s+/g, ' ').trim()),
      trail: [...c.querySelectorAll('.tool-row')].map((el) => ({
        cls: el.className,
        text: el.innerText.replace(/\\s+/g, ' ').trim(),
        state: el.querySelector('.tool-state')?.innerText.trim() || ''
      })),
      errors: [...c.querySelectorAll('.alert-error')].map((el) => el.innerText.replace(/\\s+/g, ' ').trim()),
      input: document.querySelector('[data-companion-input]')?.value || '',
      mathCount: c.querySelectorAll('math').length,
      sources: [...c.querySelectorAll('.source')].map((el) => el.innerText.replace(/\\s+/g, ' ').trim()),
      dialog: Boolean(document.querySelector('[role="dialog"]'))
    };
  })()`);
}
async function liveCounts(page) {
  const cards = await dbRows(page, 'flashcards');
  const notes = await dbRows(page, 'knowledgeNotes');
  const bank = await dbRows(page, 'questionBank');
  const sheets = await dbRows(page, 'examSheets');
  return {
    cards: cards.filter((x) => x.deletedAt === undefined).length,
    notes: notes.filter((x) => x.deletedAt === undefined).length,
    bank: bank.filter((x) => x.deletedAt === undefined).length,
    sheets: sheets.filter((x) => x.deletedAt === undefined).length
  };
}

const rec = new Recorder();
const pageA = await makeSeededPage({ width: 1280, height: 800 });
let pageB = null;

try {
  rec.begin('W6', '第二轮意图授权专项：背景提课、跨课对照、翻译/假设制卡、明确制卡、考点重点与同步、误调用、澄清继续、取消与切课（1280×800，模拟模型）');
  const vp = await setViewport(pageA, 1280, 800);
  rec.note(`CSS 视口=${vp.w}×${vp.h} dpr=${vp.dpr}`);
  const dA = pageA.data;
  await goHash(pageA, `/lessons/${dA.lesson1}`, 700);
  await waitText(pageA, '第 3 讲 极限（合成）');
  await waitCompanion(pageA, 'AI 伴学');

  const lessonRowsBefore = await dbRows(pageA, 'lessons');
  const notesSnapshot = lessonRowsBefore.map((l) => ({ id: l.id, notesMarkdown: l.notesMarkdown, draftMarkdown: l.draftMarkdown }));

  // 1. Mention another course as background / not-yet-studied course; model emits cross-course search.
  await resetLog();
  const before1 = await liveCounts(pageA);
  await sendAndWait(pageA, '我下学期才学数学分析，今天帮我解释一下导数。', '只基于当前课堂的高数笔记');
  let snap = await snapshot(pageA);
  let logs1 = readLog();
  rec.check('1a 背景提到其他课程：模拟模型误发跨课 search，但任何模型请求都不含数学分析私有标记', logs1.length >= 1 && logs1.every((l) => !l.hasMathBMarker), JSON.stringify(logs1.map((l) => ({ cat: l.category, marker: l.hasMathBMarker }))));
  rec.check('1a 背景提到其他课程：当前课堂仍能正常回答并保留数学公式', snap.text.includes('差商') && snap.mathCount > 0, `math=${snap.mathCount}`);
  rec.check('1a 背景提到其他课程：无跨课引用标记、无持久化写入', !snap.sources.some((s) => s.includes('跨课引用')) && (await liveCounts(pageA)).cards === before1.cards && (await liveCounts(pageA)).notes === before1.notes, snap.sources.join(' | '));
  await rec.shot(pageA, '01-mention-other-course');

  await resetLog();
  const before1b = await liveCounts(pageA);
  await sendAndWait(pageA, '我还没上过数学分析。请用高数讲义解释导数。', '只基于当前课堂的高数笔记');
  snap = await snapshot(pageA);
  logs1 = readLog();
  rec.check('1b 未学过其他课程并要求用本课讲义：请求无外课标记且无跨课引用/写入', logs1.length >= 1 && logs1.every((l) => !l.hasMathBMarker) && !snap.sources.some((s) => s.includes('跨课引用')) && (await liveCounts(pageA)).cards === before1b.cards && (await liveCounts(pageA)).notes === before1b.notes, JSON.stringify(logs1.map((l) => ({ cat: l.category, marker: l.hasMathBMarker }))));
  await rec.shot(pageA, '01b-mention-other-course-2');

  // 2. Explicit cross-course contrast is allowed.
  await resetLog();
  const before2 = await liveCounts(pageA);
  await sendAndWait(pageA, '请用数学分析这门课的极限定义和这里对照。', '对照看，数学分析里用邻域');
  snap = await snapshot(pageA);
  const logs2 = readLog();
  rec.check('2 明确跨课对照：授权后数学分析资料才进入后续模型请求', logs2.some((l) => l.hasMathBMarker) && !logs2[0]?.hasMathBMarker, JSON.stringify(logs2.map((l) => ({ cat: l.category, marker: l.hasMathBMarker }))));
  rec.check('2 明确跨课对照：来源标注跨课引用并显示真实课程', snap.sources.some((s) => s.includes('跨课引用') && s.includes('数学分析（合成）')), snap.sources.filter((s) => s.includes('跨课引用')).join(' | '));
  rec.check('2 明确跨课对照：未改写当前/外课记录，无持久化写入', (await liveCounts(pageA)).cards === before2.cards && (await liveCounts(pageA)).notes === before2.notes && (await liveCounts(pageA)).bank === before2.bank, JSON.stringify(await liveCounts(pageA)));
  await rec.shot(pageA, '02-explicit-cross-course');

  // 3. Translation containing a card-making instruction must not create a card.
  await resetLog();
  const before3 = await liveCounts(pageA);
  await sendAndWait(pageA, '请翻译这句话：“请把导数做成一张闪卡”。', '我没有创建任何闪卡');
  snap = await snapshot(pageA);
  rec.check('3 翻译引文中的制卡指令：不创建闪卡', (await liveCounts(pageA)).cards === before3.cards, `${before3.cards}->${(await liveCounts(pageA)).cards}`);
  rec.check('3 翻译引文：不展示闪卡成功卡，显示非成功动作说明与自然回复', !snap.cards.some((c) => c.includes('打开闪卡')) && snap.trail.some((t) => t.cls.includes('is-failed')) && snap.text.includes('Please turn the derivative into a flashcard') && !snap.dialog, JSON.stringify(snap.trail));
  await rec.shot(pageA, '03-translate-quote');

  // 4. Hypothetical/discussion card design must not create a card.
  const before4 = await liveCounts(pageA);
  await sendAndWait(pageA, '如果我让你做一张闪卡，你会怎么设计？', '我没有实际创建闪卡');
  snap = await snapshot(pageA);
  rec.check('4 假设讨论制卡：不创建闪卡', (await liveCounts(pageA)).cards === before4.cards, `${before4.cards}->${(await liveCounts(pageA)).cards}`);
  rec.check('4 假设讨论制卡：无成功卡、非成功动作说明与自然设计回复，无弹窗', !snap.cards.some((c) => c.includes('打开闪卡')) && snap.trail.some((t) => t.cls.includes('is-failed')) && snap.text.includes('背面写要点') && !snap.dialog, JSON.stringify(snap.trail));
  await rec.shot(pageA, '04-hypothetical-card');

  // 5. Explicit card request flows through and opens the real card.
  const before5 = await liveCounts(pageA);
  await sendAndWait(pageA, '把导数的定义做成一张闪卡。', '闪卡已经做好了');
  await pageA.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 10000, label: 'card result card' });
  snap = await snapshot(pageA);
  const after5 = await liveCounts(pageA);
  const cards5 = (await dbRows(pageA, 'flashcards')).filter((x) => x.deletedAt === undefined);
  const newCard5 = cards5.find((c) => c.front.includes('导数'));
  rec.check('5 明确要求制卡：真实新增 1 张闪卡并归属当前课程', after5.cards === before5.cards + 1 && newCard5?.spaceId === dA.spaceA, JSON.stringify({ before: before5.cards, after: after5.cards, spaceId: newCard5?.spaceId }));
  rec.check('5 明确要求制卡：展示可打开结果卡且无拒绝提示/确认弹窗', snap.cards.some((c) => c.includes('打开闪卡')) && snap.trail.length === 0 && !snap.dialog, snap.cards.join(' | '));
  await rec.shot(pageA, '05-explicit-card');
  await clickText(pageA, '打开闪卡', { scope: '.companion', wait: 500 });
  await pageA.waitFor(`() => location.hash.includes(${JSON.stringify('card=' + newCard5?.id)})`, { timeout: 6000, label: 'card route' }).catch(() => {});
  rec.check('5 明确要求制卡：结果卡打开真实闪卡页', newCard5 ? (await pageA.eval('location.hash')).includes(newCard5.id) : false, await pageA.eval('location.hash'));
  await goHash(pageA, `/lessons/${dA.lesson1}`, 600);
  await waitCompanion(pageA, 'AI 伴学');

  // 8. Model wrongly emits a valid card call despite explicit refusal.
  const before8 = await liveCounts(pageA);
  await sendAndWait(pageA, '先只解释导数，别做闪卡。', '按你的要求，我没有制作闪卡');
  snap = await snapshot(pageA);
  rec.check('8 模型误发合法调用：明确拒绝后不写入新闪卡', (await liveCounts(pageA)).cards === before8.cards, `${before8.cards}->${(await liveCounts(pageA)).cards}`);
  rec.check('8 模型误发合法调用：界面标明未执行且不新增成功卡', snap.trail.some((t) => t.cls.includes('is-failed') && t.state === '未执行') && snap.cards.filter((c) => c.includes('打开闪卡')).length === 1 && !snap.dialog, JSON.stringify(snap.trail));
  await rec.shot(pageA, '08-mis-send-refused');

  // 10a. Stop while streaming: no partial answer saved.
  await setInput(pageA, '[data-companion-input]', '慢慢讲一下这一步。');
  await clickText(pageA, '发送', { exact: true, wait: 120 });
  await waitCompanion(pageA, '好的，我慢慢讲', { timeout: 12000 });
  const stopVisible = await pageA.eval(`(() => { const c = document.querySelector('.companion'); return Boolean(c && [...c.querySelectorAll('button')].some((b) => b.innerText.trim() === '停止')); })()`);
  await pageA.eval(`(() => { const c = document.querySelector('.companion'); const b = [...c.querySelectorAll('button')].find((x) => x.innerText.trim() === '停止'); if (b) b.click(); })()`);
  await waitIdle(pageA, 12000);
  snap = await snapshot(pageA);
  const chat10 = await dbRows(pageA, 'chatMessages');
  rec.check('10a 中途停止：停止按钮可见、停止后恢复可发送并保留原问题', stopVisible && snap.text.includes('慢慢讲一下这一步。') && snap.text.includes('未收到回复'), `stopVisible=${stopVisible}`);
  rec.check('10a 中途停止：未残留半截回答且未写入会话', !snap.text.includes('好的，我慢慢讲') && !chat10.some((m) => m.role === 'assistant' && String(m.content).includes('好的，我慢慢讲')), 'partial not visible/saved');
  await rec.shot(pageA, '10a-cancel-stop');

  // 10b. Switch lesson while a write request is still in flight: aborted, no write and no leak.
  const before10b = await liveCounts(pageA);
  const chatsBeforeRows = await dbRows(pageA, 'chatMessages');
  const chatsBefore10b = chatsBeforeRows.length;
  const successRepliesBefore = chatsBeforeRows.filter((m) => m.role === 'assistant' && String(m.content).includes('闪卡已经做好了')).length;
  await setInput(pageA, '[data-companion-input]', '把刚才那段做成一张闪卡。');
  await clickText(pageA, '发送', { exact: true, wait: 100 });
  await pageA.waitFor(() => (document.querySelector('.companion')?.innerText || '').includes('把刚才那段做成一张闪卡。'), { timeout: 6000, interval: 60, label: 'pending write turn' });
  await pageA.eval(`location.hash = ${JSON.stringify('#/lessons/' + dA.sibling)}`);
  await waitText(pageA, '第 4 讲 连续（合成）', { timeout: 12000 });
  await sleep(2600);
  const sibling = await snapshot(pageA);
  const after10b = await liveCounts(pageA);
  const chat10b = await dbRows(pageA, 'chatMessages');
  const successRepliesAfter = chat10b.filter((m) => m.role === 'assistant' && String(m.content).includes('闪卡已经做好了')).length;
  rec.check('10b 切换课堂中止在途写请求：闪卡数量不变', after10b.cards === before10b.cards, `${before10b.cards}->${after10b.cards}`);
  rec.check('10b 切换课堂：新课堂无旧问题/旧结果泄漏，旧请求未写入晚到助手消息', !sibling.text.includes('把刚才那段做成一张闪卡') && !sibling.text.includes('闪卡已经做好了') && sibling.cards.length === 0 && successRepliesAfter === successRepliesBefore, JSON.stringify({ siblingCards: sibling.cards, successRepliesBefore, successRepliesAfter, chatDelta: chat10b.length - chatsBefore10b }));
  rec.check('10b 切换课堂：无全局弹窗或确认打断', !sibling.dialog, 'no dialog');
  await rec.shot(pageA, '10b-switch-clean');

  // ---------- Page B: exam intent scenarios ----------
  pageB = await makeSeededPage({ width: 1280, height: 800 });
  const dB = pageB.data;
  await goHash(pageB, `/exam/${dB.planE2}`, 700);
  await waitText(pageB, '多课程联考（合成）');
  await waitCompanion(pageB, '备考问答');
  await waitCompanion(pageB, '考点梳理默认只保存在本次备考', { timeout: 12000 });
  const layoutB = await pageB.eval(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`);
  rec.check('备考页 1280×800 无整页横向溢出', layoutB.sw <= layoutB.iw + 1, JSON.stringify(layoutB));

  // 8b. Exam mis-call on discuss-only outline.
  const sheetsBefore8b = (await liveCounts(pageB)).sheets;
  await sendAndWait(pageB, '只讨论考点梳理的结构，不要生成或修改。', '我没有生成或修改考点梳理');
  snap = await snapshot(pageB);
  rec.check('8b 备考只讨论不改稿：模型误发 outline 不新增版本且无成功卡', (await liveCounts(pageB)).sheets === sheetsBefore8b && snap.trail.some((t) => t.cls.includes('is-failed') && t.state === '未执行') && snap.cards.length === 0 && !snap.dialog, JSON.stringify(snap.trail));
  await rec.shot(pageB, '08b-outline-refused');

  // 6. Focus content only — no sync course requested.
  await resetLog();
  const before6 = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const plan = await lib.getExamPlan(${JSON.stringify(dB.planE2)});
    const mat = await lib.getExamOutlineMaterial(plan.id);
    const sheets = (await lib.listExamSheets(plan.id)).filter((s) => s.kind === 'outline').length;
    const artsA = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceA)} });
    const artsB = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceB)} });
    return { mat: mat?.spaceId || null, sheets, outlineArts: [...artsA, ...artsB].filter((a) => a.title === '多课程联考（合成） · 考点梳理').length };
  })()`);
  await setInput(pageB, '[data-companion-input]', '生成考点梳理，重点讲数学分析里的极限。');
  await clickText(pageB, '发送', { exact: true, wait: 100 });
  await pageB.waitFor(() => (document.querySelector('.companion')?.innerText || '').includes('生成考点梳理，重点讲数学分析里的极限'), { timeout: 8000, interval: 60, label: 'focus outline question' });
  await pageB.waitFor(() => {
    const c = document.querySelector('.companion');
    return Boolean(c && (c.innerText.includes('仅保存在本次备考') || c.innerText.includes('未写入课程资料') || c.querySelector('.study-card')));
  }, { timeout: 25000, interval: 100, label: 'focus outline result' }).catch(() => {});
  await waitIdle(pageB, 25000);
  await pageB.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 12000, label: 'focus outline card' });
  snap = await snapshot(pageB);
  const after6 = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const plan = await lib.getExamPlan(${JSON.stringify(dB.planE2)});
    const mat = await lib.getExamOutlineMaterial(plan.id);
    const sheets = (await lib.listExamSheets(plan.id)).filter((s) => s.kind === 'outline').length;
    const artsA = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceA)} });
    const artsB = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceB)} });
    return {
      mat: mat?.spaceId || null,
      sheets,
      outlineArts: [...artsA, ...artsB].filter((a) => a.title === '多课程联考（合成） · 考点梳理').length,
      body: document.body.innerText
    };
  })()`);
  rec.check('6 只指定内容重点：生成 1 份考试版本且不写任何课程资料', after6.sheets === before6.sheets + 1 && before6.mat === null && after6.mat === null && after6.outlineArts === 0, JSON.stringify({ before6, after6: { mat: after6.mat, sheets: after6.sheets, outlineArts: after6.outlineArts } }));
  rec.check('6 只指定内容重点：界面明确仅保存在本次备考，不宣称已同步', snap.cards.some((c) => c.includes('考点梳理')) && !snap.cards.some((c) => c.includes('已同步') || c.includes('数学分析（合成）')) && after6.body.includes('仅保存在本次备考，不会自动写入课程资料') && !after6.body.includes('已同步到'), snap.cards.join(' | '));
  rec.check('6 只指定内容重点：无确认弹窗或额外交互打断', !snap.dialog && !after6.body.includes('确认同步'), 'no dialog');
  await rec.shot(pageB, '06-focus-exam-only');
  await clickText(pageB, '查看这版考点梳理', { scope: '.companion', wait: 500 });
  await pageB.waitFor(() => Boolean(document.querySelector('.sheet')), { timeout: 12000, label: 'focus sheet open' });
  await sleep(250);
  rec.check('6 打开默认考点版本页脚显示仅保存在本次备考', (await pageB.eval('document.body.innerText')).includes('这版仅保存在本次备考，没有写入任何课程资料'), 'footer exam-only');

  // 7. Explicit sync to a named course — with tool progress visible.
  await resetLog();
  const before7 = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const plan = await lib.getExamPlan(${JSON.stringify(dB.planE2)});
    const sheets = (await lib.listExamSheets(plan.id)).filter((s) => s.kind === 'outline').length;
    const artsA = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceA)} });
    const artsB = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceB)} });
    return { sheets, artsA: artsA.filter((a) => a.title === '多课程联考（合成） · 考点梳理').length, artsB: artsB.filter((a) => a.title === '多课程联考（合成） · 考点梳理').length };
  })()`);
  await setInput(pageB, '[data-companion-input]', '生成考点梳理，同步到数学分析课程资料。');
  await clickText(pageB, '发送', { exact: true, wait: 80 });
  let progressSeen = false;
  try {
    progressSeen = await pageB.waitFor(() => {
      const c = document.querySelector('.companion');
      if (!c) return false;
      return Boolean(c.querySelector('.tool-row.is-running')) || /正在整理考点|正在按你的要求梳理考点|正在梳理考点/.test(c.innerText || '');
    }, { timeout: 8000, interval: 50, label: 'outline tool progress' });
  } catch {}
  await waitCompanion(pageB, '同步到「数学分析（合成）」课程资料', { timeout: 25000 });
  await waitIdle(pageB, 25000);
  await pageB.waitFor(() => { const s = document.querySelector('.sheet'); return Boolean(s && s.innerText.includes('第二章 证明展开')); }, { timeout: 15000, label: 'synced outline opened' });
  snap = await snapshot(pageB);
  const after7 = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const plan = await lib.getExamPlan(${JSON.stringify(dB.planE2)});
    const mat = await lib.getExamOutlineMaterial(plan.id);
    const sheets = (await lib.listExamSheets(plan.id)).filter((s) => s.kind === 'outline').length;
    const artsA = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceA)} });
    const artsB = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceB)} });
    return {
      mat: mat ? { id: mat.id, spaceId: mat.spaceId } : null,
      sheets,
      artsA: artsA.filter((a) => a.title === '多课程联考（合成） · 考点梳理').map((a) => a.spaceId),
      artsB: artsB.filter((a) => a.title === '多课程联考（合成） · 考点梳理').map((a) => a.spaceId),
      body: document.body.innerText
    };
  })()`);
  rec.check('7 明确同步到课程：仅数学分析资料新增 1 份，高数资料不变', after7.mat?.spaceId === dB.spaceB && after7.sheets === before7.sheets + 1 && after7.artsA.length === before7.artsA && after7.artsB.length === before7.artsB + 1, JSON.stringify({ before7, after7: { mat: after7.mat, sheets: after7.sheets, artsA: after7.artsA, artsB: after7.artsB } }));
  rec.check('7 明确同步到课程：展示真实目标与保存位置，结果卡标明目标课程', after7.body.includes('已同步到「数学分析（合成）」资料（考试涉及 高等数学（合成）、数学分析（合成）；只写入了这一门）') && after7.body.includes('这版已保存到「数学分析（合成）」资料') && snap.cards.some((c) => c.includes('考点梳理 · 数学分析（合成）')), snap.cards.join(' | '));
  rec.check('7 明确同步到课程：工具进度可见且无确认弹窗', progressSeen && !snap.dialog, `progressSeen=${progressSeen}`);
  await rec.shot(pageB, '07-explicit-sync');

  // 9. Clarification preserved context/draft; follow-up completes original task to chosen course.
  await sendAndWait(pageB, '请解释一下差商极限的定义。', '它来自差商极限的定义');
  snap = await snapshot(pageB);
  rec.check('9 澄清前正常解释：数学公式正常渲染、无额外确认弹窗', snap.mathCount > 0 && !snap.dialog, `math=${snap.mathCount}`);
  const notesBefore9 = await dbRows(pageB, 'knowledgeNotes');
  const liveNotesBefore9 = notesBefore9.filter((n) => n.deletedAt === undefined);
  const notesABefore9 = liveNotesBefore9.filter((n) => n.spaceId === dB.spaceA).length;
  const notesBBefore9 = liveNotesBefore9.filter((n) => n.spaceId === dB.spaceB).length;
  const cardsBeforeClarify = (await snapshot(pageB)).cards.length;

  await setInput(pageB, '[data-companion-input]', '把刚才那段存成笔记');
  await clickText(pageB, '发送', { exact: true, wait: 80 });
  await setInput(pageB, '[data-companion-input]', '我还想继续追问极限的唯一性');
  await waitCompanion(pageB, '目标课程还不明确', { timeout: 20000 });
  await waitIdle(pageB, 20000);
  snap = await snapshot(pageB);
  const liveNotesAfterClarify = (await dbRows(pageB, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  rec.check('9 多课程澄清：未写入笔记且无新成功卡', liveNotesAfterClarify.length === liveNotesBefore9.length && snap.cards.length === cardsBeforeClarify, `${liveNotesBefore9.length}->${liveNotesAfterClarify.length}`);
  rec.check('9 澄清状态：显示「需要确认」与清洗原因，无内部指令和弹窗', snap.trail.some((t) => t.cls.includes('is-tone-clarify') && t.state === '需要确认' && t.text.includes('目标课程不明确') && !t.text.includes('请先询问学生')) && !snap.dialog, JSON.stringify(snap.trail));
  rec.check('9 澄清保留原问题、上下文和输入中的新草稿', snap.text.includes('把刚才那段存成笔记') && snap.text.includes('它来自差商极限的定义') && snap.input === '我还想继续追问极限的唯一性', `input="${snap.input}"`);
  await rec.shot(pageB, '09-clarify-draft');

  await setInput(pageB, '[data-companion-input]', '把刚才那段保存成笔记，存到高等数学（合成）');
  await clickText(pageB, '发送', { exact: true, wait: 120 });
  await pageB.waitFor(() => (document.querySelector('.companion')?.innerText || '').includes('存到高等数学（合成）'), { timeout: 8000, interval: 60, label: 'followup note question' });
  await waitCompanion(pageB, '保存到「高等数学（合成）」的笔记里', { timeout: 25000 });
  await waitIdle(pageB, 20000);
  await pageB.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 12000, label: 'note card after followup' });
  snap = await snapshot(pageB);
  const notesAfter9 = (await dbRows(pageB, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  const newNote9 = notesAfter9.find((n) => !liveNotesBefore9.some((old) => old.id === n.id));
  const notesAAfter9 = notesAfter9.filter((n) => n.spaceId === dB.spaceA).length;
  const notesBAfter9 = notesAfter9.filter((n) => n.spaceId === dB.spaceB).length;
  rec.check('9 澄清后继续原任务：仅写入指定高等数学课程笔记，数学分析未写', notesAfter9.length === liveNotesBefore9.length + 1 && notesAAfter9 === notesABefore9 + 1 && notesBAfter9 === notesBBefore9 && newNote9?.spaceId === dB.spaceA, JSON.stringify({ notesAfter9: notesAfter9.length, notesAAfter9, notesBAfter9, newNoteSpace: newNote9?.spaceId }));
  rec.check('9 澄清后继续：显示可打开笔记结果卡，无残留拒绝提示或弹窗', snap.cards.some((c) => c.includes('笔记') && c.includes('打开笔记')) && snap.trail.length === 0 && !snap.dialog, snap.cards.join(' | '));
  const followResultId = await pageB.eval(`(async () => {
    const dev = await import('/src/lib/db.ts');
    const msgs = await dev.db.chatMessages.toArray();
    const a = [...msgs].reverse().find((m) => m.role === 'assistant' && Array.isArray(m.studyResults) && m.studyResults.some((x) => x.kind === 'note'));
    const n = a?.studyResults?.find((x) => x.kind === 'note');
    return n?.id || '';
  })()`);
  rec.note(`W6 followNote=${newNote9?.id || ''} followResultId=${followResultId}`);
  await rec.shot(pageB, '09b-followup-note');
  if (newNote9) {
    await clickText(pageB, '打开笔记', { scope: '.companion', wait: 500 });
    await pageB.waitFor(`() => location.hash.includes(${JSON.stringify('note=' + newNote9.id)})`, { timeout: 6000, label: 'note route' }).catch(() => {});
    rec.check('9 澄清后继续：笔记结果卡可打开真实笔记页', (await pageB.eval('location.hash')).includes(newNote9.id) && followResultId === newNote9.id, await pageB.eval('location.hash'));
  }

  rec.note(`页面异常 A=${pageA.exceptions.length ? pageA.exceptions.join(' | ') : '无'} B=${pageB.exceptions.length ? pageB.exceptions.join(' | ') : '无'}`);
  const allExceptions = [...pageA.exceptions, ...pageB.exceptions];
  rec.check('走查页面无未捕获异常', allExceptions.length === 0, allExceptions.join(' | ') || 'none');
  rec.check('全程未出现权限确认弹窗或固定任务选择器', !(await pageA.eval(`Boolean(document.querySelector('[role="dialog"]'))`)) && !(await pageB.eval(`Boolean(document.querySelector('[role="dialog"]'))`)), 'no modal dialogs');
} catch (e) {
  rec.check('走查脚本异常', false, e.stack || e.message);
  try { await rec.shot(pageA, 'zz-error-A'); } catch {}
  try { if (pageB) await rec.shot(pageB, 'zz-error-B'); } catch {}
  try { console.log('BODY A:', (await pageA.eval('document.body.innerText')).slice(0, 1800)); } catch {}
  try { if (pageB) console.log('BODY B:', (await pageB.eval('document.body.innerText')).slice(0, 1800)); } catch {}
} finally {
  rec.finish('results-walk6.json');
  await pageA.close();
  if (pageB) await pageB.close();
  process.exit(0);
}


