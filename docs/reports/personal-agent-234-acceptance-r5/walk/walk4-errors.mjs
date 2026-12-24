import { makeSeededPage, setViewport, Recorder, goHash, waitText, waitCompanion, clickText, setInput, askCompanion, companionText, dbRows } from './walk-lib.mjs';
import { sleep } from './cdp.mjs';

const rec = new Recorder();
const page = await makeSeededPage({ width: 1280, height: 800 });
try {
  const d = page.data;
  rec.begin('W4', '停止、断网失败恢复、草稿保留与切换课堂晚到回调（1280×800，模拟模型）');
  const vp = await setViewport(page, 1280, 800);
  rec.note(`CSS 视口=${vp.w}×${vp.h} dpr=${vp.dpr}`);

  // A. Stop while streaming: partial answer must not persist; original message can be edited or retried.
  await goHash(page, `/lessons/${d.lesson1}`, 700);
  await waitText(page, '第 3 讲 极限（合成）');
  await waitCompanion(page, 'AI 伴学');
  await askCompanion(page, '慢慢讲一下这一步。');
  await waitCompanion(page, '好的，我慢慢讲', { timeout: 12000 });
  const streamingState = await page.eval(`(() => { const c = document.querySelector('.companion'); return { stop: Boolean([...c.querySelectorAll('button')].find(b => b.innerText.trim() === '停止')), text: c.innerText.slice(-160) }; })()`);
  rec.check('慢速回答流式输出时出现「停止」按钮', streamingState.stop, streamingState.text.replace(/\n/g, ' '));
  await page.eval(`(() => { const c = document.querySelector('.companion'); const b = [...c.querySelectorAll('button')].find(b => b.innerText.trim() === '停止'); if (b) b.click(); })()`);
  await sleep(700);
  const stoppedState = await page.eval(`(() => {
    const c = document.querySelector('.companion');
    const send = [...c.querySelectorAll('button')].find(b => b.innerText.trim() === '发送');
    return {
      hasSend: Boolean(send),
      text: c.innerText,
      failedActions: [...c.querySelectorAll('.user-message-actions.is-failed')].map(el => el.innerText.replace(/\\s+/g, ' ').trim())
    };
  })()`);
  rec.check('停止后回到可发送状态并保留原问题', stoppedState.hasSend && stoppedState.text.includes('慢慢讲一下这一步。') && stoppedState.text.includes('未收到回复'), stoppedState.failedActions.join(' | '));
  rec.check('停止后未残留半截回答', !stoppedState.text.includes('好的，我慢慢讲'), 'no partial answer in DOM');
  const chatsAfterStop = await dbRows(page, 'chatMessages');
  const assistantPartial = chatsAfterStop.filter((m) => m.role === 'assistant' && String(m.content).includes('好的，我慢慢讲'));
  rec.check('停止后半截回答没有写入会话', assistantPartial.length === 0, `assistantPartial=${assistantPartial.length}`);
  await rec.shot(page, '01-stopped-turn');

  // B. Fresh page: network failure -> clear error -> edit restores original without losing new draft.
  const page2 = await makeSeededPage({ width: 1280, height: 800 });
  try {
    const d2 = page2.data;
    await goHash(page2, `/lessons/${d2.lesson1}`, 700);
    await waitText(page2, '第 3 讲 极限（合成）');
    await waitCompanion(page2, 'AI 伴学');
    await page2.cdp.send('Network.setBlockedURLs', { urls: ['*local-ai*'] });
    await askCompanion(page2, '请解释一下差商极限。');
    await page2.waitFor(() => {
      const c = document.querySelector('.companion');
      return Boolean(c && c.innerText.includes('未收到回复') && (c.querySelector('.alert-error')?.innerText || '').length > 0);
    }, { timeout: 15000, label: 'network failure state' });
    const failureState = await page2.eval(`(() => { const c = document.querySelector('.companion'); return { text: c.innerText, err: c.querySelector('.alert-error')?.innerText || '' }; })()`);
    rec.check('断网/连接失败时给出中文错误并可重试', (failureState.err.includes('无法连接 AI 服务') || failureState.err.includes('浏览器无法访问 AI 服务')) && failureState.text.includes('重新发送') && failureState.text.includes('撤回修改'), failureState.err);
    await rec.shot(page2, '02-network-failure');

    const textarea = '[data-companion-input]';
    await setInput(page2, textarea, '我正在输入的新草稿，不能丢');
    const failedEdit = await page2.eval(`(() => {
      const acts = [...document.querySelectorAll('.companion .user-message-actions.is-failed')];
      const last = acts[acts.length - 1];
      if (!last) return false;
      const b = [...last.querySelectorAll('button')].find(x => x.innerText.includes('撤回修改'));
      if (!b) return false;
      b.click();
      return true;
    })()`);
    await page2.waitFor(() => {
      const t = document.querySelector('[data-companion-input]');
      return Boolean(t && t.value === '请解释一下差商极限。');
    }, { timeout: 10000, label: 'restore failed text' });
    const restored = await page2.eval(`(() => ({
      value: document.querySelector('[data-companion-input]').value,
      stash: document.querySelector('.draft-stash')?.innerText.replace(/\\s+/g, ' ') || ''
    }))()`);
    rec.check('撤回修改恢复原话且保留刚输入的新草稿', failedEdit && restored.value === '请解释一下差商极限。' && restored.stash.includes('已保留你刚才输入的新草稿'), JSON.stringify(restored));
    await rec.shot(page2, '03-restore-keep-draft');
    await clickText(page2, '换回草稿', { scope: '.companion', wait: 300 });
    const swapped = await page2.eval(`(() => ({ value: document.querySelector('[data-companion-input]').value, stash: document.querySelector('.draft-stash')?.innerText || '' }))()`);
    rec.check('可一键换回新草稿，原话仍保留在草稿条', swapped.value === '我正在输入的新草稿，不能丢' && swapped.stash.includes('已保留'), JSON.stringify(swapped));
    await page2.cdp.send('Network.setBlockedURLs', { urls: [] });

    // C. Switching lesson during a slow answer aborts and never leaks into the sibling lesson.
    await setInput(page2, textarea, '');
    await setInput(page2, textarea, '慢慢讲一下极限的证明。');
    await clickText(page2, '发送', { exact: true, wait: 250 });
    await waitCompanion(page2, '慢慢讲一下极限的证明', { timeout: 8000 });
    await page2.eval(`location.hash = '#/lessons/${d2.sibling}'`);
    await sleep(650);
    await waitText(page2, '第 4 讲 连续（合成）', { timeout: 12000 });
    await sleep(2600);
    const siblingState = await page2.eval(`(() => { const c = document.querySelector('.companion'); return { text: c ? c.innerText : '', hash: location.hash }; })()`);
    rec.check('切换课堂后旧回答不污染新课堂', !siblingState.text.includes('好的，我慢慢讲') && !siblingState.text.includes('慢慢讲一下极限的证明') && siblingState.hash.includes(`/lessons/${d2.sibling}`), siblingState.text.replace(/\s+/g, ' ').slice(0, 160));
    const chats2 = await dbRows(page2, 'chatMessages');
    const leaked = chats2.filter((m) => m.role === 'assistant' && String(m.content).includes('好的，我慢慢讲'));
    rec.check('切走时旧请求被中止，晚到回答未写入会话', leaked.length === 0, `leaked=${leaked.length}`);
    await rec.shot(page2, '04-switched-lesson');
    rec.note(`第二个页面异常=${page2.exceptions.length ? page2.exceptions.join(' | ') : '无'}`);
    rec.check('失败恢复流程页面无未捕获异常', page2.exceptions.length === 0, page2.exceptions.join(' | ') || 'none');
  } finally {
    await page2.close();
  }

  rec.note(`主页面异常=${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  rec.check('停止流程页面无未捕获异常', page.exceptions.length === 0, page.exceptions.join(' | ') || 'none');
} catch (e) {
  rec.check('走查脚本异常', false, e.stack || e.message);
  try { await rec.shot(page, 'zz-error'); } catch {}
  console.log('BODY AT ERROR:', (await page.eval('document.body.innerText')).slice(0, 1800));
} finally {
  rec.finish('results-walk4.json');
  await page.close();
  process.exit(0);
}


