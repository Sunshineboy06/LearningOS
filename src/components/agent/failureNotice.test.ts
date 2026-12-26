import { expect, it } from 'vitest';
import { failureNoticeText } from './toolEvents';

// The literal rewrites in toolEvents are a convenience. If the host wording changes, internal tone
// must still never reach the UI.
it.each([
  '当前提问未包含对应的持久化写入授权，宿主已阻止修改本地数据。',
  '宿主已阻止写入并保留原状（措辞已改版）。',
  '未包含写入授权，宿主已拦截。'
])('never leaks host-internal tone: %s', (raw) => {
  const { text } = failureNoticeText('save_note', raw);
  expect(text).not.toContain('宿主');
  expect(text).not.toContain('未包含');
  expect(text.length).toBeGreaterThan(0);
});

it('keeps the friendly wording for known denials', () => {
  const { tone, text } = failureNoticeText('save_note', '用户已明确要求不保存笔记，宿主已拦截写入并保留原状。');
  expect(tone).toBe('rejected');
  expect(text).toBe('已按你的要求不保存笔记，本次没有写入。');
});