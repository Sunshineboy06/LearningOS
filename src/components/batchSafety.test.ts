import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import MissingOriginal from './MissingOriginal.svelte';
import Guide from './Guide.svelte';

const api = vi.hoisted(() => ({
  getArticleReadability: vi.fn(),
  deleteArticle: vi.fn(),
  attachArticleOriginal: vi.fn()
}));
vi.mock('../lib', () => api);

let app: ReturnType<typeof mount>;
const button = (label: string) => {
  const node = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes(label));
  if (!node) throw new Error('找不到按钮 ' + label);
  node.click();
  flushSync();
};
const body = () => document.body.textContent;
beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(async () => {
  await unmount(app);
  localStorage.removeItem('lo.guide.inquiry');
});

describe('missing original', () => {
  it('cancels without deleting or attaching', () => {
    const onClose = vi.fn();
    app = mount(MissingOriginal, { target:document.body, props:{id:'a',onClose} });
    flushSync();
    button('删除这份空资料');
    button('取消');
    expect(onClose).toHaveBeenCalledWith('cancel');
    expect(api.deleteArticle).not.toHaveBeenCalled();
    expect(api.attachArticleOriginal).not.toHaveBeenCalled();
  });

  it('rechecks readability before trashing an item another tab restored', async () => {
    api.getArticleReadability.mockResolvedValue('ok');
    app = mount(MissingOriginal, { target:document.body, props:{id:'a',onClose:vi.fn()} });
    flushSync();
    button('删除这份空资料');
    button('确认移入回收站');
    await vi.waitFor(() => expect(body()).toContain('已有内容'));
    expect(api.deleteArticle).not.toHaveBeenCalled();
  });
});

it('does not open a first-use tour inside a hidden container (it would lock the page)', async () => {
  const hidden = document.createElement('div');
  hidden.hidden = true;
  document.body.appendChild(hidden);
  app = mount(Guide, {target:hidden,props:{id:'inquiry'}});
  flushSync();
  await new Promise(r => setTimeout(r, 30));
  expect(document.querySelector('dialog')).toBeNull();
  expect(localStorage.getItem('lo.guide.inquiry')).toBeNull();
  // The replay button still works once the user can see it.
  hidden.hidden = false;
  button('怎么用');
  await vi.waitFor(() => expect(body()).toContain('跳过'));
  hidden.remove();
});

it('opens only on demand, records only the current tour and allows replay', async () => {
  app = mount(Guide, {target:document.body,props:{id:'inquiry'}});
  flushSync();
  expect(document.querySelector('dialog')).toBeNull();
  expect(localStorage.getItem('lo.guide.inquiry')).toBeNull();
  button('怎么用');
  await vi.waitFor(() => expect(body()).toContain('跳过'));
  button('跳过');
  expect(localStorage.getItem('lo.guide.inquiry')).toBe('1');
  expect(localStorage.getItem('lo.guide.chat')).toBeNull();
  button('怎么用');
  await vi.waitFor(() => expect(body()).toContain('回看回答'));
});
