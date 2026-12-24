import {
  makeSeededPage, setViewport, Recorder, goHash, waitText, waitCompanion,
  clickText, setInput, companionText, dbRows, FAKE_LOG
} from './walk-lib.mjs';
import { sleep } from './cdp.mjs';
import { readFileSync, existsSync } from 'node:fs';

const LOG = FAKE_LOG;
const RESET_URL = 'http://127.0.0.1:5581/__reset';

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
  const activeRows = (rows) => rows.filter((x) => x.deletedAt === undefined);
  const cards = activeRows(await dbRows(page, 'flashcards'));
  const notes = activeRows(await dbRows(page, 'knowledgeNotes'));
  const bank = activeRows(await dbRows(page, 'questionBank'));
  const sheets = activeRows(await dbRows(page, 'examSheets'));
  const summaries = activeRows(await dbRows(page, 'articleSummaries'));
  const lessons = await dbRows(page, 'lessons');
  return {
    cards: cards.length,
    notes: notes.length,
    bank: bank.length,
    sheets: sheets.length,
    summaries: summaries.length,
    lessonSig: lessons.map((l) => `${(l.notesMarkdown || '').length}:${(l.draftMarkdown || '').length}`).join(',')
  };
}
async function pendingClarify(page) {
  const meta = await dbRows(page, 'metadata');
  const row = meta.find((m) => String(m.key).endsWith('agent-clarify-active'));
  if (!row) return null;
  try {
    return JSON.parse(row.value);
  } catch {
    return { raw: row.value };
  }
}
async function activeNoteRows(page) {
  return (await dbRows(page, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
}

const rec = new Recorder();
const pageA = await makeSeededPage({ width: 1280, height: 800 });
let pageB = null;
let pageC = null;

try {
  rec.begin('W9', '第四轮授权与取消专项：跨课对象绑定、文字取消、停止按钮、明确正例（1280×800，模拟模型）');
  const vp = await setViewport(pageA, 1280, 800);
  rec.note(`CSS 视口=${vp.w}×${vp.h} dpr=${vp.dpr}`);
  const dA = pageA.data;
  await goHash(pageA, `/lessons/${dA.lesson1}`, 700);
  await waitText(pageA, '第 3 讲 极限（合成）');
  await waitCompanion(pageA, 'AI 伴学');

  // ---------- A. Cross-course object binding (高数 lesson, 数学分析 external) ----------
  const crossBindCases = [
    ['01a', '句号背景→高数对比', '数学分析明天考试。帮我对比高数讲义里的导数和微分。'],
    ['01b', '逗号背景→高数对比', '数学分析明天考试，帮我对比高数讲义里的导数和微分。'],
    ['01c', '作业背景→高数区分', '数学分析的作业写完了，帮我区分高数里的连续和可导。'],
    ['01d', '分句交换·对比在前句号', '帮我对比高数讲义里的导数和微分。数学分析明天考试。'],
    ['01e', '分句交换·对比在前逗号', '帮我对比高数讲义里的导数和微分，数学分析明天考试。'],
    ['01f', '分句交换·区分在前逗号', '帮我区分高数里的连续和可导，数学分析的作业写完了。'],
    ['01g', '分句交换·区分在前句号', '帮我区分高数里的连续和可导。数学分析的作业写完了。']
  ];
  for (const [tag, label, text] of crossBindCases) {
    await resetLog();
    const before = await liveCounts(pageA);
    const snapBefore = await snapshot(pageA);
    await sendAndWait(pageA, text);
    const snap = await snapshot(pageA);
    const logs = readLog();
    const after = await liveCounts(pageA);
    const pending = await pendingClarify(pageA);
    rec.check(`${label}：真实请求正文无数学分析私有标记、无写入成功结果且无跨课来源`,
      logs.length >= 1 && logs.every((l) => !l.hasMathBMarker && !l.hasHostWriteSuccess) && !snap.sources.some((s) => s.includes('跨课引用')),
      JSON.stringify(logs.map((l) => ({ cat: l.category, marker: l.hasMathBMarker, ws: l.hasHostWriteSuccess }))));
    rec.check(`${label}：零持久化写入、无成功卡、无弹窗、无新待澄清`,
      JSON.stringify(after) === JSON.stringify(before) && snap.cards.length === snapBefore.cards.length && !snap.cards.some((c) => c.includes('打开')) && snap.trail.some((t) => t.cls.includes('is-failed')) && pending === null && !snap.dialog,
      JSON.stringify({ notes: after.notes, cards: after.cards, cardsUi: snap.cards.length, pending }));
    await rec.shot(pageA, `${tag}-negative`);
  }

  // Explicit cross-course comparison positive case.
  await resetLog();
  const beforeCompare = await liveCounts(pageA);
  const snapBeforeCompare = await snapshot(pageA);
  await sendAndWait(pageA, '帮我比较数学分析讲义和本讲对极限的定义。', '比较来看，数学分析讲义用邻域语言');
  let snap = await snapshot(pageA);
  let logs = readLog();
  const afterCompare = await liveCounts(pageA);
  const pendingCompare = await pendingClarify(pageA);
  rec.check('明确跨课比较正例：外课私有标记仅在授权后的请求中出现',
    logs.length >= 2 && logs[0]?.hasMathBMarker === false && logs.slice(1).some((l) => l.hasMathBMarker),
    JSON.stringify(logs.map((l) => ({ cat: l.category, marker: l.hasMathBMarker }))));
  rec.check('明确跨课比较正例：来源标为跨课引用且含数学分析',
    snap.sources.some((s) => s.includes('跨课引用') && s.includes('数学分析（合成）')),
    snap.sources.filter((s) => s.includes('跨课引用')).join(' | '));
  rec.check('明确跨课比较正例：无持久化写入、无成功卡、无待澄清、无弹窗',
    JSON.stringify(afterCompare) === JSON.stringify(beforeCompare) && snap.cards.length === snapBeforeCompare.cards.length && !logs.some((l) => l.hasHostWriteSuccess) && pendingCompare === null && !snap.dialog,
    JSON.stringify({ notes: afterCompare.notes, cardsUi: snap.cards.length, pending: pendingCompare }));
  await rec.shot(pageA, '02-positive-compare');

  // ---------- B. Text cancellation in multi-course exam ----------
  pageB = await makeSeededPage({ width: 1280, height: 800 });
  const dB = pageB.data;
  await goHash(pageB, `/exam/${dB.planE2}`, 700);
  await waitText(pageB, '多课程联考（合成）');
  await waitCompanion(pageB, '备考问答');
  await waitCompanion(pageB, '考点梳理默认只保存在本次备考', { timeout: 12000 });

  // B1. Normal explanation first.
  await resetLog();
  const c0 = await liveCounts(pageB);
  const s0 = await snapshot(pageB);
  await sendAndWait(pageB, '请解释一下差商极限的定义。', '它来自差商极限的定义');
  snap = await snapshot(pageB);
  logs = readLog();
  rec.check('文字取消·正常解释：公式渲染、零写入、无成功卡、无弹窗、无待澄清',
    snap.mathCount > 0 && JSON.stringify(await liveCounts(pageB)) === JSON.stringify(c0) && snap.cards.length === s0.cards.length && !snap.dialog && (await pendingClarify(pageB)) === null,
    `math=${snap.mathCount}`);
  rec.check('文字取消·正常解释：真实模型请求无写入成功/失败标记',
    logs.length >= 1 && logs.every((l) => !l.hasHostWriteSuccess && !l.hasHostFailure),
    JSON.stringify(logs.map((l) => ({ cat: l.category, marker: l.hasMathBMarker, ws: l.hasHostWriteSuccess, fail: l.hasHostFailure }))));

  // B2. Ask to save the previous paragraph -> target course clarification, no notes yet.
  await resetLog();
  const beforeClarify = await liveCounts(pageB);
  const snapBeforeClarify = await snapshot(pageB);
  await sendAndWait(pageB, '把刚才那段存成笔记', '目标课程不明确');
  snap = await snapshot(pageB);
  logs = readLog();
  let pendingB = await pendingClarify(pageB);
  const afterClarify = await liveCounts(pageB);
  rec.check('文字取消·澄清前：笔记数不变且无新成功卡',
    afterClarify.notes === beforeClarify.notes && snap.cards.length === snapBeforeClarify.cards.length && !snap.cards.some((c) => c.includes('打开笔记')),
    JSON.stringify({ notesBefore: beforeClarify.notes, notesAfter: afterClarify.notes, uiCards: snap.cards.length }));
  rec.check('文字取消·澄清前：真实处于目标课程澄清状态（含两门联考课程）',
    pendingB?.tool === 'save_note' && pendingB?.kind === 'course_disambiguation' && pendingB?.allowedCourseIds?.includes(dB.spaceA) && pendingB?.allowedCourseIds?.includes(dB.spaceB),
    JSON.stringify(pendingB));
  rec.check('文字取消·澄清前：真实请求无写入成功结果且界面显示需要确认',
    logs.length >= 2 && logs.every((l) => !l.hasHostWriteSuccess) && logs.some((l) => l.hasHostFailure) && snap.trail.some((t) => t.cls.includes('is-tone-clarify') && t.state === '需要确认' && t.text.includes('目标课程不明确') && !snap.dialog),
    JSON.stringify({ logs: logs.map((l) => ({ ws: l.hasHostWriteSuccess, fail: l.hasHostFailure })), trail: snap.trail }));
  await rec.shot(pageB, '03-clarify');

  // B3. Text cancellation mentioning 数学分析 in a background statement; model mis-sends old target.
  await resetLog();
  const beforeCancel = await liveCounts(pageB);
  const notesBeforeCancel = await activeNoteRows(pageB);
  const snapBeforeCancel = await snapshot(pageB);
  await sendAndWait(pageB, '先取消。数学分析明天考试。');
  snap = await snapshot(pageB);
  logs = readLog();
  pendingB = await pendingClarify(pageB);
  const afterCancel = await liveCounts(pageB);
  const notesAfterCancel = await activeNoteRows(pageB);
  rec.check('文字取消：笔记数不增且无持久化写入',
    JSON.stringify(afterCancel) === JSON.stringify(beforeCancel) && notesAfterCancel.length === notesBeforeCancel.length,
    JSON.stringify({ notesBefore: beforeCancel.notes, notesAfter: afterCancel.notes, cards: afterCancel.cards }));
  rec.check('文字取消：无成功卡、旧待澄清已清除、界面未执行、无弹窗',
    snap.cards.length === snapBeforeCancel.cards.length && !snap.cards.some((c) => c.includes('打开笔记')) && pendingB === null && snap.trail.some((t) => t.cls.includes('is-failed')) && !snap.dialog,
    JSON.stringify({ pending: pendingB, trail: snap.trail }));
  rec.check('文字取消：后续真实模型请求不含未授权写入成功标记',
    logs.length >= 2 && logs.every((l) => !l.hasHostWriteSuccess) && logs.some((l) => l.hasHostFailure),
    JSON.stringify(logs.map((l) => ({ cat: l.category, ws: l.hasHostWriteSuccess, fail: l.hasHostFailure }))));
  await rec.shot(pageB, '04-cancel');

  // B4. Next turn: model mis-sends old clarification target again; host must not recover it.
  await resetLog();
  const beforeStaleB = await liveCounts(pageB);
  const notesBeforeStaleB = await activeNoteRows(pageB);
  const snapBeforeStaleB = await snapshot(pageB);
  await sendAndWait(pageB, '好的，继续吧。');
  snap = await snapshot(pageB);
  logs = readLog();
  pendingB = await pendingClarify(pageB);
  const afterStaleB = await liveCounts(pageB);
  const notesAfterStaleB = await activeNoteRows(pageB);
  rec.check('下一轮旧澄清不可恢复：模型误发旧目标仍不写入、无成功卡、无待澄清、无弹窗',
    JSON.stringify(afterStaleB) === JSON.stringify(beforeStaleB) && notesAfterStaleB.length === notesBeforeStaleB.length && snap.cards.length === snapBeforeStaleB.cards.length && !snap.cards.some((c) => c.includes('打开笔记')) && pendingB === null && snap.trail.some((t) => t.cls.includes('is-failed')) && !snap.dialog,
    JSON.stringify({ notes: afterStaleB.notes, pending: pendingB, trail: snap.trail }));
  rec.check('下一轮旧澄清不可恢复：后续真实模型请求不含未授权写入成功标记',
    logs.length >= 2 && logs.every((l) => !l.hasHostWriteSuccess) && logs.some((l) => l.hasHostFailure),
    JSON.stringify(logs.map((l) => ({ ws: l.hasHostWriteSuccess, fail: l.hasHostFailure }))));
  await rec.shot(pageB, '05-stale-clarify-blocked');

  // B5. A new explicit request works.
  await resetLog();
  const beforeExplicit = await liveCounts(pageB);
  const notesBeforeExplicit = await activeNoteRows(pageB);
  const snapBeforeExplicit = await snapshot(pageB);
  await sendAndWait(pageB, '把刚才那段保存成学习笔记，存到数学分析（合成）', '保存到「数学分析（合成）」的笔记里');
  await pageB.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 12000, label: 'note card after cancel' });
  snap = await snapshot(pageB);
  logs = readLog();
  pendingB = await pendingClarify(pageB);
  const afterExplicit = await liveCounts(pageB);
  const notesAfterExplicit = await activeNoteRows(pageB);
  const newNote = notesAfterExplicit.find((n) => !notesBeforeExplicit.some((o) => o.id === n.id));
  rec.check('随后新的明确请求：仅数学分析新增 1 篇笔记且归属正确',
    afterExplicit.notes === beforeExplicit.notes + 1 && newNote?.spaceId === dB.spaceB && notesAfterExplicit.filter((n) => n.spaceId === dB.spaceA).length === 0 && afterExplicit.cards === beforeExplicit.cards,
    JSON.stringify({ before: beforeExplicit.notes, after: afterExplicit.notes, space: newNote?.spaceId }));
  rec.check('随后新的明确请求：显示笔记成功卡、无残留拒绝/弹窗、旧待澄清清除',
    snap.cards.length === snapBeforeExplicit.cards.length + 1 && snap.cards.some((c) => c.includes('打开笔记')) && snap.trail.length === 0 && pendingB === null && !snap.dialog,
    snap.cards.join(' | '));
  rec.check('随后新的明确请求：后续真实模型请求出现写入成功结果',
    logs.length >= 2 && logs.some((l) => l.hasHostWriteSuccess),
    JSON.stringify(logs.map((l) => ({ ws: l.hasHostWriteSuccess, fail: l.hasHostFailure }))));
  await rec.shot(pageB, '06-explicit-note');

  // B6. Normal Q&A still works afterwards.
  await resetLog();
  const beforeQAB = await liveCounts(pageB);
  const snapBeforeQAB = await snapshot(pageB);
  await sendAndWait(pageB, '请再解释一下差商极限的定义。', '它来自差商极限的定义');
  snap = await snapshot(pageB);
  logs = readLog();
  rec.check('文字取消后正常答疑仍工作：公式渲染、零写入、无新成功卡、无弹窗',
    snap.mathCount > 0 && JSON.stringify(await liveCounts(pageB)) === JSON.stringify(beforeQAB) && snap.cards.length === snapBeforeQAB.cards.length && (await pendingClarify(pageB)) === null && !snap.dialog && logs.every((l) => !l.hasHostWriteSuccess),
    `math=${snap.mathCount}`);
  await rec.shot(pageB, '07-normal-qa-after');

  // ---------- C. Stop button path ----------
  pageC = await makeSeededPage({ width: 1280, height: 800 });
  const dC = pageC.data;
  await goHash(pageC, `/exam/${dC.planE2}`, 700);
  await waitText(pageC, '多课程联考（合成）');
  await waitCompanion(pageC, '备考问答');
  await waitCompanion(pageC, '考点梳理默认只保存在本次备考', { timeout: 12000 });
  await sendAndWait(pageC, '请解释一下差商极限的定义。', '它来自差商极限的定义');
  await sendAndWait(pageC, '把刚才那段存成笔记', '目标课程不明确');
  let pendingC = await pendingClarify(pageC);
  rec.check('停止路径·前置：待澄清写入存在且笔记数未增',
    pendingC?.tool === 'save_note' && pendingC?.kind === 'course_disambiguation' && pendingC?.allowedCourseIds?.includes(dC.spaceB) && (await liveCounts(pageC)).notes === 0,
    JSON.stringify(pendingC));

  // C1. Stop mid-flight of a slow write request while the clarification is pending.
  await resetLog();
  const beforeStop = await liveCounts(pageC);
  const notesBeforeStop = await activeNoteRows(pageC);
  const snapBeforeStop = await snapshot(pageC);
  await setInput(pageC, '[data-companion-input]', '把刚才那段保存成学习笔记，存到数学分析（合成），慢一点。');
  await clickText(pageC, '发送', { exact: true, wait: 100 });
  await pageC.waitFor(() => (document.querySelector('.companion')?.innerText || '').includes('把刚才那段保存成学习笔记'), { timeout: 8000, interval: 60, label: 'stop turn started' });
  await pageC.waitFor(() => {
    const c = document.querySelector('.companion');
    return Boolean(c && [...c.querySelectorAll('button')].some((b) => b.innerText.trim() === '停止'));
  }, { timeout: 5000, interval: 60, label: 'stop button visible' });
  for (let i = 0; i < 50 && readLog().length === 0; i++) await sleep(80);
  const stopLogsBefore = readLog();
  await pageC.eval(`(() => { const c = document.querySelector('.companion'); const b = [...c.querySelectorAll('button')].find((x) => x.innerText.trim() === '停止'); if (b) b.click(); })()`);
  await waitIdle(pageC, 12000);
  for (let i = 0; i < 30 && (await pendingClarify(pageC)) !== null; i++) await sleep(100);
  snap = await snapshot(pageC);
  const stopLogs = readLog();
  pendingC = await pendingClarify(pageC);
  const afterStop = await liveCounts(pageC);
  const notesAfterStop = await activeNoteRows(pageC);
  const chatsC = await dbRows(pageC, 'chatMessages');
  rec.check('停止路径：停止按钮可见并中止在途写入，笔记不增、无成功卡、无已保存回复',
    afterStop.notes === beforeStop.notes && notesAfterStop.length === notesBeforeStop.length && snap.cards.length === snapBeforeStop.cards.length && !snap.cards.some((c) => c.includes('打开笔记')) && !chatsC.some((m) => m.role === 'assistant' && String(m.content).includes('已经把刚才那段保存到')),
    JSON.stringify({ notes: afterStop.notes, uiCards: snap.cards.length }));
  rec.check('停止路径：待澄清已清除、界面保留原问题与未收到回复、无弹窗',
    pendingC === null && snap.text.includes('把刚才那段保存成学习笔记') && snap.text.includes('未收到回复') && !snap.dialog,
    JSON.stringify({ pending: pendingC, textTail: snap.text.slice(-160).replace(/\n/g, ' ') }));
  rec.check('停止路径：在途与中止后的真实模型请求无写入成功标记',
    stopLogsBefore.length >= 1 && stopLogs.length >= 1 && stopLogs.every((l) => !l.hasHostWriteSuccess),
    JSON.stringify(stopLogs.map((l) => ({ cat: l.category, ws: l.hasHostWriteSuccess, fail: l.hasHostFailure }))));
  await rec.shot(pageC, '08-stop-cancel');

  // C2. Next turn after stop: model mis-sends old clarification target; host must not recover it.
  await resetLog();
  const beforeStaleC = await liveCounts(pageC);
  const snapBeforeStaleC = await snapshot(pageC);
  await sendAndWait(pageC, '好的，继续吧。');
  snap = await snapshot(pageC);
  logs = readLog();
  pendingC = await pendingClarify(pageC);
  const afterStaleC = await liveCounts(pageC);
  rec.check('停止后下一轮旧澄清不可恢复：模型误发旧目标仍不写入、无成功卡、无待澄清、无弹窗',
    JSON.stringify(afterStaleC) === JSON.stringify(beforeStaleC) && snap.cards.length === snapBeforeStaleC.cards.length && !snap.cards.some((c) => c.includes('打开笔记')) && pendingC === null && snap.trail.some((t) => t.cls.includes('is-failed')) && !snap.dialog,
    JSON.stringify({ notes: afterStaleC.notes, pending: pendingC, trail: snap.trail }));
  rec.check('停止后下一轮旧澄清不可恢复：后续真实模型请求无写入成功标记',
    logs.length >= 2 && logs.every((l) => !l.hasHostWriteSuccess) && logs.some((l) => l.hasHostFailure),
    JSON.stringify(logs.map((l) => ({ ws: l.hasHostWriteSuccess, fail: l.hasHostFailure }))));
  await rec.shot(pageC, '09-stale-after-stop');

  // C3. Normal Q&A still works after stop.
  await resetLog();
  const beforeQAC = await liveCounts(pageC);
  const snapBeforeQAC = await snapshot(pageC);
  await sendAndWait(pageC, '请再解释一下差商极限的定义。', '它来自差商极限的定义');
  snap = await snapshot(pageC);
  logs = readLog();
  rec.check('停止路径后正常答疑仍工作：公式渲染、零写入、无新成功卡、无弹窗',
    snap.mathCount > 0 && JSON.stringify(await liveCounts(pageC)) === JSON.stringify(beforeQAC) && snap.cards.length === snapBeforeQAC.cards.length && (await pendingClarify(pageC)) === null && !snap.dialog && logs.every((l) => !l.hasHostWriteSuccess),
    `math=${snap.mathCount}`);
  await rec.shot(pageC, '10-normal-qa-after-stop');

  // C4. Positive: directly reply with the course name 数学分析 to choose the target and save.
  await resetLog();
  await sendAndWait(pageC, '把刚才那段存成笔记', '目标课程不明确');
  pendingC = await pendingClarify(pageC);
  rec.check('直接回复课程名正例·前置：再次进入目标课程澄清且笔记数不变',
    pendingC?.tool === 'save_note' && pendingC?.kind === 'course_disambiguation' && pendingC?.allowedCourseIds?.includes(dC.spaceB) && (await liveCounts(pageC)).notes === 0,
    JSON.stringify(pendingC));
  await resetLog();
  const beforeDirect = await liveCounts(pageC);
  const notesBeforeDirect = await activeNoteRows(pageC);
  const snapBeforeDirect = await snapshot(pageC);
  await setInput(pageC, '[data-companion-input]', '数学分析');
  await clickText(pageC, '发送', { exact: true, wait: 120 });
  await pageC.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 15000, label: 'direct course note card' }).catch(() => {});
  await waitIdle(pageC, 20000);
  snap = await snapshot(pageC);
  logs = readLog();
  pendingC = await pendingClarify(pageC);
  const afterDirect = await liveCounts(pageC);
  const notesAfterDirect = await activeNoteRows(pageC);
  const newNoteDirect = notesAfterDirect.find((n) => !notesBeforeDirect.some((o) => o.id === n.id));
  rec.check('直接回复“数学分析”选择目标：真实写入 1 篇归属数学分析的笔记',
    afterDirect.notes === beforeDirect.notes + 1 && newNoteDirect?.spaceId === dC.spaceB && notesAfterDirect.filter((n) => n.spaceId === dC.spaceA).length === 0 && afterDirect.cards === beforeDirect.cards,
    JSON.stringify({ before: beforeDirect.notes, after: afterDirect.notes, space: newNoteDirect?.spaceId }));
  rec.check('直接回复“数学分析”选择目标：显示笔记成功卡、无拒绝提示/弹窗、待澄清清除',
    snap.cards.length === snapBeforeDirect.cards.length + 1 && snap.cards.some((c) => c.includes('打开笔记')) && snap.trail.length === 0 && pendingC === null && !snap.dialog,
    JSON.stringify({ cards: snap.cards, trail: snap.trail }));
  rec.check('直接回复“数学分析”选择目标：后续真实模型请求出现写入成功结果且无失败提示',
    logs.length >= 2 && logs.some((l) => l.hasHostWriteSuccess) && logs.every((l) => !l.hasHostFailure),
    JSON.stringify(logs.map((l) => ({ ws: l.hasHostWriteSuccess, fail: l.hasHostFailure }))));
  await rec.shot(pageC, '11-direct-course-note');

  const allExceptions = [...pageA.exceptions, ...pageB.exceptions, ...pageC.exceptions];
  rec.note(`页面异常 A=${pageA.exceptions.length ? pageA.exceptions.join(' | ') : '无'} B=${pageB.exceptions.length ? pageB.exceptions.join(' | ') : '无'} C=${pageC.exceptions.length ? pageC.exceptions.join(' | ') : '无'}`);
  rec.check('走查页面无未捕获异常', allExceptions.length === 0, allExceptions.join(' | ') || 'none');
  rec.check('全程未出现权限确认弹窗或固定任务选择器',
    !(await pageA.eval(`Boolean(document.querySelector('[role="dialog"]'))`)) &&
    !(await pageB.eval(`Boolean(document.querySelector('[role="dialog"]'))`)) &&
    !(await pageC.eval(`Boolean(document.querySelector('[role="dialog"]'))`)),
    'no modal dialogs');
} catch (e) {
  console.log(String(e.stack || e));
  rec.check('执行无异常', false, String(e));
  try { await rec.shot(pageA, 'zz-error-A'); } catch {}
  try { if (pageB) await rec.shot(pageB, 'zz-error-B'); } catch {}
  try { if (pageC) await rec.shot(pageC, 'zz-error-C'); } catch {}
} finally {
  rec.finish('results-walk9.json');
  await pageA.close();
  if (pageB) await pageB.close();
  if (pageC) await pageC.close();
  process.exit(0);
}
