// F4 runtime verification: a cancelled study-task result card stays visible after a full page
// reload of the lesson companion (requires core cancel persisted:true).
import { makeSeededPage, goHash, waitText, waitCompanion, clickText, setInput, dbRows, reloadApp, Recorder } from './walk-lib.mjs';
import { sleep } from './cdp.mjs';

const RESET_URL = 'http://127.0.0.1:5701/__reset';
const rec = new Recorder();
rec.begin('F4CANCEL', 'F4 取消学习任务结果持久化：刷新会话后仍显示取消卡且无查看计划按钮');

async function assistantCount(page) {
  return await page.eval(`(async () => {
    const { db } = await import('/src/lib/db.ts');
    const rows = await db.chatMessages.toArray();
    return rows.filter((m) => m.role === 'assistant').length;
  })()`);
}
async function waitIdle(page, timeout = 30000) {
  await page.waitFor(() => {
    const c = document.querySelector('.companion');
    if (!c) return true;
    const hasStop = [...c.querySelectorAll('button')].some((b) => b.innerText.trim() === '停止');
    return !hasStop && !c.querySelector('.tool-row.is-running');
  }, { timeout, interval: 80, label: 'turn idle' });
  await sleep(320);
}
async function sendAndWait(page, text, expected = '', timeout = 40000) {
  const before = await assistantCount(page);
  await setInput(page, '[data-companion-input]', text);
  await clickText(page, '发送', { exact: true, wait: 100 });
  await page.waitFor(`() => (document.querySelector('.companion')?.innerText || '').includes(${JSON.stringify(text.slice(0, 14))})`, { timeout: 8000, interval: 60, label: 'turn started' });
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
async function readCards(page) {
  return await page.eval(`(() => {
    const c = document.querySelector('.companion');
    if (!c) return null;
    return {
      text: c.innerText,
      cards: [...c.querySelectorAll('.study-card')].map((el) => ({
        text: el.innerText.replace(/\\s+/g, ' ').trim(),
        hasButton: Boolean(el.querySelector('button'))
      }))
    };
  })()`);
}

let page = null;
try {
  await fetch(RESET_URL, { method: 'POST' }).catch(() => {});
  page = await makeSeededPage({ width: 1280, height: 800 });
  const data = page.data;
  await goHash(page, `/lessons/${data.lesson1}`, 700);
  await waitText(page, '第 3 讲 极限（合成）');
  await waitCompanion(page, 'AI 伴学');

  await sendAndWait(page, '把明天复习极限证明写进高数。', '已把明天复习极限证明写进高等数学的学习计划');
  await sendAndWait(page, '算了，把周五那个取消掉。', '已取消周五的复习极限证明任务，任务已移入可恢复回收站。');
  const before = await readCards(page);
  const msgsBefore = await dbRows(page, 'chatMessages');
  const cancelResult = msgsBefore
    .filter((m) => m.role === 'assistant')
    .flatMap((m) => m.studyResults || [])
    .find((r) => r.kind === 'study_task' && r.action === 'cancelled');
  const cancelCards = before.cards.filter((c) => c.text.includes('已取消'));
  rec.check('取消后消息已持久化 cancelled 结果（studyResults）',
    Boolean(cancelResult) && cancelResult.id && cancelResult.spaceId === data.spaceA &&
      cancelCards.length === 1 && cancelCards[0].text.includes('已移入可恢复回收站') && !cancelCards[0].hasButton,
    JSON.stringify({ result: cancelResult || null, cards: before.cards }));
  await rec.shot(page, 'before-refresh');

  // Full page reload + reopen the same lesson companion (history session reloaded from DB).
  await reloadApp(page, `/lessons/${data.lesson1}`);
  await waitText(page, '第 3 讲 极限（合成）');
  await waitCompanion(page, 'AI 伴学');
  await waitCompanion(page, '已取消', { timeout: 15000 });
  await sleep(600);
  const after = await readCards(page);
  const persistedCards = (after?.cards || []).filter((c) => c.text.includes('学习任务'));
  const cancelCard = persistedCards.find((c) => c.text.includes('已取消'));
  rec.check('刷新会话后仍显示已取消结果卡（含回收站说明、无查看计划按钮）',
    Boolean(cancelCard) && cancelCard.text.includes('已移入可恢复回收站') && !cancelCard.hasButton &&
      (after?.text || '').includes('已取消周五的复习极限证明任务'),
    JSON.stringify({ cards: after?.cards || [], hasPersistedUserText: (after?.text || '').includes('把周五那个取消掉') }));
  await rec.shot(page, 'after-refresh');
  rec.note(`页面异常：${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  rec.check('走查期间无未捕获页面异常', page.exceptions.length === 0, page.exceptions.join(' | ').slice(0, 300));
} catch (err) {
  console.log('WALK ERROR', err?.stack || err);
  rec.check('F4 取消卡刷新走查执行无异常', false, String(err?.message || err));
  try { if (page) await rec.shot(page, 'zz-error'); } catch {}
} finally {
  try { if (page) await page.close(); } catch {}
  rec.finish('results-f4-cancel.json');
  process.exit(0);
}