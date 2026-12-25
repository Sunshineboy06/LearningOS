import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { createSpace, listArticles, listReadingArticles } from '../lib';
import FileDropSaver from './FileDropSaver.svelte';
import {
  classifyShelfArticle,
  createCustomFolder,
  readShelfFolderState,
  writeShelfFolderState
} from './reading/shelfFolders';

let app: ReturnType<typeof mount> | null = null;

const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 6000, interval: 20 });

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  window.location.hash = '';
});

function mountSaver(onNavigate = vi.fn()) {
  app = mount(FileDropSaver, { target: document.body, props: { onNavigate } });
  flushSync();
  return { onNavigate };
}

function makeFile(name: string, body = 'Dropped file body for Learning OS.') {
  return new File([body], name, { type: 'text/plain' });
}

function dragEvent(type: 'dragenter' | 'dragleave' | 'drop', files: File[]) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: { types: ['Files'], files }
  });
  return event;
}

function dropFiles(...files: File[]) {
  document.body.dispatchEvent(dragEvent('drop', files));
  flushSync();
}

function setSelect(el: HTMLSelectElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  flushSync();
}

function setInput(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

function findButton(text: string): HTMLButtonElement {
  const button = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((item) =>
    item.textContent?.replace(/\s+/g, ' ').includes(text)
  );
  expect(button).toBeTruthy();
  return button!;
}

async function waitForDialog() {
  await wait(() => expect(document.querySelector('[data-file-drop-dialog]')).not.toBeNull());
}

describe('FileDropSaver', () => {
  it('shows the drop overlay while dragging files over the window', () => {
    mountSaver();
    document.body.dispatchEvent(dragEvent('dragenter', []));
    flushSync();
    expect(document.body.textContent).toContain('松开即可保存文件');
    document.body.dispatchEvent(dragEvent('dragleave', []));
    flushSync();
    expect(document.body.textContent).not.toContain('松开即可保存文件');
  });

  it('opens a folder dialog on drop and saves to the unclassified shelf by default', async () => {
    mountSaver();
    dropFiles(makeFile('全局拖入默认.txt', 'Dropped file body for the unclassified shelf.'));

    await waitForDialog();
    expect(document.body.textContent).toContain('保存拖入的文件');
    expect(document.body.textContent).toContain('全局拖入默认.txt');
    expect(document.querySelector<HTMLSelectElement>('#file-drop-folder')?.value).toBe('');

    findButton('保存 1 个文件').click();
    await wait(() => expect(document.body.textContent).toContain('已保存 1 个文件到「未分类」'));

    const saved = (await listArticles()).find((article) => article.source === '全局拖入默认.txt');
    expect(saved).toBeTruthy();
    expect(saved?.spaceId).toBeUndefined();
    expect(classifyShelfArticle(saved!)).toBe('other');
  });

  it('saves a dropped file into an existing custom shelf folder', async () => {
    const created = createCustomFolder(readShelfFolderState(), '拖入已有文件夹');
    expect(created.folder).toBeTruthy();
    writeShelfFolderState(created.state);
    mountSaver();

    dropFiles(makeFile('全局拖入已有文件夹.txt', 'Dropped file body for an existing folder.'));
    await waitForDialog();
    setSelect(document.querySelector<HTMLSelectElement>('#file-drop-folder')!, created.folder!.id);
    findButton('保存 1 个文件').click();

    await wait(() => expect(document.body.textContent).toContain('已保存 1 个文件到「拖入已有文件夹」'));
    const saved = (await listArticles()).find(
      (article) => article.source === '全局拖入已有文件夹.txt'
    );
    expect(saved).toBeTruthy();
    expect(classifyShelfArticle(saved!)).toBe('other');
    expect(readShelfFolderState().assignments[saved!.id]).toBe(created.folder!.id);
  });

  it('creates a new shelf folder with the dropped file and validates an empty name', async () => {
    mountSaver();
    dropFiles(makeFile('全局拖入新建文件夹.txt', 'Dropped file body for a brand new folder.'));
    await waitForDialog();

    setSelect(document.querySelector<HTMLSelectElement>('#file-drop-folder')!, '__new');
    await wait(() =>
      expect(document.querySelector('#file-drop-new-folder')).not.toBeNull()
    );

    findButton('保存 1 个文件').click();
    await wait(() =>
      expect(document.querySelector('[role="alert"]')?.textContent ?? '').toContain('请输入文件夹名称')
    );

    setInput(
      document.querySelector<HTMLInputElement>('#file-drop-new-folder')!,
      '拖入期末复习'
    );
    findButton('保存 1 个文件').click();
    await wait(() => expect(document.body.textContent).toContain('已保存 1 个文件到「拖入期末复习」'));

    const state = readShelfFolderState();
    const folder = state.folders.find((item) => item.name === '拖入期末复习');
    expect(folder).toBeTruthy();
    const saved = (await listArticles()).find(
      (article) => article.source === '全局拖入新建文件夹.txt'
    );
    expect(saved).toBeTruthy();
    expect(classifyShelfArticle(saved!)).toBe('other');
    expect(state.assignments[saved!.id]).toBe(folder!.id);
  });

  it('saves into a course folder when chosen and can jump to the shelf', async () => {
    const space = await createSpace({
      name: `拖入课程${Math.random().toString(36).slice(2, 7)}`,
      category: 'math'
    });
    const { onNavigate } = mountSaver();
    dropFiles(makeFile('全局拖入课程资料.txt', 'Dropped file body for a course folder.'));
    await waitForDialog();

    const select = document.querySelector<HTMLSelectElement>('#file-drop-folder')!;
    await wait(() =>
      expect(Array.from(select.options).some((option) => option.value === `space:${space.id}`)).toBe(
        true
      )
    );
    setSelect(select, `space:${space.id}`);
    findButton('保存 1 个文件').click();

    await wait(() =>
      expect(document.body.textContent).toContain(`已保存 1 个文件到课程「${space.name}」`)
    );
    const saved = (await listArticles({ spaceId: space.id })).find(
      (article) => article.source === '全局拖入课程资料.txt'
    );
    expect(saved).toBeTruthy();

    findButton('在书架中查看').click();
    flushSync();
    expect(onNavigate).toHaveBeenCalledWith(
      `/reading?tab=shelf&folder=${encodeURIComponent(`course-${space.id}`)}`
    );
    expect(document.querySelector('[data-file-drop-dialog]')).toBeNull();
  });

  it('defaults to the English folder when dropping while viewing that folder', async () => {
    window.location.hash = '#/reading?tab=shelf&folder=english';
    mountSaver();
    dropFiles(makeFile('全局拖入英语资料.txt', 'Dropped English reading material body.'));
    await waitForDialog();

    const select = document.querySelector<HTMLSelectElement>('#file-drop-folder')!;
    expect(select.value).toBe('english');
    findButton('保存 1 个文件').click();
    await wait(() => expect(document.body.textContent).toContain('已保存 1 个文件到「英语资料」'));

    const saved = (await listReadingArticles('english')).find(
      (article) => article.source === '全局拖入英语资料.txt'
    );
    expect(saved).toBeTruthy();
  });

  it('saves supported files and reports failures in a multi-file drop', async () => {
    const created = createCustomFolder(readShelfFolderState(), '拖入批量文件夹');
    writeShelfFolderState(created.state);
    mountSaver();
    dropFiles(
      makeFile('全局批量好文件.txt', 'Batch good file body for the custom folder.'),
      new File(['raw bytes'], '全局批量坏文件.bin', { type: 'application/octet-stream' })
    );
    await waitForDialog();
    setSelect(document.querySelector<HTMLSelectElement>('#file-drop-folder')!, created.folder!.id);
    findButton('保存 2 个文件').click();

    await wait(() => expect(document.body.textContent).toContain('已保存 1 个文件到「拖入批量文件夹」'));
    expect(document.body.textContent).toContain('以下 1 个文件未保存');
    expect(document.body.textContent).toContain('全局批量坏文件.bin');
    const saved = (await listArticles()).find(
      (article) => article.source === '全局批量好文件.txt'
    );
    expect(saved).toBeTruthy();
    expect(classifyShelfArticle(saved!)).toBe('other');
    expect(readShelfFolderState().assignments[saved!.id]).toBe(created.folder!.id);
  });

  it('keeps the dialog open with a clear error when a dropped file is unsupported', async () => {
    mountSaver();
    dropFiles(new File(['raw bytes'], '全局拖入坏文件.bin', { type: 'application/octet-stream' }));
    await waitForDialog();
    expect(document.body.textContent).toContain('暂不支持');

    findButton('保存 1 个文件').click();
    await wait(() => {
      const alerts = Array.from(document.querySelectorAll('[role="alert"]'))
        .map((item) => item.textContent ?? '')
        .join(' ');
      expect(alerts).toContain('全局拖入坏文件.bin');
      expect(document.body.textContent).toContain('文件没有保存成功');
    });
    expect(document.querySelector('[data-file-drop-dialog]')).not.toBeNull();
  });

  it('accepts external drags that expose files only through items or custom types', async () => {
    mountSaver();
    const file = makeFile('QQ虚拟文件.txt', 'Virtual file content from a chat app.');
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', {
      value: {
        types: ['application/x-qq-file'],
        files: [],
        items: [{ kind: 'file', type: 'text/plain', getAsFile: () => file }]
      }
    });
    document.body.dispatchEvent(event);
    flushSync();
    await waitForDialog();
    expect(document.body.textContent).toContain('QQ虚拟文件.txt');
  });

  it('shows a clear notice when a File drop arrives without readable file contents', () => {
    mountSaver();
    document.body.dispatchEvent(dragEvent('drop', []));
    flushSync();
    expect(document.querySelector('[data-file-drop-error]')?.textContent ?? '').toContain(
      '没有读取到拖入的文件'
    );
    findButton('知道了').click();
    flushSync();
    expect(document.querySelector('[data-file-drop-error]')).toBeNull();
  });

  it('ignores non-file drags so internal drag interactions keep working', () => {
    mountSaver();
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { types: ['text/plain'], files: [] } });
    document.body.dispatchEvent(event);
    flushSync();
    expect(document.querySelector('[data-file-drop-dialog]')).toBeNull();
  });
});
