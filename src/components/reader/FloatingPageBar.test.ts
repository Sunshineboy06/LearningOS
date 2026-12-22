import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import FloatingPageBar from './FloatingPageBar.svelte';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

function mountBar(overrides: Record<string, unknown> = {}) {
  const onPageChange = vi.fn();
  const onWake = vi.fn();
  app = mount(FloatingPageBar, {
    target: document.body,
    props: {
      page: 1,
      pageCount: 3,
      onPageChange,
      onWake,
      sleeping: true,
      ...overrides
    }
  });
  flushSync();
  return { onPageChange, onWake };
}

function activeElementOrNull(): HTMLElement | null {
  return document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

describe('FloatingPageBar sleeping pill wake focus', () => {
  it('moves focus from the sleeping pill to the page input when focused', () => {
    const { onWake } = mountBar();
    const bar = document.querySelector<HTMLElement>('.floating-page-bar')!;
    expect(bar.classList.contains('is-sleeping')).toBe(true);
    const pill = bar.querySelector<HTMLButtonElement>('.sleeping-pill')!;
    expect(pill).not.toBeNull();

    pill.focus();
    flushSync();

    expect(onWake).toHaveBeenCalledTimes(1);
    expect(bar.classList.contains('is-sleeping')).toBe(false);
    expect(bar.querySelector('.sleeping-pill')).toBeNull();
    const active = activeElementOrNull();
    expect(active).not.toBeNull();
    expect(active).not.toBe(document.body);
    expect(active?.closest('.floating-page-bar')).not.toBeNull();
    expect(active?.id).toBe('floating-page-input');
  });

  it('moves focus from the sleeping pill to the page input when clicked', () => {
    const { onWake } = mountBar();
    const bar = document.querySelector<HTMLElement>('.floating-page-bar')!;
    const pill = bar.querySelector<HTMLButtonElement>('.sleeping-pill')!;

    pill.click();
    flushSync();

    expect(onWake).toHaveBeenCalledTimes(1);
    expect(bar.classList.contains('is-sleeping')).toBe(false);
    expect(bar.querySelector('.nav-btn')).not.toBeNull();
    const active = activeElementOrNull();
    expect(active).not.toBeNull();
    expect(active).not.toBe(document.body);
    expect(active?.closest('.floating-page-bar')).not.toBeNull();
    expect(active?.id).toBe('floating-page-input');
  });

  it('expands a collapsed sleeping pill and keeps focus inside the bar', () => {
    localStorage.setItem('lo.floatingPageBar', JSON.stringify({ x: null, y: null, collapsed: true }));
    const { onWake } = mountBar();
    const bar = document.querySelector<HTMLElement>('.floating-page-bar')!;
    expect(bar.classList.contains('is-collapsed')).toBe(true);
    const pill = bar.querySelector<HTMLButtonElement>('.sleeping-pill')!;

    pill.click();
    flushSync();

    expect(onWake).toHaveBeenCalledTimes(1);
    expect(bar.classList.contains('is-collapsed')).toBe(false);
    const active = activeElementOrNull();
    expect(active).not.toBeNull();
    expect(active).not.toBe(document.body);
    expect(active?.closest('.floating-page-bar')).not.toBeNull();
    expect(active?.id).toBe('floating-page-input');
  });
});
