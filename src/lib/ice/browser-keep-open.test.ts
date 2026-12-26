import { expect, it } from 'vitest';
import { IceBrowserSession } from './browser';
import { getIceToolSchemasFor } from './manifest';

const noWindow = async () => null;

it('keeps a window the model explicitly opened for the user, even after reading the page', async () => {
  const closeWindow = async () => true;
  const session = new IceBrowserSession({ getStatus: noWindow, closeWindow });
  const args = { url: 'https://example.com/dict', keepOpen: true };
  await session.beforeTool('library.open_in_browser', args);
  session.recordTool('library.open_in_browser', args, { ok: true, data: { opened: true } });
  session.recordTool('browser.read', {}, { ok: true, data: { text: 'example' } });
  expect(session.shouldAutoClose('帮我在浏览器里查一下这个词，我要看看例句')).toBe(false);
  expect(await session.cleanup('帮我在浏览器里查一下这个词，我要看看例句')).toBe(false);
});

it('still closes a temporary window Ice opened only to fetch information', async () => {
  const session = new IceBrowserSession({ getStatus: noWindow, closeWindow: async () => true });
  const args = { url: 'https://cn.bing.com/search?q=高等数学' };
  await session.beforeTool('library.open_in_browser', args);
  session.recordTool('library.open_in_browser', args, { ok: true, data: { opened: true } });
  session.recordTool('browser.read', {}, { ok: true, data: { text: '高等数学' } });
  expect(session.shouldAutoClose('搜索高等数学')).toBe(true);
});

it('exposes keepOpen in the tool schema so the model can declare a user-facing window', () => {
  const schema = getIceToolSchemasFor(['library.open_in_browser'])[0] as any;
  expect(schema.function.parameters.properties.keepOpen).toMatchObject({ type: 'boolean' });
});