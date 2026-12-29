import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import ReadingPreferencesCard from './ReadingPreferencesCard.svelte';

let app: ReturnType<typeof mount> | null = null;

function render() {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(ReadingPreferencesCard, { target: document.body });
  flushSync();
  return document.body;
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('ReadingPreferencesCard', () => {
  it('writes the five font steps and three paper tones and restores them on remount', () => {
    let root = render();
    expect(root.textContent).toContain('阅读偏好');
    const sizes = [...root.querySelectorAll<HTMLButtonElement>('[data-reader-font]')];
    expect(sizes).toHaveLength(5);
    expect(sizes.map((button) => button.dataset.readerFont)).toEqual(['12.8', '16', '20', '25', '31.25']);
    expect(root.querySelectorAll('[data-reader-paper]')).toHaveLength(3);

    const large = root.querySelector<HTMLButtonElement>('[data-reader-font="25"]')!;
    large.click();
    flushSync();
    expect(localStorage.getItem('lo.readerFontSize')).toBe('25');
    expect(large.getAttribute('aria-pressed')).toBe('true');
    expect(root.textContent).toContain('字号已设为「大」25px');

    const sepia = root.querySelector<HTMLButtonElement>('[data-reader-paper="sepia"]')!;
    sepia.click();
    flushSync();
    expect(localStorage.getItem('lo.readerPaper')).toBe('sepia');
    expect(sepia.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('[data-reader-paper="sky"]')?.getAttribute('aria-pressed')).toBe('false');
    expect(root.textContent).toContain('羊皮纸');

    root = render();
    expect(root.querySelector('[data-reader-font="25"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('[data-reader-paper="sepia"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps an existing legacy font-size value readable and switches to a preset on click', () => {
    localStorage.setItem('lo.readerFontSize', '19');
    let root = render();
    expect(root.querySelectorAll('[aria-pressed="true"][data-reader-font]')).toHaveLength(0);
    const small = root.querySelector<HTMLButtonElement>('[data-reader-font="12.8"]')!;
    small.click();
    flushSync();
    expect(localStorage.getItem('lo.readerFontSize')).toBe('12.8');
    expect(small.getAttribute('aria-pressed')).toBe('true');
    root = render();
    expect(root.querySelector('[data-reader-font="12.8"]')?.getAttribute('aria-pressed')).toBe('true');
  });
});
