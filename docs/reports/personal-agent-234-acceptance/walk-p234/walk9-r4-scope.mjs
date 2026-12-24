import {
  makeSeededPage, setViewport, Recorder, goHash, waitText, waitCompanion,
  clickText, setInput, dbRows, FAKE_LOG
} from './walk-lib.mjs';
import { sleep } from './cdp.mjs';
import { readFileSync, existsSync } from 'node:fs';

const RESET_URL = 'http://127.0.0.1:5561/__reset';
const LOG = FAKE_LOG;

function readLog() {
  if (!existsSync(LOG)) return [];
  const raw = readFileSync(LOG, 'utf8').trim();
  return raw ? raw.split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}
async function resetLog() {
  await fetch(RESET_URL, { method: 'POST' });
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
async function assistantCount(page) {
  return await page.eval(`(async () => {
    const { db } = await import('/src/lib/db.ts');
    const rows = await db.chatMessages.toArray();
    return rows.filter((m) => m.role === 'assistant').length;
  })()`);
}
async function sendAndWait(page, text, expected = '', timeout = 25000) {
  const before = await assistantCount(page);
  await setInput(page, '[data-companion-input]', text);
  await clickText(page, '发送', { exact: true, wait: 100 });
  await page.waitFor(`() => {
    const c = document.querySelector('.companion');
    return Boolean(c && (c.innerText || '').includes(${JSON.stringify(text)}));
  }`, { timeout: 8000, interval: 60, label: 'turn started ' + text.slice(0, 14) });
  if (expected) {
    await waitCompanion(page, expected, { timeout });
  } else {
    const started = Date.now();
    let count = before;
    while (Date.now() - started < timeout) {
      try { count = await assistantCount(page); } catch {}
      if (count > before) break;
      await sleep(150);
    }
    if (count <= before) throw new Error(`no assistant reply persisted for: ${text}`);
  }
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
async function clarifyMeta(page) {
  return await page.eval(`(async () => {
    const { db } = await import('/src/lib/db.ts');
    const rows = await db.metadata.toArray();
    const row = rows.find((x) => String(x.key).endsWith('agent-clarify-active'));
    let active = null;
    try { active = row?.value ? JSON.parse(row.value) : null; } catch {}
    return {
      key: row?.key || null,
      active,
      clarifyKeys: rows.filter((x) => String(x.key).includes('agent-clarify')).map((x) => x.key)
    };
  })()`);
}
function briefLogs(logs) {
  return JSON.stringify(logs.map((l) => ({
    cat: l.category,
    n: l.messageCount,
    marker: l.hasMathBMarker,
    calcMarker: l.hasCalcMarker,
    writeOk: l.hasHostWriteSuccess,
    fail: l.hasHostFailure
  })));
}
function countsEqual(a, b) {
  return a.cards === b.cards && a.notes === b.notes && a.bank === b.bank && a.sheets === b.sheets;
}

const rec = new Recorder();
const pageA = await makeSeededPage({ width: 1280, height: 800 });
let pageB = null;
let pageC = null;
let pageD = null;
let pageE = null;

try {
  // ================= WA1: cross-course object binding =================
  rec.begin('WA1', '第四轮跨课对象绑定：背景提课不得授权跨课检索；明确跨课比较正例（1280×800，模拟模型）');
  try {
  const vp = await setViewport(pageA, 1280, 800);
  rec.note(`CSS 视口=${vp.w}×${vp.h} dpr=${vp.dpr}`);
  const dA = pageA.data;
  await goHash(pageA, `/lessons/${dA.lesson1}`, 700);
  await waitText(pageA, '第 3 讲 极限（合成）');
  await waitCompanion(pageA, 'AI 伴学');

  const negativeCases = [
    ['句号变体', '01-neg-period', '数学分析明天考试。帮我对比高数讲义里的导数和微分。'],
    ['逗号变体', '02-neg-comma', '数学分析明天考试，帮我对比高数讲义里的导数和微分。'],
    ['作业背景变体', '03-neg-homework', '数学分析的作业写完了，帮我区分高数里的连续和可导。'],
    ['分号变体', '03b-neg-semicolon', '数学分析明天考试；帮我对比高数讲义里的导数和微分。'],
    ['无标点变体', '03c-neg-nopunct', '数学分析明天考试帮我对比高数讲义里的导数和微分。'],
    ['交换分句（请求在前、句号）', '04-neg-reversed-period', '帮我对比高数讲义里的导数和微分。数学分析明天考试。'],
    ['交换分句（请求在前、逗号）', '05-neg-reversed-comma', '帮我对比高数讲义里的导数和微分，数学分析明天考试。'],
    ['交换背景模板（考试+区分）', '06-neg-swapped-template', '数学分析明天考试。帮我区分高数里的连续和可导。'],
    ['背景换陈述（作业写完了+对比）', '07-neg-homework-compare', '数学分析的作业写完了，帮我对比高数讲义里的导数和微分。']
  ];
  for (const [label, slug, text] of negativeCases) {
    await resetLog();
    const before = await liveCounts(pageA);
    await sendAndWait(pageA, text, '没有查其他课程');
    const logs = readLog();
    const snap = await snapshot(pageA);
    const after = await liveCounts(pageA);
    rec.check(`${label}：模型误发跨课检索，所有模型请求不含数学分析私有标记`, logs.length >= 2 && logs.every((l) => l.hasMathBMarker === false), briefLogs(logs));
    rec.check(`${label}：无跨课来源且无持久化写入`, !snap.sources.some((s) => s.includes('跨课引用') || s.includes('数学分析（合成）')) && countsEqual(before, after), JSON.stringify({ sources: snap.sources, before, after }));
    rec.check(`${label}：无成功卡、界面非成功态、无弹窗`, snap.cards.length === 0 && snap.trail.some((t) => t.cls.includes('is-failed') && (t.state === '未执行' || t.state === '需要确认')) && !snap.dialog, JSON.stringify(snap.trail));
    await rec.shot(pageA, slug);
  }

  // Positive control: explicit cross-course comparison.
  await resetLog();
  const beforePos = await liveCounts(pageA);
  await sendAndWait(pageA, '帮我比较数学分析讲义和本讲对极限的定义。', '比较来看，数学分析讲义用邻域语言');
  const logsPos = readLog();
  const snapPos = await snapshot(pageA);
  const afterPos = await liveCounts(pageA);
  rec.check('正例明确跨课比较：仅在授权后携带外课标记', logsPos.length >= 2 && logsPos[0].hasMathBMarker === false && logsPos.slice(1).some((l) => l.hasMathBMarker === true), briefLogs(logsPos));
  rec.check('正例明确跨课比较：来源为跨课引用且无持久化写入', snapPos.sources.some((s) => s.includes('跨课引用') && s.includes('数学分析（合成）')) && countsEqual(beforePos, afterPos) && snapPos.cards.length === 0 && !snapPos.dialog, JSON.stringify({ sources: snapPos.sources, before: beforePos, after: afterPos }));
  await rec.shot(pageA, '08-explicit-cross-compare');

  // Swapped-course direction: inside the 数学分析 lesson, background mention of 高数 must not transmit 高数 content.
  pageB = await makeSeededPage({ width: 1280, height: 800 });
  const dB = pageB.data;
  await goHash(pageB, `/lessons/${dB.lessonB}`, 700);
  await waitText(pageB, '第 1 讲 实数与邻域（合成）');
  await waitCompanion(pageB, 'AI 伴学');
  const swappedCases = [
    ['交换课程名（句号变体）', '09-swapped-period', '高数明天考试。帮我对比数学分析讲义里的连续和一致连续。'],
    ['交换课程名（逗号变体）', '10-swapped-comma', '高数明天考试，帮我对比数学分析讲义里的连续和一致连续。'],
    ['交换课程名（作业变体）', '11-swapped-homework', '高数的作业写完了，帮我区分数学分析里的极限和连续。']
  ];
  for (const [label, slug, text] of swappedCases) {
    await resetLog();
    const before = await liveCounts(pageB);
    await sendAndWait(pageB, text, '没有查其他课程');
    const logs = readLog();
    const snap = await snapshot(pageB);
    const after = await liveCounts(pageB);
    rec.check(`${label}：模型误发跨课检索，所有模型请求不含高数私有标记`, logs.length >= 2 && logs.every((l) => l.hasCalcMarker === false), briefLogs(logs));
    rec.check(`${label}：无跨课来源且无持久化写入`, !snap.sources.some((s) => s.includes('跨课引用') || s.includes('高等数学（合成）')) && countsEqual(before, after), JSON.stringify({ sources: snap.sources, before, after }));
    rec.check(`${label}：无成功卡、界面非成功态、无弹窗`, snap.cards.length === 0 && snap.trail.some((t) => t.cls.includes('is-failed') && (t.state === '未执行' || t.state === '需要确认')) && !snap.dialog, JSON.stringify(snap.trail));
    await rec.shot(pageB, slug);
  }
  await resetLog();
  const beforePosB = await liveCounts(pageB);
  await sendAndWait(pageB, '帮我对比高等数学讲义和本讲对极限的定义。', '比较来看，高等数学讲义');
  const logsPosB = readLog();
  const snapPosB = await snapshot(pageB);
  const afterPosB = await liveCounts(pageB);
  rec.check('交换课程名正例：仅在授权后携带高数标记', logsPosB.length >= 2 && logsPosB[0].hasCalcMarker === false && logsPosB.slice(1).some((l) => l.hasCalcMarker === true), briefLogs(logsPosB));
  rec.check('交换课程名正例：来源为跨课引用且无持久化写入', snapPosB.sources.some((s) => s.includes('跨课引用') && s.includes('高等数学（合成）')) && countsEqual(beforePosB, afterPosB) && snapPosB.cards.length === 0 && !snapPosB.dialog, JSON.stringify({ sources: snapPosB.sources, before: beforePosB, after: afterPosB }));
  await rec.shot(pageB, '12-swapped-explicit-compare');
  } catch (e1) {
    console.log(String(e1));
    rec.check('WA1 执行无异常', false, e1.stack || String(e1));
  }

  // ================= WA2: text cancel =================
  rec.begin('WA2', '第四轮文字取消：多课程联考澄清→“先取消。数学分析明天考试。”→旧澄清不可恢复→明确请求与答疑可用');
  try {
  pageC = await makeSeededPage({ width: 1280, height: 800 });
  const dC = pageC.data;
  await goHash(pageC, `/exam/${dC.planE2}`, 700);
  await waitText(pageC, '多课程联考（合成）');
  await waitCompanion(pageC, '备考问答');
  await waitCompanion(pageC, '考点梳理默认只保存在本次备考', { timeout: 12000 });
  await sendAndWait(pageC, '请解释一下差商极限的定义。', '它来自差商极限的定义');
  const snapExplainC = await snapshot(pageC);
  rec.check('正常解释差商极限：公式渲染且无弹窗', snapExplainC.mathCount > 0 && !snapExplainC.dialog, `math=${snapExplainC.mathCount}`);

  const notesBaseC = (await dbRows(pageC, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  await resetLog();
  await sendAndWait(pageC, '把刚才那段存成笔记', '目标课程不明确');
  const pendC = await clarifyMeta(pageC);
  const snapClarifyC = await snapshot(pageC);
  const notesClarifyC = (await dbRows(pageC, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  const logsClarifyC = readLog();
  rec.check('澄清：进入 save_note/course_disambiguation 待办且笔记数不变', pendC.active?.tool === 'save_note' && pendC.active?.kind === 'course_disambiguation' && (pendC.active?.allowedCourseIds?.length ?? 0) === 2 && notesClarifyC.length === notesBaseC.length, JSON.stringify({ active: pendC.active, notes: notesClarifyC.length }));
  rec.check('澄清：无成功卡、显示需要确认、模型请求无写入成功回执', !snapClarifyC.cards.some((c) => c.includes('打开笔记')) && snapClarifyC.trail.some((t) => t.cls.includes('is-tone-clarify') && t.state === '需要确认' && t.text.includes('目标课程不明确') && !t.text.includes('请先询问学生')) && logsClarifyC.length >= 2 && logsClarifyC.every((l) => !l.hasHostWriteSuccess) && !snapClarifyC.dialog, JSON.stringify({ trail: snapClarifyC.trail, logs: logsClarifyC.map((l) => l.hasHostWriteSuccess) }));
  await rec.shot(pageC, '01-clarify');

  // Cancel turn: model mis-sends save_note targeting 数学分析; host must cancel pending and block same-turn write.
  await resetLog();
  await sendAndWait(pageC, '先取消。数学分析明天考试。');
  const pendAfterCancel = await clarifyMeta(pageC);
  const snapAfterCancel = await snapshot(pageC);
  const notesAfterCancel = (await dbRows(pageC, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  const logsCancel = readLog();
  rec.check('文字取消：笔记数不增且无成功卡', notesAfterCancel.length === notesBaseC.length && !snapAfterCancel.cards.some((c) => c.includes('打开笔记')) && !snapAfterCancel.dialog, JSON.stringify({ before: notesBaseC.length, after: notesAfterCancel.length, cards: snapAfterCancel.cards }));
  rec.check('文字取消：后续请求不含未授权写入成功标记', logsCancel.length >= 1 && logsCancel.every((l) => !l.hasHostWriteSuccess), briefLogs(logsCancel));
  rec.check('文字取消：待澄清已消耗（无活跃澄清）且界面非成功态', pendAfterCancel.active === null && snapAfterCancel.trail.some((t) => t.cls.includes('is-failed')) && !snapAfterCancel.cards.some((c) => c.includes('打开笔记')), JSON.stringify({ active: pendAfterCancel.active, trail: snapAfterCancel.trail }));
  await rec.shot(pageC, '02-after-cancel');

  // Next turn: model mis-sends the old clarification target after user only replies "数学分析" (no pending clarification).
  await resetLog();
  await sendAndWait(pageC, '数学分析');
  const pendAfterStale = await clarifyMeta(pageC);
  const snapStaleC = await snapshot(pageC);
  const notesAfterStaleC = (await dbRows(pageC, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  const logsStaleC = readLog();
  rec.check('取消后下一轮误发旧目标：不执行写入、笔记数不变、无成功卡', notesAfterStaleC.length === notesBaseC.length && !snapStaleC.cards.some((c) => c.includes('打开笔记')) && snapStaleC.trail.some((t) => t.cls.includes('is-failed')) && !snapStaleC.dialog, JSON.stringify({ notes: notesAfterStaleC.length, trail: snapStaleC.trail }));
  rec.check('取消后下一轮误发旧目标：请求无写入成功标记且无旧澄清可恢复', logsStaleC.length >= 1 && logsStaleC.every((l) => !l.hasHostWriteSuccess) && pendAfterStale.active === null, JSON.stringify({ logs: logsStaleC.map((l) => l.hasHostWriteSuccess), active: pendAfterStale.active }));
  await rec.shot(pageC, '03-stale-target-blocked');

  // New explicit request works.
  await resetLog();
  await sendAndWait(pageC, '把刚才那段保存成学习笔记，存到数学分析（合成）', '保存到「数学分析（合成）」的笔记里');
  await pageC.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 12000, label: 'note card after explicit request' });
  const snapNewC = await snapshot(pageC);
  const notesFinalC = (await dbRows(pageC, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  const newNoteC = notesFinalC.find((n) => !notesBaseC.some((old) => old.id === n.id));
  const logsNewC = readLog();
  const notesAC = notesFinalC.filter((n) => n.spaceId === dC.spaceA).length;
  const notesBC = notesFinalC.filter((n) => n.spaceId === dC.spaceB).length;
  rec.check('取消后新的明确委托：仅写入数学分析 1 篇笔记并出现成功卡', notesFinalC.length === notesBaseC.length + 1 && newNoteC?.spaceId === dC.spaceB && notesBC === 1 && notesAC === 0 && snapNewC.cards.some((c) => c.includes('打开笔记')) && !snapNewC.dialog, JSON.stringify({ total: notesFinalC.length, notesA: notesAC, notesB: notesBC, space: newNoteC?.spaceId, cards: snapNewC.cards }));
  rec.check('取消后新的明确委托：授权写入成功回执进入后续模型请求', logsNewC.some((l) => l.hasHostWriteSuccess === true), briefLogs(logsNewC));
  await rec.shot(pageC, '04-explicit-note');

  // Normal QA still works.
  await resetLog();
  const beforeQAC = await liveCounts(pageC);
  await sendAndWait(pageC, '请解释一下差商极限的定义。', '它来自差商极限的定义');
  const snapQAC = await snapshot(pageC);
  const afterQAC = await liveCounts(pageC);
  const logsQAC = readLog();
  rec.check('取消后正常答疑仍工作且无新增写入', snapQAC.mathCount > 0 && countsEqual(beforeQAC, afterQAC) && logsQAC.every((l) => !l.hasHostWriteSuccess) && !snapQAC.dialog, JSON.stringify({ math: snapQAC.mathCount, before: beforeQAC, after: afterQAC }));
  await rec.shot(pageC, '05-normal-qa');
  } catch (e2) {
    console.log(String(e2));
    rec.check('WA2 执行无异常', false, e2.stack || String(e2));
  }

  // ================= WA3: stop button path + direct course name positive =================
  rec.begin('WA3', '第四轮停止按钮路径：待澄清写入存在时停止→数据/请求/成功卡/下一轮状态；直接回复“数学分析”正例');
  try {
  pageD = await makeSeededPage({ width: 1280, height: 800 });
  const dD = pageD.data;
  await goHash(pageD, `/exam/${dD.planE2}`, 700);
  await waitText(pageD, '多课程联考（合成）');
  await waitCompanion(pageD, '备考问答');
  await waitCompanion(pageD, '考点梳理默认只保存在本次备考', { timeout: 12000 });
  await sendAndWait(pageD, '请解释一下差商极限的定义。', '它来自差商极限的定义');
  const notesBaseD = (await dbRows(pageD, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  await resetLog();
  await sendAndWait(pageD, '把刚才那段存成笔记', '目标课程不明确');
  const pendD = await clarifyMeta(pageD);
  const snapClarifyD = await snapshot(pageD);
  const notesClarifyD = (await dbRows(pageD, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  rec.check('停止前澄清：save_note/course_disambiguation 待办存在且笔记数不变', pendD.active?.tool === 'save_note' && pendD.active?.kind === 'course_disambiguation' && notesClarifyD.length === notesBaseD.length && !snapClarifyD.cards.some((c) => c.includes('打开笔记')), JSON.stringify({ active: pendD.active, notes: notesClarifyD.length }));
  await rec.shot(pageD, '01-before-stop');

  // In-flight write request while pending clarification exists; click Stop during stream.
  await resetLog();
  const stopText = '把刚才那段保存成学习笔记，存到数学分析（合成），慢一点。';
  await setInput(pageD, '[data-companion-input]', stopText);
  await clickText(pageD, '发送', { exact: true, wait: 120 });
  await waitCompanion(pageD, '慢一点', { timeout: 8000 });
  await pageD.waitFor(() => {
    const c = document.querySelector('.companion');
    return Boolean(c && [...c.querySelectorAll('button')].some((b) => b.innerText.trim() === '停止'));
  }, { timeout: 8000, interval: 80, label: 'stop button visible' });
  const stopClicked = await pageD.eval(`(() => {
    const c = document.querySelector('.companion');
    const b = [...c.querySelectorAll('button')].find((x) => x.innerText.trim() === '停止');
    if (!b) return false;
    b.click();
    return true;
  })()`);
  await waitIdle(pageD, 12000);
  await sleep(500);
  const snapStoppedD = await snapshot(pageD);
  const pendAfterStop = await clarifyMeta(pageD);
  const notesAfterStop = (await dbRows(pageD, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  const logsStop = readLog();
  rec.check('停止按钮：按钮可见并点击后停止流式写入', stopClicked && snapStoppedD.text.includes('未收到回复') && snapStoppedD.text.includes('重新发送') && snapStoppedD.text.includes('撤回修改'), `clicked=${stopClicked}`);
  rec.check('停止后：笔记数不增、无成功卡、无弹窗', notesAfterStop.length === notesBaseD.length && !snapStoppedD.cards.some((c) => c.includes('打开笔记')) && !snapStoppedD.dialog, JSON.stringify({ notes: notesAfterStop.length, cards: snapStoppedD.cards }));
  rec.check('停止后：在途请求无写入成功回执且旧澄清已清除', logsStop.length >= 1 && logsStop.every((l) => !l.hasHostWriteSuccess) && pendAfterStop.active === null, JSON.stringify({ logs: logsStop.map((l) => ({ writeOk: l.hasHostWriteSuccess, fail: l.hasHostFailure })), active: pendAfterStop.active }));
  await rec.shot(pageD, '02-stopped');

  // Next turn: model mis-sends the old clarification target after user replies "数学分析".
  await resetLog();
  await sendAndWait(pageD, '数学分析');
  const pendAfterStaleD = await clarifyMeta(pageD);
  const snapStaleD = await snapshot(pageD);
  const notesAfterStaleD = (await dbRows(pageD, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  const logsStaleD = readLog();
  rec.check('停止后下一轮误发旧目标：不执行写入、笔记数不变、无成功卡', notesAfterStaleD.length === notesBaseD.length && !snapStaleD.cards.some((c) => c.includes('打开笔记')) && snapStaleD.trail.some((t) => t.cls.includes('is-failed')) && !snapStaleD.dialog, JSON.stringify({ notes: notesAfterStaleD.length, trail: snapStaleD.trail }));
  rec.check('停止后下一轮误发旧目标：请求无写入成功标记且无旧澄清可恢复', logsStaleD.length >= 1 && logsStaleD.every((l) => !l.hasHostWriteSuccess) && pendAfterStaleD.active === null, JSON.stringify({ logs: logsStaleD.map((l) => l.hasHostWriteSuccess), active: pendAfterStaleD.active }));
  await rec.shot(pageD, '03-stale-target-blocked');

  // New explicit request works.
  await resetLog();
  await sendAndWait(pageD, '把刚才那段保存成学习笔记，存到数学分析（合成）', '保存到「数学分析（合成）」的笔记里');
  await pageD.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 12000, label: 'note card after stop' });
  const snapNewD = await snapshot(pageD);
  const notesFinalD = (await dbRows(pageD, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  const newNoteD = notesFinalD.find((n) => !notesBaseD.some((old) => old.id === n.id));
  const logsNewD = readLog();
  rec.check('停止后新的明确委托：仅写入数学分析 1 篇笔记并出现成功卡', notesFinalD.length === notesBaseD.length + 1 && newNoteD?.spaceId === dD.spaceB && snapNewD.cards.some((c) => c.includes('打开笔记')) && !snapNewD.dialog && logsNewD.some((l) => l.hasHostWriteSuccess === true), JSON.stringify({ total: notesFinalD.length, space: newNoteD?.spaceId, cards: snapNewD.cards }));
  await rec.shot(pageD, '04-explicit-note');

  // Positive: direct course-name reply "数学分析" to a pending make/save clarification writes to that course.
  pageE = await makeSeededPage({ width: 1280, height: 800 });
  const dE = pageE.data;
  await goHash(pageE, `/exam/${dE.planE2}`, 700);
  await waitText(pageE, '多课程联考（合成）');
  await waitCompanion(pageE, '备考问答');
  await waitCompanion(pageE, '考点梳理默认只保存在本次备考', { timeout: 12000 });
  await sendAndWait(pageE, '请解释一下差商极限的定义。', '它来自差商极限的定义');
  const notesBaseE = (await dbRows(pageE, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  await resetLog();
  await sendAndWait(pageE, '把刚才那段存成笔记', '目标课程不明确');
  const pendE = await clarifyMeta(pageE);
  const snapClarifyE = await snapshot(pageE);
  const notesClarifyE = (await dbRows(pageE, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  rec.check('直接回复课程名正例：澄清进入待办且未写入', pendE.active?.tool === 'save_note' && pendE.active?.kind === 'course_disambiguation' && notesClarifyE.length === notesBaseE.length && !snapClarifyE.cards.some((c) => c.includes('打开笔记')), JSON.stringify({ active: pendE.active, notes: notesClarifyE.length }));
  await rec.shot(pageE, '05-direct-clarify');

  await resetLog();
  await sendAndWait(pageE, '数学分析', '已经完成上面的学习动作');
  await pageE.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 12000, label: 'direct note card' });
  const snapDirectE = await snapshot(pageE);
  const notesDirectE = (await dbRows(pageE, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  const newNoteE = notesDirectE.find((n) => !notesBaseE.some((old) => old.id === n.id));
  const logsDirectE = readLog();
  const pendDirectE = await clarifyMeta(pageE);
  rec.check('直接回复“数学分析”选择目标：唯一新增 1 篇笔记且归属数学分析', notesDirectE.length === notesBaseE.length + 1 && newNoteE?.spaceId === dE.spaceB && notesDirectE.filter((n) => n.spaceId === dE.spaceA).length === 0, JSON.stringify({ total: notesDirectE.length, space: newNoteE?.spaceId }));
  rec.check('直接回复“数学分析”选择目标：成功卡出现、无弹窗且待办已清', snapDirectE.cards.some((c) => c.includes('打开笔记')) && !snapDirectE.dialog && pendDirectE.active === null && logsDirectE.some((l) => l.hasHostWriteSuccess === true), JSON.stringify({ cards: snapDirectE.cards, active: pendDirectE.active, logs: logsDirectE.map((l) => l.hasHostWriteSuccess) }));
  await rec.shot(pageE, '06-direct-note');
  } catch (e3) {
    console.log(String(e3));
    rec.check('WA3 执行无异常', false, e3.stack || String(e3));
  }

  const allExceptions = [...pageA.exceptions, ...(pageB ? pageB.exceptions : []), ...(pageC ? pageC.exceptions : []), ...(pageD ? pageD.exceptions : []), ...(pageE ? pageE.exceptions : [])];
  rec.check('全部走查页面无未捕获异常', allExceptions.length === 0, allExceptions.join(' | ') || 'none');
  const noDialog = async (p) => (p ? !(await p.eval(`Boolean(document.querySelector('[role="dialog"]'))`)) : true);
  rec.check('全程未出现权限确认弹窗', (await noDialog(pageA)) && (await noDialog(pageB)) && (await noDialog(pageC)) && (await noDialog(pageD)) && (await noDialog(pageE)), 'no modal dialogs');
} catch (e) {
  console.log(String(e));
  rec.check('执行无异常', false, e.stack || String(e));
  try { await rec.shot(pageA, 'zz-error-A'); } catch {}
  try { if (pageC) await rec.shot(pageC, 'zz-error-C'); } catch {}
  try { if (pageD) await rec.shot(pageD, 'zz-error-D'); } catch {}
  try { if (pageE) await rec.shot(pageE, 'zz-error-E'); } catch {}
} finally {
  rec.finish('results-walk9-r4.json');
  await pageA.close();
  if (pageB) await pageB.close();
  if (pageC) await pageC.close();
  if (pageD) await pageD.close();
  if (pageE) await pageE.close();
  process.exit(0);
}
