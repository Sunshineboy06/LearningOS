import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

vi.mock('../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib')>();
  const note = {
    id: 'n1',
    layer: 'knowledge',
    title: '线性代数笔记',
    markdown: '特征值与特征向量',
    spaceId: undefined,
    updatedAt: 0,
    path: 'linear-algebra.md',
    userEdited: false,
    sources: [],
    links: []
  };
  return {
    ...actual,
    getNote: vi.fn(async () => note),
    listNoteProposals: vi.fn(async () => []),
    listNotes: vi.fn(async () => [note]),
    listSpaces: vi.fn(async () => []),
    onNotesChanged: vi.fn(() => () => {}),
    suggestNoteLinks: vi.fn(async () => [])
  };
});

import NotesPane from './NotesPane.svelte';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

async function render(returnTo?: string) {
  const onNavigate = vi.fn();
  app = mount(NotesPane, {
    target: document.body,
    props: { noteId: 'n1', returnTo, onNavigate }
  });
  flushSync();
  await vi.waitFor(() => expect(document.body.textContent).toContain('线性代数笔记'));
  return onNavigate;
}

describe('NotesPane return path', () => {
  it('offers 返回考点梳理 and returns to the recorded exam page', async () => {
    const onNavigate = await render('/exam/plan-1');
    const back = Array.from(document.querySelectorAll('button')).find((item) =>
      item.textContent?.includes('返回考点梳理')
    );
    expect(back).toBeTruthy();
    back!.click();
    expect(onNavigate).toHaveBeenCalledWith('/exam/plan-1');
  });

  it('falls back to the knowledge base when opened directly', async () => {
    const onNavigate = await render();
    const back = Array.from(document.querySelectorAll('button')).find((item) =>
      item.textContent?.includes('知识库')
    );
    expect(back).toBeTruthy();
    back!.click();
    expect(onNavigate).toHaveBeenCalledWith('/footprints?tab=notes');
  });
});