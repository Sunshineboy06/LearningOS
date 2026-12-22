import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { createArticle, updateProgress } from '../../lib';
import ReaderView from '../../views/ReaderView.svelte';

type FakeEntry = { target: Element; isIntersecting: boolean; boundingClientRect: DOMRect };

class FakeIntersectionObserver {
  callback: (entries: FakeEntry[], observer: FakeIntersectionObserver) => void;
  elements: Element[] = [];

  constructor(callback: (entries: FakeEntry[], observer: FakeIntersectionObserver) => void) {
    this.callback = callback;
  }

  observe(element: Element) {
    this.elements.push(element);
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

function rect(bottom = 200): DOMRect {
  return {
    left: 0,
    right: 500,
    top: bottom - 100,
    bottom,
    width: 500,
    height: 100,
    x: 0,
    y: bottom - 100,
    toJSON: () => ({})
  } as DOMRect;
}

let app: ReturnType<typeof mount> | null = null;
let scrollIntoViewSpy: ReturnType<typeof vi.fn>;
let scrollBySpy: ReturnType<typeof vi.fn>;
let scrollToSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  scrollIntoViewSpy = vi.fn();
  scrollBySpy = vi.fn();
  scrollToSpy = vi.fn();
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    value: scrollIntoViewSpy
  });
  Object.defineProperty(window, 'scrollBy', { configurable: true, value: scrollBySpy });
  Object.defineProperty(window, 'scrollTo', { configurable: true, value: scrollToSpy });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function makePagedArticle() {
  const blocks = Array.from({ length: 9 }, (_, i) => ({
    type: (i % 3 === 0 ? 'h2' : 'p') as 'h2' | 'p',
    text: `Section paragraph ${i + 1}. Continuous reading keeps the flow going without a forced page turn.`
  }));
  const pages = [
    { page: 1, text: blocks.slice(0, 3).map((b) => b.text).join('\n\n'), blocks: blocks.slice(0, 3) },
    { page: 2, text: blocks.slice(3, 6).map((b) => b.text).join('\n\n'), blocks: blocks.slice(3, 6) },
    { page: 3, text: blocks.slice(6, 9).map((b) => b.text).join('\n\n'), blocks: blocks.slice(6, 9) }
  ];
  return createArticle({ title: `分页长文 ${Math.random().toString(36).slice(2, 6)}`, kind: 'text', blocks }, { pages });
}

async function mountArticle(articleId: string, extra: Record<string, unknown> = {}) {
  app = mount(ReaderView, {
    target: document.body,
    props: {
      articleId,
      onBack: vi.fn(),
      onGoSettings: vi.fn(),
      ...extra
    }
  });
  flushSync();
  await vi.waitFor(() => expect(document.querySelector('.article-title')).not.toBeNull(), {
    timeout: 8000
  });
  flushSync();
}

function key(key: string) {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  flushSync();
}

describe('ReaderView direction semantics and continuous reading', () => {
  it('turns pages only with left/right keys and scrolls with up/down keys', async () => {
    const article = await makePagedArticle();
    await mountArticle(article.id);
    await vi.waitFor(() => expect(document.querySelector('.floating-page-bar')).not.toBeNull());

    const pageInput = () => document.querySelector<HTMLInputElement>('#floating-page-input')?.value;
    expect(pageInput()).toBe('1');

    key('ArrowRight');
    expect(pageInput()).toBe('2');
    expect(scrollIntoViewSpy).toHaveBeenCalled();

    scrollBySpy.mockClear();
    key('ArrowDown');
    expect(pageInput()).toBe('2');
    expect(scrollBySpy).toHaveBeenCalled();
    const downArg = scrollBySpy.mock.calls[0]?.[0] as { top: number };
    expect(downArg.top).toBeGreaterThan(0);

    scrollBySpy.mockClear();
    key('ArrowUp');
    expect(pageInput()).toBe('2');
    expect(scrollBySpy).toHaveBeenCalled();
    const upArg = scrollBySpy.mock.calls[0]?.[0] as { top: number };
    expect(upArg.top).toBeLessThan(0);

    key('ArrowLeft');
    expect(pageInput()).toBe('1');
    key('ArrowLeft');
    expect(pageInput()).toBe('1');

    key('ArrowRight');
    key('ArrowRight');
    expect(pageInput()).toBe('3');
    key('ArrowRight');
    expect(pageInput()).toBe('3');
  });

  it('supports horizontal wheel and touch swipes as page turns without hijacking vertical scroll', async () => {
    const article = await makePagedArticle();
    await mountArticle(article.id);
    await vi.waitFor(() => expect(document.querySelector('.floating-page-bar')).not.toBeNull());
    const root = document.querySelector<HTMLElement>('.reader-page')!;
    const pageInput = () => document.querySelector<HTMLInputElement>('#floating-page-input')?.value;

    const wheel = new WheelEvent('wheel', { deltaX: 120, deltaY: 2, bubbles: true, cancelable: true });
    root.dispatchEvent(wheel);
    flushSync();
    expect(pageInput()).toBe('2');

    // Vertical wheel is not intercepted or turned into a page flip.
    const vertical = new WheelEvent('wheel', { deltaY: 120, deltaX: 0, bubbles: true, cancelable: true });
    root.dispatchEvent(vertical);
    flushSync();
    expect(pageInput()).toBe('2');

    const touchEvent = (type: string, x: number, y: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true }) as Event & {
        touches: Array<{ clientX: number; clientY: number }>;
        changedTouches: Array<{ clientX: number; clientY: number }>;
      };
      const point = { clientX: x, clientY: y };
      event.touches = type === 'touchend' ? [] : [point];
      event.changedTouches = [point];
      root.dispatchEvent(event);
    };
    touchEvent('touchstart', 300, 200);
    touchEvent('touchend', 180, 205); // swipe left -> next page
    flushSync();
    expect(pageInput()).toBe('3');

    touchEvent('touchstart', 180, 200);
    touchEvent('touchend', 300, 205); // swipe right -> previous page
    flushSync();
    expect(pageInput()).toBe('2');
  });

  it('restores the saved reading position and updates the top progress bar', async () => {
    const article = await makePagedArticle();
    await updateProgress(article.id, 0.5);
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 3000
    });

    await mountArticle(article.id);

    await vi.waitFor(() => {
      expect(scrollToSpy).toHaveBeenCalled();
    });
    const restored = scrollToSpy.mock.calls.find((call) => {
      const arg = call[0] as { top?: number } | undefined;
      return typeof arg?.top === 'number';
    })?.[0] as { top: number; behavior?: string } | undefined;
    expect(restored?.top).toBe(Math.round(0.5 * (3000 - 768)));
    expect(restored?.behavior).toBe('instant');

    const progress = document.querySelector('[role="progressbar"]');
    expect(progress).not.toBeNull();
    await vi.waitFor(() => expect(progress?.getAttribute('aria-valuenow')).toBe('50'));

    const saved = JSON.parse(localStorage.getItem('lo.lastLearningLocation') || '{}');
    expect(saved.articleId).toBe(article.id);
    expect(saved.scrollProgress).toBe(0.5);
  });

  it('keeps the page bar and progress in sync with scrolling paginated text', async () => {
    const article = await makePagedArticle();
    await mountArticle(article.id);
    await vi.waitFor(() => expect(document.querySelector('.floating-page-bar')).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 30));
    flushSync();

    const blocks = Array.from(document.querySelectorAll<HTMLElement>('[data-block-index]'));
    expect(blocks.length).toBeGreaterThanOrEqual(9);
    // Only the middle page blocks are near the reading line after scrolling into page 2.
    for (const block of blocks) {
      const idx = Number(block.dataset.blockIndex);
      block.getBoundingClientRect = () => rect(idx >= 3 && idx < 6 ? 240 : idx < 3 ? -1000 : 2200);
    }
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 3000 });
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 900 });
    document.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('scroll'));

    await vi.waitFor(
      () => {
        // After scrolling, the page bar tucks into its compact sleeping pill; it still shows the synced page.
        const pill = document.querySelector('.floating-page-bar .sleeping-pill')?.textContent ?? '';
        const input = document.querySelector<HTMLInputElement>('#floating-page-input')?.value;
        expect(pill || input).toContain('2');
      },
      { timeout: 2000 }
    );
    const progress = document.querySelector('[role="progressbar"]');
    await vi.waitFor(() => expect(Number(progress?.getAttribute('aria-valuenow'))).toBeGreaterThan(0));
  });
});

describe('ReaderView compact chrome auto-hide', () => {
  it('tucks floating chrome into a reveal dot after scrolling and wakes on click, focus or edge hover', async () => {
    const article = await makePagedArticle();
    await mountArticle(article.id);
    await vi.waitFor(() => expect(localStorage.getItem('lo.lastLearningLocation')).not.toBeNull(), {
      timeout: 4000
    });
    flushSync();

    expect(document.querySelector('.reader-page.chrome-dormant')).toBeNull();
    Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, value: 300 });
    document.dispatchEvent(new Event('scroll'));
    flushSync();

    expect(document.querySelector('.reader-page.chrome-dormant')).not.toBeNull();
    const dot = document.querySelector<HTMLButtonElement>('.chrome-dot');
    expect(dot).not.toBeNull();
    expect(dot?.getAttribute('aria-label')).toBe('显示阅读工具');

    dot!.click();
    flushSync();
    expect(document.querySelector('.reader-page.chrome-dormant')).toBeNull();
    expect(document.querySelector('.chrome-dot')).toBeNull();

    // Scrolling again hides it; keyboard focus inside the dock wakes it.
    Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, value: 600 });
    document.dispatchEvent(new Event('scroll'));
    flushSync();
    expect(document.querySelector('.reader-page.chrome-dormant')).not.toBeNull();

    const dockButton = document.querySelector<HTMLButtonElement>('.reader-dock button');
    expect(dockButton).not.toBeNull();
    dockButton!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    flushSync();
    expect(document.querySelector('.reader-page.chrome-dormant')).toBeNull();
    dockButton!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    flushSync();

    // Scrolling again hides it; moving the pointer into the top reveal zone wakes it.
    Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, value: 900 });
    document.dispatchEvent(new Event('scroll'));
    flushSync();
    expect(document.querySelector('.reader-page.chrome-dormant')).not.toBeNull();

    window.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, clientX: 200, clientY: 12, pointerType: 'mouse' })
    );
    flushSync();
    expect(document.querySelector('.reader-page.chrome-dormant')).toBeNull();
  });

  it('makes the floating page bar compact while sleeping and wakes on hover', async () => {
    const article = await makePagedArticle();
    await mountArticle(article.id);
    await vi.waitFor(() => expect(document.querySelector('.floating-page-bar')).not.toBeNull());
    await vi.waitFor(() => expect(localStorage.getItem('lo.lastLearningLocation')).not.toBeNull(), {
      timeout: 4000
    });
    flushSync();

    Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, value: 400 });
    document.dispatchEvent(new Event('scroll'));
    flushSync();

    const bar = document.querySelector<HTMLElement>('.floating-page-bar')!;
    expect(bar.classList.contains('is-sleeping')).toBe(true);
    expect(bar.querySelector('.sleeping-pill')).not.toBeNull();
    expect(bar.querySelector('.nav-btn')).toBeNull();

    bar.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
    flushSync();
    expect(bar.classList.contains('is-sleeping')).toBe(false);
    expect(bar.querySelector('.nav-btn')).not.toBeNull();
  });
});

describe('ReaderView P2 reading interaction fixes', () => {
  function dispatchTouch(target: EventTarget, type: 'touchstart' | 'touchend', x: number, y: number) {
    const event = new Event(type, { bubbles: true, cancelable: true }) as Event & {
      touches: Array<{ clientX: number; clientY: number }>;
      changedTouches: Array<{ clientX: number; clientY: number }>;
    };
    const point = { clientX: x, clientY: y };
    event.touches = type === 'touchend' ? [] : [point];
    event.changedTouches = [point];
    target.dispatchEvent(event);
  }

  function pageInputValue(): string | undefined {
    return document.querySelector<HTMLInputElement>('#floating-page-input')?.value;
  }

  it('does not step past the first or last page on horizontal wheel or touch in text view', async () => {
    const article = await makePagedArticle();
    await mountArticle(article.id);
    await vi.waitFor(() => expect(document.querySelector('.floating-page-bar')).not.toBeNull());
    const root = document.querySelector<HTMLElement>('.reader-page')!;
    expect(pageInputValue()).toBe('1');

    const prevWheel = new WheelEvent('wheel', { deltaX: -120, deltaY: 2, bubbles: true, cancelable: true });
    root.dispatchEvent(prevWheel);
    flushSync();
    expect(prevWheel.defaultPrevented).toBe(false);
    expect(pageInputValue()).toBe('1');

    dispatchTouch(root, 'touchstart', 180, 200);
    dispatchTouch(root, 'touchend', 300, 205);
    flushSync();
    expect(pageInputValue()).toBe('1');

    key('ArrowRight');
    key('ArrowRight');
    expect(pageInputValue()).toBe('3');

    const nextWheel = new WheelEvent('wheel', { deltaX: 120, deltaY: 2, bubbles: true, cancelable: true });
    root.dispatchEvent(nextWheel);
    flushSync();
    expect(nextWheel.defaultPrevented).toBe(false);
    expect(pageInputValue()).toBe('3');

    dispatchTouch(root, 'touchstart', 300, 200);
    dispatchTouch(root, 'touchend', 180, 205);
    flushSync();
    expect(pageInputValue()).toBe('3');

    // Valid previous direction still turns the page.
    root.dispatchEvent(new WheelEvent('wheel', { deltaX: -120, deltaY: 2, bubbles: true, cancelable: true }));
    flushSync();
    expect(pageInputValue()).toBe('2');
  });

  it('ignores horizontal wheel and touch gestures from panels, sliders and code blocks', async () => {
    const article = await makePagedArticle();
    await mountArticle(article.id);
    await vi.waitFor(() => expect(document.querySelector('.floating-page-bar')).not.toBeNull());
    const root = document.querySelector<HTMLElement>('.reader-page')!;
    expect(pageInputValue()).toBe('1');

    const extras: HTMLElement[] = [];
    const makeTarget = (html: string) => {
      const wrapper = document.createElement('div');
      wrapper.innerHTML = html;
      root.appendChild(wrapper);
      extras.push(wrapper);
      return wrapper.firstElementChild as HTMLElement;
    };

    const targets: HTMLElement[] = [];
    for (const selector of [
      '.reader-topbar button',
      '.reader-dock button',
      '.floating-page-bar .nav-btn',
      '#floating-page-input'
    ]) {
      const el = root.querySelector<HTMLElement>(selector);
      if (el) targets.push(el);
    }
    targets.push(
      makeTarget('<div class="reader-chat-panel"><div class="chat-panel"><span>x</span></div></div>'),
      makeTarget('<div class="selection-toolbar"><span>x</span></div>'),
      makeTarget('<div class="word-card"><p>x</p></div>'),
      makeTarget('<div class="translation-card"><p>x</p></div>'),
      makeTarget('<div class="aligned-translation"><p>x</p></div>'),
      makeTarget('<section class="exercises-section"><div class="question">x</div></section>'),
      makeTarget('<div role="slider" tabindex="0">x</div>'),
      makeTarget('<pre><code>const answer = 42;</code></pre>'),
      makeTarget('<div contenteditable="true">editable</div>'),
      makeTarget('<div class="type-panel"><input type="range" /></div>')
    );
    expect(targets.length).toBeGreaterThan(4);

    for (const target of targets) {
      const wheel = new WheelEvent('wheel', { deltaX: 120, deltaY: 2, bubbles: true, cancelable: true });
      target.dispatchEvent(wheel);
      expect(wheel.defaultPrevented).toBe(false);
      dispatchTouch(target, 'touchstart', 300, 200);
      dispatchTouch(target, 'touchend', 180, 205);
    }
    flushSync();
    expect(pageInputValue()).toBe('1');

    // The article body itself still responds to horizontal wheel and touch.
    const paragraph = root.querySelector<HTMLElement>('.reader-block')!;
    const bodyWheel = new WheelEvent('wheel', { deltaX: 120, deltaY: 2, bubbles: true, cancelable: true });
    paragraph.dispatchEvent(bodyWheel);
    flushSync();
    expect(bodyWheel.defaultPrevented).toBe(true);
    expect(pageInputValue()).toBe('2');

    dispatchTouch(paragraph, 'touchstart', 300, 200);
    dispatchTouch(paragraph, 'touchend', 180, 205);
    flushSync();
    expect(pageInputValue()).toBe('3');

    for (const extra of extras) extra.remove();
  });

  it('leaves Shift+ArrowLeft/ArrowRight to selection instead of turning pages', async () => {
    const article = await makePagedArticle();
    await mountArticle(article.id);
    await vi.waitFor(() => expect(document.querySelector('.floating-page-bar')).not.toBeNull());
    expect(pageInputValue()).toBe('1');

    const shiftRight = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      shiftKey: true,
      bubbles: true,
      cancelable: true
    });
    document.body.dispatchEvent(shiftRight);
    flushSync();
    expect(shiftRight.defaultPrevented).toBe(false);
    expect(pageInputValue()).toBe('1');

    key('ArrowRight');
    expect(pageInputValue()).toBe('2');

    const shiftLeft = new KeyboardEvent('keydown', {
      key: 'ArrowLeft',
      shiftKey: true,
      bubbles: true,
      cancelable: true
    });
    document.body.dispatchEvent(shiftLeft);
    flushSync();
    expect(shiftLeft.defaultPrevented).toBe(false);
    expect(pageInputValue()).toBe('2');

    key('ArrowLeft');
    expect(pageInputValue()).toBe('1');
  });

  it('syncs the page bar to the restored page for paginated text', async () => {
    const article = await makePagedArticle();
    await updateProgress(article.id, 0.5);
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 3000
    });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
    const original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const el = this as HTMLElement;
      const rawIndex = el.dataset?.blockIndex;
      if (rawIndex !== undefined) {
        const idx = Number(rawIndex);
        if (idx >= 3 && idx < 6) return rect(300);
        return rect(idx < 3 ? -900 : 2300);
      }
      return original.call(this);
    };
    try {
      await mountArticle(article.id);
      await vi.waitFor(() => expect(document.querySelector('.floating-page-bar')).not.toBeNull());
      await vi.waitFor(
        () => {
          const input = pageInputValue();
          const pill = document.querySelector('.floating-page-bar .sleeping-pill')?.textContent ?? '';
          const current = Number(input ?? pill.replace(/[^0-9].*$/, ''));
          expect(current).toBe(2);
        },
        { timeout: 4000 }
      );
    } finally {
      Element.prototype.getBoundingClientRect = original;
    }
  });

  it('keeps focus inside chrome when waking the reveal dot or sleeping page pill and keeps focused chrome awake', async () => {
    const article = await makePagedArticle();
    await mountArticle(article.id);
    await vi.waitFor(() => expect(document.querySelector('.floating-page-bar')).not.toBeNull());
    await vi.waitFor(() => expect(localStorage.getItem('lo.lastLearningLocation')).not.toBeNull(), {
      timeout: 4000
    });
    flushSync();

    Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, value: 300 });
    document.dispatchEvent(new Event('scroll'));
    flushSync();
    expect(document.querySelector('.reader-page.chrome-dormant')).not.toBeNull();

    const dot = document.querySelector<HTMLButtonElement>('.chrome-dot');
    expect(dot).not.toBeNull();
    dot!.focus();
    flushSync();
    expect(document.activeElement).toBe(dot);

    // Scrolling while the reveal dot holds focus must keep it mounted and focused.
    Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, value: 340 });
    document.dispatchEvent(new Event('scroll'));
    flushSync();
    expect(document.querySelector('.chrome-dot')).not.toBeNull();
    expect(document.activeElement).toBe(dot);

    // Clicking the dot wakes the chrome and moves focus to a stable chrome control.
    dot!.click();
    flushSync();
    expect(document.querySelector('.reader-page.chrome-dormant')).toBeNull();
    const afterDot = document.activeElement as HTMLElement | null;
    expect(afterDot).not.toBeNull();
    expect(afterDot).not.toBe(document.body);
    expect(
      afterDot?.closest('.reader-topbar, .reader-dock, .floating-page-bar, .pdf-zoom-capsule')
    ).not.toBeNull();

    // Sleep the page bar again, then focus the sleeping pill: it is replaced by the full bar, so
    // focus must land on an equivalent control inside the bar rather than falling back to <body>.
    Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, value: 700 });
    document.dispatchEvent(new Event('scroll'));
    flushSync();
    expect(document.querySelector('.reader-page.chrome-dormant')).not.toBeNull();
    const pill = document.querySelector<HTMLButtonElement>('.floating-page-bar .sleeping-pill');
    expect(pill).not.toBeNull();
    pill!.focus();
    flushSync();
    const afterPill = document.activeElement as HTMLElement | null;
    expect(afterPill).not.toBe(document.body);
    expect(afterPill?.closest('.floating-page-bar')).not.toBeNull();

    // While the page bar holds focus, scrolling must not put it back to sleep.
    Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, value: 900 });
    document.dispatchEvent(new Event('scroll'));
    flushSync();
    expect(document.querySelector('.floating-page-bar')?.classList.contains('is-sleeping')).toBe(false);
    expect(document.activeElement?.closest('.floating-page-bar')).not.toBeNull();
  });
});
