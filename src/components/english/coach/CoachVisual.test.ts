import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { EnglishCoachMessage, EnglishCoachSessionDetail } from '../../../lib';

vi.mock('../../../lib', () => ({
  DIAGRAM_FENCE: 'lo-diagram',
  parseDiagramSpec: () => null,
  parseMarkdown: (source: string) =>
    source.trim() ? [{ type: 'paragraph', children: [{ type: 'text', text: source }] }] : [],
  repairGarbledText: (text: string) => ({
    garbled: false,
    text,
    repaired: false,
    remaining: false,
    reasons: []
  }),
  classifyMaterial: () => 'course-material'
}));

import CoachComposer from './CoachComposer.svelte';
import CoachHome from './CoachHome.svelte';
import CoachMessage from './CoachMessage.svelte';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('Coach visual alignment with Ice (P1)', () => {
  it('wraps the Coach composer with the focus BorderTrail and keeps sending intact', () => {
    const onSend = vi.fn();
    app = mount(CoachComposer, {
      target: document.body,
      props: { value: '', onSend }
    });
    flushSync();
    const trail = document.querySelector('[data-motion="border-trail"]')!;
    expect(trail).not.toBeNull();
    const composer = trail.querySelector('.composer')!;
    const input = composer.querySelector<HTMLTextAreaElement>('.composer-input')!;
    expect(input.getAttribute('aria-label')).toBe('告诉 Coach 你想练什么');
    expect(trail.getAttribute('data-active')).toBe('false');

    input.focus();
    flushSync();
    expect(trail.getAttribute('data-active')).toBe('true');

    input.value = '读一下这段';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    const send = Array.from(composer.querySelectorAll<HTMLButtonElement>('button')).find(
      (button) => button.textContent?.trim() === '发送'
    )!;
    expect(send.disabled).toBe(false);
    send.click();
    expect(onSend).toHaveBeenCalledWith('读一下这段');
  });

  it('renders the Coach home brand/avatar, BlurText title and shimmer loading copy', () => {
    app = mount(CoachHome, {
      target: document.body,
      props: {
        homeState: { recent: [], lastSession: null },
        loading: true,
        error: '',
        bootError: '',
        input: '',
        busy: false,
        modeBusy: null,
        profile: null,
        profileLoading: true,
        onSend: vi.fn(),
        onExample: vi.fn(),
        onMode: vi.fn(),
        onContinue: vi.fn(),
        onOpenHistory: vi.fn(),
        onNewChat: vi.fn(),
        onOpenArticles: vi.fn(),
        onOpenPaste: vi.fn(),
        onRetry: vi.fn(),
        onDismissBootError: vi.fn()
      }
    });
    flushSync();
    const home = document.querySelector('.coach-home')!;
    expect(home).not.toBeNull();
    expect(home.querySelector('[data-ice-avatar]')).not.toBeNull();
    expect(home.querySelector('.home-eyebrow')?.textContent).toContain('英语练 · Coach');
    expect(home.querySelector('.home-title')?.textContent).toContain('今天，想怎么练英语？');
    expect(home.querySelector('[data-motion="blur-text"]')).not.toBeNull();
    expect(home.querySelectorAll('[data-motion="text-shimmer"]').length).toBeGreaterThanOrEqual(2);
    expect(home.textContent).toContain('正在整理你的学习记录…');
    expect(home.textContent).toContain('正在读取练习记录…');
  });

  it('keeps Coach message cards and adds the static Coach avatar header', () => {
    const detail: EnglishCoachSessionDetail = {
      session: {
        id: 'session-1',
        title: '练习',
        mode: 'speaking',
        activeTaskId: null,
        createdAt: 1,
        updatedAt: 1
      },
      tasks: [],
      activeTask: null,
      material: null,
      materials: [],
      draft: null,
      messages: []
    };
    const message: EnglishCoachMessage = {
      id: 'm1',
      sessionId: 'session-1',
      role: 'coach',
      content: '可以先读一下这段。',
      createdAt: 1
    };
    app = mount(CoachMessage, {
      target: document.body,
      props: { message, detail }
    });
    flushSync();
    const coach = document.querySelector('.coach-msg.is-coach')!;
    expect(coach).not.toBeNull();
    expect(coach.querySelector('[data-ice-avatar]')?.getAttribute('data-state')).toBe('idle');
    expect(coach.querySelector('.coach-msg-name')?.textContent).toBe('Coach');
    expect(coach.querySelector('.coach-reply')?.textContent).toContain('可以先读一下这段。');
  });
});
