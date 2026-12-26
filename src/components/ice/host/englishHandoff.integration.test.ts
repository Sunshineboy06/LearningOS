import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type {
  EnglishCoachEvidenceProfile,
  EnglishCoachSessionDetail,
  EnglishCoachSession,
  EnglishCoachTask
} from '../../../lib';

const mocks = vi.hoisted(() => ({
  getEnglishCoachHome: vi.fn(),
  getEnglishCoachSession: vi.fn(),
  getLastEnglishCoachSession: vi.fn(),
  createEnglishCoachSession: vi.fn(),
  getEnglishCoachEvidenceProfile: vi.fn()
}));

vi.mock('../../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib')>();
  return { ...actual, ...mocks };
});

import EnglishView from '../../../views/EnglishView.svelte';
import {
  ENGLISH_COACH_HANDOFF_KEY,
  clearEnglishCoachHandoff,
  writeEnglishCoachHandoff
} from '../../english/coach/handoff';
import { waitForEnglishCoachWorkspace } from './coachHandoff';
import { requestEnglishCoachHandoff } from '../../navigation';

let app: ReturnType<typeof mount> | null = null;
const sessions = new Map<string, EnglishCoachSessionDetail>();

function buildDetail(id: string, title: string): EnglishCoachSessionDetail {
  const session: EnglishCoachSession = {
    id,
    title,
    mode: 'translation',
    activeTaskId: `task-${id}`,
    createdAt: 10,
    updatedAt: 20
  };
  const task: EnglishCoachTask = {
    id: `task-${id}`,
    sessionId: id,
    mode: 'translation',
    status: 'active',
    materialId: null,
    createdAt: 10,
    updatedAt: 20
  };
  return {
    session,
    tasks: [task],
    activeTask: task,
    material: null,
    materials: [],
    draft: null,
    messages: []
  };
}

const profile: EnglishCoachEvidenceProfile = {
  insufficientEvidence: true,
  preferredLevel: 'cet4',
  recentArticles: [],
  recentSavedWords: [],
  savedExpressionCount: 0,
  writingAttempts: 0,
  recurringErrors: [],
  evidence: [],
  recommendations: []
};

function mountEnglish() {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  app = mount(EnglishView, {
    target: document.body,
    props: {
      tab: 'translate',
      onOpenArticle: () => {},
      onGoSettings: () => {}
    }
  });
  flushSync();
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  sessions.clear();
  const first = buildDetail('session-1', '会话一');
  const second = buildDetail('session-2', '会话二');
  sessions.set(first.session.id, first);
  sessions.set(second.session.id, second);

  mocks.getEnglishCoachHome.mockResolvedValue({
    recent: [first.session, second.session],
    lastSession: first
  });
  mocks.getEnglishCoachSession.mockImplementation(async (id: string) => sessions.get(id) ?? null);
  mocks.getLastEnglishCoachSession.mockResolvedValue(first);
  mocks.createEnglishCoachSession.mockRejectedValue(new Error('不应新建会话'));
  mocks.getEnglishCoachEvidenceProfile.mockResolvedValue(profile);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  clearEnglishCoachHandoff();
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

describe('English Coach session handoff on remount', () => {
  it('remounting EnglishView with the real component consumes a same-route handoff and opens the requested session', async () => {
    mountEnglish();
    await vi.waitFor(
      () => {
        flushSync();
        expect(document.querySelector('.coach-session-title')?.textContent).toContain('会话一');
      },
      { timeout: 3000 }
    );

    // Simulates App's same-route handoff: write fresh handoff, remount via key, verify workspace.
    writeEnglishCoachHandoff({
      articleId: 'english-coach-session',
      articleTitle: '英语 Coach',
      text: '恢复已有英语会话',
      sessionId: 'session-2'
    });
    expect(sessionStorage.getItem(ENGLISH_COACH_HANDOFF_KEY)).toBeTruthy();
    mountEnglish();

    expect(await waitForEnglishCoachWorkspace({ doc: document, timeoutMs: 2000 })).toBe(true);
    await vi.waitFor(
      () => {
        flushSync();
        expect(document.querySelector('.coach-session-title')?.textContent).toContain('会话二');
      },
      { timeout: 2000 }
    );
    expect(sessionStorage.getItem(ENGLISH_COACH_HANDOFF_KEY)).toBeNull();
  });

  it('consumes a same-route handoff via lo:english-coach-handoff without remounting EnglishView', async () => {
    mountEnglish();
    await vi.waitFor(
      () => {
        flushSync();
        expect(document.querySelector('.coach-session-title')?.textContent).toContain('会话一');
      },
      { timeout: 3000 }
    );

    const hostEl = document.querySelector('.coach-workspace');
    expect(hostEl).not.toBeNull();

    writeEnglishCoachHandoff({
      articleId: 'english-coach-session',
      articleTitle: '英语 Coach',
      text: '恢复已有英语会话',
      sessionId: 'session-2'
    });
    expect(requestEnglishCoachHandoff('session-2')).toBe(true);

    await vi.waitFor(
      () => {
        flushSync();
        expect(document.querySelector('.coach-session-title')?.textContent).toContain('会话二');
      },
      { timeout: 2000 }
    );
    expect(sessionStorage.getItem(ENGLISH_COACH_HANDOFF_KEY)).toBeNull();
    expect(document.querySelector('.coach-workspace')).toBe(hostEl);
  });

  it('reports failure and clears the handoff when the boot cannot open a workspace', async () => {
    mountEnglish();
    await vi.waitFor(
      () => {
        flushSync();
        expect(document.querySelector('.coach-session-title')?.textContent).toContain('会话一');
      },
      { timeout: 3000 }
    );

    // A stale session id falls back to createEnglishCoachSession, which is mocked to fail.
    writeEnglishCoachHandoff({
      articleId: 'english-coach-session',
      articleTitle: '英语 Coach',
      text: '恢复已有英语会话',
      sessionId: 'missing-session'
    });
    mountEnglish();
    await vi.waitFor(
      () => {
        flushSync();
        expect(sessionStorage.getItem(ENGLISH_COACH_HANDOFF_KEY)).toBeNull();
      },
      { timeout: 2000 }
    );
    expect(await waitForEnglishCoachWorkspace({ doc: document, timeoutMs: 120 })).toBe(false);
  });
});
