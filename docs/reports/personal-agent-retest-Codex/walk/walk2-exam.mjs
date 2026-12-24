import { makeSeededPage, setViewport, Recorder, goHash, waitApp, clickText, clickSel, setInput, askCompanion, waitText, waitCompanion, dbRows, companionText } from './walk-lib.mjs';
import { sleep } from './cdp.mjs';
import { readFileSync, existsSync } from 'node:fs';

const LOG = './fake-ai-requests.jsonl';
function readLog() {
  if (!existsSync(LOG)) return [];
  const raw = readFileSync(LOG, 'utf8').trim();
  return raw ? raw.split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}
async function resetLog() {
  await fetch('http://127.0.0.1:5998/__reset', { method: 'POST' });
}

const rec = new Recorder();
const page = await makeSeededPage({ width: 1280, height: 800 });
try {
  const d = page.data;
  rec.begin('W2', '备考伴学：统计、入库题组、临时题、考点改稿与版本、多课程消歧（1280×800，模拟模型）');
  const vp = await setViewport(page, 1280, 800);
  rec.note(`CSS 视口=${vp.w}×${vp.h} dpr=${vp.dpr}`);

  await goHash(page, `/exam/${d.planE1}`, 700);
  await waitText(page, '高数期末（合成）');
  await waitCompanion(page, '备考问答');
  rec.check('备考页与问答面板打开', (await page.eval(`document.querySelector('.companion') !== null`)), await page.eval('location.hash'));
  const layout0 = await page.eval(`(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }))()`);
  rec.check('1280×800 下备考页无整页横向溢出', layout0.sw <= layout0.iw + 1, JSON.stringify(layout0));

  // A. exam_overview uses real wrong-question stats.
  await resetLog();
  await askCompanion(page, '帮我分析一下我的错题和薄弱点。');
  await page.waitFor(() => Boolean(document.querySelector('.companion .tool-trail')), { timeout: 8000, interval: 60, label: 'exam overview trail' }).catch(() => {});
  const overviewTrail = await page.eval(`(() => { const t = document.querySelector('.companion .tool-trail'); return t ? t.innerText.replace(/\\s+/g, ' ').trim() : ''; })()`);
  if (overviewTrail) await rec.shot(page, '01-overview-progress');
  await waitCompanion(page, '根据你范围里的真实数据', { timeout: 20000 });
  await sleep(400);
  const overviewReply = await companionText(page);
  rec.check('错题概览动作显示真实统计结果标签', overviewTrail.includes('错题') || overviewTrail.includes('备考概览'), overviewTrail || 'trail missed');
  rec.check('回答依据真实错题数量（2 道）而非编造', overviewReply.includes('未掌握错题 2 道') && overviewReply.includes('极限'), overviewReply.split('\n').filter((l) => l.includes('未掌握错题')).join(' ').slice(0, 160));
  const logsA = readLog();
  rec.check('统计查询只走本轮对话循环（无额外分类请求）', logsA.filter((l) => l.category === 'agent').length >= 2 && logsA.length <= 4 && !logsA.some((l) => l.category === 'question-generation'), JSON.stringify(logsA.map((l) => l.category)));

  // B. questions tool -> persisted practice result -> exact question set, answer then explanation.
  const bankBefore = (await dbRows(page, 'questionBank')).filter((q) => q.deletedAt === undefined).length;
  await resetLog();
  await askCompanion(page, '另外出两道极限证明题加入题库，一题一题练。');
  await page.waitFor(() => {
    const c = document.querySelector('.companion');
    const t = c ? c.innerText : '';
    return t.includes('正在出 2 道题') || Boolean(c?.querySelector('.tool-trail'));
  }, { timeout: 10000, interval: 60, label: 'question generating progress' }).catch(() => {});
  const questionProgress = await page.eval(`(() => { const c = document.querySelector('.companion'); return c ? c.innerText.replace(/\\s+/g, ' ').slice(-260) : ''; })()`);
  await rec.shot(page, '02-question-progress');
  await waitCompanion(page, '开始练习', { timeout: 25000 });
  await waitCompanion(page, '已存入题库', { timeout: 25000 });
  await sleep(300);
  rec.check('出题入库过程中显示真实学习动作与进度（正在出题）', questionProgress.includes('正在出 2 道题') || questionProgress.includes('正在出题'), questionProgress.slice(0, 140));
  const practiceCards = await page.eval(`(() => [...document.querySelectorAll('.companion .study-card')].map(el => el.innerText.replace(/\\s+/g, ' ').trim()))()`);
  rec.check('题目成功入库后展示可打开的题组结果卡并标明已入库', practiceCards.some((c) => c.includes('题组') && c.includes('已存入题库') && c.includes('开始练习')), practiceCards.join(' | '));

  const bankAfter = (await dbRows(page, 'questionBank')).filter((q) => q.deletedAt === undefined);
  const newQuestions = bankAfter.filter((q) => q.prompt.includes('极限证明题'));
  rec.check('真实题库新增 2 道题且符合证明题要求', bankAfter.length === bankBefore + 2 && newQuestions.length === 2 && newQuestions.every((q) => q.type === 'short_answer'), JSON.stringify({ before: bankBefore, after: bankAfter.length, prompts: newQuestions.map((q) => q.prompt) }));
  const chatRows = await dbRows(page, 'chatMessages');
  const practiceMsg = [...chatRows].reverse().find((m) => m.role === 'assistant' && Array.isArray(m.studyResults) && m.studyResults.some((r) => r.kind === 'practice'));
  const practiceResult = practiceMsg?.studyResults?.find((r) => r.kind === 'practice');
  rec.check('消息持久化的题组 ID 与题库真实记录一致', Boolean(practiceResult) && practiceResult.questionIds.length === 2 && practiceResult.questionIds.every((id) => newQuestions.some((q) => q.id === id)), JSON.stringify(practiceResult));
  const logsB = readLog();
  const qGenCount = logsB.filter((l) => l.category === 'question-generation').length;
  rec.check('工具调用只生成一次真实题目（无重复生成）', qGenCount === 1, `question-generation=${qGenCount} all=${JSON.stringify(logsB.map((l) => l.category))}`);

  // Open the exact question set from the result card.
  const diagBefore = (await dbRows(page, 'diagnosticSessions')).length;
  const examsBefore = (await dbRows(page, 'exams')).length;
  await clickText(page, '开始练习', { scope: '.companion', wait: 700 });
  await page.waitFor(() => Boolean(document.querySelector('.set-runner')), { timeout: 12000, label: 'question set runner' });
  await waitText(page, '极限证明题 1：数列极限的唯一性', { timeout: 12000 }).catch(() => {});
  await waitText(page, '极限证明题 1：证明数列极限的唯一性', { timeout: 12000 });
  const setState = await page.eval(`(() => { const r = document.querySelector('.set-runner'); return r ? r.innerText.replace(/\\s+/g, ' ') : ''; })()`);
  const diagAfter = (await dbRows(page, 'diagnosticSessions')).length;
  const examsAfter = (await dbRows(page, 'exams')).length;
  rec.check('按返回的 questionIds 打开本次题组（2 道，逐题）', setState.includes('本次题组') && setState.includes('第 1 / 2 题') && setState.includes('极限证明题 1：证明数列极限的唯一性'), setState.slice(0, 160));
  rec.check('题组不含未选中的旧题，也未静默启动诊断/模考', !setState.includes('判断：连续函数一定可导') && diagAfter === diagBefore && examsAfter === examsBefore, JSON.stringify({ diagBefore, diagAfter, examsBefore, examsAfter }));
  const beforeSubmit = await page.eval(`(() => ({ hasExpl: Boolean(document.querySelector('.set-explanation')), text: document.querySelector('.set-runner')?.innerText || '' }))()`);
  rec.check('作答前不显示解析', !beforeSubmit.hasExpl && !beforeSubmit.text.includes('所以'), beforeSubmit.text.slice(-120).replace(/\n/g, ' '));
  await rec.shot(page, '03-question-set');

  // Answer first question -> explanation appears.
  let ta = await page.eval(`(() => { const t = document.querySelector('.set-runner textarea'); if (!t) return null; t.focus(); return true; })()`);
  if (!ta) rec.check('题组解答输入框存在', false, 'no textarea');
  await setInput(page, '.set-runner textarea', '取 ε=|a-b|/2，由三角不等式推出矛盾');
  await clickText(page, '提交', { scope: '.set-runner', exact: true, wait: 600 });
  await page.waitFor(() => Boolean(document.querySelector('.set-explanation')), { timeout: 12000, label: 'explanation after submit' });
  const feedback = await page.eval(`(() => {
    const r = document.querySelector('.set-runner');
    const e = document.querySelector('.set-explanation');
    return { text: r ? r.innerText.replace(/\\s+/g, ' ') : '', expl: e ? { text: e.innerText, hasMath: Boolean(e.querySelector('math')) } : null };
  })()`);
  rec.check('先作答再显示解析（含数学公式）', Boolean(feedback.expl) && feedback.expl.text.includes('解析') && (feedback.expl.hasMath || feedback.expl.text.includes('所以')), JSON.stringify(feedback.expl));
  await rec.shot(page, '04-question-feedback');
  await clickText(page, '下一题', { scope: '.set-runner', wait: 500 });
  await waitText(page, '极限证明题 2：证明数列极限的唯一性', { timeout: 8000 });
  const secondQ = await page.eval(`(() => { const r = document.querySelector('.set-runner'); return r ? r.innerText.replace(/\\s+/g, ' ') : ''; })()`);
  rec.check('逐题推进到第 2 题', secondQ.includes('第 2 / 2 题'), secondQ.slice(0, 120));
  await setInput(page, '.set-runner textarea', '单调有界收敛于上确界');
  await clickText(page, '提交', { scope: '.set-runner', exact: true, wait: 600 });
  await waitText(page, '完成', { timeout: 8000 });
  await clickText(page, '完成', { scope: '.set-runner', exact: true, wait: 400 });
  await waitText(page, '这一组练完了', { timeout: 8000 });
  const doneState = await page.eval(`(() => document.querySelector('.set-runner')?.innerText.replace(/\\s+/g, ' ') || '')()`);
  rec.check('整组练完展示实际题数与答对数', doneState.includes('这一组练完了') && doneState.includes('/ 2'), doneState.slice(0, 180));
  rec.check('练习后仍无诊断/模考记录', (await dbRows(page, 'diagnosticSessions')).length === diagBefore && (await dbRows(page, 'exams')).length === examsBefore, 'no diagnostic/mock rows');
  await clickText(page, '返回对话', { scope: '.set-runner', wait: 400 });
  rec.check('可从题组返回对话并保留结果卡', !(await page.eval(`Boolean(document.querySelector('.practice-set'))`)) && (await page.eval(`Boolean(document.querySelector('.companion'))`)), 'set closed, companion kept');

  // C. Temporary question stays conversational, never persisted.
  const bankBeforeTemp = (await dbRows(page, 'questionBank')).length;
  await askCompanion(page, '随便考我一道，不入库。');
  await waitCompanion(page, '临时练习题（不入库', { timeout: 15000 });
  await sleep(500);
  const tempState = await page.eval(`(() => ({
    cards: [...document.querySelectorAll('.companion .study-card')].map(el => el.innerText.replace(/\\s+/g, ' ').trim()),
    trail: Boolean(document.querySelector('.companion .tool-trail')),
    text: document.querySelector('.companion')?.innerText || ''
  }))()`);
  rec.check('临时出题只在对话中展示，不生成入库题组卡', tempState.text.includes('临时练习题（不入库') && !tempState.trail && tempState.cards.filter((c) => c.includes('题组')).length === 1, `practiceCards=${tempState.cards.filter((c) => c.includes('题组')).length}`);
  rec.check('临时出题未写入题库', (await dbRows(page, 'questionBank')).length === bankBeforeTemp, `count=${bankBeforeTemp}`);
  await rec.shot(page, '05-temp-question');

  // D. Outline revision from the selected old version; keep old + new, open history, print, discussion no-op.
  await clickText(page, '查看考点梳理', { wait: 600 });
  await page.waitFor(() => Boolean(document.querySelector('.sheet')), { timeout: 10000, label: 'sheet open' });
  const sheetBefore = await page.eval(`(() => document.querySelector('.sheet')?.innerText || '')()`);
  const sheetsBefore = (await dbRows(page, 'examSheets')).filter((s) => s.planId === d.planE1 && s.kind === 'outline').sort((a, b) => a.createdAt - b.createdAt);
  rec.check('初始有两版旧考点，最新版显示第二次梳理标记', sheetsBefore.length === 2 && sheetBefore.includes('旧版二：第二次梳理'), `sheets=${sheetsBefore.length} hasMarker=${sheetBefore.includes('旧版二：第二次梳理')}`);

  // Select the old version (version 1) as editing base.
  const old1 = sheetsBefore[0];
  await page.eval(`(() => { const s = document.querySelector('[aria-label="考点梳理版本"]'); if (!s) return false; s.value = ${JSON.stringify(old1.id)}; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(400);
  const sheetOld = await page.eval(`(() => document.querySelector('.sheet')?.innerText || '')()`);
  rec.check('版本选择器可打开指定历史版本（第 1 版）', sheetOld.includes('旧版一：第一次梳理') && !sheetOld.includes('旧版二'), sheetOld.slice(0, 120).replace(/\n/g, ' '));

  await resetLog();
  await askCompanion(page, '结构保留，只展开第二章证明。');
  await waitCompanion(page, '查看这版考点梳理', { timeout: 25000 });
  await sleep(600);
  await page.waitFor(() => { const s = document.querySelector('.sheet'); return Boolean(s && s.innerText.includes('第二章 证明展开')); }, { timeout: 15000, label: 'new outline opened' });
  const sheetsAfter = (await dbRows(page, 'examSheets')).filter((s) => s.planId === d.planE1 && s.kind === 'outline').sort((a, b) => a.createdAt - b.createdAt);
  rec.check('自然改稿生成新版第 3 版并同步展示', sheetsAfter.length === 3 && sheetsAfter[2].markdown.includes('第二章 证明展开'), `sheets=${sheetsAfter.length}`);
  rec.check('原版第 1/2 版内容保持不变', sheetsAfter[0].markdown.includes('旧版一：第一次梳理') && sheetsAfter[1].markdown.includes('旧版二：第二次梳理'), 'old versions intact');
  const outlineLogs = readLog().filter((l) => l.category === 'outline-generation');
  rec.check('改稿使用当前选中的旧版作为底稿（第一次梳理）', outlineLogs.length === 1 && outlineLogs[0].isRevision && outlineLogs[0].hasBaseV1 && !outlineLogs[0].hasBaseV2, JSON.stringify(outlineLogs));
  const outlineCards = await page.eval(`(() => [...document.querySelectorAll('.companion .study-card')].filter(el => el.innerText.includes('考点梳理')).map(el => el.innerText.replace(/\\s+/g, ' ').trim()))()`);
  rec.check('旧 examSheetId 与新结果去重为一张卡', outlineCards.length === 1, outlineCards.join(' | '));
  rec.check('新版自动打开并显示', await page.eval(`(document.querySelector('.sheet')?.innerText || '').includes('第二章 证明展开')`), 'new sheet open');
  await rec.shot(page, '06-outline-new-version');

  // Version selector opens older versions, then print.
  await page.eval(`(() => { const s = document.querySelector('[aria-label="考点梳理版本"]'); if (!s) return false; s.value = ${JSON.stringify(old1.id)}; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(400);
  const reopenOld = await page.eval(`(() => document.querySelector('.sheet')?.innerText || '')()`);
  rec.check('新版生成后仍可切回历史版本查看', reopenOld.includes('旧版一：第一次梳理'), reopenOld.slice(0, 120).replace(/\n/g, ' '));
  await page.eval(`(() => { window.__printCalls = 0; window.open = () => ({ document: { title: '', createElement: () => ({}), head: { appendChild: () => {} }, body: { appendChild: () => {} }, importNode: (n) => n }, setTimeout: (fn) => { fn(); }, print: () => { window.__printCalls += 1; } }); })()`);
  await clickText(page, '打印 / 存为 PDF', { wait: 400 });
  const printCalls = await page.eval('window.__printCalls');
  rec.check('指定历史版本可打印 / 存为 PDF', printCalls === 1, `printCalls=${printCalls}`);

  // Ordinary discussion must not create a new version.
  await askCompanion(page, '为什么这么改，先别动。');
  await waitCompanion(page, '这样改是为了把第二章的证明链条展开得更完整', { timeout: 15000 });
  await sleep(400);
  const sheetsAfterDiscuss = (await dbRows(page, 'examSheets')).filter((s) => s.planId === d.planE1 && s.kind === 'outline');
  rec.check('普通讨论（先别动）不触发刷新或新增版本', sheetsAfterDiscuss.length === 3, `sheets=${sheetsAfterDiscuss.length}`);
  await rec.shot(page, '07-outline-discussion');

  // E. Multi-course exam: meaningful course names, no silent write to first course.
  await goHash(page, `/exam/${d.planE2}`, 700);
  await waitText(page, '多课程联考（合成）');
  await waitCompanion(page, '考试涉及：高等数学（合成）、数学分析（合成）', { timeout: 12000 });
  const multiCtx = await page.eval(`(() => document.querySelector('.companion .ctx-line')?.innerText || '')()`);
  rec.check('多课程考试在伴学上下文展示全部课程名与归属确认提示', multiCtx.includes('考试涉及：高等数学（合成）、数学分析（合成）') && multiCtx.includes('保存笔记或闪卡时会先确认归属'), multiCtx);
  await rec.shot(page, '08-multicourse-context');

  await askCompanion(page, '请解释一下差商极限的定义。');
  await waitCompanion(page, '我先按你的要求说明这一处', { timeout: 15000 });
  const notesBeforeMulti = (await dbRows(page, 'knowledgeNotes')).length;
  await askCompanion(page, '把刚才那段存成笔记');
  await waitCompanion(page, '目标课程还不明确', { timeout: 20000 });
  await sleep(500);
  const multiReply = await page.eval(`(() => document.querySelector('.companion')?.innerText || '')()`);
  const notesAfterMulti = (await dbRows(page, 'knowledgeNotes')).length;
  rec.check('多课程保存目标不明确时先询问且点名两门课程', multiReply.includes('高等数学（合成）') && multiReply.includes('数学分析（合成）') && multiReply.includes('没有写入笔记'), multiReply.split('\n').filter((l) => l.includes('目标课程')).join(' ').slice(0, 180));
  rec.check('没有默认写入第一门课程', notesAfterMulti === notesBeforeMulti, `notes before=${notesBeforeMulti} after=${notesAfterMulti}`);
  const clarifyNotice = await page.eval(`(() => { const el = document.querySelector('.companion .tool-row.is-tone-clarify'); return el ? el.innerText.replace(/\\s+/g, ' ').trim() : ''; })()`);
  rec.check('宿主澄清状态清楚显示为「需要确认」并保留清洗后的原因', clarifyNotice.includes('需要确认') && clarifyNotice.includes('目标课程不明确') && !clarifyNotice.includes('请先询问学生'), clarifyNotice.slice(0, 160));
  rec.check('未出现全局权限弹窗或成功结果卡', !(await page.eval(`Boolean(document.querySelector('[role="dialog"], .companion .study-card'))`)), 'no dialog or success card');
  rec.check('澄清后保留原问题且不残留运行中进度', (await companionText(page)).includes('把刚才那段存成笔记') && !(await page.eval(`Boolean(document.querySelector('.companion .tool-row.is-running'))`)), 'question kept, no running row');
  await rec.shot(page, '09-multicourse-clarify');

  rec.note(`页面运行异常=${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  rec.check('页面运行无未捕获异常', page.exceptions.length === 0, page.exceptions.join(' | ') || 'none');
} catch (e) {
  rec.check('走查脚本异常', false, e.stack || e.message);
  try { await rec.shot(page, 'zz-error'); } catch {}
  console.log('BODY AT ERROR:', (await page.eval('document.body.innerText')).slice(0, 1800));
} finally {
  rec.finish('results-walk2.json');
  await page.close();
  process.exit(0);
}

