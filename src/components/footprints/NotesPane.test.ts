import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const mockState = vi.hoisted(() => {
  interface MockNote {
    id: string;
    layer: string;
    title: string;
    markdown: string;
    spaceId: string | undefined;
    lessonId: string | undefined;
    sources: { type: string; id: string; label: string }[];
    links: string[];
    path: string;
    userEdited: boolean;
    createdAt: number;
    updatedAt: number;
  }
  const makeNote = (
    id: string,
    layer: string,
    title: string,
    markdown: string,
    path: string,
    sources: { type: string; id: string; label: string }[] = []
  ): MockNote => ({
    id,
    layer,
    title,
    markdown,
    spaceId: undefined,
    lessonId: undefined,
    sources,
    links: [],
    path,
    userEdited: false,
    createdAt: 0,
    updatedAt: 0
  });
  let notes: MockNote[] = [];
  const reset = () => {
    notes = [
      makeNote('n1', 'knowledge', '线性代数笔记', '特征值与特征向量', 'courses/线性代数/线性代数笔记.md'),
      makeNote('raw1', 'raw', '矩阵为何可逆', '行列式不为零', 'raw/矩阵为何可逆.md', [
        { type: 'chat', id: 'm1', label: '线性代数会话' }
      ])
    ];
  };
  reset();
  const getNote = vi.fn(async (id: string) => notes.find((n) => n.id === id));
  const listNotes = vi.fn(async (filter?: { layer?: string | string[] }) => {
    const layers = filter?.layer === undefined ? undefined : Array.isArray(filter.layer) ? filter.layer : [filter.layer];
    return notes.filter((n) => !layers || layers.includes(n.layer));
  });
  const saveNote = vi.fn(async (id: string, patch: Partial<MockNote>) => {
    const index = notes.findIndex((n) => n.id === id);
    if (index < 0) return undefined;
    const next = { ...notes[index], ...patch, userEdited: true, updatedAt: 1 };
    notes[index] = next;
    return next;
  });
  return {
    makeNote,
    reset,
    setNotes: (next: MockNote[]) => {
      notes = next;
    },
    getNote,
    listNotes,
    saveNote,
    listNoteProposals: vi.fn(async () => []),
    listSpaces: vi.fn(async () => []),
    onNotesChanged: vi.fn(() => () => {}),
    suggestNoteLinks: vi.fn(async () => []),
    generateDigest: vi.fn(async () => notes[0]),
    proposeFromDigest: vi.fn(async () => [])
  };
});

vi.mock('../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib')>();
  return {
    ...actual,
    getNote: mockState.getNote,
    listNoteProposals: mockState.listNoteProposals,
    listNotes: mockState.listNotes,
    listSpaces: mockState.listSpaces,
    onNotesChanged: mockState.onNotesChanged,
    suggestNoteLinks: mockState.suggestNoteLinks,
    saveNote: mockState.saveNote,
    generateDigest: mockState.generateDigest,
    proposeFromDigest: mockState.proposeFromDigest
  };
});

import NotesPane from './NotesPane.svelte';

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  mockState.reset();
  vi.clearAllMocks();
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

function buttonByText(text: string): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll('button')).find((item) => item.textContent?.includes(text));
}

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

async function renderDetail(noteId: string, returnTo?: string) {
  const onNavigate = vi.fn();
  app = mount(NotesPane, {
    target: document.body,
    props: { noteId, returnTo, onNavigate }
  });
  flushSync();
  return onNavigate;
}

async function renderList() {
  const onNavigate = vi.fn();
  app = mount(NotesPane, {
    target: document.body,
    props: { onNavigate }
  });
  flushSync();
  await vi.waitFor(() => expect(document.body.textContent).toContain('线性代数笔记'));
  return onNavigate;
}

describe('NotesPane return path', () => {
  it('offers 返回考点梳理 and returns to the recorded exam page', async () => {
    const onNavigate = await render('/exam/plan-1');
    const back = buttonByText('返回考点梳理');
    expect(back).toBeTruthy();
    back!.click();
    expect(onNavigate).toHaveBeenCalledWith('/exam/plan-1');
  });

  it('falls back to the knowledge base when opened directly', async () => {
    const onNavigate = await render();
    const back = buttonByText('知识库');
    expect(back).toBeTruthy();
    back!.click();
    expect(onNavigate).toHaveBeenCalledWith('/footprints?tab=notes');
  });

  it('does not offer 整理为知识 on an already confirmed knowledge note', async () => {
    await renderDetail('n1');
    await vi.waitFor(() => expect(document.body.textContent).toContain('线性代数笔记'));
    expect(buttonByText('整理为知识')).toBeUndefined();
    expect(document.body.textContent).not.toContain('从问答存进知识库的内容先放在「待整理」');
  });
});

describe('NotesPane raw notes', () => {
  it('lists raw notes by default with a 待整理 filter and the promote hint', async () => {
    await renderList();
    expect(mockState.listNotes).toHaveBeenCalledWith({ layer: ['raw', 'digest', 'knowledge'] });
    expect(document.body.textContent).toContain('矩阵为何可逆');
    expect(document.body.textContent).toContain('线性代数笔记');
    expect(document.body.textContent).toContain('从问答存进知识库的内容先放在「待整理」；确认有用后再整理为知识。');

    const rawChip = Array.from(document.querySelectorAll<HTMLButtonElement>('.chips button')).find(
      (item) => item.textContent?.trim() === '待整理'
    );
    expect(rawChip).toBeTruthy();
    rawChip!.click();
    flushSync();
    expect(document.body.textContent).toContain('矩阵为何可逆');
    expect(document.body.textContent).not.toContain('线性代数笔记');

    const knowledgeChip = Array.from(document.querySelectorAll<HTMLButtonElement>('.chips button')).find(
      (item) => item.textContent?.trim() === '知识'
    );
    knowledgeChip!.click();
    flushSync();
    expect(document.body.textContent).toContain('线性代数笔记');
    expect(document.body.textContent).not.toContain('矩阵为何可逆');
  });

  it('hides the 待整理 filter when there are no raw notes', async () => {
    mockState.setNotes([
      mockState.makeNote('n1', 'knowledge', '线性代数笔记', '特征值与特征向量', 'courses/线性代数/线性代数笔记.md')
    ]);
    await renderList();
    const chipLabels = Array.from(document.querySelectorAll('.chips button')).map((item) => item.textContent?.trim());
    expect(chipLabels).not.toContain('待整理');
    expect(chipLabels).toEqual(['全部', '知识', '小结']);
  });

  it('shows 整理为知识 on a raw note and promotes it to knowledge', async () => {
    await renderDetail('raw1');
    await vi.waitFor(() => expect(document.body.textContent).toContain('矩阵为何可逆'));
    expect(document.body.textContent).toContain('待整理');
    expect(document.body.textContent).toContain('从问答存进知识库的内容先放在「待整理」；确认有用后再整理为知识。');

    const promote = buttonByText('整理为知识');
    expect(promote).toBeTruthy();
    promote!.click();

    await vi.waitFor(() => expect(mockState.saveNote).toHaveBeenCalledWith('raw1', { layer: 'knowledge' }));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已整理为知识'));
    expect(buttonByText('整理为知识')).toBeUndefined();
    expect(document.querySelector('.note-head .v-chip')?.textContent?.trim()).toBe('知识');
    expect(buttonByText('编辑')).toBeTruthy();
    expect(mockState.generateDigest).not.toHaveBeenCalled();
    expect(mockState.proposeFromDigest).not.toHaveBeenCalled();
  });

  it('shows a promoted raw note as knowledge and drops the 待整理 filter afterwards', async () => {
    await renderDetail('raw1');
    await vi.waitFor(() => expect(document.body.textContent).toContain('矩阵为何可逆'));
    buttonByText('整理为知识')!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('已整理为知识'));

    unmount(app!);
    app = null;
    document.body.innerHTML = '';

    await renderList();
    const chipLabels = Array.from(document.querySelectorAll('.chips button')).map((item) => item.textContent?.trim());
    expect(chipLabels).not.toContain('待整理');
    const row = Array.from(document.querySelectorAll('.v-list .v-row')).find((item) =>
      item.textContent?.includes('矩阵为何可逆')
    );
    expect(row?.textContent).toContain('知识');
  });

  it('keeps raw notes searchable', async () => {
    await renderList();
    const search = document.querySelector('input[type="search"]') as HTMLInputElement;
    search.value = '行列式';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(document.body.textContent).toContain('矩阵为何可逆');
    expect(document.body.textContent).not.toContain('线性代数笔记');
  });
});
