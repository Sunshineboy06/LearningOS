import {
  makeSeededPage, setViewport, Recorder, goHash, waitText, waitCompanion,
  clickText, setInput, askCompanion, companionText, dbRows
} from './walk-lib.mjs';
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
async function waitIdle(page, timeout = 20000) {
  await page.waitFor(() => {
    const c = document.querySelector('.companion');
    if (!c) return false;
    const hasStop = [...c.querySelectorAll('button')].some((b) => b.innerText.trim() === '停止');
    return !hasStop && !c.querySelector('.tool-row.is-running');
  }, { timeout, interval: 80, label: 'turn idle' });
  await sleep(280);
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
      failedActions: [...c.querySelectorAll('.user-message-actions.is-failed')].map((el) => el.innerText.replace(/\\s+/g, ' ').trim()),
      input: document.querySelector('[data-companion-input]')?.value || ''
    };
  })()`);
}
async function injectAssistantSaveFailure(page) {
  await page.eval(`(async () => {
    const { db } = await import('/src/lib/db.ts');
    if (!window.__loOriginalChatAdd) window.__loOriginalChatAdd = db.chatMessages.add.bind(db.chatMessages);
    window.__loFailAssistantOnce = true;
    const orig = window.__loOriginalChatAdd;
    db.chatMessages.add = function(msg, key) {
      if (window.__loFailAssistantOnce && msg && msg.role === 'assistant') {
        window.__loFailAssistantOnce = false;
        return Promise.reject(new Error('synthetic assistant message save failure'));
      }
      return orig(msg, key);
    };
  })()`);
}
async function restoreAssistantSave(page) {
  await page.eval(`(async () => {
    const { db } = await import('/src/lib/db.ts');
    if (window.__loOriginalChatAdd) db.chatMessages.add = window.__loOriginalChatAdd;
  })()`);
}
async function clickFailedAction(page, label) {
  const ok = await page.eval(`(() => {
    const wrappers = [...document.querySelectorAll('.companion .user-message-actions.is-failed')];
    const last = wrappers[wrappers.length - 1];
    if (!last) return false;
    const b = [...last.querySelectorAll('button')].find((x) => x.innerText.includes(${JSON.stringify(label)}));
    if (!b) return false;
    b.click();
    return true;
  })()`);
  if (!ok) throw new Error('clickFailedAction failed ' + label);
  await sleep(220);
}

const rec = new Recorder();
const pageA = await makeSeededPage({ width: 1280, height: 800 });
let pageB = null;
let pageC = null;
let pageD = null;

try {
  rec.begin('W5', '返修走查：模型误发合法调用、部分成功、消息保存失败重试、多课程考点归属与澄清草稿（1280×800，模拟模型）');
  const vp = await setViewport(pageA, 1280, 800);
  rec.note(`CSS 视口=${vp.w}×${vp.h} dpr=${vp.dpr}`);
  const dA = pageA.data;

  // ---------- A. Lesson: erroneous valid tool calls are rejected without writes ----------
  await goHash(pageA, `/lessons/${dA.lesson1}`, 700);
  await waitText(pageA, '第 3 讲 极限（合成）');
  await waitCompanion(pageA, 'AI 伴学');

  // A1: user refuses card; model still emits valid make_card.
  const cardsBefore = (await dbRows(pageA, 'flashcards')).filter((x) => x.deletedAt === undefined).length;
  await askCompanion(pageA, '只解释这一讲的导数，绝对不要做卡片，也不要保存。');
  await waitCompanion(pageA, '按你的要求，我没有制作闪卡', { timeout: 20000 });
  await waitIdle(pageA);
  let snap = await snapshot(pageA);
  const cardsAfterRefuse = (await dbRows(pageA, 'flashcards')).filter((x) => x.deletedAt === undefined).length;
  rec.check('拒绝制卡：模型误发 make_card 后没有写入闪卡', cardsAfterRefuse === cardsBefore, `before=${cardsBefore} after=${cardsAfterRefuse}`);
  rec.check('拒绝制卡：界面显示「未执行」及清洗后的宿主原因', snap.trail.some((t) => t.cls.includes('is-tone-rejected') && t.state === '未执行' && t.text.includes('已按你的要求不制作闪卡，本次没有写入。')), JSON.stringify(snap.trail));
  rec.check('拒绝制卡：不展示成功结果卡', snap.cards.length === 0, snap.cards.join(' | '));
  await rec.shot(pageA, '01-refuse-card');

  // A2: user forbids cross-course lookup/sending; model still emits valid cross-course search.
  await resetLog();
  await askCompanion(pageA, '只解释这一讲的导数，不要查其他课程，也不要向模型发送其他课程的内容。');
  await waitCompanion(pageA, '我没有查其他课程', { timeout: 20000 });
  await waitIdle(pageA);
  snap = await snapshot(pageA);
  const logsA3 = readLog();
  rec.check('未授权跨课：模型误发 search(course) 被宿主拦截且无外发', logsA3.length >= 1 && logsA3.every((l) => !l.hasMathBMarker), JSON.stringify(logsA3.map((l) => ({ cat: l.category, marker: l.hasMathBMarker }))));
  rec.check('未授权跨课：界面显示未执行原因且无成功结果卡/引用', snap.trail.some((t) => t.cls.includes('is-tone-rejected') && t.text.includes('未检索也未向模型发送其他课程资料')) && snap.cards.length === 0 && !snap.text.includes('数学分析（合成）'), JSON.stringify(snap.trail));
  await rec.shot(pageA, '02-refuse-cross-search');

  // Prepare an explanation for note/card actions.
  await askCompanion(pageA, '请解释一下差商极限的定义。');
  await waitCompanion(pageA, '它来自差商极限的定义', { timeout: 20000 });
  await waitIdle(pageA);

  // A4: partial success — note saved, card call invalid -> only note result card.
  const notesBeforePartial = (await dbRows(pageA, 'knowledgeNotes')).filter((x) => x.deletedAt === undefined).length;
  const cardsBeforePartial = (await dbRows(pageA, 'flashcards')).filter((x) => x.deletedAt === undefined).length;
  await askCompanion(pageA, '把刚才那段存成笔记，再制一张闪卡试试。');
  await waitCompanion(pageA, '笔记已经保存，但闪卡这一步参数不合规', { timeout: 25000 });
  await waitIdle(pageA);
  snap = await snapshot(pageA);
  const notesAfterPartial = (await dbRows(pageA, 'knowledgeNotes')).filter((x) => x.deletedAt === undefined).length;
  const cardsAfterPartial = (await dbRows(pageA, 'flashcards')).filter((x) => x.deletedAt === undefined).length;
  rec.check('部分成功：真实只新增 1 篇笔记，闪卡数量不变', notesAfterPartial === notesBeforePartial + 1 && cardsAfterPartial === cardsBeforePartial, JSON.stringify({ notesBeforePartial, notesAfterPartial, cardsBeforePartial, cardsAfterPartial }));
  rec.check('部分成功：只显示已持久化笔记卡，不显示闪卡成功卡', snap.cards.some((c) => c.includes('笔记') && c.includes('打开笔记')) && !snap.cards.some((c) => c.includes('打开闪卡')), snap.cards.join(' | '));
  rec.check('部分成功：保留未完成步骤的明确说明', snap.trail.some((t) => t.cls.includes('is-failed') && t.state === '未完成' && t.text.includes('未执行该操作')), JSON.stringify(snap.trail));
  await rec.shot(pageA, '04-partial-success');

  // A5: message save failure after card commit -> retry reuses the same card, no duplicate.
  const cardsBeforeRetry = (await dbRows(pageA, 'flashcards')).filter((x) => x.deletedAt === undefined).length;
  await injectAssistantSaveFailure(pageA);
  await setInput(pageA, '[data-companion-input]', '给我做一张导数卡片。');
  await clickText(pageA, '发送', { exact: true, wait: 200 });
  await pageA.waitFor(() => {
    const c = document.querySelector('.companion');
    return Boolean(c && c.querySelector('.user-message-actions.is-failed') && c.querySelector('.alert-error'));
  }, { timeout: 20000, interval: 80, label: 'assistant save failure state' });
  await sleep(300);
  snap = await snapshot(pageA);
  const cardsAfterSaveFailure = (await dbRows(pageA, 'flashcards')).filter((x) => x.deletedAt === undefined).length;
  const errorText = snap.errors.join(' ');
  rec.check('消息保存失败：工具写入成功但本轮回复失败，给出中文提示而非原始英文错误', cardsAfterSaveFailure === cardsBeforeRetry + 1 && errorText.includes('回复保存或发送失败') && !errorText.includes('synthetic'), `cards=${cardsBeforeRetry}->${cardsAfterSaveFailure} error=${errorText}`);
  rec.check('消息保存失败：已真实保存的闪卡结果仍可打开并注明不会重复写入', snap.cards.some((c) => c.includes('打开闪卡')) && snap.text.includes('上面已完成的学习动作已经真实保存'), snap.cards.join(' | '));
  await rec.shot(pageA, '05-save-failure-card');

  await restoreAssistantSave(pageA);
  await clickFailedAction(pageA, '重新发送');
  await waitCompanion(pageA, '闪卡已经做好了', { timeout: 20000 });
  await waitIdle(pageA);
  snap = await snapshot(pageA);
  const cardsAfterRetry = (await dbRows(pageA, 'flashcards')).filter((x) => x.deletedAt === undefined).length;
  const lessonsChats = await dbRows(pageA, 'chatMessages');
  const cardMsgs = lessonsChats.filter((m) => m.role === 'assistant' && Array.isArray(m.studyResults) && m.studyResults.some((r) => r.kind === 'card'));
  const retryUsers = lessonsChats.filter((m) => m.role === 'user' && m.content === '给我做一张导数卡片。');
  rec.check('消息失败重试：同一张闪卡被复用，不重复写入', cardsAfterRetry === cardsBeforeRetry + 1, `cards after retry=${cardsAfterRetry}`);
  rec.check('消息失败重试：只持久化 1 条带闪卡结果的助手消息，用户消息不重复', cardMsgs.length === 1 && retryUsers.length === 1, JSON.stringify({ cardMsgs: cardMsgs.length, userMsgs: retryUsers.length }));
  rec.check('消息失败重试：界面只展示一张可打开的闪卡结果卡', snap.cards.filter((c) => c.includes('打开闪卡')).length === 1 && !snap.errors.length, snap.cards.join(' | '));
  await rec.shot(pageA, '06-save-retry-card');

  // ---------- B. Multi-course exam: outline default exam-only, explicit target, history truthful ----------
  pageB = await makeSeededPage({ width: 1280, height: 800 });
  const dB = pageB.data;
  await goHash(pageB, `/exam/${dB.planE2}`, 700);
  await waitText(pageB, '多课程联考（合成）');
  await waitCompanion(pageB, '备考问答');
  await waitCompanion(pageB, '考点梳理默认只保存在本次备考', { timeout: 12000 });

  const initMulti = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const dev = await import('/src/lib/db.ts');
    const plan = await lib.getExamPlan(${JSON.stringify(dB.planE2)});
    const mat = await lib.getExamOutlineMaterial(plan.id);
    const sheets = await lib.listExamSheets(plan.id);
    const artsA = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceA)} });
    const artsB = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceB)} });
    return {
      mat: mat ? { id: mat.id, spaceId: mat.spaceId } : null,
      outlines: sheets.filter((s) => s.kind === 'outline').length,
      outlineArts: [...artsA, ...artsB].filter((a) => a.title === '多课程联考（合成） · 考点梳理').map((a) => ({ title: a.title, spaceId: a.spaceId }))
    };
  })()`);
  rec.check('多课程种子考点仅保存在备考，不写入任一课程资料', !initMulti.mat && initMulti.outlines === 1 && initMulti.outlineArts.length === 0, JSON.stringify(initMulti));
  rec.check('多课程页面说明默认仅保存在本次备考', (await pageB.eval(`document.body.innerText`)).includes('仅保存在本次备考，不会自动写入课程资料'), 'note shown');

  await resetLog();
  await askCompanion(pageB, '生成这场考试的考点梳理。');
  await waitCompanion(pageB, '未写入课程资料', { timeout: 25000 });
  await waitIdle(pageB);
  await pageB.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 12000, label: 'outline card' }).catch(() => {});
  snap = await snapshot(pageB);
  const afterDefault = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const plan = await lib.getExamPlan(${JSON.stringify(dB.planE2)});
    const mat = await lib.getExamOutlineMaterial(plan.id);
    const sheets = await lib.listExamSheets(plan.id);
    const artsA = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceA)} });
    const artsB = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceB)} });
    return {
      mat: mat ? { id: mat.id, spaceId: mat.spaceId } : null,
      outlines: sheets.filter((s) => s.kind === 'outline').length,
      outlineArts: [...artsA, ...artsB].filter((a) => a.title === '多课程联考（合成） · 考点梳理').map((a) => ({ title: a.title, spaceId: a.spaceId })),
      bodyNote: document.body.innerText.includes('仅保存在本次备考，不会自动写入课程资料'),
      bodySynced: document.body.innerText.includes('已同步到')
    };
  })()`);
  rec.check('多课程经伴学生成考点：版本保存到本次备考，未写第一门课', afterDefault.outlines === 2 && !afterDefault.mat && afterDefault.outlineArts.length === 0, JSON.stringify(afterDefault));
  rec.check('多课程默认生成结果卡标明仅本次备考并说明未写入资料', snap.cards.some((c) => c.includes('考点梳理（仅本次备考）') && c.includes('查看这版考点梳理')) && afterDefault.bodyNote && !afterDefault.bodySynced, snap.cards.join(' | '));
  rec.check('多课程默认生成只产生 1 次考点模型调用', readLog().filter((l) => l.category === 'outline-generation').length === 1, JSON.stringify(readLog().map((l) => l.category)));
  await clickText(pageB, '查看这版考点梳理', { scope: '.companion', wait: 500 });
  await pageB.waitFor(() => Boolean(document.querySelector('.sheet')), { timeout: 12000, label: 'outline sheet opened' });
  await sleep(250);
  rec.check('打开多课程默认考点版本明确显示仅保存在本次备考', (await pageB.eval(`document.body.innerText`)).includes('这版仅保存在本次备考，没有写入任何课程资料'), 'footer honest');
  await rec.shot(pageB, '07-multicourse-exam-only');

  // Explicit target via natural language.
  await resetLog();
  await askCompanion(pageB, '生成考点梳理，保存到数学分析（合成）资料。');
  await waitCompanion(pageB, '同步到「数学分析（合成）」课程资料', { timeout: 25000 });
  await waitIdle(pageB);
  await pageB.waitFor(() => { const s = document.querySelector('.sheet'); return Boolean(s && s.innerText.includes('第二章 证明展开')); }, { timeout: 15000, label: 'new synced outline opened' });
  snap = await snapshot(pageB);
  const afterExplicit = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const plan = await lib.getExamPlan(${JSON.stringify(dB.planE2)});
    const mat = await lib.getExamOutlineMaterial(plan.id);
    const sheets = await lib.listExamSheets(plan.id);
    const artsA = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceA)} });
    const artsB = await lib.listArticles({ spaceId: ${JSON.stringify(dB.spaceB)} });
    return {
      mat: mat ? { id: mat.id, spaceId: mat.spaceId, title: mat.title } : null,
      outlines: sheets.filter((s) => s.kind === 'outline').length,
      artsA: artsA.filter((a) => a.title === '多课程联考（合成） · 考点梳理').map((a) => ({ title: a.title, spaceId: a.spaceId })),
      artsB: artsB.filter((a) => a.title === '多课程联考（合成） · 考点梳理').map((a) => ({ title: a.title, spaceId: a.spaceId })),
      body: document.body.innerText
    };
  })()`);
  rec.check('明确指定课程后仅同步到数学分析资料，不写高数资料', afterExplicit.mat?.spaceId === dB.spaceB && afterExplicit.outlines === 3 && afterExplicit.artsA.length === 0 && afterExplicit.artsB.length === 1, JSON.stringify({ mat: afterExplicit.mat, outlines: afterExplicit.outlines, artsA: afterExplicit.artsA, artsB: afterExplicit.artsB }));
  rec.check('界面准确展示多课程真实同步目标与实际保存位置', afterExplicit.body.includes('已同步到「数学分析（合成）」资料（考试涉及 高等数学（合成）、数学分析（合成）；只写入了这一门）') && afterExplicit.body.includes('这版已保存到「数学分析（合成）」资料') && snap.cards.some((c) => c.includes('考点梳理 · 数学分析（合成）')), snap.cards.join(' | '));
  await rec.shot(pageB, '08-multicourse-explicit-target');

  // Switch to an older unsynced version: footer must not claim it is synced.
  const oldest = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const sheets = (await lib.listExamSheets(${JSON.stringify(dB.planE2)})).filter((s) => s.kind === 'outline').sort((a, b) => a.createdAt - b.createdAt);
    return sheets[0]?.id || '';
  })()`);
  await pageB.eval(`(() => { const s = document.querySelector('[aria-label="考点梳理版本"]'); if (!s) return false; s.value = ${JSON.stringify(oldest)}; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(400);
  const histBody = await pageB.eval('document.body.innerText');
  rec.check('切换历史版本时明确说明该版仅保存在本次备考，不误导为已同步', histBody.includes('正在查看历史版本，这版仅保存在本次备考') && histBody.includes('「数学分析（合成）」资料中保存的是另一版') && !histBody.includes('这版已保存到「数学分析（合成）」资料'), 'history footer honest');
  await rec.shot(pageB, '09-history-version-honest');

  // Old mapping preserved on its course while a new multi-course default version stays exam-only.
  const oldPlan = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const plan = await lib.createExamPlan({ title: '旧映射联考（合成）', date: '2099-12-31', kind: 'final', spaceIds: [${JSON.stringify(dB.spaceA)}], stage: 'outline' });
    await lib.generateExamSheet(plan.id, 'outline', { useAi: false });
    const mat = await lib.getExamOutlineMaterial(plan.id);
    await lib.updateExamPlan(plan.id, { spaceIds: [${JSON.stringify(dB.spaceA)}, ${JSON.stringify(dB.spaceB)}] });
    return { id: plan.id, matId: mat?.id, matSpace: mat?.spaceId };
  })()`);
  await goHash(pageB, `/exam/${oldPlan.id}`, 700);
  await waitText(pageB, '旧映射联考（合成）');
  await waitCompanion(pageB, '备考问答');
  const oldBefore = await pageB.eval('document.body.innerText');
  rec.check('旧映射在新增第二门课后仍如实显示原目标课程', oldBefore.includes('已同步到「高等数学（合成）」资料（考试涉及 高等数学（合成）、数学分析（合成）；只写入了这一门）') && !oldBefore.includes('已同步到「数学分析（合成）」'), 'old mapping target shown');
  await askCompanion(pageB, '生成这场考试的考点梳理。');
  await waitCompanion(pageB, '未写入课程资料', { timeout: 25000 });
  await waitIdle(pageB);
  await pageB.waitFor(() => Boolean(document.querySelector('.sheet')), { timeout: 12000, label: 'old mapping new sheet' });
  await sleep(300);
  const oldAfter = await pageB.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const plan = await lib.getExamPlan(${JSON.stringify(oldPlan.id)});
    const mat = await lib.getExamOutlineMaterial(plan.id);
    const sheets = await lib.listExamSheets(plan.id);
    return { mat: mat ? { id: mat.id, spaceId: mat.spaceId } : null, outlines: sheets.filter((s) => s.kind === 'outline').length, body: document.body.innerText };
  })()`);
  rec.check('旧映射不被迁移或覆盖，新版本留在本次备考', oldAfter.mat?.id === oldPlan.matId && oldAfter.mat?.spaceId === oldPlan.matSpace && oldAfter.outlines === 2, JSON.stringify({ mat: oldAfter.mat, outlines: oldAfter.outlines, oldPlan }));
  rec.check('打开新版本时不误显示已同步到原目标课程', oldAfter.body.includes('当前这版仅保存在本次备考') && oldAfter.body.includes('「高等数学（合成）」资料中的同名文档与当前版本不同') && !oldAfter.body.includes('这版已保存到「高等数学（合成）」资料'), 'old mapping mismatch footer');
  await rec.shot(pageB, '09b-old-mapping-honest');

  // ---------- C. Fresh exam page: outline refusal, clarification with draft, follow-up saves to chosen course ----------
  pageC = await makeSeededPage({ width: 1280, height: 800 });
  const dC = pageC.data;
  await goHash(pageC, `/exam/${dC.planE2}`, 700);
  await waitText(pageC, '多课程联考（合成）');
  await waitCompanion(pageC, '备考问答');

  const bankBeforeRefuse = (await dbRows(pageC, 'questionBank')).filter((x) => x.deletedAt === undefined).length;
  await askCompanion(pageC, '只考一道导数题，千万别加进题库。');
  await waitCompanion(pageC, '我没有把题目加入题库', { timeout: 20000 });
  await waitIdle(pageC);
  snap = await snapshot(pageC);
  const bankAfterRefuse = (await dbRows(pageC, 'questionBank')).filter((x) => x.deletedAt === undefined).length;
  rec.check('拒绝入库：备考中模型误发 questions 被宿主拒绝，题库数量不变', bankAfterRefuse === bankBeforeRefuse, `${bankBeforeRefuse}->${bankAfterRefuse}`);
  rec.check('拒绝入库：界面显示「未执行」及清洗原因，不显示题组成功卡', snap.trail.some((t) => t.cls.includes('is-tone-rejected') && t.state === '未执行' && t.text.includes('已按你的要求不将题目写入题库')) && !snap.cards.some((c) => c.includes('题组')), JSON.stringify(snap.trail));
  await rec.shot(pageC, '10-refuse-questions');

  const outlinesBeforeRefuse = (await dbRows(pageC, 'examSheets')).filter((s) => s.planId === dC.planE2 && s.kind === 'outline').length;
  await askCompanion(pageC, '只讨论考点梳理的结构，不要生成或修改。');
  await waitCompanion(pageC, '我没有生成或修改考点梳理', { timeout: 20000 });
  await waitIdle(pageC);
  snap = await snapshot(pageC);
  const outlinesAfterRefuse = (await dbRows(pageC, 'examSheets')).filter((s) => s.planId === dC.planE2 && s.kind === 'outline').length;
  rec.check('只讨论不改稿：模型误发 outline 被拦截，不新增版本', outlinesAfterRefuse === outlinesBeforeRefuse, `${outlinesBeforeRefuse}->${outlinesAfterRefuse}`);
  rec.check('只讨论不改稿：界面显示未执行原因且无考点结果卡', snap.trail.some((t) => t.cls.includes('is-tone-rejected') && t.state === '未执行' && t.text.includes('不生成或修改考点梳理')) && snap.cards.length === 0, JSON.stringify(snap.trail));
  await rec.shot(pageC, '11-refuse-outline');

  await askCompanion(pageC, '请解释一下差商极限的定义。');
  await waitCompanion(pageC, '它来自差商极限的定义', { timeout: 20000 });
  await waitIdle(pageC);
  const notesCBefore = await dbRows(pageC, 'knowledgeNotes');
  const notesBeforeClarify = notesCBefore.filter((n) => n.deletedAt === undefined).length;
  const notesABefore = notesCBefore.filter((n) => n.deletedAt === undefined && n.spaceId === dC.spaceA).length;
  const notesBBefore = notesCBefore.filter((n) => n.deletedAt === undefined && n.spaceId === dC.spaceB).length;

  await setInput(pageC, '[data-companion-input]', '把刚才那段存成笔记');
  await clickText(pageC, '发送', { exact: true, wait: 80 });
  await setInput(pageC, '[data-companion-input]', '我下一句想问别的内容');
  await waitCompanion(pageC, '目标课程还不明确', { timeout: 20000 });
  await waitIdle(pageC);
  snap = await snapshot(pageC);
  const notesAfterClarify = (await dbRows(pageC, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined).length;
  rec.check('多课程未指定归属：先澄清且没有写入任何笔记', notesAfterClarify === notesBeforeClarify, `${notesBeforeClarify}->${notesAfterClarify}`);
  rec.check('澄清状态显示「需要确认」，不显示内部指令、无弹窗、无成功卡', snap.trail.some((t) => t.cls.includes('is-tone-clarify') && t.state === '需要确认' && t.text.includes('目标课程不明确') && !t.text.includes('请先询问学生')) && !snap.cards.length && !(await pageC.eval(`Boolean(document.querySelector('[role="dialog"]'))`)), JSON.stringify(snap.trail));
  rec.check('澄清后保留原问题和输入中的新草稿', snap.text.includes('把刚才那段存成笔记') && snap.input === '我下一句想问别的内容', `input="${snap.input}"`);
  await rec.shot(pageC, '11-multicourse-clarify-draft');

  await setInput(pageC, '[data-companion-input]', '把刚才那段保存成笔记，存到数学分析（合成）');
  await clickText(pageC, '发送', { exact: true, wait: 250 });
  await waitCompanion(pageC, '已经把刚才那段保存到「数学分析（合成）」的笔记里', { timeout: 20000 });
  await waitIdle(pageC);
  await pageC.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 12000, label: 'note card after clarify' });
  snap = await snapshot(pageC);
  const notesCFinal = (await dbRows(pageC, 'knowledgeNotes')).filter((n) => n.deletedAt === undefined);
  const notesAfterFollow = notesCFinal.length;
  const notesAAfter = notesCFinal.filter((n) => n.spaceId === dC.spaceA).length;
  const notesBAfter = notesCFinal.filter((n) => n.spaceId === dC.spaceB).length;
  const followNote = notesCFinal.find((n) => n.spaceId === dC.spaceB && !notesCBefore.some((old) => old.id === n.id));
  rec.check('确认课程后仅写入指定课程资料，未写第一门课程', notesAfterFollow === notesBeforeClarify + 1 && notesAAfter === notesABefore && notesBAfter === notesBBefore + 1 && Boolean(followNote), JSON.stringify({ notesBeforeClarify, notesAfterFollow, notesAAfter, notesBAfter, followNote: followNote?.spaceId }));
  rec.check('多课程确认后展示真实笔记结果卡且可打开', snap.cards.some((c) => c.includes('笔记') && c.includes('打开笔记')) && Boolean(followNote), snap.cards.join(' | '));
  const followResultId = await pageC.eval(`(async () => {
    const dev = await import('/src/lib/db.ts');
    const msgs = await dev.db.chatMessages.toArray();
    const assistant = [...msgs].reverse().find((m) => m.role === 'assistant' && Array.isArray(m.studyResults) && m.studyResults.some((r) => r.kind === 'note'));
    const note = assistant?.studyResults?.find((r) => r.kind === 'note');
    return note?.id || '';
  })()`);
  rec.note(`followNote=${followNote?.id || ''} followResultId=${followResultId}`);
  await rec.shot(pageC, '12-multicourse-followup-note');
  if (followNote) {
    await clickText(pageC, '打开笔记', { scope: '.companion', wait: 500 });
    await pageC.waitFor(`() => location.hash.includes(${JSON.stringify('note=' + followNote.id)})`, { timeout: 6000, label: 'note route opened' }).catch(() => {});
    rec.check('确认后保存的笔记卡可打开真实笔记页', (await pageC.eval('location.hash')).includes(followNote.id) && followResultId === followNote.id, await pageC.eval('location.hash'));
  }

  // ---------- D. Fresh multi-course exam: outline message save failure -> retry reuses same version ----------
  pageD = await makeSeededPage({ width: 1280, height: 800 });
  const dD = pageD.data;
  const retryPlan = await pageD.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const plan = await lib.createExamPlan({ title: '重试联考（合成）', date: '2099-12-31', kind: 'final', spaceIds: [${JSON.stringify(dD.spaceA)}, ${JSON.stringify(dD.spaceB)}], stage: 'outline' });
    return { id: plan.id };
  })()`);
  await goHash(pageD, `/exam/${retryPlan.id}`, 700);
  await waitText(pageD, '重试联考（合成）');
  await waitCompanion(pageD, '备考问答');
  await resetLog();
  const sessionsBeforeD = (await dbRows(pageD, 'chatSessions')).length;
  await injectAssistantSaveFailure(pageD);
  await setInput(pageD, '[data-companion-input]', '生成这场考试的考点梳理。');
  await clickText(pageD, '发送', { exact: true, wait: 200 });
  await pageD.waitFor(() => {
    const c = document.querySelector('.companion');
    return Boolean(c && c.querySelector('.user-message-actions.is-failed') && c.querySelector('.alert-error'));
  }, { timeout: 25000, interval: 80, label: 'outline save failure state' });
  await sleep(300);
  snap = await snapshot(pageD);
  const afterFailD = await pageD.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const plan = await lib.getExamPlan(${JSON.stringify(retryPlan.id)});
    const mat = await lib.getExamOutlineMaterial(plan.id);
    const sheets = await lib.listExamSheets(plan.id);
    const artsA = await lib.listArticles({ spaceId: ${JSON.stringify(dD.spaceA)} });
    const artsB = await lib.listArticles({ spaceId: ${JSON.stringify(dD.spaceB)} });
    return {
      mat: mat ? { id: mat.id, spaceId: mat.spaceId } : null,
      outlines: sheets.filter((s) => s.kind === 'outline').length,
      arts: [...artsA, ...artsB].filter((a) => a.title === '重试联考（合成） · 考点梳理').length
    };
  })()`);
  const errorTextD = snap.errors.join(' ');
  rec.check('消息保存失败（考点）：版本已真实保存但回复失败，给出中文提示', afterFailD.outlines === 1 && !afterFailD.mat && afterFailD.arts === 0 && errorTextD.includes('回复保存或发送失败') && !errorTextD.includes('synthetic'), JSON.stringify({ afterFailD, errorTextD }));
  rec.check('消息保存失败（考点）：只展示已真实保存的考点卡并提示重试不重复写入', snap.cards.some((c) => c.includes('考点梳理（仅本次备考）')) && snap.text.includes('上面已完成的学习动作已经真实保存'), snap.cards.join(' | '));
  await rec.shot(pageD, '13-save-failure-outline');

  await restoreAssistantSave(pageD);
  await clickFailedAction(pageD, '重新发送');
  await waitCompanion(pageD, '仅保存在本次备考中（未写入课程资料）', { timeout: 25000 });
  await waitIdle(pageD);
  await pageD.waitFor(() => Boolean(document.querySelector('.companion .study-card')), { timeout: 12000, label: 'outline card after retry' });
  snap = await snapshot(pageD);
  const afterRetryD = await pageD.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const plan = await lib.getExamPlan(${JSON.stringify(retryPlan.id)});
    const mat = await lib.getExamOutlineMaterial(plan.id);
    const sheets = await lib.listExamSheets(plan.id);
    const dev = await import('/src/lib/db.ts');
    const chats = await dev.db.chatMessages.toArray();
    const users = chats.filter((m) => m.role === 'user' && m.content === '生成这场考试的考点梳理。');
    const assistants = chats.filter((m) => m.role === 'assistant' && Array.isArray(m.studyResults) && m.studyResults.some((r) => r.kind === 'outline'));
    return {
      mat: mat ? { id: mat.id, spaceId: mat.spaceId } : null,
      outlines: sheets.filter((s) => s.kind === 'outline').length,
      users: users.length,
      assistants: assistants.length
    };
  })()`);
  const outlineGenLogsD = readLog().filter((l) => l.category === 'outline-generation');
  rec.check('考点消息失败重试：复用已保存版本，不新增第二版、不重复生成', afterRetryD.outlines === 1 && !afterRetryD.mat && outlineGenLogsD.length === 1 && afterRetryD.users === 1 && afterRetryD.assistants === 1, JSON.stringify({ afterRetryD, outlineGenLogsD: outlineGenLogsD.length }));
  rec.check('考点消息失败重试：只显示一张可打开的考点结果卡', snap.cards.filter((c) => c.includes('考点梳理')).length === 1 && !snap.errors.length, snap.cards.join(' | '));
  await rec.shot(pageD, '14-save-retry-outline');

  rec.note(`页面异常 A=${pageA.exceptions.length ? pageA.exceptions.join(' | ') : '无'} B=${pageB.exceptions.length ? pageB.exceptions.join(' | ') : '无'} C=${pageC.exceptions.length ? pageC.exceptions.join(' | ') : '无'} D=${pageD.exceptions.length ? pageD.exceptions.join(' | ') : '无'}`);
  const allExceptions = [...pageA.exceptions, ...pageB.exceptions, ...pageC.exceptions, ...pageD.exceptions];
  rec.check('走查页面无未捕获异常', allExceptions.length === 0, allExceptions.join(' | ') || 'none');
} catch (e) {
  rec.check('走查脚本异常', false, e.stack || e.message);
  try { await rec.shot(pageA, 'zz-error-A'); } catch {}
  try { if (pageD) await rec.shot(pageD, 'zz-error-D'); } catch {}
  try { console.log('BODY A:', (await pageA.eval('document.body.innerText')).slice(0, 1600)); } catch {}
  try { if (pageD) console.log('BODY D:', (await pageD.eval('document.body.innerText')).slice(0, 1600)); } catch {}
} finally {
  rec.finish('results-walk5.json');
  await pageA.close();
  if (pageB) await pageB.close();
  if (pageC) await pageC.close();
  if (pageD) await pageD.close();
  process.exit(0);
}

