import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { IceDeskStateView } from '../components/ice/desk/deskTauri';

const mocks = vi.hoisted(() => ({
  state: { hidden: false, petScale: 1, panelOpen: false } as IceDeskStateView,
  hiddenCalls: [] as boolean[],
  scaleCalls: [] as number[],
  failToggle: false,
  stateListener: null as ((state: IceDeskStateView) => void) | null
}));

vi.mock('../components/ice/desk/deskTauri', () => ({
  getIceDeskState: async () => mocks.state,
  setIceDeskHidden: async (hidden: boolean) => {
    mocks.hiddenCalls.push(hidden);
    if (mocks.failToggle) throw new Error('toggle failed');
    mocks.state = { ...mocks.state, hidden };
    return mocks.state;
  },
  setIceDeskPetScale: async (petScale: number) => {
    mocks.scaleCalls.push(petScale);
    mocks.state = { ...mocks.state, petScale };
    return mocks.state;
  },
  listenDeskState: async (handler: (state: IceDeskStateView) => void) => {
    mocks.stateListener = handler;
    return () => {
      if (mocks.stateListener === handler) mocks.stateListener = null;
    };
  }
}));

import IceAppearanceView from './IceAppearanceView.svelte';

let app: ReturnType<typeof mount> | null = null;

function setDesktopShell(enabled: boolean) {
  if (enabled) {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  } else {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
}

async function waitForListener() {
  await vi.waitFor(() => expect(mocks.stateListener).toBeTypeOf('function'), {
    timeout: 3000,
    interval: 10
  });
  flushSync();
}

function switchButton(): HTMLButtonElement {
  const node = document.querySelector<HTMLButtonElement>('[data-ice-visibility-toggle] button[role="switch"]');
  if (!node) throw new Error('找不到桌面显示开关');
  return node;
}

beforeEach(() => {
  localStorage.clear();
  mocks.state = { hidden: false, petScale: 1, panelOpen: false };
  mocks.hiddenCalls = [];
  mocks.scaleCalls = [];
  mocks.failToggle = false;
  mocks.stateListener = null;
  setDesktopShell(false);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  setDesktopShell(false);
});

describe('IceAppearanceView', () => {
  it('toggles desktop visibility, syncs external updates, rolls back errors, and changes scale', async () => {
    setDesktopShell(true);
    mocks.state = { hidden: true, petScale: 1, panelOpen: false };
    app = mount(IceAppearanceView, { target: document.body });
    flushSync();
    await waitForListener();

    const toggle = switchButton();
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(document.body.textContent).toContain('已隐藏');

    toggle.click();
    await vi.waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    expect(mocks.hiddenCalls).toEqual([false]);
    expect(document.body.textContent).toContain('桌面显示中');

    mocks.stateListener?.({ hidden: true, petScale: 1.25, panelOpen: false });
    flushSync();
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    mocks.failToggle = true;
    toggle.click();
    await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toContain('切换 Ice 形象显示状态失败'));
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    const slider = document.querySelector<HTMLInputElement>('.scale-slider')!;
    expect(slider).not.toBeNull();
    slider.value = '1.37';
    slider.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    await vi.waitFor(() => expect(mocks.scaleCalls).toEqual([1.37]));
    expect(document.querySelector('[data-pet-scale-value]')?.textContent).toBe('137%');

    const resetBtn = document.querySelector<HTMLButtonElement>('.scale-reset')!;
    expect(resetBtn.disabled).toBe(false);
    resetBtn.click();
    flushSync();
    await vi.waitFor(() => expect(mocks.scaleCalls).toEqual([1.37, 1]));
    expect(document.querySelector('[data-pet-scale-value]')?.textContent).toBe('100%');
  });

  it('displays all five skins and persists user selection in the appearance page', () => {
    setDesktopShell(true);
    app = mount(IceAppearanceView, { target: document.body });
    flushSync();

    const cards = Array.from(document.querySelectorAll<HTMLButtonElement>('.skin-card'));
    expect(cards.map((c) => c.querySelector('.skin-name')?.textContent?.trim())).toEqual([
      '云朵奶娃',
      '小熊冰',
      '企鹅冰',
      '樱花冰',
      '太空冰'
    ]);
    expect(cards[0].getAttribute('aria-pressed')).toBe('true');

    cards[3].click();
    flushSync();
    expect(cards[3].getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('lo.ice.pet.skin')).toBe('sakura');
    expect(document.querySelector('.status-skin-name')?.textContent).toBe('樱花冰');
  });

  it('starts a single stage performance only on a different selection', () => {
    app = mount(IceAppearanceView, { target: document.body });
    flushSync();
    const cards = document.querySelectorAll<HTMLButtonElement>('.skin-card');
    const stage = () => document.querySelector('.display canvas');
    expect(stage()).toBeNull();
    for (const index of [1, 2, 3, 4, 0]) {
      const before = stage();
      cards[index].click();
      flushSync();
      const next = stage();
      expect(next?.getAttribute('data-performance')).toBe(['cloud','bear','penguin','sakura','space'][index]);
      expect(next).not.toBe(before);
      cards[index].click();
      flushSync();
      expect(stage()).toBe(next);
    }
    expect(document.querySelectorAll('canvas')).toHaveLength(1);
  });

  it('keeps a static portrait with reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    try {
      app = mount(IceAppearanceView, { target: document.body });
      flushSync();
      document.querySelector<HTMLButtonElement>('.skin-card.bear')!.click();
      flushSync();
      expect(document.querySelector('.display canvas')).toBeNull();
      expect(document.querySelector('.display img')?.getAttribute('src')).toContain('bear.webp');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('still allows browsing and choosing skins in plain browser mode with desktop switch disabled', () => {
    app = mount(IceAppearanceView, { target: document.body });
    flushSync();

    const toggle = switchButton();
    expect(toggle.disabled).toBe(true);
    expect(document.body.textContent).toContain('仅桌面端可悬浮显示');

    const cards = Array.from(document.querySelectorAll<HTMLButtonElement>('.skin-card'));
    cards[2].click();
    flushSync();
    expect(localStorage.getItem('lo.ice.pet.skin')).toBe('penguin');
  });

  it('cues each outfit clip, previews voice, and stays silent when muted', () => {
    const played: string[] = [];
    class FakeAudio {
      src: string;
      paused = true;
      currentTime = 0;
      preload = '';
      onplay: (() => void) | null = null;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(src: string) {
        this.src = src;
        played.push(src);
      }
      play() {
        this.paused = false;
        this.onplay?.();
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    }
    vi.stubGlobal('Audio', FakeAudio);
    try {
      const cues: string[] = [];
      const onCue = (event: Event) => cues.push(...((event as CustomEvent<string[]>).detail ?? []));
      window.addEventListener('lo:ice-cue', onCue);
      app = mount(IceAppearanceView, { target: document.body });
      flushSync();
      expect(cues).toEqual(['intro_06']);

      const cards = document.querySelectorAll<HTMLButtonElement>('.skin-card');
      cards[1].click();
      flushSync();
      expect(cues).toEqual(expect.arrayContaining(['look_02', 'look_07', 'intro_07']));
      cues.length = 0;
      cards[1].click();
      flushSync();
      expect(cues).toEqual(expect.arrayContaining(['look_06', 'intro_08']));
      window.removeEventListener('lo:ice-cue', onCue);

      const preview = document.querySelector<HTMLButtonElement>('.voice-controls .btn');
      expect(preview?.disabled).toBe(false);
      preview?.click();
      expect(played.some((src) => src.includes('/ice/voice/look_08.ogg'))).toBe(true);

      const voiceSwitch = document.querySelector<HTMLButtonElement>('.voice-controls button[role="switch"]')!;
      voiceSwitch.click();
      flushSync();
      expect(localStorage.getItem('lo.ice.voice.muted')).toBe('1');
      expect(preview?.disabled).toBe(true);
      voiceSwitch.click();
      flushSync();
      expect(localStorage.getItem('lo.ice.voice.muted')).toBe('0');
      expect(preview?.disabled).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
