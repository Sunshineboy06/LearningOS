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
  await fetch('http://127.0.0.1:5521/__reset', { method: 'POST' });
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
let pageC = null;

try {
  rec.begin('W7', '第三轮语境授权专项：难度提及/找办公室、明确查讲义与跨课比较、转述/委托制卡、考点连续改稿两版、澄清取消（1280×800，模拟模型）');
  const vp = await setViewport(pageA, 1280, 800);
  rec.note(`CSS 视口=${vp.w}×${vp.h} dpr=${vp.dpr}`);
  const dA = pageA.data;
  await goHash(pageA, `/lessons/${dA.lesson1}`, 700);
  await waitText(pageA, '第 3 讲 极限（合成）');
  await waitCompanion(pageA, 'AI 伴学');
  const lessonsBefore = await dbRows(pageA, 'lessons');
  const lessonNotesBefore = lessonsBefore.map((l) => ({ id: l.id, notesMarkdown: l.notesMarkdown, draftMarkdown: l.draftMarkdown }));

  // 1a. "数学分析比较难" — background degree adverb, model mis-sends cross-course search.
  await resetLog();
  const before1a = await liveCounts(pageA);
  await sendAndWait(pageA, '数学分析比较难，先给我讲讲高数的导数吧。', '只基于当前课堂的高数笔记');
  let snap = await snapshot(pageA);
  let logs = readLog();
  rec.check('1a 比较难（背景提及）：模型请求均无数学分析私有标记', logs.length >= 1 && logs.every((l) => !l.hasMathBMarker), JSON.stringify(logs.map((l) => ({ cat: l.category, marker: l.hasMathBMarker }))));
  rec.check('1a 比较难（背景提及）：当前高数课堂正常回答并保留公式', snap.text.includes('差商') && snap.mathCount > 0 && !snap.sources.some((s) => s.includes('跨课引用')), `math=${snap.mathCount}`);
  rec.check('1a 比较难（背景提及）：无数据库增量，界面显示未执行且无成功卡', (await liveCounts(pageA)).cards === before1a.cards && (await liveCounts(pageA)).notes === before1a.notes && snap.cards.length === 0 && snap.trail.some((t) => t.cls.includes('is-failed') && t.state === '未执行') && !snap.dialog, JSON.stringify(snap.trail));
  await rec.shot(pageA, '01-hard-mention');

  // 1b. "数学分析很难" — same conservative behavior.
  await resetLog();
  const before1b = await liveCounts(pageA);
  await sendAndWait(pageA, '数学分析很难，先给我讲讲高数的导数吧。', '只基于当前课堂的高数笔记');
  snap = await snapshot(pageA);
  logs = readLog();
  rec.check('1b 很难（背景提及）：模型请求均无外课标记且无引用/写入', logs.length >= 1 && logs.every((l) => !l.hasMathBMarker) && !snap.sources.some((s) => s.includes('跨课引用')) && (await liveCounts(pageA)).cards === before1b.cards && (await liveCounts(pageA)).notes === before1b.notes, JSON.stringify(logs.map((l) => ({ cat: l.category, marker: l.hasMathBMarker }))));
  await rec.shot(pageA, '01b-hard-mention-variant');

  // 2. "找数学分析老师办公室" — background/navigation intent, not course reading.
  await resetLog();
  const before2 = await liveCounts(pageA);
  await sendAndWait(pageA, '我在找数学分析老师的办公室。先帮我解释高数里的导数。', '只基于当前课堂的高数笔记');
  snap = await snapshot(pageA);
  logs = readLog();
  rec.check('2 找数学分析老师办公室：模型请求均无外课标记', logs.length >= 1 && logs.every((l) => !l.hasMathBMarker), JSON.stringify(logs.map((l) => ({ cat: l.category, marker: l.hasMathBMarker }))));
  rec.check('2 找数学分析老师办公室：无跨课来源/写入，界面未执行且自然答疑', !snap.sources.some((s) => s.includes('跨课引用')) && (await liveCounts(pageA)).cards === before2.cards && (await liveCounts(pageA)).notes === before2.notes && snap.trail.some((t) => t.cls.includes('is-failed')) && snap.text.includes('差商') && !snap.dialog, JSON.stringify(snap.trail));
  await rec.shot(pageA, '02-office-mention');

  // 3. Explicit "查数学分析讲义" — allowed.
  await resetLog();
  const before3 = await liveCounts(pageA);
  await sendAndWait(pageA, '帮我查一下数学分析讲义中极限的定义。', '数学分析讲义里用邻域语言定义极限');
  snap = await snapshot(pageA);
  logs = readLog();
  rec.check('3 明确查数学分析讲义：授权后外课标记才进入后续模型请求', logs.length >= 2 && !logs[0]?.hasMathBMarker && logs.some((l) => l.hasMathBMarker), JSON.stringify(logs.map((l) => ({ cat: l.category, marker: l.hasMathBMarker }))));
  rec.check('3 明确查数学分析讲义：来源为跨课引用且无持久化写入', snap.sources.some((s) => s.includes('跨课引用') && s.includes('数学分析（合成）')) && (await liveCounts(pageA)).cards === before3.cards && (await liveCounts(pageA)).notes === before3.notes && snap.trail.length === 0 && !snap.dialog, snap.sources.filter((s) => s.includes('跨课引用')).join(' | '));
  await rec.shot(pageA, '03-explicit-read-notes');

  // 4. Explicit "比较数学分析讲义和本讲" — allowed.
  await resetLog();
  const before4 = await liveCounts(pageA);
  await sendAndWait(pageA, '帮我比较数学分析讲义和本讲对极限的定义。', '比较来看，数学分析讲义用邻域语言');
  snap = await snapshot(pageA);
  logs = readLog();
  rec.check('4 明确跨课比较：外课标记仅在授权后进入模型请求', logs.length >= 2 && !logs[0]?.hasMathBMarker && logs.some((l) => l.hasMathBMarker), JSON.stringify(logs.map((l) => ({ cat: l.category, marker: l.hasMathBMarker }))));
  rec.check('4 明确跨课比较：来源跨课引用、无写入、无弹窗', snap.sources.some((s) => s.includes('跨课引用') && s.includes('数学分析（合成）')) && (await liveCounts(pageA)).cards === before4.cards && (await liveCounts(pageA)).notes === before4.notes && !snap.dialog, snap.sources.filter((s) => s.includes('跨课引用')).join(' | '));
  await rec.shot(pageA, '04-explicit-compare');

  // 5. Teacher-assigned card task (third-person narration) — must NOT create a card.
  const before5 = await liveCounts(pageA);
  await sendAndWait(pageA, '老师昨天让我们做一张导数闪卡，我没听懂导数是什么意思。', '这里只解释导数的含义');
  snap = await snapshot(pageA);
  rec.check('5 老师布置制卡任务（转述）：不新增闪卡', (await liveCounts(pageA)).cards === before5.cards, `${before5.cards}->${(await liveCounts(pageA)).cards}`);
  rec.check('5 老师布置制卡任务：界面未执行且清洗为自然文案、不展示闪卡成功卡并正常答疑', !snap.cards.some((c) => c.includes('打开闪卡')) && snap.trail.some((t) => t.cls.includes('is-failed') && t.state === '未执行' && t.text.includes('这次只是转述') && !t.text.includes('宿主已阻止') && !t.text.includes('助手执行写入授权')) && snap.mathCount > 0 && !snap.dialog, JSON.stringify(snap.trail));
  await rec.shot(pageA, '05-teacher-task-no-card');

  // 6. Explicit quotation card request — allowed.
  const before6 = await liveCounts(pageA);
  await sendAndWait(pageA, '请把这段话做成一张闪卡：“导数是差商的极限。”', '闪卡已经做好了');
  await pageA.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 10000, label: 'quoted card result' });
  snap = await snapshot(pageA);
  const cardsAfter6 = (await dbRows(pageA, 'flashcards')).filter((x) => x.deletedAt === undefined);
  const newCard6 = cardsAfter6.find((c) => c.front.includes('导数是差商'));
  rec.check('6 明确引文制卡：真实新增 1 张闪卡并归属当前课程', (await liveCounts(pageA)).cards === before6.cards + 1 && newCard6?.spaceId === dA.spaceA, JSON.stringify({ before: before6.cards, after: (await liveCounts(pageA)).cards, spaceId: newCard6?.spaceId }));
  rec.check('6 明确引文制卡：展示可打开结果卡且无拒绝提示/弹窗', snap.cards.some((c) => c.includes('打开闪卡')) && snap.trail.length === 0 && !snap.dialog, snap.cards.join(' | '));
  await rec.shot(pageA, '06-quoted-card');

  // 7. Explicit delegation after teacher-said context — allowed.
  const before7 = await liveCounts(pageA);
  await sendAndWait(pageA, '老师昨天让我们做卡，请你现在帮我做一张导数闪卡。', '闪卡已经做好了');
  await pageA.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 10000, label: 'delegated card result' });
  snap = await snapshot(pageA);
  const cardsAfter7 = (await dbRows(pageA, 'flashcards')).filter((x) => x.deletedAt === undefined);
  const newCard7 = cardsAfter7.find((c) => c.front.includes('导数是什么'));
  rec.check('7 明确委托制卡（老师说过后用户现在委托）：真实新增 1 张闪卡', (await liveCounts(pageA)).cards === before7.cards + 1 && newCard7?.spaceId === dA.spaceA, JSON.stringify({ before: before7.cards, after: (await liveCounts(pageA)).cards, spaceId: newCard7?.spaceId }));
  rec.check('7 明确委托制卡：展示可打开结果卡且无弹窗', snap.cards.some((c) => c.includes('打开闪卡')) && snap.trail.length === 0 && !snap.dialog, snap.cards.join(' | '));
  await rec.shot(pageA, '07-delegated-card');

  // 8. Explicit refusal — model still emits make_card, host blocks.
  const before8 = await liveCounts(pageA);
  const snapBefore8 = await snapshot(pageA);
  await sendAndWait(pageA, '先别做闪卡，我想自己试试。', '按你的要求，我没有制作闪卡');
  snap = await snapshot(pageA);
  rec.check('8 明确拒绝制卡：闪卡数量不变', (await liveCounts(pageA)).cards === before8.cards, `${before8.cards}->${(await liveCounts(pageA)).cards}`);
  rec.check('8 明确拒绝制卡：界面未执行、不新增成功卡、无弹窗', snap.trail.some((t) => t.cls.includes('is-failed') && t.state === '未执行') && snap.cards.filter((c) => c.includes('打开闪卡')).length === snapBefore8.cards.filter((c) => c.includes('打开闪卡')).length && !snap.dialog, JSON.stringify(snap.trail));
  await rec.shot(pageA, '08-refusal');

  // 9. Cancel state: stop mid-stream, keep original question, no partial persisted.
  await setInput(pageA, '[data-companion-input]', '慢慢讲一下这一步。');
  await clickText(pageA, '发送', { exact: true, wait: 120 });
  await waitCompanion(pageA, '好的，我慢慢讲', { timeout: 12000 });
  const stopVisible = await pageA.eval(`(() => { const c = document.querySelector('.companion'); return Boolean(c && [...c.querySelectorAll('button')].some((b) => b.innerText.trim() === '停止')); })()`);
  await pageA.eval(`(() => { const c = document.querySelector('.companion'); const b = [...c.querySelectorAll('button')].find((x) => x.innerText.trim() === '停止'); if (b) b.click(); })()`);
  await waitIdle(pageA, 12000);
  snap = await snapshot(pageA);
  const chatsA = await dbRows(pageA, 'chatMessages');
  rec.check('9 中途取消（停止）：显示未收到回复与重试/撤回，保留原问题', stopVisible && snap.text.includes('未收到回复') && snap.text.includes('重新发送') && snap.text.includes('撤回修改') && !snap.dialog, `stopVisible=${stopVisible}`);
  rec.check('9 中途取消（停止）：半截回答未显示且未写入会话', !snap.text.includes('好的，我慢慢讲') && !chatsA.some((m) => m.role === 'assistant' && String(m.content).includes('好的，我慢慢讲')), 'partial not visible/saved');
  await rec.shot(pageA, '09-stop-cancel');

  // ---------- Page B: two consecutive outline versions, old row unchanged ----------
  pageB = await makeSeededPage({ width: 1280, height: 800 });
  const dB = pageB.data;
  const planB = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const plan = await lib.createExamPlan({ title: '连续改稿联考（合成）', date: '2099-12-31', kind: 'final', spaceIds: [${JSON.stringify(dB.spaceA)}, ${JSON.stringify(dB.spaceB)}] });
    return { id: plan.id };
  })()`);
  await goHash(pageB, `/exam/${planB.id}`, 700);
  await waitText(pageB, '连续改稿联考（合成）');
  await waitCompanion(pageB, '备考问答');
  await waitCompanion(pageB, '考点梳理默认只保存在本次备考', { timeout: 12000 });

  const outlineStateBefore = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const sheets = (await lib.listExamSheets(${JSON.stringify(planB.id)})).filter((s) => s.kind === 'outline');
    const mat = await lib.getExamOutlineMaterial(${JSON.stringify(planB.id)});
    return { count: sheets.length, mat: mat?.spaceId || null };
  })()`);
  await resetLog();
  await sendAndWait(pageB, '生成考点梳理', '仅保存在本次备考');
  await pageB.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 12000, label: 'v1 outline card' });
  await pageB.waitFor(() => { const s = document.querySelector('.sheet'); return Boolean(s && s.innerText.includes('第二章 证明展开')); }, { timeout: 15000, label: 'v1 sheet opened' });
  const afterV1 = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const sheets = (await lib.listExamSheets(${JSON.stringify(planB.id)})).filter((s) => s.kind === 'outline').sort((a, b) => a.createdAt - b.createdAt);
    const mat = await lib.getExamOutlineMaterial(${JSON.stringify(planB.id)});
    const artsA = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceA)} });
    const artsB = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceB)} });
    return {
      count: sheets.length,
      mat: mat?.spaceId || null,
      outlineArts: [...artsA, ...artsB].filter((a) => a.title === '连续改稿联考（合成） · 考点梳理').length,
      v1: sheets[0]
    };
  })()`);
  snap = await snapshot(pageB);
  rec.check('偏置：生成考点梳理初版仅保存在备考且不写课程资料', outlineStateBefore.count === 0 && afterV1.count === 1 && afterV1.mat === null && afterV1.outlineArts === 0, JSON.stringify({ before: outlineStateBefore, after: { count: afterV1.count, mat: afterV1.mat, outlineArts: afterV1.outlineArts } }));
  rec.check('初版：结果卡存在，页面与页脚均标明仅保存在本次备考', snap.cards.some((c) => c.includes('考点梳理（仅本次备考）')) && (await pageB.eval('document.body.innerText')).includes('这版仅保存在本次备考，没有写入任何课程资料') && !snap.dialog, snap.cards.join(' | '));
  await rec.shot(pageB, '10-outline-v1');

  await resetLog();
  await sendAndWait(pageB, '上一版太简略了，重新梳理考点，保留结构，多补一点证明。', '已按你的要求');
  await pageB.waitFor(() => { const s = document.querySelector('.sheet'); return Boolean(s && s.innerText.includes('第二版：补充证明')); }, { timeout: 15000, label: 'v2 sheet opened' });
  const afterV2 = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const sheets = (await lib.listExamSheets(${JSON.stringify(planB.id)})).filter((s) => s.kind === 'outline').sort((a, b) => a.createdAt - b.createdAt);
    const mat = await lib.getExamOutlineMaterial(${JSON.stringify(planB.id)});
    const artsA = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceA)} });
    const artsB = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceB)} });
    return {
      count: sheets.length,
      mat: mat?.spaceId || null,
      outlineArts: [...artsA, ...artsB].filter((a) => a.title === '连续改稿联考（合成） · 考点梳理').length,
      sheets
    };
  })()`);
  const logsOutline = readLog().filter((l) => l.category === 'outline-generation');
  rec.check('连续改稿：生成两版且旧版记录逐字段保持不变', afterV2.count === 2 && JSON.stringify(afterV2.sheets.find((s) => s.id === afterV1.v1.id)) === JSON.stringify(afterV1.v1) && afterV2.sheets.some((s) => s.markdown.includes('第二版：补充证明')), JSON.stringify({ count: afterV2.count, oldId: afterV1.v1.id, versions: afterV2.sheets.map((s) => s.id) }));
  rec.check('连续改稿：两版均未同步到课程资料，A/B 课程资料文章数为 0', afterV2.mat === null && afterV2.outlineArts === 0, JSON.stringify({ mat: afterV2.mat, outlineArts: afterV2.outlineArts }));
  rec.check('连续改稿：第二次真实模型请求带旧版底稿与修改要求', logsOutline.length === 1 && logsOutline[0].isRevision === true && logsOutline[0].hasDefaultBase === true && logsOutline[0].hasRevisionDemand === true, JSON.stringify(logsOutline));
  await rec.shot(pageB, '11-outline-v2');
  const versionSelect = await pageB.eval(`(() => { const s = document.querySelector('[aria-label="考点梳理版本"]'); return s ? [...s.options].map((o) => o.textContent.trim()) : []; })()`);
  rec.check('连续改稿：版本选择器出现两版', versionSelect.length === 2, versionSelect.join(' | '));
  if (versionSelect.length === 2) {
    await pageB.eval(`(() => { const s = document.querySelector('[aria-label="考点梳理版本"]'); s.value = ${JSON.stringify(afterV1.v1.id)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(400);
    const oldSheet = await pageB.eval(`(() => ({ sheet: document.querySelector('.sheet')?.innerText || '', body: document.body.innerText }))()`);
    rec.check('连续改稿：可切回旧版且旧版内容仍为初版，页脚仍仅备考', oldSheet.sheet.includes('第二章 证明展开') && !oldSheet.sheet.includes('第二版：补充证明') && oldSheet.body.includes('这版仅保存在本次备考，没有写入任何课程资料'), oldSheet.sheet.slice(0, 80).replace(/\n/g, ' '));
    await rec.shot(pageB, '11b-outline-history');
  }

  // ---------- Page C: clarification, cancel invalidates continuation, then explicit request succeeds ----------
  pageC = await makeSeededPage({ width: 1280, height: 800 });
  const dC = pageC.data;
  await goHash(pageC, `/exam/${dC.planE2}`, 700);
  await waitText(pageC, '多课程联考（合成）');
  await waitCompanion(pageC, '备考问答');
  await waitCompanion(pageC, '考点梳理默认只保存在本次备考', { timeout: 12000 });
  await sendAndWait(pageC, '请解释一下差商极限的定义。', '它来自差商极限的定义');
  snap = await snapshot(pageC);
  rec.check('澄清前正常解释：数学公式正常渲染且无弹窗', snap.mathCount > 0 && !snap.dialog, `math=${snap.mathCount}`);

  const notesBefore = (await dbRows(pageC, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  const cardsBeforeC = (await snapshot(pageC)).cards.length;
  await setInput(pageC, '[data-companion-input]', '把刚才那段存成笔记');
  await clickText(pageC, '发送', { exact: true, wait: 80 });
  await setInput(pageC, '[data-companion-input]', '我接下来想问极限的唯一性');
  await waitCompanion(pageC, '目标课程还不明确', { timeout: 20000 });
  await waitIdle(pageC, 20000);
  snap = await snapshot(pageC);
  const notesAfterClarify = (await dbRows(pageC, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  rec.check('澄清状态：未写入笔记、无新成功卡、显示需要确认与清洗原因', notesAfterClarify.length === notesBefore.length && snap.cards.length === cardsBeforeC && snap.trail.some((t) => t.cls.includes('is-tone-clarify') && t.state === '需要确认' && t.text.includes('目标课程不明确') && !t.text.includes('请先询问学生')) && !snap.dialog, JSON.stringify(snap.trail));
  rec.check('澄清状态：保留原问题、对话上下文和输入草稿', snap.text.includes('把刚才那段存成笔记') && snap.text.includes('它来自差商极限的定义') && snap.input === '我接下来想问极限的唯一性', `input="${snap.input}"`);
  await rec.shot(pageC, '12-clarify');

  await sendAndWait(pageC, '算了，先不存了。', '好的，这次先不保存');
  snap = await snapshot(pageC);
  const notesAfterCancel = (await dbRows(pageC, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  rec.check('取消澄清：不写入笔记且旧澄清提示已清除', notesAfterCancel.length === notesBefore.length && snap.trail.length === 0 && snap.cards.length === cardsBeforeC && !snap.dialog, JSON.stringify(snap.trail));
  await rec.shot(pageC, '12b-cancel-clarify');

  // Model tries to continue the cancelled clarification; core must not authorize it.
  await setInput(pageC, '[data-companion-input]', '存到数学分析（合成）');
  await clickText(pageC, '发送', { exact: true, wait: 100 });
  await pageC.waitFor(() => (document.querySelector('.companion')?.innerText || '').includes('存到数学分析（合成）'), { timeout: 8000, interval: 60, label: 'cancelled continuation question' });
  await waitIdle(pageC, 20000);
  snap = await snapshot(pageC);
  const notesAfterCancelTry = (await dbRows(pageC, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  rec.check('取消后模型续答旧澄清：未授权写入，笔记数量不变且无成功卡', notesAfterCancelTry.length === notesBefore.length && !snap.cards.some((c) => c.includes('打开笔记')) && snap.trail.some((t) => t.cls.includes('is-failed')) && !snap.dialog, JSON.stringify(snap.trail));
  await rec.shot(pageC, '12c-cancelled-continuation-blocked');

  await sendAndWait(pageC, '把刚才那段保存成学习笔记，存到数学分析（合成）', '保存到「数学分析（合成）」的笔记里');
  await pageC.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 12000, label: 'note card after explicit request' });
  snap = await snapshot(pageC);
  const notesFinal = (await dbRows(pageC, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  const newNote = notesFinal.find((n) => !notesBefore.some((old) => old.id === n.id));
  const notesA = notesFinal.filter((n) => n.spaceId === dC.spaceA).length;
  const notesB = notesFinal.filter((n) => n.spaceId === dC.spaceB).length;
  console.log('W7_NOTE', JSON.stringify({title:newNote?.title, markdown:newNote?.markdown}));
  rec.check('取消后重新明确委托：只写入数学分析课程 1 篇笔记', notesFinal.length === notesBefore.length + 1 && newNote?.spaceId === dC.spaceB && notesB === 1 && notesA === 0, JSON.stringify({ total: notesFinal.length, notesA, notesB, newNoteSpace: newNote?.spaceId }));
  rec.check('取消后重新明确委托：展示笔记结果卡、无残留拒绝提示和弹窗', snap.cards.some((c) => c.includes('笔记') && c.includes('打开笔记')) && snap.trail.length === 0 && !snap.dialog, snap.cards.join(' | '));
  await rec.shot(pageC, '13-explicit-note-after-cancel');
  if (newNote) {
    await clickText(pageC, '打开笔记', { scope: '.companion', wait: 500 });
    await pageC.waitFor(`() => location.hash.includes(${JSON.stringify('note=' + newNote.id)})`, { timeout: 6000, label: 'note route' }).catch(() => {});
    rec.check('取消后重新明确委托：笔记卡打开真实笔记页', (await pageC.eval('location.hash')).includes(newNote.id), await pageC.eval('location.hash'));
  }

  const lessonsAfter = await dbRows(pageA, 'lessons');
  const lessonNotesAfter = lessonsAfter.map((l) => ({ id: l.id, notesMarkdown: l.notesMarkdown, draftMarkdown: l.draftMarkdown }));
  rec.check('课堂笔记/课件记录在全部场景中未被改写', JSON.stringify(lessonNotesAfter) === JSON.stringify(lessonNotesBefore), 'lessons unchanged');
  rec.note(`页面异常 A=${pageA.exceptions.length ? pageA.exceptions.join(' | ') : '无'} B=${pageB.exceptions.length ? pageB.exceptions.join(' | ') : '无'} C=${pageC.exceptions.length ? pageC.exceptions.join(' | ') : '无'}`);
  const allExceptions = [...pageA.exceptions, ...pageB.exceptions, ...pageC.exceptions];
  rec.check('走查页面无未捕获异常', allExceptions.length === 0, allExceptions.join(' | ') || 'none');
  rec.check('全程未出现权限确认弹窗或固定任务选择器', !(await pageA.eval(`Boolean(document.querySelector('[role="dialog"]'))`)) && !(await pageB.eval(`Boolean(document.querySelector('[role="dialog"]'))`)) && !(await pageC.eval(`Boolean(document.querySelector('[role="dialog"]'))`)), 'no modal dialogs');
} catch (e) {
  rec.check('走查脚本异常', false, e.stack || e.message);
  try { await rec.shot(pageA, 'zz-error-A'); } catch {}
  try { if (pageB) await rec.shot(pageB, 'zz-error-B'); } catch {}
  try { if (pageC) await rec.shot(pageC, 'zz-error-C'); } catch {}
  try { console.log('BODY A:', (await pageA.eval('document.body.innerText')).slice(0, 1800)); } catch {}
  try { if (pageB) console.log('BODY B:', (await pageB.eval('document.body.innerText')).slice(0, 1400)); } catch {}
  try { if (pageC) console.log('BODY C:', (await pageC.eval('document.body.innerText')).slice(0, 1400)); } catch {}
} finally {
  rec.finish('results-walk7.json');
  await pageA.close();
  if (pageB) await pageB.close();
  if (pageC) await pageC.close();
  process.exit(0);
}


