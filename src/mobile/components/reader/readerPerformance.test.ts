import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushSync, mount, unmount, type Component } from 'svelte';
import MobileReaderShell from './MobileReaderShell.svelte';

interface FakeEntryInput {
  target: Element;
  isIntersecting: boolean;
  intersectionRatio?: number;
}

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  readonly callback: IntersectionObserverCallback;
  readonly options: IntersectionObserverInit | undefined;
  readonly observed: Element[] = [];
  disconnected = false;

  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.callback = callback;
    this.options = options;
    FakeIntersectionObserver.instances.push(this);
  }

  observe(target: Element) {
    this.observed.push(target);
  }

  unobserve(target: Element) {
    const index = this.observed.indexOf(target);
    if (index >= 0) this.observed.splice(index, 1);
  }

  disconnect() {
    this.disconnected = true;
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  trigger(inputs: FakeEntryInput[]) {
    const entries = inputs.map((input) => ({
      target: input.target,
      isIntersecting: input.isIntersecting,
      intersectionRatio: input.intersectionRatio ?? (input.isIntersecting ? 1 : 0)
    })) as unknown as IntersectionObserverEntry[];
    this.callback(entries, this as unknown as IntersectionObserver);
  }
}

function useFakeIntersectionObserver() {
  FakeIntersectionObserver.instances = [];
  globalThis.IntersectionObserver = FakeIntersectionObserver as unknown as typeof IntersectionObserver;
}

function lazyObserver(): FakeIntersectionObserver {
  const found = FakeIntersectionObserver.instances.find((observer) =>
    String(observer.options?.rootMargin ?? '').includes('600px')
  );
  if (!found) throw new Error('未创建近视口惰性分词观察器');
  return found;
}

let app: ReturnType<typeof mount> | null = null;
const originalIntersectionObserver = globalThis.IntersectionObserver;

function render(
  component: Component<any, any, any>,
  props: Record<string, unknown>
): HTMLDivElement {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  const target = document.createElement('div');
  document.body.appendChild(target);
  app = mount(component, { target, props });
  flushSync();
  return target;
}

afterEach(() => {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  globalThis.IntersectionObserver = originalIntersectionObserver;
  localStorage.clear();
});

describe('安卓阅读器性能回归', () => {
  it('纯文本单词使用事件委托 span，点击查词并只保留一个选中高亮', () => {
    const onSelectWord = vi.fn();
    const target = render(MobileReaderShell, {
      title: 'Delegated Words',
      paragraphs: ['Resilient learners keep going.'],
      resolveLookup: (word: string) => ({ word, definition: '有韧性的' }),
      onSelectWord
    });

    expect(target.querySelectorAll('button.m-reader-word')).toHaveLength(0);
    const words = Array.from(target.querySelectorAll<HTMLElement>('.m-reader-word'));
    expect(words.length).toBe(4);
    expect(words.every((node) => node.tagName === 'SPAN' && node.dataset.word === node.textContent)).toBe(
      true
    );

    const resilient = words.find((node) => node.textContent === 'Resilient')!;
    resilient.click();
    flushSync();
    expect(target.querySelector('.m-word-popover')?.textContent).toContain('有韧性的');
    expect(resilient.classList.contains('is-selected')).toBe(true);
    expect(onSelectWord).toHaveBeenCalledTimes(1);
    expect(onSelectWord.mock.calls[0][0]).toMatchObject({
      word: 'Resilient',
      context: 'Resilient learners keep going.',
      paragraphIndex: 0
    });

    const stage = target.querySelector<HTMLElement>('.m-reader-stage')!;
    stage.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 0 }));
    flushSync();
    expect(resilient.classList.contains('is-selected')).toBe(false);
    expect(target.querySelector('.m-word-popover')).toBeNull();
  });

  it('HTML 单词使用事件委托 span 并保留块上下文与段索引', () => {
    const onSelectWord = vi.fn();
    const target = render(MobileReaderShell, {
      title: 'HTML Delegated Words',
      paragraphs: ['Intro', 'Resilient learners keep going.', 'const keep = 1;'],
      html: '<p>Intro</p><p>Resilient learners keep going.</p><pre><code>const keep = 1;</code></pre>',
      resolveLookup: (word: string) => ({ word, definition: '有韧性的' }),
      onSelectWord
    });

    expect(target.querySelectorAll('button.m-reader-word')).toHaveLength(0);
    expect(target.querySelector('pre .m-reader-word')).toBeNull();
    const words = Array.from(target.querySelectorAll<HTMLElement>('.m-reader-word'));
    expect(words.length).toBeGreaterThan(0);
    const resilient = words.find((node) => node.textContent === 'Resilient')!;
    expect(resilient.tagName).toBe('SPAN');
    expect(resilient.dataset.word).toBe('Resilient');

    resilient.click();
    flushSync();
    expect(target.querySelector('.m-word-popover')?.textContent).toContain('有韧性的');
    expect(resilient.classList.contains('is-selected')).toBe(true);
    expect(onSelectWord).toHaveBeenCalledWith(
      expect.objectContaining({
        word: 'Resilient',
        paragraphIndex: 1,
        context: 'Resilient learners keep going.'
      })
    );
  });

  it('长纯文本仅在近视口段落生成词 span，滚动进入后按需补上', () => {
    useFakeIntersectionObserver();
    const paragraphs = Array.from(
      { length: 40 },
      (_, index) => `Paragraph ${index + 1} resilient learners keep going.`
    );
    const target = render(MobileReaderShell, {
      title: 'Long Plain Article',
      paragraphs
    });

    const observer = lazyObserver();
    expect(observer.observed.length).toBe(40);

    const first = target.querySelector<HTMLElement>('.m-reader-para[data-para-index="0"]')!;
    const far = target.querySelector<HTMLElement>('.m-reader-para[data-para-index="30"]')!;
    expect(first.textContent).toContain('Paragraph 1 resilient learners keep going.');
    expect(far.textContent).toContain('Paragraph 31 resilient learners keep going.');
    expect(first.querySelectorAll('.m-reader-word').length).toBeGreaterThan(0);
    expect(far.querySelectorAll('.m-reader-word')).toHaveLength(0);

    observer.trigger([{ target: first, isIntersecting: true }]);
    flushSync();
    expect(first.querySelectorAll('.m-reader-word').length).toBeGreaterThan(0);
    expect(far.querySelectorAll('.m-reader-word')).toHaveLength(0);
    expect(first.textContent).toBe('Paragraph 1 resilient learners keep going.');

    observer.trigger([{ target: far, isIntersecting: true }]);
    flushSync();
    expect(far.querySelectorAll('.m-reader-word').length).toBeGreaterThan(0);

    observer.trigger([{ target: first, isIntersecting: false }]);
    flushSync();
    expect(first.querySelectorAll('.m-reader-word')).toHaveLength(0);
    expect(first.textContent).toBe('Paragraph 1 resilient learners keep going.');
  });

  it('长 HTML 仅在近视口块生成词 span，仍可点击查词', () => {
    useFakeIntersectionObserver();
    const html = Array.from(
      { length: 30 },
      (_, index) => `<p>Block ${index + 1} resilient learners keep going.</p>`
    ).join('');
    const paragraphs = Array.from(
      { length: 30 },
      (_, index) => `Block ${index + 1} resilient learners keep going.`
    );
    const onSelectWord = vi.fn();
    const target = render(MobileReaderShell, {
      title: 'Long HTML Article',
      paragraphs,
      html,
      resolveLookup: (word: string) => ({ word, definition: '有韧性的' }),
      onSelectWord
    });

    const observer = lazyObserver();
    const first = target.querySelector<HTMLElement>('.m-html-block[data-para-index="0"]')!;
    const far = target.querySelector<HTMLElement>('.m-html-block[data-para-index="24"]')!;
    expect(first.querySelectorAll('.m-reader-word').length).toBeGreaterThan(0);
    expect(far.querySelectorAll('.m-reader-word')).toHaveLength(0);

    observer.trigger([{ target: first, isIntersecting: true }]);
    flushSync();
    expect(first.querySelectorAll('.m-reader-word').length).toBeGreaterThan(0);
    expect(far.querySelectorAll('.m-reader-word')).toHaveLength(0);

    const word = Array.from(first.querySelectorAll<HTMLElement>('.m-reader-word')).find(
      (node) => node.textContent === 'resilient'
    )!;
    word.click();
    flushSync();
    expect(target.querySelector('.m-word-popover')?.textContent).toContain('有韧性的');
    expect(word.classList.contains('is-selected')).toBe(true);
    expect(onSelectWord).toHaveBeenCalledWith(
      expect.objectContaining({
        word: 'resilient',
        paragraphIndex: 0,
        context: 'Block 1 resilient learners keep going.'
      })
    );

    observer.trigger([{ target: far, isIntersecting: true }]);
    flushSync();
    expect(far.querySelectorAll('.m-reader-word').length).toBeGreaterThan(0);
  });

  it('阅读器样式与 Android 壳包含降耗护栏', () => {
    const shell = readFileSync(
      resolve(process.cwd(), 'src/mobile/components/reader/MobileReaderShell.svelte'),
      'utf8'
    );
    const html = readFileSync(
      resolve(process.cwd(), 'src/mobile/components/reader/MobileHtmlReader.svelte'),
      'utf8'
    );
    const activity = readFileSync(
      resolve(
        process.cwd(),
        'android-shell/app/src/main/java/com/learningos/android/v2/MainActivity.kt'
      ),
      'utf8'
    );
    const manifest = readFileSync(
      resolve(process.cwd(), 'android-shell/app/src/main/AndroidManifest.xml'),
      'utf8'
    );

    expect(shell).not.toContain('mask-image');
    expect(html).not.toContain('mask-image');
    expect(shell).not.toMatch(/<button\s+type="button"\s+class="m-reader-word"/);
    expect(html).not.toMatch(/<button[\s\S]{0,160}m-reader-word/);
    expect(shell).toContain('content-visibility: auto');
    expect(shell).toContain('contain-intrinsic-size');
    expect(shell).toContain('overscroll-behavior: contain');
    expect(shell).toContain('visibility: hidden');
    expect(shell).toContain('user-select: text');
    expect(html).toContain('content-visibility: auto');
    expect(html).toContain('contain-intrinsic-size');
    expect(html).toContain('user-select: text');

    expect(activity).toContain('OVER_SCROLL_NEVER');
    expect(activity).toContain('setSupportZoom(false)');
    expect(activity).toContain('builtInZoomControls = false');
    expect(activity).toContain('displayZoomControls = false');
    expect(manifest).toContain('android:hardwareAccelerated="true"');
  });

  it('滚动进度按整数百分比更新，聚焦模式仍压暗非当前段', () => {
    const target = render(MobileReaderShell, {
      title: 'Progress Article',
      paragraphs: [
        ...Array.from({ length: 30 }, (_, index) => `Paragraph ${index + 1} resilient words.`)
      ]
    });
    const scroll = target.querySelector<HTMLElement>('.m-reader-scroll')!;
    Object.defineProperty(scroll, 'scrollHeight', { configurable: true, value: 2000 });
    Object.defineProperty(scroll, 'clientHeight', { configurable: true, value: 1000 });
    scroll.scrollTop = 500;
    scroll.dispatchEvent(new Event('scroll'));
    flushSync();
    const focusBall = target.querySelector<HTMLButtonElement>('.m-reader-focus-ball')!;
    expect(focusBall).not.toBeNull();
    expect(focusBall.getAttribute('aria-label')).toContain('已读 50%');
    expect(target.querySelector<HTMLElement>('.m-reader-progress-fill')!.style.transform).toBe(
      'scaleX(0.5)'
    );

    focusBall.click();
    flushSync();
    expect(focusBall.getAttribute('aria-pressed')).toBe('true');
    const paragraphs = Array.from(target.querySelectorAll<HTMLElement>('.m-reader-para'));
    expect(paragraphs[0].classList.contains('is-dimmed')).toBe(false);
    expect(paragraphs[1].classList.contains('is-dimmed')).toBe(true);
  });
});
