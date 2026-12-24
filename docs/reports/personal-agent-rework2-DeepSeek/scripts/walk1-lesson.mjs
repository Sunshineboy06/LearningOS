import { makeSeededPage, setViewport, Recorder, goHash, waitApp, clickText, clickSel, setInput, askCompanion, waitText, waitCompanion, dbRows, companionText } from './walk-lib.mjs';
import { sleep } from './cdp.mjs';
import { readFileSync } from 'node:fs';

const rec = new Recorder();
const page = await makeSeededPage({ width: 1440, height: 900 });
try {
  const d = page.data;
  rec.begin('W1', '课堂伴学：公式、学习动作、结果卡、跨课引用与返回恢复（1440×900，模拟模型）');
  const vp = await setViewport(page, 1440, 900);
  rec.note(`CSS 视口=${vp.w}×${vp.h} dpr=${vp.dpr}`);
  await fetch('http://127.0.0.1:5998/__reset', { method: 'POST' });

  await goHash(page, `/lessons/${d.lesson1}`, 700);
  await waitText(page, '第 3 讲 极限（合成）');
  await waitCompanion(page, 'AI 伴学');
  rec.check('课堂页与伴学面板打开', (await page.eval(`document.querySelector('.companion') !== null`)), `hash=${await page.eval('location.hash')}`);
  await rec.shot(page, '01-lesson-open');

  // 1. Normal answer keeps streaming Markdown, formulas, citations and does not spawn tool trails.
  await askCompanion(page, '这里的第二个等号怎么来的？只讲这一步。');
  await waitCompanion(page, '这一步只用到差商极限的定义', { timeout: 20000 });
  await sleep(700);
  const answerState = await page.eval(`(() => {
    const c = document.querySelector('.companion');
    const text = c ? c.innerText : '';
    return {
      hasMath: Boolean(c && c.querySelector('math')),
      hasTable: Boolean(c && c.querySelector('table')),
      hasSources: Boolean(c && c.querySelector('.sources')),
      toolTrail: Boolean(c && c.querySelector('.tool-trail')),
      sources: [...(c ? c.querySelectorAll('.source') : [])].map(b => b.innerText.replace(/\\s+/g, ' ').trim()),
      overflow: c ? { sw: c.scrollWidth, cw: c.clientWidth } : null,
      logOverflow: (() => { const l = c?.querySelector('.log'); return l ? { sw: l.scrollWidth, cw: l.clientWidth } : null; })(),
      docOverflow: { sw: document.documentElement.scrollWidth, iw: window.innerWidth },
      inputVisible: Boolean(document.querySelector('[data-companion-input]')),
      text
    };
  })()`);
  rec.check('示例问题直接回答：公式与表格渲染', answerState.hasMath && answerState.hasTable, `math=${answerState.hasMath} table=${answerState.hasTable}`);
  rec.check('未调用工具时无执行动作条', !answerState.toolTrail, `toolTrail=${answerState.toolTrail}`);
  rec.check('出处可回到本讲笔记与本讲课件并带范围标签', answerState.sources.some((s) => s.includes('本讲') && !s.includes('课件')) && answerState.sources.some((s) => s.includes('本讲课件')), answerState.sources.join(' / '));
  rec.check('窄侧栏与整页无横向溢出', answerState.overflow.sw <= answerState.overflow.cw + 1 && answerState.logOverflow.sw <= answerState.logOverflow.cw + 1 && answerState.docOverflow.sw <= answerState.docOverflow.iw + 1, JSON.stringify({ c: answerState.overflow, log: answerState.logOverflow, doc: answerState.docOverflow }));
  rec.check('回答期间输入框仍可用', answerState.inputVisible, 'composer present');
  await rec.shot(page, '02-answer-formula-table');

  // 2. Multi-action turn: live tool trail then persisted result cards.
  await askCompanion(page, '把刚才那段存成笔记，再做一张卡');
  await page.waitFor(() => Boolean(document.querySelector('.companion .tool-trail')), { timeout: 8000, interval: 60, label: 'tool trail appears' }).catch(() => {});
  const liveProgress = await page.eval(`(() => {
    const trail = document.querySelector('.companion .tool-trail');
    return { has: Boolean(trail), text: trail ? trail.innerText.replace(/\\s+/g, ' ').trim() : '' };
  })()`);
  if (liveProgress.has) await rec.shot(page, '03-tool-progress');
  await waitCompanion(page, '打开笔记', { timeout: 20000 });
  await waitCompanion(page, '打开闪卡', { timeout: 20000 });
  await sleep(500);
  const resultsState = await page.eval(`(() => {
    const c = document.querySelector('.companion');
    const cards = [...(c ? c.querySelectorAll('.study-card') : [])].map(el => el.innerText.replace(/\\s+/g, ' ').trim());
    const trail = c ? c.querySelector('.tool-trail') : null;
    return { cards, trail: trail ? trail.innerText : '', text: c ? c.innerText : '' };
  })()`);
  rec.check('执行中显示学习动作与简短结果（保存笔记）', liveProgress.has && liveProgress.text.includes('笔记') && (liveProgress.text.includes('正在保存笔记') || liveProgress.text.includes('差商极限的定义')), liveProgress.text || 'live trail missed');
  rec.check('完成后以持久化结果卡展示笔记与闪卡', resultsState.cards.some((c) => c.includes('笔记') && c.includes('差商极限的定义')) && resultsState.cards.some((c) => c.includes('闪卡')), resultsState.cards.join(' | '));
  rec.check('完成后临时执行进度不残留', !resultsState.trail, resultsState.trail || 'no trail');

  const notes = await dbRows(page, 'knowledgeNotes');
  const cards = await dbRows(page, 'flashcards');
  const note = notes.find((n) => n.title === '差商极限的定义' && n.deletedAt === undefined);
  const card = cards.find((f) => f.front.includes('差商极限') && f.deletedAt === undefined);
  rec.check('笔记真实落库且内容来自上一轮回答', Boolean(note) && String(note.markdown).includes('差商极限'), note ? `id=${note.id} title=${note.title}` : 'missing note');
  rec.check('闪卡真实落库且正反面可核对', Boolean(card) && String(card.back).includes('f\'') !== false, card ? `id=${card.id} front=${card.front}` : 'missing card');
  await rec.shot(page, '04-persisted-results');

  // 3. Open note -> real record page -> back restores classroom + chat.
  await clickText(page, '打开笔记', { scope: '.companion' });
  await sleep(650);
  await waitText(page, '差商极限的定义').catch(() => {});
  const noteHash = await page.eval('location.hash');
  rec.check('点击「打开笔记」进入真实笔记页', noteHash.includes('#/footprints') && noteHash.includes(`note=${note.id}`), noteHash);
  await rec.shot(page, '05-note-page');
  await page.eval('history.back()');
  await sleep(700);
  await waitText(page, '第 3 讲 极限（合成）');
  await waitCompanion(page, '打开笔记', { timeout: 12000 });
  await waitCompanion(page, '打开闪卡', { timeout: 12000 });
  rec.check('浏览器返回恢复原课堂、聊天与结果卡', (await page.eval('location.hash')).includes(`/lessons/${d.lesson1}`), await page.eval('location.hash'));

  // 4. Open flashcard result (not due) -> exact card view -> back.
  await clickText(page, '打开闪卡', { scope: '.companion' });
  await sleep(650);
  await waitText(page, '差商极限如何定义导数？', { timeout: 12000 });
  const cardHash = await page.eval('location.hash');
  rec.check('点击「打开闪卡」打开指定卡片（即使未到期）', cardHash.includes(`card=${card.id}`) && cardHash.includes('tab=cards'), cardHash);
  await rec.shot(page, '06-card-page');
  await page.eval('history.back()');
  await sleep(700);
  await waitText(page, '第 3 讲 极限（合成）');
  await waitCompanion(page, '打开闪卡', { timeout: 12000 });

  // 5. Citation from current material opens the page in place; selection feeds the next question.
  await clickSel(page, '.companion .source', 1, 500);
  await waitText(page, '第 2 / 2 页', { timeout: 12000 });
  const matState = await page.eval(`(() => {
    const tab = document.querySelector('.mat-tab-name');
    const pageLabel = document.querySelector('.mat-page');
    return { tab: tab ? tab.innerText.trim() : '', page: pageLabel ? pageLabel.innerText.trim() : '', text: document.body.innerText };
  })()`);
  rec.check('出处点击在课堂内打开课件并定位到第 2 页', matState.tab.includes('极限课件') && matState.page.includes('第 2 / 2 页'), JSON.stringify({ tab: matState.tab, page: matState.page }));
  rec.check('课件正文显示引用页内容', matState.text.includes('第二页：第二个等号来自导数的定义'), 'page 2 text visible');
  await rec.shot(page, '07-material-page2');

  // Select text in the material; companion context line must show page + selection.
  const selOk = await page.eval(`(() => {
    const p = document.querySelector('.mat-text p');
    if (!p) return false;
    const range = document.createRange();
    range.selectNodeContents(p.firstChild || p);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return true;
  })()`);
  await sleep(350);
  const ctxLine = await page.eval(`(() => { const el = document.querySelector('.companion .ctx-line'); return el ? el.innerText.replace(/\\s+/g, ' ') : ''; })()`);
  rec.check('选中文段后伴学上下文标明材料、页码与选中内容', selOk && ctxLine.includes('第 2 页') && ctxLine.includes('选中「'), ctxLine);
  await rec.shot(page, '08-selection-context');

  // 6. Cross-course citation: read-only reference, labelled 跨课引用, opens the other lesson and back restores.
  await askCompanion(page, '和数学分析那节课的定义对照一下。');
  await waitCompanion(page, '对照看，数学分析里用邻域重新表述了同一个差商极限', { timeout: 25000 });
  await sleep(400);
  const crossState = await page.eval(`(() => {
    const c = document.querySelector('.companion');
    const sources = [...(c ? c.querySelectorAll('.source') : [])].map(b => b.innerText.replace(/\\s+/g, ' ').trim());
    const msg = c ? c.querySelector('.assistant-content:last-of-type') : null;
    return { sources, allText: c ? c.innerText : '' };
  })()`);
  // newest message is last .msg; collect its sources only
  const lastSources = await page.eval(`(() => {
    const msgs = [...document.querySelectorAll('.companion .msg')];
    const last = msgs[msgs.length - 1];
    return last ? [...last.querySelectorAll('.source')].map(b => b.innerText.replace(/\\s+/g, ' ').trim()) : [];
  })()`);
  rec.check('跨课对照来源带「跨课引用」标识且显示真实课程/课堂', lastSources.some((s) => s.includes('跨课引用') && s.includes('数学分析')), lastSources.join(' | '));
  const lessonBefore = (await dbRows(page, 'lessons')).find((l) => l.id === d.lesson1);
  const lessonBBefore = (await dbRows(page, 'lessons')).find((l) => l.id === d.lessonB);
  rec.check('跨课引用没有改写当前课堂的课件归属', JSON.stringify(lessonBefore.articleIds) === JSON.stringify([d.matA]), JSON.stringify(lessonBefore.articleIds));
  await rec.shot(page, '09-cross-course-citation');

  const crossIndexes = await page.eval(`(() => {
    const msgs = [...document.querySelectorAll('.companion .msg')];
    const last = msgs[msgs.length - 1];
    if (!last) return { article: -1, lesson: -1 };
    const buttons = [...last.querySelectorAll('.source')];
    return {
      article: buttons.findIndex(b => b.innerText.includes('跨课引用') && b.innerText.includes('《数学分析讲义')),
      lesson: buttons.findIndex(b => b.innerText.includes('跨课引用') && b.innerText.includes('第 1 讲'))
    };
  })()`);
  if (crossIndexes.article >= 0) {
    await page.eval(`(() => { const msgs=[...document.querySelectorAll('.companion .msg')]; const last=msgs[msgs.length-1]; [...last.querySelectorAll('.source')][${crossIndexes.article}].click(); })()`);
    await sleep(700);
    await waitText(page, '数学分析讲义（合成）', { timeout: 12000 });
    const crossHash = await page.eval('location.hash');
    rec.check('点击跨课资料出处打开对应外课阅读页（只读跳转）', crossHash.includes(`/read/${d.matB}`), crossHash);
    await rec.shot(page, '09b-cross-article-reader');
    await page.eval('history.back()');
    await sleep(800);
    await waitText(page, '第 3 讲 极限（合成）');
    await waitCompanion(page, '对照看，数学分析里用邻域重新表述', { timeout: 12000 });
  } else {
    rec.check('点击跨课资料出处打开对应外课阅读页（只读跳转）', false, 'cross article source not found');
  }
  const crossLessonIndex = await page.eval(`(() => {
    const msgs = [...document.querySelectorAll('.companion .msg')];
    const last = msgs[msgs.length - 1];
    if (!last) return -1;
    return [...last.querySelectorAll('.source')].findIndex(b => b.innerText.includes('跨课引用') && b.innerText.includes('第 1 讲'));
  })()`);
  if (crossLessonIndex >= 0) {
    await page.eval(`(() => { const msgs=[...document.querySelectorAll('.companion .msg')]; const last=msgs[msgs.length-1]; [...last.querySelectorAll('.source')][${crossLessonIndex}].click(); })()`);
    await sleep(700);
    await waitText(page, '第 1 讲 实数与邻域（合成）', { timeout: 12000 });
    const crossHash = await page.eval('location.hash');
    rec.check('点击跨课课堂出处打开对应外课课堂（只读跳转）', crossHash.includes(`/lessons/${d.lessonB}`), crossHash);
    await rec.shot(page, '09c-cross-lesson-page');
    await page.eval('history.back()');
    await sleep(800);
    await waitText(page, '第 3 讲 极限（合成）');
    await waitCompanion(page, '对照看，数学分析里用邻域重新表述', { timeout: 12000 });
    const restored = await page.eval(`(() => ({ page: document.querySelector('.mat-page')?.innerText.trim() || '', tab: document.querySelector('.mat-tab-name')?.innerText.trim() || '' }))()`);
    rec.check('从外课返回后仍恢复原课堂、课件页与聊天', restored.tab.includes('极限课件') && restored.page.includes('第 2 / 2 页'), JSON.stringify(restored));
    const lessonBAfter = (await dbRows(page, 'lessons')).find((l) => l.id === d.lessonB);
    rec.check('外课记录同样未被修改', JSON.stringify(lessonBBefore.articleIds) === JSON.stringify(lessonBAfter.articleIds), JSON.stringify(lessonBAfter.articleIds));
  } else {
    rec.check('点击跨课课堂出处打开对应外课课堂（只读跳转）', false, 'cross lesson source not found');
  }

  // 7. Deleted targets show a clear Chinese error and never open same-name decoys.
  const decoyNote = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const { db } = await import('/src/lib/db.ts');
    const decoy = await lib.createNote({ layer: 'knowledge', title: '差商极限的定义', markdown: '这是同名诱饵笔记，不能被打开。' });
    const old = await db.knowledgeNotes.get(${JSON.stringify(note.id)});
    const decoyCard = await lib.createFlashcard({ front: '差商极限如何定义导数？', back: '诱饵闪卡', sourceType: 'manual' });
    await lib.deleteNote(${JSON.stringify(note.id)});
    await lib.deleteFlashcard(${JSON.stringify(card.id)});
    return { decoyNoteId: decoy.id, decoyCardId: decoyCard.id };
  })()`);
  await sleep(300);
  const hashBefore = await page.eval('location.hash');
  await clickText(page, '打开笔记', { scope: '.companion', index: 0 });
  await sleep(500);
  const noteErr = await page.eval(`(() => { const e = document.querySelector('.companion .study-err'); return { text: e ? e.innerText : '', hash: location.hash }; })()`);
  rec.check('已删除笔记点击后明确提示失效且不跳转', noteErr.text.includes('这条笔记已被删除或不存在') && noteErr.hash === hashBefore, JSON.stringify(noteErr));
  await clickText(page, '打开闪卡', { scope: '.companion', index: 0 });
  await sleep(500);
  const cardErr = await page.eval(`(() => { const e = document.querySelector('.companion .study-err:not(:empty)'); return { text: [...document.querySelectorAll('.companion .study-err')].map(x=>x.innerText).join(' | '), hash: location.hash }; })()`);
  rec.check('已删除闪卡点击后明确提示失效且不打开同名诱饵', cardErr.text.includes('这张闪卡已被删除或不存在') && cardErr.hash === hashBefore && !cardErr.hash.includes('card='), JSON.stringify(cardErr));
  rec.check('同名诱饵笔记/闪卡未被误打开', (await page.eval('location.hash')) === hashBefore, `hash=${await page.eval('location.hash')}`);
  await rec.shot(page, '10-deleted-target');

  // 8. Reload keeps historical chat and result cards addressable.
  await page.reload();
  await waitApp(page);
  await waitText(page, '第 3 讲 极限（合成）');
  await waitCompanion(page, '打开笔记', { timeout: 15000 });
  await waitCompanion(page, '打开闪卡', { timeout: 15000 });
  rec.check('刷新/重开课堂后历史对话与结果卡仍可定位', true, 'history restored with result cards');
  await rec.shot(page, '11-reload-history');

  // 9. Request log: normal chat 1 call; multi-action uses tool loop; no classifier calls in between.
  const logPath = 'C:/Users/21715/AppData/Local/Temp/lo-agent-deepseek/fake-ai-requests.jsonl';
  const reqs = readFileSync(logPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  rec.note(`模拟模型请求总数=${reqs.length}，类别计数=${JSON.stringify(reqs.reduce((a, r) => { a[r.category] = (a[r.category] || 0) + 1; return a; }, {}))}`);
  rec.note(`控制台异常=${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  rec.check('页面运行无未捕获异常', page.exceptions.length === 0, page.exceptions.join(' | ') || 'none');
} catch (e) {
  rec.check('走查脚本异常', false, e.stack || e.message);
  try { await rec.shot(page, 'zz-error'); } catch {}
  console.log('BODY AT ERROR:', (await page.eval('document.body.innerText')).slice(0, 1500));
} finally {
  rec.finish('results-walk1.json');
  await page.close();
  process.exit(0);
}
