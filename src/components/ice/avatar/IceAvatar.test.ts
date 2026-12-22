import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import type { IceStreamEvent } from '../../../lib';
import IceAvatar from './IceAvatar.svelte';
import {
  ICE_AVATAR_LABELS,
  ICE_AVATAR_STATES,
  applyIceStreamEventToAvatar,
  iceAvatarStateLabel,
  isNavigationStep,
  nextIceAvatarState,
  type IceAvatarVisualProps
} from './iceAvatarMachine';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

function mountAvatar(props: Record<string, unknown>) {
  app = mount(IceAvatar, { target: document.body, props });
  flushSync();
  return document.querySelector<HTMLElement>('[data-ice-avatar]')!;
}

describe('IceAvatar state machine', () => {
  it('moves through idle/thinking/tool/navigating/speaking/done/error/cancelled', () => {
    expect(nextIceAvatarState('idle', { type: 'send' })).toBe('thinking');
    expect(nextIceAvatarState('thinking', { type: 'thinking' })).toBe('thinking');
    expect(nextIceAvatarState('thinking', { type: 'step', step: { name: 'notes.create', status: 'running' } })).toBe('tool');
    expect(nextIceAvatarState('thinking', { type: 'step', step: { name: 'nav.open_lesson', status: 'running' } })).toBe('navigating');
    expect(nextIceAvatarState('tool', { type: 'step', step: { name: 'notes.create', status: 'done' } })).toBe('thinking');
    expect(nextIceAvatarState('navigating', { type: 'speaking' })).toBe('speaking');
    expect(nextIceAvatarState('speaking', { type: 'success' })).toBe('done');
    expect(nextIceAvatarState('speaking', { type: 'failure' })).toBe('error');
    expect(nextIceAvatarState('thinking', { type: 'stop' })).toBe('cancelled');
    expect(nextIceAvatarState('done', { type: 'reset' })).toBe('idle');
    expect(nextIceAvatarState('thinking', { type: 'navigate' })).toBe('navigating');
    expect(nextIceAvatarState('tool', { type: 'step', step: { name: 'notes.create', status: 'error' } })).toBe('error');
    expect(nextIceAvatarState('tool', { type: 'step', step: { name: 'notes.create', status: 'cancelled' } })).toBe('cancelled');
  });

  it('recognises navigation capabilities without inspecting natural language', () => {
    expect(isNavigationStep('nav.open_lesson')).toBe(true);
    expect(isNavigationStep('nav.open_today')).toBe(true);
    expect(isNavigationStep('ui.scroll')).toBe(true);
    expect(isNavigationStep('ui.focus')).toBe(true);
    expect(isNavigationStep('ui.open_panel')).toBe(true);
    expect(isNavigationStep('english.handoff_to_coach')).toBe(true);
    expect(isNavigationStep('english.open_coach')).toBe(true);
    expect(isNavigationStep('review.open_review')).toBe(true);
    expect(isNavigationStep('library.open_article')).toBe(true);
    expect(isNavigationStep('settings.open_section')).toBe(true);
    expect(isNavigationStep('exam.create_plan')).toBe(true);
    expect(isNavigationStep('notes.create')).toBe(false);
    expect(isNavigationStep('review.get_due')).toBe(false);
    expect(isNavigationStep('settings.get_status')).toBe(false);
    expect(isNavigationStep('library.open_browser')).toBe(false);
    expect(isNavigationStep('')).toBe(false);
  });

  it('keeps feedback-only ui effects out of the navigating state', () => {
    expect(isNavigationStep('ui.toast')).toBe(false);
    expect(isNavigationStep('ui.highlight')).toBe(false);
    expect(nextIceAvatarState('thinking', { type: 'step', step: { name: 'ui.toast', status: 'running' } })).toBe('tool');
    expect(nextIceAvatarState('thinking', { type: 'step', step: { name: 'ui.highlight', status: 'running' } })).toBe('tool');
    expect(nextIceAvatarState('thinking', { type: 'step', step: { name: 'review.open_review', status: 'running' } })).toBe('navigating');
    expect(nextIceAvatarState('thinking', { type: 'step', step: { name: 'library.open_article', status: 'running' } })).toBe('navigating');
    expect(nextIceAvatarState('thinking', { type: 'step', step: { name: 'settings.open_section', status: 'running' } })).toBe('navigating');
  });

  it('maps Ice stream events to avatar states', () => {
    const doneOk: IceStreamEvent = {
      type: 'done',
      result: { ok: true, content: '好', steps: [], metrics: { durationMs: 1, requests: 1, toolCalls: 0 } }
    };
    const doneFail: IceStreamEvent = {
      type: 'done',
      result: {
        ok: false,
        content: '',
        steps: [],
        metrics: { durationMs: 1, requests: 1, toolCalls: 0 },
        error: { ok: false, code: 'model_error', message: '失败', recoverable: true, suggestions: [] }
      }
    };
    expect(applyIceStreamEventToAvatar('thinking', { type: 'thinking' })).toBe('thinking');
    expect(applyIceStreamEventToAvatar('thinking', { type: 'delta', delta: '你' })).toBe('speaking');
    expect(
      applyIceStreamEventToAvatar('thinking', {
        type: 'step',
        step: { id: 's1', name: 'nav.open_lesson', title: '打开课堂', status: 'running' }
      })
    ).toBe('navigating');
    expect(applyIceStreamEventToAvatar('thinking', doneOk)).toBe('done');
    expect(applyIceStreamEventToAvatar('thinking', doneFail)).toBe('error');
    expect(
      applyIceStreamEventToAvatar('thinking', {
        type: 'error',
        error: { ok: false, code: 'network', message: '连接失败', recoverable: true, suggestions: [] }
      })
    ).toBe('error');
    expect(
      applyIceStreamEventToAvatar('thinking', {
        type: 'cancelled',
        error: { ok: false, code: 'cancelled', message: '已停止', recoverable: true, suggestions: [] }
      })
    ).toBe('cancelled');
  });

  it('labels every state in Simplified Chinese', () => {
    expect(new Set(ICE_AVATAR_STATES).size).toBe(8);
    for (const state of ICE_AVATAR_STATES) {
      expect(iceAvatarStateLabel(state).length).toBeGreaterThan(0);
      expect(ICE_AVATAR_LABELS[state]).toBeTruthy();
    }
  });
});

describe('IceAvatar component', () => {
  it('renders the Ice character portrait for every state with an accessible label', () => {
    for (const state of ICE_AVATAR_STATES) {
      const el = mountAvatar({ state });
      expect(el.getAttribute('data-state')).toBe(state);
      expect(el.getAttribute('role')).toBe('img');
      expect(el.getAttribute('aria-label')).toBe(`Ice · ${ICE_AVATAR_LABELS[state]}`);
      const portrait = el.querySelector<HTMLImageElement>('img.avatar-image');
      expect(portrait?.getAttribute('src')).toBe('./ice/ice-avatar.png');
      expect(el.querySelector('svg')).toBeNull();
      if (app) unmount(app);
      app = null;
      document.body.innerHTML = '';
    }
  });

  it('exposes state-specific cues (thinking dots, speaking bars, terminal badges)', () => {
    let el = mountAvatar({ state: 'thinking' });
    expect(el.querySelector('.avatar-dots')).not.toBeNull();
    expect(el.querySelector('.avatar-badge')).not.toBeNull();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    el = mountAvatar({ state: 'speaking' });
    expect(el.querySelector('.avatar-bars')).not.toBeNull();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    el = mountAvatar({ state: 'done' });
    expect(el.querySelector('.badge-mark')?.textContent).toBe('✓');

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    el = mountAvatar({ state: 'error' });
    expect(el.querySelector('.badge-mark')?.textContent).toBe('!');

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    el = mountAvatar({ state: 'cancelled' });
    expect(el.querySelector('.badge-mark')?.textContent).toBe('■');

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    el = mountAvatar({ state: 'idle' });
    expect(el.querySelector('.avatar-badge')).toBeNull();
  });

  it('supports a replaceable image and decorative/custom-name modes', () => {
    let el = mountAvatar({ state: 'idle', image: '/ice.png', imageAlt: 'Ice 形象' });
    const img = el.querySelector<HTMLImageElement>('img.avatar-image')!;
    expect(img.getAttribute('src')).toBe('/ice.png');
    expect(img.getAttribute('alt')).toBe('Ice 形象');

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    el = mountAvatar({ state: 'thinking', name: 'Coach', size: 40 });
    expect(el.getAttribute('aria-label')).toBe('Coach · 思考中');
    expect(el.getAttribute('style')).toContain('40px');

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    el = mountAvatar({ state: 'idle', decorative: true });
    expect(el.getAttribute('role')).toBeNull();
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.getAttribute('aria-label')).toBeNull();
  });

  it('supports a replacement visual snippet with state context and preserved accessibility', () => {
    const visual = createRawSnippet((ctx: () => IceAvatarVisualProps) => ({
      render: () => `<span data-custom-avatar="${ctx().state}">${ctx().name}:${ctx().size}</span>`
    }));
    const el = mountAvatar({ state: 'navigating', name: 'Ice', size: 36, visual });
    expect(el.getAttribute('data-state')).toBe('navigating');
    expect(el.getAttribute('aria-label')).toBe(`Ice · ${ICE_AVATAR_LABELS.navigating}`);
    const custom = el.querySelector<HTMLElement>('[data-custom-avatar]')!;
    expect(custom.getAttribute('data-custom-avatar')).toBe('navigating');
    expect(custom.textContent).toBe('Ice:36');
    expect(el.querySelector('.avatar-core')).toBeNull();
  });

  it('disables motion under prefers-reduced-motion', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/components/ice/avatar/IceAvatar.svelte'), 'utf8');
    expect(source).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(source).toMatch(/animation:\s*none\s*!important/);
  });
});
