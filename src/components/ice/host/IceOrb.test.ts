import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import IceOrb from './IceOrb.svelte';
import type { IceOrbVisualProps } from './types';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('IceOrb visual seam', () => {
  it('replaces the default visual while keeping the interactive button shell', () => {
    const onToggle = vi.fn();
    const visual = createRawSnippet((ctx: () => IceOrbVisualProps) => ({
      render: () => `<span data-custom-orb="${ctx().phase}:${ctx().stepLabel}">art</span>`
    }));
    app = mount(IceOrb, {
      target: document.body,
      props: {
        open: false,
        phase: 'running',
        stepLabel: '打开课堂',
        stepIndex: 1,
        stepCount: 2,
        side: 'right',
        top: 120,
        onToggle,
        onPositionCommit: vi.fn(),
        onOpenDetails: vi.fn(),
        visual
      }
    });
    flushSync();
    const button = document.querySelector<HTMLButtonElement>('[data-ice-orb]')!;
    expect(button.getAttribute('aria-label')).toContain('第 1 步');
    expect(button.getAttribute('data-step-phase')).toBe('running');
    expect(button.querySelector('[data-custom-orb]')?.getAttribute('data-custom-orb')).toBe('running:打开课堂');
    expect(button.querySelector('.ice-orb-ring')).toBeNull();
    expect(button.querySelector('.ice-orb-icon')).toBeNull();
    button.click();
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('hides the orb when suppressed while idle and closed', () => {
    app = mount(IceOrb, {
      target: document.body,
      props: {
        open: false,
        phase: 'idle',
        stepLabel: '',
        stepIndex: 0,
        stepCount: 0,
        side: 'right',
        top: 120,
        suppressed: true,
        onToggle: vi.fn(),
        onPositionCommit: vi.fn(),
        onOpenDetails: vi.fn()
      }
    });
    flushSync();
    const button = document.querySelector<HTMLButtonElement>('[data-ice-orb]')!;
    expect(button.hidden).toBe(true);
    expect(button.classList.contains('is-suppressed')).toBe(true);
    expect(button.getAttribute('aria-hidden')).toBe('true');
  });
});
