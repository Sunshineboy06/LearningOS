import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { listFlashcards, listRecallItems } from '../lib';
import { db } from '../lib/db';
import RecallPanel from './RecallPanel.svelte';

let app: ReturnType<typeof mount> | null = null;

beforeEach(async () => {
  localStorage.clear();
  await db.open();
  await Promise.all(db.tables.map((table) => table.clear()));
  vi.stubGlobal('fetch', vi.fn(() => {
    throw new Error('回忆练习不应发起网络请求');
  }));
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const flush = () => flushSync();

async function waitFor(check: () => void | Promise<void>, timeout = 2500) {
  const deadline = Date.now() + timeout;
  for (;;) {
    try {
      await check();
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 15));
      flush();
    }
  }
}

function button(label: string, scope: ParentNode = document): HTMLButtonElement {
  const found = Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find(
    (item) => item.textContent?.replace(/\s+/g, ' ').trim() === label
  );
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

function mountPanel(props: ComponentProps<typeof RecallPanel>) {
  app = mount(RecallPanel, { target: document.body, props });
  flush();
}

const DEFINITION = '一致连续的定义：对任意 ε>0，存在 δ>0，**对全区间统一有效**：同一个 δ 要对整个区间上的所有 x 都成立。';

describe('RecallPanel practice flow (R1/R2/R5)', () => {
  it('walks clue → masked copy → recall, saves/edits/removes a clue and creates one confirmed card', async () => {
    const onJump = vi.fn();
    mountPanel({
      source: {
        kind: 'selection',
        content: DEFINITION,
        question: '一致连续为什么要求同一个 δ？',
        articleId: 'art1',
        articleTitle: '数学分析',
        spaceId: 'sp',
        page: 3,
        blockIndex: 1
      },
      mode: 'recall',
      onClose: () => {},
      onJumpToSource: onJump
    });
    await waitFor(() => expect(document.querySelector('.recall-clue')?.textContent?.length).toBeGreaterThan(4));
    expect(document.body.textContent).toContain('试着回忆');

    button('换个记法').click();
    flush();
    expect(document.querySelector('.recall-clue')?.textContent).toBeTruthy();

    button('下一步：遮住关键词').click();
    flush();
    await waitFor(() => expect(document.querySelectorAll('.mask-blank').length).toBeGreaterThan(0));
    const blanks = document.querySelectorAll<HTMLButtonElement>('.mask-blank');
    expect(blanks.length).toBeGreaterThan(0);
    blanks[0].click();
    flush();
    expect(document.querySelectorAll('.mask-blank').length).toBeLessThan(blanks.length);
    button('只看提纲').click();
    flush();
    expect(document.querySelector('.recall-outline')).not.toBeNull();
    button('独立复述').click();
    flush();
    const textarea = document.querySelector<HTMLTextAreaElement>('.recall-answer')!;
    expect(textarea).not.toBeNull();
    textarea.value = '对任意 ε>0，存在 δ>0，同一个 δ 对整个区间统一有效，所有 x 都成立。';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flush();
    button('检查我的复述').click();
    flush();
    await waitFor(() => expect(document.querySelector('.recall-feedback')).not.toBeNull());
    expect(document.querySelector('.recall-feedback')?.textContent).toContain('关键点都提到了');

    button('保存线索').click();
    await waitFor(() => expect(document.querySelector('.recall-saved-editor')).not.toBeNull());
    const saved = await listRecallItems();
    expect(saved).toHaveLength(1);
    expect(saved[0].articleId).toBe('art1');
    expect(saved[0].page).toBe(3);
    expect(saved[0].question).toBe('一致连续为什么要求同一个 δ？');

    const clueInput = document.querySelector<HTMLTextAreaElement>('.recall-saved-editor textarea')!;
    clueInput.value = '用户修正后的线索';
    clueInput.dispatchEvent(new Event('input', { bubbles: true }));
    flush();
    button('保存修改').click();
    await waitFor(async () => {
      const rows = await listRecallItems();
      expect(rows[0]?.clue).toBe('用户修正后的线索');
    });
    expect(await listFlashcards()).toHaveLength(0); // no accidental card before confirmation

    button('加入复习').click();
    await waitFor(async () => expect(await listFlashcards()).toHaveLength(1));
    const cards = await listFlashcards();
    expect(cards[0].front).toBe('一致连续为什么要求同一个 δ？');
    expect(cards[0].back).toContain('一致连续的定义');
    expect(cards[0].back).toContain('来源：数学分析 · 第 3 页');
    expect(cards[0].tags).toContain('回忆');
    expect(document.body.textContent).toContain('已在复习中');

    button('回看来源').click();
    expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ articleId: 'art1', page: 3, blockIndex: 1 }));

    button('移除线索').click();
    await waitFor(async () => expect(await listRecallItems()).toHaveLength(0));
    expect(await listFlashcards()).toHaveLength(1); // the confirmed card stays in FSRS
    expect(document.body.textContent).toContain('不会再主动引用');
  });
});

describe('RecallPanel quiz and session flows (R3/R4)', () => {
  it('collapses the answer, gives a minimal hint for a gap and reveals the answer only on demand', async () => {
    mountPanel({
      source: {
        kind: 'answer',
        content: '熵是系统混乱程度的度量。**孤立系统的熵永不减少**。',
        question: '熵为什么增加？',
        messageId: 'a1',
        articleId: 'art1',
        page: 2,
        sessionId: 's1'
      },
      mode: 'quiz',
      onClose: () => {}
    });
    expect(document.body.textContent).toContain('不看上面的解释');
    expect(document.body.textContent).not.toContain('孤立系统的熵永不减少');
    const textarea = document.querySelector<HTMLTextAreaElement>('.recall-answer')!;
    textarea.value = '熵就是乱七八糟的东西';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flush();
    button('提交回答').click();
    flush();
    await waitFor(() => expect(document.querySelector('.recall-feedback')).not.toBeNull());
    expect(document.querySelector('.recall-feedback')?.textContent).toContain('还差一点');
    expect(document.body.textContent).toContain('最少提示');
    expect(await listFlashcards()).toHaveLength(0);

    button('直接看答案').click();
    flush();
    expect(document.querySelector('.recall-full')?.textContent).toContain('孤立系统的熵永不减少');
    await waitFor(() => expect(document.body.textContent).toContain('已看过答案，这次看过提示或答案'));

    button('跳过').click();
    flush();
    expect(document.body.textContent).toContain('已跳过');
    expect(await listFlashcards()).toHaveLength(0);
  });

  it('offers 1–3 real session questions and keeps only the difficult ones chosen by the user', async () => {
    mountPanel({
      source: {
        kind: 'answer',
        content: '',
        spaceId: 'sp',
        articleId: 'art1',
        articleTitle: '数学分析',
        page: 2,
        sessionId: 's1'
      },
      mode: 'session',
      sessionCandidates: [
        { question: '问一', content: '答一，包含 **关键结论**。', clue: '线索一', messageId: 'm1' },
        { question: '问二', content: '答二，包含 **另一个结论**。', clue: '线索二', messageId: 'm2' }
      ],
      onClose: () => {}
    });
    expect(document.body.textContent).toContain('第 1 / 2 题');
    button('跳过').click();
    flush();
    expect(document.body.textContent).toContain('第 2 / 2 题');
    button('跳过').click();
    flush();
    expect(document.body.textContent).toContain('本次回忆小结');
    const boxes = document.querySelectorAll<HTMLInputElement>('.recall-summary-list input[type="checkbox"]');
    expect(boxes).toHaveLength(2);
    boxes[0].checked = true;
    boxes[0].dispatchEvent(new Event('change', { bubbles: true }));
    flush();
    button('保留勾选的 1 题').click();
    await waitFor(async () => expect(await listRecallItems()).toHaveLength(1));
    const items = await listRecallItems();
    expect(items[0].question).toBe('问一');
    expect(items[0].messageId).toBe('m1');
    expect(await listFlashcards()).toHaveLength(0);
  });
});
