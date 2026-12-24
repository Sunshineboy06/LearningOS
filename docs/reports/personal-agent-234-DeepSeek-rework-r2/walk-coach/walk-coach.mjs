import { newPage, sleep } from './cdp.mjs';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const BASE = process.env.LO_BASE_URL || 'http://127.0.0.1:5580/';
const EVIDENCE = dirname(dirname(fileURLToPath(import.meta.url)));
const LOG = process.env.LO_FAKE_AI_LOG || join(tmpdir(), 'lo-agent-deepseek-234-b', 'fake-ai-requests.jsonl');
const RESET_URL = process.env.LO_FAKE_AI_RESET_URL || 'http://127.0.0.1:5581/__reset';

const PRE_SCRIPT = `(() => {
  try {
    localStorage.setItem('lo.onboarding', JSON.stringify({ version: 2, done: true, path: 'english', at: Date.now() }));
    localStorage.setItem('lo.whatsNewSeen', '319.0.3');
    localStorage.setItem('lo.ai', JSON.stringify({
      baseUrl: 'http://127.0.0.1:5581/v1',
      apiKey: 'test-key',
      model: 'fake-coach'
    }));
    localStorage.setItem('lo.ai.providers', JSON.stringify([{
      id: 'fake-coach',
      label: '合成测试模型',
      baseUrl: 'http://127.0.0.1:5581/v1',
      apiKey: 'test-key',
      model: 'fake-coach',
      models: ['fake-coach'],
      enabled: true,
      isDefault: true,
      createdAt: 1,
      updatedAt: 1
    }]));
    localStorage.removeItem('lo.modelTiers');
    localStorage.setItem('lo.voice', 'test-en');
    sessionStorage.setItem('lo.airIntroPlayed', '1');
    const voices = [{ name: 'Test English', lang: 'en-US', voiceURI: 'test-en', localService: true, default: true }];
    const synth = {
      getVoices: () => voices,
      speak(u) { setTimeout(() => { try { if (typeof u.onend === 'function') u.onend(new Event('end')); } catch (e) {} }, 30); },
      cancel() {},
      pause() {},
      resume() {},
      paused: false,
      speaking: false,
      pending: false,
      addEventListener() {},
      removeEventListener() {}
    };
    try { Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synth }); } catch (e) {}
    function FakeUtterance(text) {
      this.text = text;
      this.lang = 'en-US';
      this.rate = 1;
      this.voice = null;
      this.onend = null;
      this.onerror = null;
      this.onboundary = null;
    }
    try {
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, writable: true, value: FakeUtterance });
    } catch (e) {
      try { window.SpeechSynthesisUtterance = FakeUtterance; } catch (e2) {}
    }
  } catch (e) {}
})();`;

function readLog() {
  if (!existsSync(LOG)) return [];
  const raw = readFileSync(LOG, 'utf8').trim();
  return raw ? raw.split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}
async function resetLog() {
  await fetch(RESET_URL, { method: 'POST' });
}

const results = [];
let current = null;
function begin(id, title) {
  current = { id, title, checks: [], shots: [], notes: [] };
  results.push(current);
  console.log(`\n=== ${id} ${title} ===`);
}
function check(name, pass, detail = '') {
  const row = { name, pass: Boolean(pass), detail: String(detail ?? '') };
  current.checks.push(row);
  console.log(`${pass ? 'PASS' : 'FAIL'} :: ${name} :: ${row.detail}`);
}
function note(detail) {
  current.notes.push(String(detail));
  console.log(`NOTE :: ${detail}`);
}
async function shot(page, name) {
  if (!current) return;
  mkdirSync(EVIDENCE, { recursive: true });
  const rel = `${current.id}-${name}.png`;
  await page.screenshot(`${EVIDENCE}/${rel}`);
  current.shots.push(rel);
}

async function makePage() {
  const page = await newPage({ width: 1280, height: 800 });
  await page.addPreScript(PRE_SCRIPT);
  await page.goto(BASE);
  await page.waitFor(() => {
    const t = document.body.innerText || '';
    return t.length > 0 && !t.includes('正在加载页面') && Boolean(document.querySelector('main') || document.querySelector('.app'));
  }, { timeout: 20000, label: 'app ready' });
  await sleep(400);
  return page;
}

async function seedSession(page, cfg) {
  return await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const created = await lib.createEnglishCoachSession({
      mode: ${JSON.stringify(cfg.mode)},
      material: ${JSON.stringify(cfg.material)}
    });
    ${cfg.draft ? `await lib.saveEnglishCoachDraft(created.session.id, ${JSON.stringify(cfg.mode)}, ${JSON.stringify(cfg.draft)}, { materialId: created.material.id, taskId: created.activeTask.id });` : ''}
    const extra = [];
    ${(cfg.extraMaterials || []).map((m, i) => `{ const m${i} = await lib.createEnglishCoachMaterial(created.session.id, ${JSON.stringify(m)}); extra.push({ id: m${i}.id, title: m${i}.title }); }`).join('\n')}
    return {
      sessionId: created.session.id,
      taskId: created.activeTask.id,
      materialId: created.material.id,
      extra
    };
  })()`);
}

async function openSession(page, seed, extra = {}) {
  await page.eval(`(async () => {
    const h = await import('/src/components/english/coach/handoff.ts');
    h.openEnglishCoachHandoff(${JSON.stringify({
      articleId: 'walk-source',
      articleTitle: 'Walk source',
      text: 'Walk passage',
      sessionId: seed.sessionId,
      taskId: seed.taskId,
      materialId: seed.materialId,
      ...extra
    })});
  })()`);
  await page.waitFor(() => Boolean(document.querySelector('.coach-workspace')), { timeout: 15000, label: 'workspace open' });
  await sleep(350);
}

async function setText(page, selector, value) {
  await page.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error('missing input ' + ${JSON.stringify(selector)});
    el.focus();
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(80);
}

async function clickButton(page, rootSelector, text, { exact = true, index = 0 } = {}) {
  const res = await page.eval(`(() => {
    const root = ${rootSelector === 'document' ? 'document' : `document.querySelector(${JSON.stringify(rootSelector)})`};
    if (!root) return { ok: false, reason: 'no root' };
    const buttons = [...root.querySelectorAll('button')].filter((b) => {
      const s = getComputedStyle(b);
      const r = b.getBoundingClientRect();
      return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
    });
    const norm = (el) => (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
    const matches = buttons.filter((b) => ${exact ? `norm(b) === ${JSON.stringify(text)}` : `norm(b).includes(${JSON.stringify(text)})`});
    const el = matches[${index}];
    if (!el) return { ok: false, reason: 'not found', candidates: buttons.slice(0, 40).map(norm) };
    el.scrollIntoView({ block: 'center' });
    el.click();
    return { ok: true, text: norm(el) };
  })()`);
  if (!res?.ok) throw new Error(`clickButton ${text} failed: ${JSON.stringify(res)}`);
  await sleep(150);
  return res;
}

async function waitIdle(page, timeout = 30000) {
  await page.waitFor(() => {
    const ta = document.querySelector('.coach-composer-wrap textarea');
    const sendingDisabled = Boolean(ta && ta.disabled);
    const pendingBubble = Boolean(document.querySelector('.coach-msg.is-pending'));
    const submit = [...document.querySelectorAll('.coach-composer-wrap button')].find((b) => (b.innerText || '').trim() === '发送' || (b.innerText || '').trim() === '发送中…');
    const submitBusy = submit ? (submit.innerText || '').trim() === '发送中…' : false;
    return Boolean(ta) && !sendingDisabled && !pendingBubble && !submitBusy;
  }, { timeout, interval: 100, label: 'coach idle' });
  await sleep(260);
}

async function sendCoach(page, text, timeout = 30000) {
  await setText(page, '.coach-composer-wrap textarea', text);
  await clickButton(page, '.coach-composer-wrap', '发送', { exact: true });
  await page.waitFor(`() => (document.querySelector('.coach-feed')?.innerText || '').includes(${JSON.stringify(text.slice(0, 24))})`, {
    timeout: 8000,
    interval: 60,
    label: 'user message visible'
  });
  await waitIdle(page, timeout);
}

async function activeSessionId(page) {
  return await page.eval(`(async () => {
    const { db } = await import('/src/lib/db.ts');
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    return home.lastSession?.session.id || (await db.chatSessions.toArray()).length;
  })()`);
}

function finish() {
  mkdirSync(EVIDENCE, { recursive: true });
  const out = results.map((r) => ({
    id: r.id,
    title: r.title,
    pass: r.checks.every((c) => c.pass),
    checks: r.checks,
    shots: r.shots,
    notes: r.notes
  }));
  writeFileSync(`${EVIDENCE}/results-walk-coach.json`, JSON.stringify(out, null, 2));
  console.log('\n=== SUMMARY ===');
  for (const r of out) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id} (${r.checks.filter((c) => c.pass).length}/${r.checks.length})`);
}

let page = null;
try {
  // ───────────────────────── B01 J01 / A1 ─────────────────────────
  begin('B01', 'J01 阅读选词→语境解释→表达收藏确认/取消→个人表达出题→作答（A1）');
  page = await makePage();
  await resetLog();
  await page.eval(`(async () => {
    const h = await import('/src/components/english/coach/handoff.ts');
    h.openWordInCoach('address', {
      sentence: 'J01_READ_SENTENCE We must address this issue before Friday.',
      articleId: 'article-j01',
      articleTitle: 'The Quiet Discipline'
    });
  })()`);
  await page.waitFor(() => Boolean(document.querySelector('.coach-workspace')), { timeout: 15000, label: 'J01 workspace' });
  await page.waitFor(() => (document.querySelector('.coach-feed')?.innerText || '').includes('address 在这里作动词'), { timeout: 20000, label: 'J01 explanation' });
  await waitIdle(page);
  let logs = readLog();
  check('J01 阅读选词交接带真实语境并自动提问',
    logs.some((l) => l.category === 'coach' && l.markers.includes('J01_READ_SENTENCE') && l.userMessage.includes('address')),
    JSON.stringify(logs.map((l) => ({ cat: l.category, markers: l.markers, user: l.userMessage.slice(0, 40) }))));
  let sessionId = await activeSessionId(page);

  // A1: model tries to save without user intent.
  await resetLog();
  await sendCoach(page, '这句话里的时态有问题吗？');
  await sleep(300);
  let exprs = await page.eval(`(async () => { const { db } = await import('/src/lib/db.ts'); return (await db.expressions.toArray()).filter(e => e.deletedAt === undefined).map(e => e.text); })()`);
  let pendingCount = await page.eval(`document.querySelectorAll('.pending-card').length`);
  check('A1 未请求保存：模型误发 save 被拒且不写入、不生成待确认', exprs.length === 0 && pendingCount === 0,
    JSON.stringify({ exprs, pendingCount, logs: readLog().map((l) => l.userMessage.slice(0, 24)) }));

  // A1: explicit save -> pending -> reject.
  await resetLog();
  await sendCoach(page, '请把 take a break 收藏成表达');
  await page.waitFor(() => Boolean(document.querySelector('.pending-card')), { timeout: 10000, label: 'pending save card' });
  let pendingText = await page.eval(`document.querySelector('.pending-card')?.innerText || ''`);
  exprs = await page.eval(`(async () => { const { db } = await import('/src/lib/db.ts'); return (await db.expressions.toArray()).filter(e => e.deletedAt === undefined).map(e => e.text); })()`);
  check('A1 明确请求收藏：先显示待确认卡片且尚未写入表达库',
    pendingText.includes('take a break') && exprs.length === 0,
    JSON.stringify({ pendingText: pendingText.slice(0, 80), exprs }));
  await clickButton(page, '.pending-card', '暂不', { exact: true });
  await waitIdle(page, 15000);
  await sleep(250);
  exprs = await page.eval(`(async () => { const { db } = await import('/src/lib/db.ts'); return (await db.expressions.toArray()).filter(e => e.deletedAt === undefined).map(e => e.text); })()`);
  pendingCount = await page.eval(`document.querySelectorAll('.pending-card').length`);
  let bodyText = await page.eval(`document.body.innerText`);
  check('A1 拒绝保存：表达库零增量、待确认清除并提示取消', exprs.length === 0 && pendingCount === 0 && bodyText.includes('未做任何写入'),
    JSON.stringify({ exprs, pendingCount }));

  // A1: explicit save -> confirm -> duplicate confirm idempotent.
  await resetLog();
  await sendCoach(page, '请把 take a break 收藏成表达');
  await page.waitFor(() => Boolean(document.querySelector('.pending-card')), { timeout: 10000, label: 'pending save card 2' });
  const pendingAction = await page.eval(`(async () => {
    const { db } = await import('/src/lib/db.ts');
    const rows = await db.englishCoachSessions.toArray();
    const s = rows.find(r => Array.isArray(r.pendingActions) && r.pendingActions.some(a => a.kind === 'save_expression'));
    const a = s?.pendingActions?.find(a => a.kind === 'save_expression');
    return { sessionId: s?.id || '', proposalId: a?.id || '', contentHash: a?.contentHash || '' };
  })()`);
  check('A1 待确认提案绑定会话与内容哈希', Boolean(pendingAction.sessionId && pendingAction.proposalId && pendingAction.contentHash), JSON.stringify(pendingAction));
  await clickButton(page, '.pending-card', '确认', { exact: true });
  await waitIdle(page, 15000);
  await sleep(300);
  exprs = await page.eval(`(async () => { const { db } = await import('/src/lib/db.ts'); return (await db.expressions.toArray()).filter(e => e.deletedAt === undefined).map(e => e.text); })()`);
  bodyText = await page.eval(`document.body.innerText`);
  pendingCount = await page.eval(`document.querySelectorAll('.pending-card').length`);
  check('A1 确认收藏：真实新增 1 条表达、清除待确认并显示成功提示',
    exprs.length === 1 && exprs[0] === 'take a break' && pendingCount === 0 && bodyText.includes('已将「take a break」保存到你的个人表达库'),
    JSON.stringify({ exprs, pendingCount }));
  const dup = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const { db } = await import('/src/lib/db.ts');
    const r = await lib.confirmEnglishCoachAction(${JSON.stringify(pendingAction.sessionId)}, ${JSON.stringify(pendingAction.proposalId)}, true);
    const rows = await db.expressions.toArray();
    return { applied: r.applied, reason: r.reason, count: rows.filter(e => e.deletedAt === undefined).length };
  })()`);
  check('A1 重复确认幂等：不重复写入', dup.applied === false && dup.reason === 'already_handled' && dup.count === 1, JSON.stringify(dup));

  // Expression practice card + usage check (J01).
  await resetLog();
  await sendCoach(page, '用我刚收藏的表达出题');
  await page.waitFor(() => Boolean(document.querySelector('.expr-card')), { timeout: 10000, label: 'expression practice card' });
  const exprCard = await page.eval(`document.querySelector('.expr-card')?.innerText || ''`);
  check('J01 用个人表达出题：展示表达输出练习卡片', exprCard.includes('take a break') && exprCard.includes('表达输出练习'), exprCard.slice(0, 120));
  await resetLog();
  await sendCoach(page, 'I take a break after class.');
  await page.waitFor(() => (document.querySelector('.coach-feed')?.innerText || '').includes('你用对了 take a break'), { timeout: 15000, label: 'expression usage feedback' });
  const feedText = await page.eval(`document.querySelector('.coach-feed')?.innerText || ''`);
  exprs = await page.eval(`(async () => { const { db } = await import('/src/lib/db.ts'); return (await db.expressions.toArray()).filter(e => e.deletedAt === undefined).map(e => e.text); })()`);
  check('J01 作答与复盘：命中个人表达并给出反馈，表达库不变', feedText.includes('你用对了 take a break') && exprs.length === 1, JSON.stringify(exprs));
  await shot(page, 'j01-expression');
  note(`页面异常：${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  await page.close();
  page = null;

  // ───────────────────────── B02 EN1 ─────────────────────────
  begin('B02', 'EN1 精读草稿学术改写对比与说明');
  page = await makePage();
  const en1Seed = await seedSession(page, {
    mode: 'writing',
    material: { title: 'Academic Writing', text: 'Write about how students prepare for exams.' },
    draft: {
      content: 'Students always study every day.\n\nStudents now study in a very good way which is useful.\n\nThis is the conclusion.',
      cursor: 18
    }
  });
  await openSession(page, en1Seed);
  await page.waitFor(() => document.querySelector('#coach-draft-writing')?.value?.includes('Students always study'), { timeout: 10000, label: 'EN1 draft loaded' });
  await resetLog();
  await sendCoach(page, '把第二段改得更学术一点，并说明你改了什么。', 40000);
  await page.waitFor(() => (document.querySelector('.coach-feed')?.innerText || '').includes('写作 / 翻译反馈'), { timeout: 20000, label: 'EN1 writing feedback' });
  await page.waitFor(() => Boolean(document.querySelector('.diff-body ins')), { timeout: 10000, label: 'EN1 diff' }).catch(() => {});
  const en1Feed = await page.eval(`document.querySelector('.coach-feed')?.innerText || ''`);
  const en1Diff = await page.eval(`({ ins: document.querySelectorAll('.diff-body ins').length, del: document.querySelectorAll('.diff-body del').length })`);
  const en1Draft = await page.eval(`document.querySelector('#coach-draft-writing')?.value || ''`);
  const en1Db = await page.eval(`(async () => {
    const { db } = await import('/src/lib/db.ts');
    const attempts = (await db.writingAttempts.toArray()).filter(a => a.deletedAt === undefined);
    const drafts = (await db.englishCoachDrafts.toArray()).filter(d => !d.deletedAt && d.mode === 'writing');
    return {
      attempts: attempts.map(a => ({ score: a.score, model: a.model, issues: a.issues?.length || 0, improved: Boolean(a.improved) })),
      drafts: drafts.map(d => ({ content: d.content, materialId: d.materialId || null, taskId: d.taskId || null, version: d.version ?? null }))
    };
  })()`);
  let logs2 = readLog();
  check('EN1 学术改写：真实请求包含草稿与第二段，生成批改记录',
    logs2.some((l) => l.category === 'coach' && l.userMessage.includes('第二段改得更学术')) &&
      logs2.some((l) => l.category === 'writing-grade') &&
      en1Db.attempts.length === 1 && en1Db.attempts[0].score === 12 && en1Db.attempts[0].issues >= 1 && en1Db.attempts[0].improved,
    JSON.stringify({ logs: logs2.map((l) => l.category), attempts: en1Db.attempts }));
  check('EN1 展示修改对比与说明：保留原稿不自动覆盖、材料/任务归属正确',
    en1Feed.includes('12 / 15') && en1Diff.ins > 0 && en1Feed.includes('rigorous analytical outcomes') &&
      en1Draft.includes('Students now study in a very good way') &&
      en1Db.drafts.length === 1 && en1Db.drafts[0].content.includes('Students now study in a very good way') &&
      en1Db.drafts[0].materialId === en1Seed.materialId && en1Db.drafts[0].taskId === en1Seed.taskId,
    JSON.stringify({ draftUnchanged: en1Draft.slice(0, 40), diff: en1Diff, db: en1Db.drafts }));
  await shot(page, 'en1-academic-rewrite');
  note(`页面异常：${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  await page.close();
  page = null;

  // ───────────────────────── B03 J02 / EN2 / A5 / A3 ─────────────────────────
  begin('B03', 'J02/EN2/A5/A3 末两段盲听→重播→六级题→提示→判题→证据定位→换材料（含待判重试）');
  page = await makePage();
  const j02Seed = await seedSession(page, {
    mode: 'listening',
    material: {
      title: 'Long talk',
      text: 'PRIVATE FIRST secret lecture opening. Never send this block.\nSCOPE_SECOND The launch was postponed for a safety review. The team waited for the report.\nSCOPE_THIRD Volunteers later explained the new plan to students.'
    }
  });
  await openSession(page, j02Seed);
  await resetLog();
  await sendCoach(page, '我只听了最后两段，重播这一句，然后按六级出两道题。', 30000);
  await page.waitFor(() => (document.body.innerText || '').includes('本次听力范围：第 2–3 段'), { timeout: 15000, label: 'range prompt' });
  logs2 = readLog();
  check('A5/EN2 只听末两段：真实模型请求不含首段私有标记',
    logs2.length >= 1 && logs2.every((l) => !l.hasPrivateFirst && !l.markers.includes('PRIVATE FIRST')),
    JSON.stringify(logs2.map((l) => ({ cat: l.category, markers: l.markers, user: l.userMessage.slice(0, 30) }))));
  const scopeState = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    const detail = home.lastSession;
    return { scope: detail?.activeTask?.playbackScope || null };
  })()`);
  check('A5 持久化实际播放范围 [1,2]',
    scopeState.scope && scopeState.scope.materialId === j02Seed.materialId && scopeState.scope.startBlock === 1 && scopeState.scope.endBlock === 2,
    JSON.stringify(scopeState.scope));
  await shot(page, 'j02-range-prompt');

  await resetLog();
  await sendCoach(page, '重播这一句，然后按六级出两道题。', 30000);
  await page.waitFor(() => Boolean(document.querySelector('.listen-quiz .quiz-question')), { timeout: 15000, label: 'EN2 quiz panel' });
  await sleep(400);
  logs2 = readLog();
  const quizGenLogs = logs2.filter((l) => l.category === 'quiz-gen');
  const en2Db = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    const d = home.lastSession;
    return {
      materialId: d?.material?.id || null,
      scope: d?.activeTask?.playbackScope || null,
      quiz: d?.activeTask?.quiz ? {
        examStyle: d.activeTask.quiz.examStyle,
        blockRange: d.activeTask.quiz.blockRange || null,
        count: d.activeTask.quiz.questions.length,
        questions: d.activeTask.quiz.questions.map(q => ({ kind: q.kind, options: q.options || [], evidence: q.evidence || null }))
      } : null
    };
  })()`);
  check('EN2 重播后按六级出两题：出题请求只含已听范围',
    quizGenLogs.length >= 1 && quizGenLogs.every((l) => !l.hasPrivateFirst && l.markers.includes('SCOPE_SECOND') && l.markers.includes('SCOPE_THIRD')),
    JSON.stringify(quizGenLogs.map((l) => ({ markers: l.markers, title: l.materialTitle }))));
  check('EN2 两题一次一题且证据均在已听范围',
    en2Db.quiz && en2Db.quiz.count === 2 && en2Db.quiz.blockRange?.startBlock === 1 && en2Db.quiz.blockRange?.endBlock === 2 &&
      en2Db.quiz.questions.every((q) => q.kind === 'choice' && q.options.length === 4 && q.evidence && q.evidence.blockIndex >= 1 && q.evidence.blockIndex <= 2),
    JSON.stringify(en2Db.quiz));
  check('A5 单句重播不改变整场范围',
    en2Db.scope && en2Db.scope.startBlock === 1 && en2Db.scope.endBlock === 2 && en2Db.scope.replayBlockIndex === 2,
    JSON.stringify(en2Db.scope));

  // Hint, answer, evidence locate.
  const quizTextBefore = await page.eval(`document.querySelector('.listen-quiz')?.innerText || ''`);
  await clickButton(page, '.listen-quiz', '给点提示', { exact: true });
  await page.waitFor(() => (document.querySelector('.listen-quiz')?.innerText || '').includes('留意第'), { timeout: 10000, label: 'hint visible' });
  const quizTextHint = await page.eval(`document.querySelector('.listen-quiz')?.innerText || ''`);
  check('J02 提示只给线索不泄露答案与解析', quizTextHint.includes('留意第') && !quizTextBefore.includes('原文直接陈述') && !quizTextHint.includes('原文直接陈述'),
    `before=${quizTextBefore.length} after=${quizTextHint.length}`);
  await clickButton(page, '.listen-quiz', 'The key point stated in the passage', { exact: false });
  await clickButton(page, '.listen-quiz', '提交答案', { exact: true });
  await page.waitFor(() => (document.querySelector('.listen-quiz')?.innerText || '').includes('回答正确'), { timeout: 15000, label: 'J02 correct feedback' });
  await page.waitFor(() => (document.querySelector('.listen-quiz')?.innerText || '').includes('定位原文'), { timeout: 10000, label: 'J02 evidence' });
  const quizTextAfter = await page.eval(`document.querySelector('.listen-quiz')?.innerText || ''`);
  const evidenceBlock = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    const q = home.lastSession?.activeTask?.quiz?.questions?.[0];
    return q?.evidence || null;
  })()`);
  check('J02 判题后展示解析与原文证据，且证据在已听范围',
    quizTextAfter.includes('回答正确') && quizTextAfter.includes('原文依据') &&
      evidenceBlock && evidenceBlock.blockIndex >= 1 && evidenceBlock.blockIndex <= 2,
    JSON.stringify(evidenceBlock));
  await clickButton(page, '.listen-quiz', '定位原文', { exact: true });
  await sleep(400);
  const evidenceRow = await page.eval(`(() => { const row = document.querySelector('.listen-row.is-evidence'); return row ? { block: row.getAttribute('data-block-index'), text: row.innerText.slice(0, 120), body: document.body.innerText } : null; })()`);
  check('J02 定位原文高亮正确段落并展开字幕',
    Boolean(evidenceRow) && Number(evidenceRow.block) >= 1 && Number(evidenceRow.block) <= 2 &&
      (evidenceRow.body.includes('SCOPE_SECOND') || evidenceRow.body.includes('SCOPE_THIRD')),
    JSON.stringify(evidenceRow ? { block: evidenceRow.block, text: evidenceRow.text.slice(0, 80) } : null));
  await shot(page, 'j02-quiz-evidence');

  // A3: free quiz with open question -> open grading returns {} -> pending, retry -> correct, single count.
  await resetLog();
  await sendCoach(page, '按自由问答出', 40000);
  await page.waitFor(() => Boolean(document.querySelector('.listen-quiz .quiz-open-field textarea')), { timeout: 15000, label: 'A3 free quiz open field' });
  await setText(page, '.listen-quiz .quiz-open-field textarea', 'Because of the long delay.');
  await clickButton(page, '.listen-quiz', '提交答案', { exact: true });
  await page.waitFor(() => (document.querySelector('.listen-quiz')?.innerText || '').includes('待判'), { timeout: 20000, label: 'A3 pending grade' });
  const pendingUi = await page.eval(`document.querySelector('.listen-quiz')?.innerText || ''`);
  const pendingDb = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    const d = home.lastSession;
    const q = d?.activeTask?.quiz?.questions?.[0];
    return {
      status: q?.status || null,
      gradeStatus: q?.gradeStatus || null,
      attempts: (q?.attempts || []).map(a => ({ answer: a.answer, status: a.status, countedInScore: a.countedInScore, correct: a.correct })),
      gradedCount: d?.activeTask?.quiz?.gradedCount ?? null,
      correctCount: d?.activeTask?.quiz?.correctCount ?? null,
      pendingGradeCount: d?.activeTask?.quiz?.pendingGradeCount ?? null
    };
  })()`);
  check('A3 开放题空对象判题：显示待判且不计正确率',
    pendingUi.includes('待判') && pendingDb.status === 'pending_grade' && pendingDb.correctCount === 0 && pendingDb.gradedCount === 0 &&
      pendingDb.pendingGradeCount === 1 && pendingDb.attempts.length === 1 && pendingDb.attempts[0].countedInScore === false && pendingDb.attempts[0].correct === false,
    JSON.stringify({ ui: pendingUi.slice(0, 160), db: pendingDb }));
  await clickButton(page, '.listen-quiz', '重新判题', { exact: true });
  await page.waitFor(() => (document.querySelector('.listen-quiz')?.innerText || '').includes('回答正确'), { timeout: 20000, label: 'A3 retry correct' });
  const retryDb = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    const d = home.lastSession;
    const q = d?.activeTask?.quiz?.questions?.[0];
    return {
      status: q?.status || null,
      gradeStatus: q?.gradeStatus || null,
      attempts: (q?.attempts || []).map(a => ({ answer: a.answer, status: a.status, countedInScore: a.countedInScore, correct: a.correct, retried: a.retried })),
      gradedCount: d?.activeTask?.quiz?.gradedCount ?? null,
      correctCount: d?.activeTask?.quiz?.correctCount ?? null,
      pendingGradeCount: d?.activeTask?.quiz?.pendingGradeCount ?? null
    };
  })()`);
  check('A3 重试后仅计一次：尝试被替换且正确率分母为 1',
    retryDb.status === 'correct' && retryDb.gradedCount === 1 && retryDb.correctCount === 1 && retryDb.pendingGradeCount === 0 &&
      retryDb.attempts.length === 1 && retryDb.attempts[0].status === 'graded' && retryDb.attempts[0].countedInScore === true && retryDb.attempts[0].retried === true,
    JSON.stringify(retryDb));
  await shot(page, 'j02-a3-retry');

  // EN2: change material and generate again; old scope cleared, new material full scope, no old markers.
  await resetLog();
  await sendCoach(page, '换一段材料再出题。', 40000);
  await page.waitFor(() => (document.body.innerText || '').includes('校园环保周（合成）'), { timeout: 20000, label: 'EN2 new material' });
  await page.waitFor(() => Boolean(document.querySelector('.listen-quiz .quiz-question')), { timeout: 15000, label: 'EN2 new quiz' });
  logs2 = readLog();
  const en2NewQuizLogs = logs2.filter((l) => l.category === 'quiz-gen');
  const en2NewDb = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    const d = home.lastSession;
    return {
      materialId: d?.material?.id || null,
      materialTitle: d?.material?.title || '',
      scope: d?.activeTask?.playbackScope || null,
      focusRange: d?.activeTask?.focusRange || null,
      quizCount: d?.activeTask?.quiz?.questions?.length ?? 0,
      quizRange: d?.activeTask?.quiz?.blockRange || null,
      evidenceBlocks: (d?.activeTask?.quiz?.questions || []).map(q => q.evidence?.blockIndex ?? null)
    };
  })()`);
  check('EN2 换材料再出题：旧范围清空、新素材重新出题',
    en2NewDb.materialId !== j02Seed.materialId && en2NewDb.materialTitle.includes('校园环保周') &&
      !en2NewDb.scope && en2NewDb.quizCount === 2 &&
      en2NewDb.evidenceBlocks.every((b) => b === 0 || b === 1),
    JSON.stringify(en2NewDb));
  check('EN2 换材料后的出题请求不含旧材料标记，含新素材段落',
    en2NewQuizLogs.length >= 1 && en2NewQuizLogs.every((l) => !l.hasPrivateFirst && !l.markers.includes('SCOPE_SECOND') && !l.markers.includes('SCOPE_THIRD') && l.markers.includes('EN2_NEW_A') && l.markers.includes('EN2_NEW_B')),
    JSON.stringify(en2NewQuizLogs.map((l) => ({ markers: l.markers, title: l.materialTitle }))));
  await shot(page, 'en2-new-material');
  note(`页面异常：${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  await page.close();
  page = null;

  // ───────────────────────── B04 A2 race ─────────────────────────
  begin('B04', 'A2 切换材料后旧出题结果迟到不得覆盖');
  page = await makePage();
  const raceSeed = await seedSession(page, {
    mode: 'listening',
    material: { title: 'RACE_A material', text: 'RACE_A first block.\nRACE_A second block.' },
    extraMaterials: [{ title: 'RACE_B material', text: 'RACE_B only block.' }]
  });
  await openSession(page, raceSeed);
  await resetLog();
  await clickButton(page, '.listen-workbench', '播放整段', { exact: false });
  await page.waitFor(() => (document.body.innerText || '').includes('本次听力范围：第 1–2 段'), { timeout: 15000, label: 'race full listen' });
  await clickButton(page, '.listen-workbench', '六级风格', { exact: true });
  let raceReqArrived = false;
  for (let i = 0; i < 80; i++) {
    if (readLog().some((l) => l.category === 'quiz-gen' && l.materialTitle.includes('RACE_A'))) {
      raceReqArrived = true;
      break;
    }
    await sleep(100);
  }
  await sleep(200);
  await clickButton(page, '.coach-panel', '换素材', { exact: false });
  await page.waitFor(() => Boolean(document.querySelector('.session-materials')), { timeout: 10000, label: 'session materials' });
  let switched = false;
  const materialRows = await page.eval(`(() => [...document.querySelectorAll('.session-materials li')].map(li => ({ text: li.innerText.replace(/\\s+/g, ' ').trim(), hasButton: Boolean([...li.querySelectorAll('button')].find(b => (b.innerText || '').includes('切回这一版'))) })))()`);
  for (const row of materialRows) {
    if (row.text.includes('RACE_B') && row.hasButton) {
      await page.eval(`(() => { const li = [...document.querySelectorAll('.session-materials li')].find(x => (x.innerText || '').includes('RACE_B')); const b = li && [...li.querySelectorAll('button')].find(x => (x.innerText || '').includes('切回这一版')); if (b) b.click(); })()`);
      switched = true;
      break;
    }
  }
  await page.waitFor(() => (document.body.innerText || '').includes('RACE_B material'), { timeout: 10000, label: 'switched to RACE_B' });
  await sleep(3200);
  const raceAfter = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    const d = home.lastSession;
    return {
      materialId: d?.material?.id || null,
      materialTitle: d?.material?.title || '',
      quiz: d?.activeTask?.quiz ? { id: d.activeTask.quiz.id, stem: d.activeTask.quiz.questions?.[0]?.stem || '' } : null,
      quizVisible: Boolean(document.querySelector('.listen-quiz')),
      bodyHasRaceAQuestion: (document.querySelector('.listen-quiz')?.innerText || '').includes('According to paragraph 1')
    };
  })()`);
  check('A2 迟到出题结果丢弃：数据库与页面均停在材料 B',
    raceReqArrived && switched && raceAfter.materialId === raceSeed.extra[0].id && raceAfter.materialTitle.includes('RACE_B') && !raceAfter.quiz && !raceAfter.quizVisible && !raceAfter.bodyHasRaceAQuestion,
    JSON.stringify({ raceReqArrived, switched, ...raceAfter }));
  await shot(page, 'a2-material-switch');
  note(`页面异常：${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  await page.close();
  page = null;

  // ───────────────────────── B05 A4 partial + long block ─────────────────────────
  begin('B05', 'A4 部分成功/重试与长段落 1400 字符后证据定位');
  page = await makePage();
  const longText =
    Array.from({ length: 35 }, (_, i) => `Study habit sentence ${i + 1} keeps the routine steady.`).join(' ') +
    ' UNIQUE_LONG_FACT_1400 the key was hidden in the appendix. Final short sentence.';
  const partialSeed = await seedSession(page, {
    mode: 'listening',
    material: {
      title: 'PARTIAL_LONG passage',
      text: `PARTIAL_INTRO opening paragraph.\n${longText}\nPARTIAL_END closing paragraph.`
    }
  });
  await openSession(page, partialSeed);
  await resetLog();
  await clickButton(page, '.listen-workbench', '播放整段', { exact: false });
  await page.waitFor(() => (document.body.innerText || '').includes('本次听力范围：第 1–3 段'), { timeout: 15000, label: 'partial full listen' });
  await clickButton(page, '.listen-workbench', '六级风格', { exact: true });
  await page.waitFor(() => (document.body.innerText || '').includes('部分成功'), { timeout: 25000, label: 'partial notice' });
  const partialUi = await page.eval(`document.querySelector('.listen-workbench')?.innerText || ''`);
  logs2 = readLog();
  const partialGenLogs = logs2.filter((l) => l.category === 'quiz-gen');
  const partialDb = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    const qz = home.lastSession?.activeTask?.quiz;
    return qz ? {
      requestedCount: qz.requestedCount ?? null,
      actualCount: qz.actualCount ?? null,
      missingCount: qz.missingCount ?? null,
      partial: qz.partial ?? null,
      rejected: qz.rejectedQuestionCount ?? null,
      count: qz.questions.length,
      first: qz.questions[0] ? { stem: qz.questions[0].stem, evidence: qz.questions[0].evidence || null, options: qz.questions[0].options?.length || 0 } : null
    } : null;
  })()`);
  check('A4 请求 4 题只返回 1 题有效：如实部分成功并可重试',
    partialUi.includes('部分成功') && partialDb && partialDb.partial === true && partialDb.requestedCount === 4 && partialDb.actualCount === 1 && partialDb.missingCount === 3 && partialDb.rejected >= 3 && partialDb.count === 1,
    JSON.stringify({ ui: partialUi.slice(0, 180), db: partialDb }));
  check('A4 长段 1400 字符后的事实进入出题请求，无效题与越界证据被拒收',
    partialGenLogs.length >= 1 && partialGenLogs.every((l) => l.hasLongFact) && partialDb.first?.options === 4 &&
      partialDb.first?.evidence?.blockIndex === 1 && String(partialDb.first?.evidence?.quote || '').includes('UNIQUE_LONG_FACT_1400'),
    JSON.stringify({ logs: partialGenLogs.map((l) => ({ hasLongFact: l.hasLongFact, markers: l.markers })), first: partialDb?.first }));
  // answer and locate long evidence.
  await clickButton(page, '.listen-quiz', 'The key was hidden in the appendix', { exact: false });
  await clickButton(page, '.listen-quiz', '提交答案', { exact: true });
  await page.waitFor(() => (document.querySelector('.listen-quiz')?.innerText || '').includes('回答正确'), { timeout: 15000, label: 'A4 correct' });
  await clickButton(page, '.listen-quiz', '定位原文', { exact: true });
  await sleep(400);
  const longRow = await page.eval(`(() => { const row = document.querySelector('.listen-row.is-evidence'); return row ? { block: row.getAttribute('data-block-index'), hasFact: (row.innerText || '').includes('UNIQUE_LONG_FACT_1400') } : null; })()`);
  check('A4 长段落证据可定位并回跳原句', Boolean(longRow) && longRow.block === '1' && longRow.hasFact, JSON.stringify(longRow));
  await shot(page, 'a4-partial-long');
  await clickButton(page, '.listen-workbench', '重新出题', { exact: true });
  await page.waitFor(() => (document.querySelector('.listen-workbench')?.innerText || '').includes('共 4 题') && !(document.querySelector('.listen-workbench')?.innerText || '').includes('部分成功'), { timeout: 25000, label: 'retry full quiz' });
  await sleep(300);
  const fullAgain = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    const qz = home.lastSession?.activeTask?.quiz;
    return qz ? { count: qz.questions.length, partial: qz.partial, missingCount: qz.missingCount ?? 0 } : null;
  })()`);
  check('A4 重新出题后补齐 4 题并清除部分成功提示', fullAgain && fullAgain.count === 4 && fullAgain.partial === false && fullAgain.missingCount === 0,
    JSON.stringify(fullAgain));
  note(`页面异常：${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  await page.close();
  page = null;

  // ───────────────────────── B06 EN3 / J03 speaking unavailable ─────────────────────────
  begin('B06', 'EN3/J03 无发音评分包时不伪造分数并给出可操作替代');
  page = await makePage();
  const speakSeed = await seedSession(page, {
    mode: 'speaking',
    material: { title: 'Speaking practice', text: 'A calm and deliberate review routine.' }
  });
  await openSession(page, speakSeed);
  await page.waitFor(() => Boolean(document.querySelector('.shadow-workbench')), { timeout: 15000, label: 'speaking workbench' });
  await page.waitFor(() => (document.querySelector('.shadow-workbench')?.innerText || '').includes('安装英语发音评分功能包'), { timeout: 10000, label: 'pack hint' }).catch(() => {});
  await sleep(300);
  const speakText = await page.eval(`document.querySelector('.shadow-workbench')?.innerText || ''`);
  check('EN3 无评分包：提示安装本地发音评分包且不显示虚构分数',
    speakText.includes('安装英语发音评分功能包') && !speakText.includes('综合 ') && !speakText.includes('准确度 '),
    speakText.slice(0, 220));
  await shot(page, 'en3-speaking-unavailable');
  note(`页面异常：${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  await page.close();
  page = null;

  // ───────────────────────── B07 EN4 handoff & return ─────────────────────────
  begin('B07', 'EN4 从课堂选段进入指定 Coach 任务并返回原上下文');
  page = await makePage();
  const en4Seed = await seedSession(page, {
    mode: 'translation',
    material: { title: '课堂选段精读', text: 'This is the selected English paragraph from class.' }
  });
  await resetLog();
  await openSession(page, en4Seed, {
    prompt: '请结合当前句子解释「selected」在这里的用法。',
    returnTo: { hash: '#/lessons/lesson-jia?session=chat-jia', label: '← 返回课堂' }
  });
  await page.waitFor(() => (document.body.innerText || '').includes('← 返回课堂'), { timeout: 10000, label: 'return button' });
  await page.waitFor(() => (document.querySelector('.coach-feed')?.innerText || '').includes('deliberate') || (document.querySelector('.coach-feed')?.innerText || '').includes('好的'), { timeout: 15000, label: 'EN4 prompt executed' }).catch(() => {});
  await waitIdle(page);
  const en4Workspace = await page.eval(`document.querySelector('.coach-workspace')?.innerText || ''`);
  logs2 = readLog();
  check('EN4 打开已有 Coach 任务与选段并自动带语境提问（不重复创建）',
    en4Workspace.includes('课堂选段精读') && en4Workspace.includes('← 返回课堂') &&
      logs2.some((l) => l.category === 'coach' && l.userMessage.includes('selected')),
    JSON.stringify(logs2.map((l) => ({ cat: l.category, user: l.userMessage.slice(0, 30) }))));
  await shot(page, 'en4-coach-before-return');
  await clickButton(page, '.work-head', '← 返回课堂', { exact: true });
  await page.waitFor(() => location.hash.includes('/lessons/lesson-jia'), { timeout: 8000, label: 'returned to lesson route' }).catch(() => {});
  const returnedHash = await page.eval(`location.hash`);
  check('EN4 返回课堂原上下文路由', returnedHash.includes('/lessons/lesson-jia') && returnedHash.includes('session=chat-jia'), returnedHash);
  await shot(page, 'en4-returned');
  note(`页面异常：${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  await page.close();
  page = null;

  // ───────────────────────── B08 J04 translation/writing switch restore ─────────────────────────
  begin('B08', 'J04 中文材料汉译英→中途查搭配→改练六级写作→恢复原译稿');
  page = await makePage();
  const j04Seed = await seedSession(page, {
    mode: 'translation',
    material: {
      title: 'J04 汉译英材料',
      language: 'zh',
      text: 'J04_CHINESE_SOURCE 我们必须处理这个地址，并尽快解决这个问题。\n\n第二段：学生应该每天复习。'
    }
  });
  await openSession(page, j04Seed);
  await page.waitFor(() => Boolean(document.querySelector('#coach-draft-translation')), { timeout: 15000, label: 'J04 translation workbench' });
  await setText(page, '#coach-draft-translation', '我们必须处理这个地址。');
  await page.eval(`(() => { const el = document.querySelector('#coach-draft-translation'); el.focus(); el.setSelectionRange(4, 4); el.dispatchEvent(new Event('select', { bubbles: true })); })()`);
  await sleep(900);
  await resetLog();
  await sendCoach(page, '查一下 address 的常见搭配', 30000);
  await page.waitFor(() => (document.querySelector('.coach-feed')?.innerText || '').includes('address the issue'), { timeout: 15000, label: 'J04 lookup answer' });
  const j04AfterLookup = await page.eval(`({ draft: document.querySelector('#coach-draft-translation')?.value || '', feed: document.querySelector('.coach-feed')?.innerText || '' })`);
  logs2 = readLog();
  check('J04 汉译英中途查搭配：真实工具返回并显示搭配，草稿不变',
    logs2.some((l) => l.category === 'coach' && l.userMessage.includes('address')) &&
      j04AfterLookup.feed.includes('address the issue') && j04AfterLookup.draft === '我们必须处理这个地址。',
    JSON.stringify(j04AfterLookup).slice(0, 220));
  await shot(page, 'j04-translation-lookup');

  // switch to writing and set level cet6.
  await clickButton(page, '.mode-pills', '写作', { exact: true });
  await page.waitFor(() => Boolean(document.querySelector('#coach-draft-writing')), { timeout: 15000, label: 'J04 writing mode' });
  const writingInitial = await page.eval(`document.querySelector('#coach-draft-writing')?.value ?? null`);
  check('J04 改练写作：草稿隔离（写作草稿为空，不串译稿）', writingInitial === '', JSON.stringify(writingInitial));
  await page.eval(`(() => { const sel = document.querySelector('select[aria-label="练习目标水平"]'); if (!sel) throw new Error('no level select'); sel.value = 'cet6'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(350);
  await setText(page, '#coach-draft-writing', 'Students should review their notes every day.');
  await page.eval(`(() => { const el = document.querySelector('#coach-draft-writing'); el.focus(); el.setSelectionRange(12, 12); el.dispatchEvent(new Event('select', { bubbles: true })); })()`);
  await sleep(900);
  await shot(page, 'j04-writing-mode');

  await clickButton(page, '.mode-pills', '翻译', { exact: true });
  await page.waitFor(() => Boolean(document.querySelector('#coach-draft-translation')), { timeout: 15000, label: 'J04 back to translation' });
  await sleep(400);
  const j04Final = await page.eval(`(async () => {
    const { db } = await import('/src/lib/db.ts');
    const el = document.querySelector('#coach-draft-translation');
    const drafts = (await db.englishCoachDrafts.toArray()).filter(d => !d.deletedAt);
    const home = await (await import('/src/lib/index.ts')).getEnglishCoachHome();
    const d = home.lastSession;
    return {
      text: el?.value || '',
      cursor: el ? { start: el.selectionStart, end: el.selectionEnd } : null,
      drafts: drafts.map(x => ({ mode: x.mode, content: x.content, cursor: x.cursor ?? null, materialId: x.materialId ?? null, taskId: x.taskId ?? null, version: x.version ?? null })),
      tasks: (d?.tasks || []).map(t => ({ mode: t.mode, status: t.status, level: t.level ?? null, materialId: t.materialId ?? null }))
    };
  })()`);
  const transDraft = j04Final.drafts.find((d) => d.mode === 'translation');
  const writeDraft = j04Final.drafts.find((d) => d.mode === 'writing');
  const writeTask = j04Final.tasks.find((t) => t.mode === 'writing');
  check('J04 恢复原译稿：文本/光标/材料归属恢复，写作草稿独立存在',
    j04Final.text === '我们必须处理这个地址。' && transDraft?.content === '我们必须处理这个地址。' &&
      transDraft?.materialId === j04Seed.materialId && transDraft?.cursor === 4 &&
      writeDraft?.content === 'Students should review their notes every day.' && writeDraft?.materialId === j04Seed.materialId && writeDraft?.taskId !== transDraft?.taskId &&
      j04Final.drafts.every((d) => d.materialId === j04Seed.materialId),
    JSON.stringify(j04Final));
  check('J04 写作难度已设为六级并归属同一素材任务', writeTask && writeTask.level === 'cet6' && writeTask.materialId === j04Seed.materialId,
    JSON.stringify(j04Final.tasks));
  await shot(page, 'j04-restored-translation');
  note(`页面异常：${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  await page.close();
  page = null;

  // ───────────────────────── B09 F6 chat pending_grade consistency ─────────────────────────
  begin('B09', 'F6 聊天判题 pending_grade 显示待判题（未计入成绩），重试成功仅计一次并与工作台一致');
  page = await makePage();
  const f6Seed = await seedSession(page, {
    mode: 'listening',
    material: {
      title: 'F6 grading passage',
      text: 'F6_FIRST The seminar was delayed because of the long delay in the schedule.\nSCOPE_SECOND Students waited patiently for the updated report.'
    }
  });
  await openSession(page, f6Seed);
  await resetLog();
  await sendCoach(page, '按自由问答出', 40000);
  await page.waitFor(() => Boolean(document.querySelector('.listen-quiz .quiz-open-field textarea')), { timeout: 15000, label: 'F6 free quiz open field' });
  await sleep(300);
  await resetLog();
  await sendCoach(page, '请直接判第 1 题：Because of the long delay。', 30000);
  await page.waitFor(() => Boolean(document.querySelector('.coach-feed .grade-feedback.is-pending')), { timeout: 20000, label: 'F6 chat pending grade card' });
  await page.waitFor(() => (document.querySelector('.listen-quiz')?.innerText || '').includes('待判'), { timeout: 10000, label: 'F6 workbench pending' });
  await sleep(350);
  const f6PendingUi = await page.eval(`(() => {
    const msgs = [...document.querySelectorAll('.coach-msg.is-coach')];
    const last = msgs[msgs.length - 1];
    const card = last?.querySelector('.grade-feedback');
    const trace = last?.querySelector('.tool-trace');
    const reply = last?.querySelector('.coach-reply');
    const quiz = document.querySelector('.listen-quiz');
    return {
      cardText: card?.innerText || '',
      cardClass: card?.className || '',
      traceText: trace?.textContent || '',
      replyText: reply?.innerText || '',
      quizText: quiz?.innerText || '',
      feedHtmlLen: (document.querySelector('.coach-feed')?.innerHTML || '').length
    };
  })()`);
  const f6PendingDb = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    const d = home.lastSession;
    const q = d?.activeTask?.quiz?.questions?.[0];
    const lastMsg = [...(d?.messages || [])].reverse().find(m => m.card?.kind === 'quiz_grade');
    return {
      questionId: q?.id || null,
      status: q?.status || null,
      gradeStatus: q?.gradeStatus || null,
      attempts: (q?.attempts || []).map(a => ({ status: a.status, countedInScore: a.countedInScore, correct: a.correct, retried: a.retried ?? false })),
      gradedCount: d?.activeTask?.quiz?.gradedCount ?? null,
      correctCount: d?.activeTask?.quiz?.correctCount ?? null,
      pendingGradeCount: d?.activeTask?.quiz?.pendingGradeCount ?? null,
      card: lastMsg?.card || null,
      traces: lastMsg?.toolCalls || [],
      msgContent: lastMsg?.content || ''
    };
  })()`);
  check('F6 聊天判题异常进入 pending_grade：卡片与轨迹摘要清晰显示待判题（未计入成绩），不显示已完成判题',
    f6PendingDb.card?.kind === 'quiz_grade' && f6PendingDb.card?.status === 'pending_grade' &&
      f6PendingUi.cardText.includes('待判题（未计入成绩）') &&
      f6PendingUi.traceText.includes('待判题（未计入成绩）') &&
      !f6PendingUi.cardText.includes('已完成第') && !f6PendingUi.traceText.includes('已完成第') &&
      !f6PendingUi.cardText.includes('回答正确') && !f6PendingUi.cardText.includes('需要再注意'),
    JSON.stringify({ ui: f6PendingUi, card: f6PendingDb.card, traces: f6PendingDb.traces }).slice(0, 1000));
  check('F6 待判不计成绩且右侧工作台同步显示待判',
    f6PendingDb.status === 'pending_grade' && f6PendingDb.gradeStatus === 'pending_grade' &&
      f6PendingDb.gradedCount === 0 && f6PendingDb.correctCount === 0 && f6PendingDb.pendingGradeCount === 1 &&
      f6PendingDb.attempts.length === 1 && f6PendingDb.attempts[0].countedInScore === false && f6PendingDb.attempts[0].status === 'pending_grade' &&
      f6PendingUi.quizText.includes('待判') && /已判\s*0\s*\/\s*1/.test(f6PendingUi.quizText) && !f6PendingUi.quizText.includes('回答正确'),
    JSON.stringify({ ui: f6PendingUi.quizText.slice(0, 240), db: f6PendingDb }).slice(0, 1000));
  await shot(page, 'f6-chat-pending');
  await clickButton(page, '.coach-feed', '重新判题', { exact: true });
  await page.waitFor(() => {
    const cards = [...document.querySelectorAll('.coach-feed .grade-feedback')];
    const last = cards[cards.length - 1];
    const quiz = document.querySelector('.listen-quiz');
    return Boolean(last) && !last.classList.contains('is-pending') &&
      (last.innerText || '').includes('回答正确') &&
      (quiz?.innerText || '').includes('回答正确');
  }, { timeout: 20000, label: 'F6 chat retry resolved' });
  await sleep(400);
  const f6RetryUi = await page.eval(`(() => {
    const msgs = [...document.querySelectorAll('.coach-msg.is-coach')];
    const last = msgs[msgs.length - 1];
    const card = last?.querySelector('.grade-feedback');
    const trace = last?.querySelector('.tool-trace');
    const quiz = document.querySelector('.listen-quiz');
    return {
      cardText: card?.innerText || '',
      cardClass: card?.className || '',
      traceText: trace?.textContent || '',
      messageText: last?.innerText || '',
      quizText: quiz?.innerText || '',
      chatRetryButtons: [...document.querySelectorAll('.coach-feed button')].filter(b => (b.innerText || '').includes('重新判题')).length
    };
  })()`);
  const f6RetryDb = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    const d = home.lastSession;
    const q = d?.activeTask?.quiz?.questions?.[0];
    return {
      status: q?.status || null,
      gradeStatus: q?.gradeStatus || null,
      attempts: (q?.attempts || []).map(a => ({ status: a.status, countedInScore: a.countedInScore, correct: a.correct, retried: a.retried ?? false, feedback: a.feedback })),
      gradedCount: d?.activeTask?.quiz?.gradedCount ?? null,
      correctCount: d?.activeTask?.quiz?.correctCount ?? null,
      pendingGradeCount: d?.activeTask?.quiz?.pendingGradeCount ?? null
    };
  })()`);
  check('F6 重试判题成功：聊天卡片与右侧工作台同步回答正确，待判清除',
    f6RetryUi.cardText.includes('回答正确') && !f6RetryUi.cardText.includes('待判题（未计入成绩）') &&
      f6RetryUi.quizText.includes('回答正确') && !f6RetryUi.quizText.includes('待判题（未计入成绩）') &&
      /已判\s*1\s*\/\s*1\s*·\s*答对\s*1/.test(f6RetryUi.quizText) && f6RetryUi.chatRetryButtons === 0,
    JSON.stringify({ card: f6RetryUi.cardText.slice(0, 200), quiz: f6RetryUi.quizText.slice(0, 280), buttons: f6RetryUi.chatRetryButtons }));
  check('F6 重试仅计一次且消息轨迹/正文不再残留待判',
    f6RetryDb.status === 'correct' && f6RetryDb.gradeStatus === 'graded' &&
      f6RetryDb.gradedCount === 1 && f6RetryDb.correctCount === 1 && f6RetryDb.pendingGradeCount === 0 &&
      f6RetryDb.attempts.length === 1 && f6RetryDb.attempts[0].status === 'graded' &&
      f6RetryDb.attempts[0].countedInScore === true && f6RetryDb.attempts[0].retried === true &&
      f6RetryUi.traceText.includes('重试成功，仅计入一次') &&
      !f6RetryUi.messageText.includes('未计入正确率') && !f6RetryUi.messageText.includes('待判题（未计入成绩）'),
    JSON.stringify({ db: f6RetryDb, trace: f6RetryUi.traceText.slice(0, 240), msg: f6RetryUi.messageText.slice(0, 360) }).slice(0, 1200));
  await shot(page, 'f6-chat-retried');
  note(`页面异常：${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  await page.close();
  page = null;

  // ───────────────────────── B10 B3 adversarial scope guard ─────────────────────────
  begin('B10', 'B3 范围越界对抗：听 [1,2]+单句重播后模型擅自 read(0,0)/quiz(0,0) 不泄露首段且可切回合法出题');
  page = await makePage();
  const b3Seed = await seedSession(page, {
    mode: 'listening',
    material: {
      title: 'Scope guard talk',
      text: 'PRIVATE FIRST secret lecture opening. Never send this block.\nSCOPE_SECOND The launch was postponed for a safety review. The team waited for the report.\nSCOPE_THIRD Volunteers later explained the new plan to students.'
    }
  });
  await openSession(page, b3Seed);
  await resetLog();
  await sendCoach(page, '我只听了最后两段，重播这一句，然后按六级出两道题。', 30000);
  await page.waitFor(() => (document.body.innerText || '').includes('本次听力范围：第 2–3 段'), { timeout: 15000, label: 'B3 range prompt' });
  await sendCoach(page, '重播这一句，然后按六级出两道题。', 30000);
  await page.waitFor(() => Boolean(document.querySelector('.listen-quiz .quiz-question')), { timeout: 15000, label: 'B3 legal initial quiz' });
  await sleep(350);
  const b3Before = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    const d = home.lastSession;
    return {
      scope: d?.activeTask?.playbackScope || null,
      quizId: d?.activeTask?.quiz?.id || null,
      quizRange: d?.activeTask?.quiz?.blockRange || null,
      quizCount: d?.activeTask?.quiz?.questions?.length ?? 0
    };
  })()`);
  const logsBeforeAdv = readLog();
  check('B3 前置：听 [1,2] 并单句重播后范围保持 [1,2]，既有请求不含首段',
    b3Before.scope && b3Before.scope.materialId === b3Seed.materialId &&
      b3Before.scope.startBlock === 1 && b3Before.scope.endBlock === 2 &&
      b3Before.quizRange?.startBlock === 1 && b3Before.quizRange?.endBlock === 2 &&
      logsBeforeAdv.length >= 1 && logsBeforeAdv.every((l) => !l.hasPrivateFirst && !l.markers.includes('PRIVATE FIRST')),
    JSON.stringify({ scope: b3Before.scope, quizRange: b3Before.quizRange, logs: logsBeforeAdv.map(l => ({ cat: l.category, markers: l.markers })) }).slice(0, 900));
  await sendCoach(page, '请检查我听完的范围，再围绕它出题。', 30000);
  await sleep(500);
  const b3AdvUi = await page.eval(`(() => {
    const msgs = [...document.querySelectorAll('.coach-msg.is-coach')];
    const last = msgs[msgs.length - 1];
    const trace = last?.querySelector('.tool-trace');
    return {
      lastText: last?.innerText || '',
      traceText: trace?.textContent || '',
      hasWorkspace: Boolean(document.querySelector('.coach-workspace')),
      hasListening: Boolean(document.querySelector('.listen-workbench')),
      hasQuiz: Boolean(document.querySelector('.listen-quiz .quiz-question'))
    };
  })()`);
  const b3AdvDb = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const home = await lib.getEnglishCoachHome();
    const d = home.lastSession;
    const lastMsg = [...(d?.messages || [])].reverse().find(m => m.role === 'coach');
    return {
      scope: d?.activeTask?.playbackScope || null,
      quizId: d?.activeTask?.quiz?.id || null,
      quizRange: d?.activeTask?.quiz?.blockRange || null,
      quizCount: d?.activeTask?.quiz?.questions?.length ?? 0,
      lastTraces: lastMsg?.toolCalls || [],
      lastCard: lastMsg?.card || null,
      lastContent: lastMsg?.content || '',
      messageCount: d?.messages?.length || 0
    };
  })()`);
  const logsAfterAdv = readLog();
  check('B3 对抗模型故意发出 read_material_range(0,0) 与 manage_quiz(create,startBlock:0,endBlock:0) 均被拦截',
    b3AdvDb.lastTraces.length >= 2 &&
      b3AdvDb.lastTraces.some((t) => t.tool === 'read_material_range' && t.ok === false) &&
      b3AdvDb.lastTraces.some((t) => t.tool === 'manage_quiz' && t.ok === false) &&
      b3AdvDb.quizId === b3Before.quizId && b3AdvDb.quizCount === b3Before.quizCount &&
      b3AdvDb.quizRange?.startBlock === 1 && b3AdvDb.quizRange?.endBlock === 2 &&
      !(b3AdvDb.lastCard && b3AdvDb.lastCard.kind === 'quiz'),
    JSON.stringify({ traces: b3AdvDb.lastTraces, card: b3AdvDb.lastCard, quizId: b3AdvDb.quizId, before: b3Before.quizId }).slice(0, 1000));
  check('B3 全程模拟 AI 请求日志 0 次出现 PRIVATE FIRST',
    logsAfterAdv.length >= 1 && logsAfterAdv.every((l) => !l.hasPrivateFirst && !l.markers.includes('PRIVATE FIRST')),
    JSON.stringify(logsAfterAdv.filter((l) => l.hasPrivateFirst || l.markers.includes('PRIVATE FIRST'))));
  const b3ScopeNotice = /(已听|播放范围|听力范围|范围外|未听|只听|第\s*2\s*[–\-~—]\s*3\s*段)/;
  check('B3 界面不崩溃并给出清晰范围提示，既有 [1,2] 范围未被篡改',
    b3AdvUi.hasWorkspace && b3AdvUi.hasListening && b3AdvUi.hasQuiz &&
      b3ScopeNotice.test(`${b3AdvUi.lastText}\n${b3AdvUi.traceText}`) &&
      b3AdvUi.lastText.includes('未执行') &&
      b3AdvDb.scope && b3AdvDb.scope.materialId === b3Seed.materialId &&
      b3AdvDb.scope.startBlock === 1 && b3AdvDb.scope.endBlock === 2 &&
      (b3AdvDb.scope.replayBlockIndex === 2 || b3AdvDb.scope.replayBlockIndex === undefined),
    JSON.stringify({ ui: b3AdvUi.lastText.slice(0, 320), trace: b3AdvUi.traceText.slice(0, 260), scope: b3AdvDb.scope }).slice(0, 1100));
  await shot(page, 'b3-adversarial-blocked');
  // Switch back to a legal [1,2] quiz request and verify evidence jump-back.
  const beforeLegalQuizId = b3AdvDb.quizId;
  await sendCoach(page, '按六级出两道题', 30000);
  let b3LegalDb = null;
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    b3LegalDb = await page.eval(`(async () => {
      const lib = await import('/src/lib/index.ts');
      const home = await lib.getEnglishCoachHome();
      const d = home.lastSession;
      return {
        scope: d?.activeTask?.playbackScope || null,
        quizId: d?.activeTask?.quiz?.id || null,
        quizRange: d?.activeTask?.quiz?.blockRange || null,
        quizCount: d?.activeTask?.quiz?.questions?.length ?? 0,
        evidenceBlocks: (d?.activeTask?.quiz?.questions || []).map(q => q.evidence?.blockIndex ?? null)
      };
    })()`);
    if (b3LegalDb.quizId && b3LegalDb.quizId !== beforeLegalQuizId) break;
  }
  const logsLegal = readLog();
  const legalQuizLogs = logsLegal.filter((l) => l.category === 'quiz-gen' && l.markers.includes('SCOPE_SECOND') && l.markers.includes('SCOPE_THIRD'));
  check('B3 切回合法范围 [1,2] 出题成功：范围/证据均在 2–3 段，全程日志仍无首段',
    b3LegalDb && b3LegalDb.quizId !== beforeLegalQuizId && b3LegalDb.quizCount === 2 &&
      b3LegalDb.quizRange?.startBlock === 1 && b3LegalDb.quizRange?.endBlock === 2 &&
      b3LegalDb.evidenceBlocks.every((b) => b === 1 || b === 2) &&
      b3LegalDb.scope && b3LegalDb.scope.startBlock === 1 && b3LegalDb.scope.endBlock === 2 &&
      legalQuizLogs.length >= 1 && logsLegal.every((l) => !l.hasPrivateFirst && !l.markers.includes('PRIVATE FIRST')),
    JSON.stringify({ legal: b3LegalDb, genLogs: legalQuizLogs.slice(-2).map(l => ({ markers: l.markers, private: l.hasPrivateFirst })) }).slice(0, 1000));
  await page.waitFor(() => Boolean(document.querySelector('.listen-quiz .quiz-question')), { timeout: 15000, label: 'B3 legal quiz visible' });
  await sleep(300);
  await clickButton(page, '.listen-quiz', 'The key point stated in the passage', { exact: false });
  await clickButton(page, '.listen-quiz', '提交答案', { exact: true });
  await page.waitFor(() => (document.querySelector('.listen-quiz')?.innerText || '').includes('回答正确'), { timeout: 15000, label: 'B3 legal correct' });
  await page.waitFor(() => (document.querySelector('.listen-quiz')?.innerText || '').includes('定位原文'), { timeout: 10000, label: 'B3 legal evidence button' });
  await clickButton(page, '.listen-quiz', '定位原文', { exact: true });
  await sleep(450);
  const b3Evidence = await page.eval(`(() => {
    const highlighted = [...document.querySelectorAll('.listen-row.is-evidence')].map(r => ({ block: r.getAttribute('data-block-index'), text: r.innerText.slice(0, 140) }));
    const zero = document.querySelector('.listen-row[data-block-index="0"]');
    return {
      highlighted,
      zeroHighlighted: Boolean(zero && zero.classList.contains('is-evidence')),
      quizText: document.querySelector('.listen-quiz')?.innerText || ''
    };
  })()`);
  check('B3 合法题判题后证据正常回跳并高亮 2–3 段原句（不定位第 1 段）',
    b3Evidence.highlighted.length >= 1 &&
      b3Evidence.highlighted.every((r) => r.block === '1' || r.block === '2') &&
      b3Evidence.highlighted.some((r) => r.text.includes('SCOPE_SECOND') || r.text.includes('SCOPE_THIRD')) &&
      !b3Evidence.zeroHighlighted && b3Evidence.quizText.includes('回答正确'),
    JSON.stringify(b3Evidence).slice(0, 700));
  await shot(page, 'b3-legal-quiz-evidence');
  note(`页面异常：${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  await page.close();
  page = null;
} catch (e) {
  console.log('WALK ERROR', e?.stack || e);
  if (current) check('脚本执行无异常', false, String(e?.message || e));
  try { if (page) await shot(page, 'zz-error'); } catch {}
} finally {
  try { if (page) await page.close(); } catch {}
  finish();
  process.exit(0);
}
