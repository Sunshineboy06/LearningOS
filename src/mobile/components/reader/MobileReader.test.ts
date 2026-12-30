import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import MobileReaderShell, {
  tokenizeReaderParagraph,
  type ReaderWordSelection
} from './MobileReaderShell.svelte';
import MobileWordLookupPopover from './MobileWordLookupPopover.svelte';
import MobileReaderTabs from './MobileReaderTabs.svelte';
import MobileSplitReader, {
  MAX_ACTIVE_READERS,
  resolveSplitArticleModality,
  touchReaderLru,
  type SplitArticle
} from './MobileSplitReader.svelte';
import MobilePdfCanvas, {
  MOBILE_PDF_ZOOM_MAX,
  MOBILE_PDF_ZOOM_MIN,
  PDF_SPREAD_MIN_WIDTH,
  PDF_VIRTUAL_RADIUS,
  canUsePdfSpread,
  clampMobilePdfZoom,
  computeMobilePdfLayout,
  computeMobilePdfProgress,
  computePdfSpreadRows,
  computeSpreadVirtualPages,
  computeVirtualPdfPages,
  computeVirtualPdfWindow,
  pdfSpreadRowForPage
} from './MobilePdfCanvas.svelte';
import MobileImageCanvas, {
  MOBILE_IMAGE_ZOOM_MAX,
  MOBILE_IMAGE_ZOOM_MIN,
  clampMobileImageZoom
} from './MobileImageCanvas.svelte';
import { computeSafeFloatingPosition } from '../../theme/motion';
import { androidBridge } from '../../bridge';

const pdfMocks = vi.hoisted(() => {
  const page = {
    getViewport: vi.fn(({ scale }: { scale: number }) => ({
      width: 600 * scale,
      height: 800 * scale
    })),
    render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
    cleanup: vi.fn()
  };
  const doc = {
    numPages: 5,
    getPage: vi.fn(async () => page),
    destroy: vi.fn(async () => {})
  };
  const loadingTask = {
    promise: Promise.resolve(doc),
    destroy: vi.fn(async () => {})
  };
  return {
    page,
    doc,
    loadingTask,
    getDocument: vi.fn((_options?: Record<string, unknown>) => loadingTask)
  };
});

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: pdfMocks.getDocument
}));
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({
  default: '/mock-mobile-pdf.worker.mjs'
}));

let app: ReturnType<typeof mount> | null = null;
const hapticCalls: string[] = [];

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

function buttonByText(root: ParentNode, text: string): HTMLButtonElement {
  const button = [...root.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
    node.textContent?.includes(text)
  );
  if (!button) throw new Error(`未找到按钮：${text}`);
  return button;
}

function mockDomSelection(container: Element, selectedText: string, top = 260) {
  const removeAllRanges = vi.fn();
  const range = {
    startContainer: container,
    endContainer: container,
    toString: () => selectedText,
    getBoundingClientRect: () => ({
      left: 100,
      top,
      width: 160,
      height: 24,
      right: 260,
      bottom: top + 24,
      x: 100,
      y: top,
      toJSON: () => ({})
    })
  };
  const fakeSelection = {
    rangeCount: 1,
    isCollapsed: false,
    toString: () => selectedText,
    getRangeAt: () => range,
    removeAllRanges
  };
  vi.spyOn(window, 'getSelection').mockReturnValue(fakeSelection as unknown as Selection);
  return { removeAllRanges };
}

function buildArticles(): SplitArticle[] {
  return [
    { id: 'a', title: 'Article A', paragraphs: ['Alpha first paragraph.', 'Alpha second paragraph.'] },
    { id: 'b', title: 'Article B', paragraphs: ['Beta first paragraph.'] },
    { id: 'c', title: 'Article C', paragraphs: ['Gamma first paragraph.'] },
    { id: 'd', title: 'Article D', paragraphs: ['Delta first paragraph.'] }
  ];
}

const urlStatics = URL as unknown as Record<string, unknown>;
const originalCreateObjectURL = urlStatics.createObjectURL;
const originalRevokeObjectURL = urlStatics.revokeObjectURL;
let createObjectURLMock: ReturnType<typeof vi.fn>;
let revokeObjectURLMock: ReturnType<typeof vi.fn>;
let objectUrlSeq = 0;

function makePdfBlob(): Blob {
  return new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'application/pdf' });
}

function makeImageBlob(): Blob {
  return new Blob([new Uint8Array([5, 6, 7, 8])], { type: 'image/png' });
}

interface FakeResizeEntry {
  target: Element;
  contentRect: { width: number; height: number };
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  callback: (entries: FakeResizeEntry[], observer: FakeResizeObserver) => void;
  targets = new Set<Element>();

  constructor(callback: (entries: FakeResizeEntry[], observer: FakeResizeObserver) => void) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(target: Element) {
    this.targets.add(target);
  }

  unobserve(target: Element) {
    this.targets.delete(target);
  }

  disconnect() {
    this.targets.clear();
  }

  emit(width: number, height = 844) {
    if (this.targets.size === 0) return;
    const entries = [...this.targets].map((target) => ({
      target,
      contentRect: { width, height }
    }));
    this.callback(entries, this);
  }
}

function dispatchTouch(
  target: EventTarget,
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  points: Array<{ x: number; y: number }>
) {
  const event = new Event(type, { bubbles: true, cancelable: true }) as Event & {
    touches: Array<{ clientX: number; clientY: number }>;
    changedTouches: Array<{ clientX: number; clientY: number }>;
  };
  const list = points.map((point) => ({ clientX: point.x, clientY: point.y }));
  event.touches = type === 'touchend' || type === 'touchcancel' ? [] : list;
  event.changedTouches = list;
  target.dispatchEvent(event);
}

beforeEach(() => {
  hapticCalls.length = 0;
  localStorage.clear();
  objectUrlSeq = 0;
  createObjectURLMock = vi.fn(() => `blob:mock-object-${++objectUrlSeq}`);
  revokeObjectURLMock = vi.fn();
  urlStatics.createObjectURL = createObjectURLMock;
  urlStatics.revokeObjectURL = revokeObjectURLMock;
  FakeResizeObserver.instances = [];
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  pdfMocks.doc.numPages = 5;
  pdfMocks.getDocument.mockClear();
  pdfMocks.page.getViewport.mockClear();
  pdfMocks.page.render.mockClear();
  pdfMocks.page.cleanup.mockClear();
  pdfMocks.doc.getPage.mockClear();
  pdfMocks.loadingTask.destroy.mockClear();
  if (typeof HTMLCanvasElement !== 'undefined') {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      fillStyle: '',
      fillRect: vi.fn()
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  }
  window.__LO_ANDROID__ = {
    haptic: (pattern: string) => {
      hapticCalls.push(pattern);
    }
  };
});

afterEach(() => {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  localStorage.clear();
  delete window.__LO_ANDROID__;
  if (originalCreateObjectURL === undefined) delete urlStatics.createObjectURL;
  else urlStatics.createObjectURL = originalCreateObjectURL;
  if (originalRevokeObjectURL === undefined) delete urlStatics.revokeObjectURL;
  else urlStatics.revokeObjectURL = originalRevokeObjectURL;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('MobileReaderShell', () => {
  it('中西混排只在无空格边界留白，不改正文或查词内容', () => {
    const target = render(MobileReaderShell, { title: '混排', paragraphs: ['第3章学习AI模型，使用 PDF 文件'] });
    expect(target.querySelectorAll('.m-reader-word.space-before.space-after')).toHaveLength(2);
    expect(target.querySelector('.m-reader-para')?.textContent).toBe('第3章学习AI模型，使用 PDF 文件');
  });

  it('阅读页不显示段落检索与伴学栏，点词直接显示释义浮卡', () => {
    const target = render(MobileReaderShell, {
      formFactor: 'tablet-landscape',
      title: 'Book',
      paragraphs: ['One', 'Two'],
      resolveLookup: (word: string) => ({ word, phonetic: '/wʌn/', definition: '一' })
    });
    expect(target.querySelector('[data-region="study-rail"]')).toBeNull();
    expect(target.querySelector('[data-action="toggle-rail"]')).toBeNull();
    expect(target.querySelector('.m-reader-para-toggle')).toBeNull();
    expect(target.querySelector('[data-find-paragraph]')).toBeNull();

    const wordButton = Array.from(target.querySelectorAll<HTMLButtonElement>('.m-reader-word')).find(
      (node) => node.textContent === 'One'
    )!;
    wordButton.click();
    flushSync();
    expect(target.querySelector('.m-word-popover')?.textContent).toContain('一');
  });

  it('renders paragraphs as plain text nodes without injecting HTML', () => {
    const target = render(MobileReaderShell, {
      title: 'Safe Article',
      paragraphs: ['Before <img src=x onerror=alert(1)> and <script>alert(1)</script> after']
    });

    expect(target.querySelector('script')).toBeNull();
    expect(target.querySelector('img')).toBeNull();
    expect(target.querySelector('.m-reader-para')?.textContent).toBe(
      'Before <img src=x onerror=alert(1)> and <script>alert(1)</script> after'
    );
    expect(tokenizeReaderParagraph('hello-world 2026').filter((t) => t.isWord).map((t) => t.text)).toEqual([
      'hello-world',
      '2026'
    ]);
  });

  it('toggles chrome on center tap and auto-hides it on scroll with a scaleX progress bar', () => {
    const target = render(MobileReaderShell, {
      title: 'Scroll Article',
      paragraphs: ['First paragraph.', 'Second paragraph.', 'Third paragraph.']
    });
    const shell = target.querySelector<HTMLElement>('.m-reader-shell')!;
    const stage = target.querySelector<HTMLElement>('.m-reader-stage')!;
    const scroll = target.querySelector<HTMLElement>('.m-reader-scroll')!;

    expect(shell.classList.contains('is-chrome-hidden')).toBe(false);

    stage.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 0 }));
    flushSync();
    expect(shell.classList.contains('is-chrome-hidden')).toBe(true);
    expect(hapticCalls).toContain('selection');

    stage.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 0 }));
    flushSync();
    expect(shell.classList.contains('is-chrome-hidden')).toBe(false);

    Object.defineProperty(scroll, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(scroll, 'clientHeight', { configurable: true, value: 500 });
    scroll.scrollTop = 250;
    scroll.dispatchEvent(new Event('scroll'));
    flushSync();

    expect(shell.classList.contains('is-chrome-hidden')).toBe(true);
    const fill = target.querySelector<HTMLElement>('.m-reader-progress-fill')!;
    expect(fill.style.transform).toBe('scaleX(0.5)');

    scroll.scrollTop = 210;
    scroll.dispatchEvent(new Event('scroll'));
    flushSync();
    expect(shell.classList.contains('is-chrome-hidden')).toBe(false);

    scroll.scrollTop = 240;
    scroll.dispatchEvent(new Event('scroll'));
    flushSync();
    expect(shell.classList.contains('is-chrome-hidden')).toBe(true);
  });

  it('dims non-focused paragraphs in focus mode and toggles fit width', () => {
    const target = render(MobileReaderShell, {
      title: 'Focus Article',
      paragraphs: ['Alpha beta.', 'Gamma delta.', 'Epsilon zeta.']
    });
    const paragraphs = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.m-reader-para'));

    expect(paragraphs().every((p) => !p.classList.contains('is-dimmed'))).toBe(true);

    const focusSwitch = target.querySelector<HTMLButtonElement>('.m-reader-focus-ball')!;
    expect(focusSwitch.getAttribute('aria-pressed')).toBe('false');
    expect(focusSwitch.textContent?.trim()).toBe('');
    focusSwitch.click();
    flushSync();

    expect(focusSwitch.getAttribute('aria-pressed')).toBe('true');
    expect(paragraphs()[0].classList.contains('is-dimmed')).toBe(false);
    expect(paragraphs()[1].classList.contains('is-dimmed')).toBe(true);
    expect(paragraphs()[2].classList.contains('is-dimmed')).toBe(true);
    expect(target.querySelector('.m-reader-shell')?.classList.contains('is-focus')).toBe(true);
    expect(localStorage.getItem('lo.mobile.reader.focus.v1')).toBe('1');
    expect(hapticCalls).toContain('toggle');

    const fitButton = target.querySelector<HTMLButtonElement>('.m-reader-fit-toggle')!;
    expect(fitButton.getAttribute('aria-pressed')).toBe('false');
    fitButton.click();
    flushSync();
    expect(fitButton.getAttribute('aria-pressed')).toBe('true');
    expect(target.querySelector('.m-reader-shell')?.classList.contains('is-fit-width')).toBe(true);
    expect(localStorage.getItem('lo.mobile.reader.fit.v1')).toBe('1');
  });

  it('opens the word lookup popover on word tap and only forwards Ice questions on ask', () => {
    const onAskIce = vi.fn();
    const onSelectWord = vi.fn<(selection: ReaderWordSelection | null) => void>();
    const target = render(MobileReaderShell, {
      title: 'Lookup Article',
      paragraphs: ['Resilient learners keep going.'],
      resolveLookup: (word: string) => ({ word, phonetic: '/rɪˈzɪliənt/', definition: '有韧性的' }),
      onAskIce,
      onSelectWord
    });

    const wordButton = Array.from(target.querySelectorAll<HTMLButtonElement>('.m-reader-word')).find(
      (node) => node.textContent === 'Resilient'
    )!;
    wordButton.click();
    flushSync();

    expect(hapticCalls).toContain('selection');
    expect(onSelectWord).toHaveBeenCalledTimes(1);
    const popover = target.querySelector('.m-word-popover');
    expect(popover).not.toBeNull();
    expect(popover?.textContent).toContain('有韧性的');
    expect(onAskIce).not.toHaveBeenCalled();

    buttonByText(popover!, '向 Ice 提问').click();
    flushSync();
    expect(onAskIce).toHaveBeenCalledTimes(1);
    expect(onAskIce.mock.calls[0][0].word).toBe('Resilient');
    expect(onAskIce.mock.calls[0][1].context).toBe('Resilient learners keep going.');
  });

  it('平板横屏点词直接弹出释义浮卡，可朗读、加入生词本并向 Ice 提问', () => {
    const onAskIce = vi.fn();
    const onSpeakWord = vi.fn();
    const onToggleVocab = vi.fn();
    const target = render(MobileReaderShell, {
      title: 'Lookup Sheet',
      formFactor: 'tablet-landscape',
      paragraphs: ['Resilient learners keep going.', 'Confusion becomes a doorway.'],
      resolveLookup: (word: string) => ({ word, phonetic: '/rɪˈzɪliənt/', definition: '有韧性的' }),
      onAskIce,
      onSpeakWord,
      onToggleVocab
    });

    expect(target.querySelector('[data-region="study-rail"]')).toBeNull();
    expect(target.querySelector('[data-action="toggle-rail"]')).toBeNull();
    expect(target.querySelector('.m-reader-para-toggle')).toBeNull();

    const wordButton = Array.from(target.querySelectorAll<HTMLButtonElement>('.m-reader-word')).find(
      (node) => node.textContent === 'Resilient'
    )!;
    wordButton.click();
    flushSync();

    const popover = target.querySelector('.m-word-popover');
    expect(popover).not.toBeNull();
    expect(popover?.textContent).toContain('Resilient');
    expect(popover?.textContent).toContain('/rɪˈzɪliənt/');
    expect(popover?.textContent).toContain('有韧性的');

    target.querySelector<HTMLButtonElement>('.m-word-speak')!.click();
    flushSync();
    expect(onSpeakWord).toHaveBeenCalledWith('Resilient');

    buttonByText(popover!, '加入生词本').click();
    flushSync();
    expect(onToggleVocab).toHaveBeenCalledWith('Resilient', true);

    buttonByText(popover!, '向 Ice 提问').click();
    flushSync();
    expect(onAskIce).toHaveBeenCalledTimes(1);
    expect(onAskIce.mock.calls[0][0].label).toBe('查词：Resilient');
    expect(onAskIce.mock.calls[0][0].prompt).toContain('Resilient learners keep going.');
    expect(onAskIce.mock.calls[0][1].context).toBe('Resilient learners keep going.');

    target.querySelector<HTMLButtonElement>('.m-word-close')!.click();
    flushSync();
    expect(target.querySelector('.m-word-popover')).toBeNull();
  });

  it('选中纯文本段落时浮现向 Ice 提问按钮，点击后带选中文字与段落上下文提问', () => {
    const onAskIce = vi.fn();
    const target = render(MobileReaderShell, {
      title: 'Selection Article',
      paragraphs: ['Resilient learners keep going.', 'Second paragraph.'],
      resolveLookup: (word: string) => ({ word, definition: '有韧性的' }),
      onAskIce
    });

    const para = target.querySelector<HTMLElement>('.m-reader-para')!;
    const { removeAllRanges } = mockDomSelection(para, 'learners keep going');
    document.dispatchEvent(new Event('selectionchange'));
    flushSync();

    const askButton = target.querySelector<HTMLButtonElement>('[data-action="ask-ice-selection"]');
    expect(askButton).not.toBeNull();
    expect(askButton?.textContent).toContain('向 Ice 提问');
    expect(askButton?.dataset.placement).toBe('bottom');
    expect(target.querySelector('.m-word-popover')).toBeNull();

    // 已选中文字时点单词不应误开查词浮卡。
    const wordButton = Array.from(target.querySelectorAll<HTMLButtonElement>('.m-reader-word')).find(
      (node) => node.textContent === 'Resilient'
    )!;
    wordButton.click();
    flushSync();
    expect(target.querySelector('.m-word-popover')).toBeNull();

    askButton!.click();
    flushSync();
    expect(hapticCalls).toContain('tap');
    expect(onAskIce).toHaveBeenCalledTimes(1);
    const ctx = onAskIce.mock.calls[0][0];
    expect(ctx.label).toBe('选中文字提问');
    expect(ctx.quote).toBe('learners keep going');
    expect(ctx.prompt).toContain('learners keep going');
    expect(ctx.prompt).toContain('Resilient learners keep going.');
    expect(onAskIce.mock.calls[0][1]).toMatchObject({
      paragraphIndex: 0,
      context: 'Resilient learners keep going.'
    });
    expect(removeAllRanges).toHaveBeenCalled();
    expect(target.querySelector('[data-action="ask-ice-selection"]')).toBeNull();
  });

  it('原生端选字提问浮钮远离选区：靠近屏幕底部时移到顶部，避免被系统选择菜单遮挡', () => {
    const target = render(MobileReaderShell, {
      title: 'Edge Selection',
      paragraphs: ['Bottom paragraph selection.'],
      onAskIce: vi.fn()
    });
    const para = target.querySelector<HTMLElement>('.m-reader-para')!;
    mockDomSelection(para, 'selection', window.innerHeight - 80);
    document.dispatchEvent(new Event('selectionchange'));
    flushSync();

    const askButton = target.querySelector<HTMLButtonElement>('[data-action="ask-ice-selection"]');
    expect(askButton).not.toBeNull();
    expect(askButton?.dataset.placement).toBe('top');
    expect(parseFloat(askButton!.style.top)).toBeLessThan(200);
  });
});

describe('阅读偏好与设置联动', () => {
  it('底部栏只保留无文字的圆形聚焦按钮，字号和纸张底色从设置偏好生效', () => {
    localStorage.setItem('lo.mobile.reader.size.v1', '25');
    localStorage.setItem('lo.mobile.reader.paper.v1', 'sepia');
    const target = render(MobileReaderShell, {
      title: 'Prefs Article',
      paragraphs: ['First paragraph here.', 'Second paragraph here.']
    });

    const bar = target.querySelector('.m-reader-bottombar')!;
    const focusBall = bar.querySelector('.m-reader-focus-ball')!;
    expect(focusBall).not.toBeNull();
    expect(bar.querySelector('[role="switch"]')).toBeNull();
    expect(bar.textContent).not.toContain('聚焦');
    expect(bar.querySelector('.m-reader-progress-text')).toBeNull();
    expect(focusBall.getAttribute('aria-label')).toContain('0%');
    expect(bar.querySelector('.m-paper-dots')).toBeNull();
    expect(bar.querySelector('.m-font-stepper')).toBeNull();

    const shell = target.querySelector<HTMLElement>('.m-reader-shell')!;
    expect(shell.dataset.paperTone).toBe('sepia');
    expect(shell.style.getPropertyValue('--m-reader-fs')).toBe('25px');
  });
});

describe('MobileWordLookupPopover', () => {
  it('clamps inside the viewport and flips below when the anchor is near the status bar', () => {
    const anchor = { left: 340, top: 20, width: 60, height: 22 };
    const floating = { width: 300, height: 168 };
    const viewport = { width: 390, height: 844, safeTop: 32, safeBottom: 24, padding: 12 };
    const target = render(MobileWordLookupPopover, {
      anchor,
      word: 'ubiquitous',
      phonetic: '/juːˈbɪkwɪtəs/',
      definition: '无处不在的',
      context: 'Smartphones are ubiquitous today.',
      viewport,
      floatingSize: floating
    });

    const expected = computeSafeFloatingPosition(anchor, floating, viewport, 'top', 10);
    expect(expected.placement).toBe('bottom');
    expect(expected.x).toBe(78);
    expect(expected.y).toBe(52);

    const popover = target.querySelector<HTMLElement>('.m-word-popover')!;
    expect(popover.style.left).toBe(`${expected.x}px`);
    expect(popover.style.top).toBe(`${expected.y}px`);
    expect(popover.dataset.placement).toBe('bottom');
    expect(parseFloat(popover.style.left)).toBeGreaterThanOrEqual(12);
    expect(parseFloat(popover.style.left) + floating.width).toBeLessThanOrEqual(390 - 12);
    expect(parseFloat(popover.style.top)).toBeGreaterThanOrEqual(32 + 12);

    // Left-edge anchor flips above when there is room, and never crosses the left padding.
    const leftTarget = render(MobileWordLookupPopover, {
      anchor: { left: 0, top: 500, width: 40, height: 20 },
      word: 'measure',
      definition: '衡量',
      viewport,
      floatingSize: floating
    });
    const leftPopover = leftTarget.querySelector<HTMLElement>('.m-word-popover')!;
    expect(leftPopover.dataset.placement).toBe('top');
    expect(leftPopover.style.left).toBe('12px');
    expect(parseFloat(leftPopover.style.top)).toBeGreaterThanOrEqual(32 + 12);
  });

  it('fires speak/save haptics and does not pin the Ice reference until ask is tapped', async () => {
    const onSpeak = vi.fn();
    const onToggleSave = vi.fn();
    const onAskIce = vi.fn();
    const target = render(MobileWordLookupPopover, {
      anchor: { left: 100, top: 300, width: 50, height: 20 },
      word: 'resilient',
      definition: '有韧性的',
      context: 'She stayed resilient through hard times.',
      viewport: { width: 390, height: 844, safeTop: 24 },
      floatingSize: { width: 300, height: 168 },
      onSpeak,
      onToggleSave,
      onAskIce
    });
    await tick();
    flushSync();

    expect(onAskIce).not.toHaveBeenCalled();
    expect(hapticCalls).toEqual([]);

    const speakButton = target.querySelector<HTMLButtonElement>('.m-word-speak')!;
    speakButton.click();
    flushSync();
    expect(hapticCalls).toEqual(['tap']);
    expect(onSpeak).toHaveBeenCalledTimes(1);
    expect(speakButton.classList.contains('is-active')).toBe(true);

    const saveButton = buttonByText(target, '加入生词本');
    saveButton.click();
    flushSync();
    expect(hapticCalls).toEqual(['tap', 'toggle']);
    expect(onToggleSave).toHaveBeenCalledWith(true);
    expect(saveButton.getAttribute('aria-pressed')).toBe('true');
    expect(saveButton.textContent).toContain('已在生词本');
    expect(onAskIce).not.toHaveBeenCalled();

    saveButton.click();
    flushSync();
    expect(onToggleSave).toHaveBeenLastCalledWith(false);
    expect(onAskIce).not.toHaveBeenCalled();

    buttonByText(target, '向 Ice 提问').click();
    flushSync();
    expect(onAskIce).toHaveBeenCalledTimes(1);
    const ctx = onAskIce.mock.calls[0][0];
    expect(ctx.word).toBe('resilient');
    expect(ctx.quote).toBe('She stayed resilient through hard times.');
    expect(ctx.prompt).toContain('resilient');
    expect(ctx.label).toContain('resilient');
    expect(hapticCalls[hapticCalls.length - 1]).toBe('tap');
  });
});

describe('MobileReaderTabs', () => {
  const tabs = [
    { id: 'a', title: 'Article A' },
    { id: 'b', title: 'Article B' }
  ];

  it('hides the split toggle on phone and tablet portrait, switching tabs with selection haptic', () => {
    const onSelect = vi.fn();
    const target = render(MobileReaderTabs, {
      tabs,
      activeId: 'a',
      formFactor: 'phone',
      onSelect
    });
    expect(target.querySelector('.m-reader-split-toggle')).toBeNull();
    expect(target.querySelector('.m-tabs-slider')?.getAttribute('data-active-id')).toBe('a');

    const tabB = target.querySelector<HTMLButtonElement>('[data-tab-id="b"]')!;
    tabB.click();
    flushSync();
    expect(onSelect).toHaveBeenCalledWith('b');
    expect(hapticCalls).toContain('selection');

    const portrait = render(MobileReaderTabs, {
      tabs,
      activeId: 'b',
      formFactor: 'tablet-portrait'
    });
    expect(portrait.querySelector('.m-reader-split-toggle')).toBeNull();
    expect(portrait.querySelector('.m-tabs-slider')?.getAttribute('data-active-id')).toBe('b');
  });

  it('unlocks the split toggle only on tablet landscape', () => {
    const onToggleSplit = vi.fn();
    const target = render(MobileReaderTabs, {
      tabs,
      activeId: 'a',
      formFactor: 'tablet-landscape',
      onToggleSplit
    });
    const toggle = target.querySelector<HTMLButtonElement>('.m-reader-split-toggle')!;
    expect(toggle).not.toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    toggle.click();
    flushSync();
    expect(onToggleSplit).toHaveBeenCalledWith(true);
    expect(hapticCalls).toContain('toggle');
  });
});

describe('MobileSplitReader', () => {
  it('keeps a single file on phone with split toggle hidden', () => {
    const target = render(MobileSplitReader, {
      articles: buildArticles(),
      formFactor: 'phone',
      activeId: 'a'
    });

    expect(target.querySelector('.m-reader-split-toggle')).toBeNull();
    expect(target.querySelectorAll('.m-split-pane').length).toBe(1);
    expect(target.querySelector('.m-reader-title')?.textContent).toBe('Article A');

    target.querySelector<HTMLButtonElement>('[data-tab-id="c"]')!.click();
    flushSync();
    expect(hapticCalls).toContain('selection');
    expect(target.querySelectorAll('.m-split-pane').length).toBe(1);
    expect(target.querySelector('.m-reader-title')?.textContent).toBe('Article C');
  });

  it('supports dual split on tablet landscape and caps active readers at 3 via LRU', async () => {
    const evicted: string[] = [];
    const target = render(MobileSplitReader, {
      articles: buildArticles(),
      formFactor: 'tablet-landscape',
      activeId: 'a',
      onEvict: (ids: string[]) => evicted.push(...ids)
    });
    await tick();
    flushSync();

    const splitToggle = target.querySelector<HTMLButtonElement>('.m-reader-split-toggle')!;
    expect(splitToggle).not.toBeNull();
    splitToggle.click();
    flushSync();
    await tick();
    flushSync();

    expect(hapticCalls).toContain('toggle');
    expect(target.querySelectorAll('.m-split-pane').length).toBe(2);
    expect(target.querySelectorAll('.m-split-pane.is-secondary').length).toBe(1);
    expect(target.querySelector('.m-split-pane.is-secondary .m-reader-title')?.textContent).toBe(
      'Article B'
    );

    for (const id of ['c', 'd']) {
      target.querySelector<HTMLButtonElement>(`[data-tab-id="${id}"]`)!.click();
      flushSync();
      await tick();
      flushSync();
    }

    const paneIds = Array.from(target.querySelectorAll<HTMLElement>('.m-split-pane')).map(
      (node) => node.dataset.articleId
    );
    expect(paneIds.length).toBe(MAX_ACTIVE_READERS);
    expect(paneIds).toEqual(['d', 'b', 'c']);
    expect(target.querySelector('[data-article-id="a"]')).toBeNull();
    expect(evicted).toContain('a');
    expect(target.querySelectorAll('.m-split-pane.is-primary').length).toBe(1);
    expect(target.querySelectorAll('.m-split-pane.is-secondary').length).toBe(1);
    expect(target.querySelectorAll('.m-split-pane.is-cached').length).toBe(1);
  });

  it('evicts least recently used reader ids beyond three in touchReaderLru', () => {
    let order: string[] = [];
    const evicted: string[] = [];
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      const result = touchReaderLru(order, id, MAX_ACTIVE_READERS);
      order = result.order;
      evicted.push(...result.evicted);
    }
    expect(order).toEqual(['e', 'd', 'c']);
    expect(evicted).toEqual(['a', 'b']);
  });

  it('阅读时向下滚动把顶部标签栏收成悬浮球，向上滚动或点悬浮球再弹出', () => {
    const target = render(MobileSplitReader, {
      articles: buildArticles(),
      formFactor: 'phone',
      activeId: 'a'
    });
    const host = target.querySelector<HTMLElement>('.m-tabs-host')!;
    expect(host).not.toBeNull();
    expect(host.classList.contains('is-collapsed')).toBe(false);
    expect(target.querySelector('.m-reader-tabs-ball')).toBeNull();

    const scroll = target.querySelector<HTMLElement>('.m-split-pane.is-primary .m-reader-scroll')!;
    const shell = target.querySelector('.m-split-pane.is-primary .m-reader-shell')!;
    Object.defineProperty(scroll, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(scroll, 'clientHeight', { configurable: true, value: 500 });
    scroll.scrollTop = 300;
    scroll.dispatchEvent(new Event('scroll'));
    flushSync();
    expect(host.classList.contains('is-collapsed')).toBe(true);
    expect(host.hasAttribute('inert')).toBe(true);
    const ball = target.querySelector<HTMLButtonElement>('.m-reader-tabs-ball');
    expect(ball).not.toBeNull();
    expect(ball?.getAttribute('aria-label')).toContain('展开阅读标签');
    expect(shell.classList.contains('is-chrome-hidden')).toBe(true);

    scroll.scrollTop = 240;
    scroll.dispatchEvent(new Event('scroll'));
    flushSync();
    expect(host.classList.contains('is-collapsed')).toBe(false);
    expect(host.hasAttribute('inert')).toBe(false);
    expect(target.querySelector('.m-reader-tabs-ball')).toBeNull();

    scroll.scrollTop = 320;
    scroll.dispatchEvent(new Event('scroll'));
    flushSync();
    expect(host.classList.contains('is-collapsed')).toBe(true);
    target.querySelector<HTMLButtonElement>('.m-reader-tabs-ball')!.click();
    flushSync();
    expect(host.classList.contains('is-collapsed')).toBe(false);
    expect(host.hasAttribute('inert')).toBe(false);
    expect(target.querySelector('.m-reader-tabs-ball')).toBeNull();
    expect(shell.classList.contains('is-chrome-hidden')).toBe(false);
  });

  it('PDF 画布翻页收起顶栏后，阅读标签悬浮球移到左下避免遮挡 PDF 翻页栏', async () => {
    const pdfArticles: SplitArticle[] = [
      {
        id: 'p',
        title: 'PDF 文档',
        paragraphs: ['PDF digest.'],
        kind: 'pdf',
        pdfBlob: makePdfBlob()
      },
      { id: 't', title: 'Text B', paragraphs: ['Text paragraph.'] }
    ];
    const target = render(MobileSplitReader, {
      articles: pdfArticles,
      formFactor: 'phone',
      activeId: 'p'
    });
    await vi.waitFor(() =>
      expect(target.querySelector('.m-pdf-canvas')?.getAttribute('data-pdf-pages')).toBe('5')
    );
    target.querySelector<HTMLButtonElement>('button[aria-label="下一页"]')!.click();
    flushSync();
    const ball = target.querySelector<HTMLButtonElement>('.m-reader-tabs-ball');
    expect(ball).not.toBeNull();
    expect(ball?.classList.contains('is-canvas')).toBe(true);
    expect(ball?.style.top).toBe('auto');
  });
});

describe('MobilePdfCanvas', () => {
  it('lazy-loads pdfjs with local cMap/worker, pages, jumps, zooms and releases on unmount', async () => {
    const onPageChange = vi.fn();
    const onProgress = vi.fn();
    const target = render(MobilePdfCanvas, {
      title: '高数讲义',
      articleId: 'pdf-art-1',
      blob: makePdfBlob(),
      onPageChange,
      onProgress
    });

    await vi.waitFor(() => {
      expect(
        target.querySelector('.m-pdf-canvas')?.getAttribute('data-pdf-pages')
      ).toBe('5');
    });
    await vi.waitFor(() => expect(pdfMocks.page.render).toHaveBeenCalled());
    await tick();
    flushSync();

    expect(pdfMocks.getDocument).toHaveBeenCalledTimes(1);
    const options = pdfMocks.getDocument.mock.calls[0][0]!;
    expect(options).toMatchObject({
      cMapUrl: './pdfjs/cmaps/',
      cMapPacked: true,
      useWasm: false
    });
    expect(options.data).toBeInstanceOf(Uint8Array);
    const pdfjs = await import('pdfjs-dist');
    expect(pdfjs.GlobalWorkerOptions.workerSrc).toBe('/mock-mobile-pdf.worker.mjs');

    expect(pdfMocks.doc.getPage).toHaveBeenCalledWith(1);
    expect(target.querySelector('.m-pdf-canvas-el')).not.toBeNull();
    expect(target.querySelector('.m-pdf-canvas')?.getAttribute('data-pdf-page')).toBe('1');
    expect(onPageChange).toHaveBeenCalledWith(1, 5);
    expect(onProgress).toHaveBeenCalledWith(0);

    target.querySelector<HTMLButtonElement>('button[aria-label="下一页"]')!.click();
    flushSync();
    expect(target.querySelector('.m-pdf-canvas')?.getAttribute('data-pdf-page')).toBe('2');
    expect(onPageChange).toHaveBeenLastCalledWith(2, 5);

    const input = target.querySelector<HTMLInputElement>('.m-pdf-page-input')!;
    input.value = '4';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    target.querySelector<HTMLButtonElement>('button[aria-label="跳转到指定页"]')!.click();
    flushSync();
    expect(target.querySelector('.m-pdf-canvas')?.getAttribute('data-pdf-page')).toBe('4');
    expect(onPageChange).toHaveBeenLastCalledWith(4, 5);

    target.querySelector<HTMLButtonElement>('button[aria-label="上一页"]')!.click();
    flushSync();
    expect(target.querySelector('.m-pdf-canvas')?.getAttribute('data-pdf-page')).toBe('3');

    target.querySelector<HTMLButtonElement>('button[aria-label="放大"]')!.click();
    flushSync();
    expect(target.querySelector('.m-pdf-canvas')?.getAttribute('data-zoom')).toBe('1.25');
    target.querySelector<HTMLButtonElement>('button[aria-label="缩小"]')!.click();
    flushSync();
    expect(target.querySelector('.m-pdf-canvas')?.getAttribute('data-zoom')).toBe('1.00');

    expect(clampMobilePdfZoom(9)).toBe(MOBILE_PDF_ZOOM_MAX);
    expect(clampMobilePdfZoom(0.1)).toBe(MOBILE_PDF_ZOOM_MIN);
    expect(computeMobilePdfProgress(1, 5, 0)).toBe(0);
    expect(computeMobilePdfProgress(3, 5, 0.5)).toBe(0.5);

    unmount(app!);
    app = null;
    expect(pdfMocks.loadingTask.destroy).toHaveBeenCalled();
    expect(pdfMocks.page.cleanup).toHaveBeenCalled();
  });

  it('shows a clear empty-original error when neither blob nor article blob exists', async () => {
    const target = render(MobilePdfCanvas, { title: '空 PDF', articleId: '' });
    await vi.waitFor(() => {
      expect(target.querySelector('.m-pdf-state.is-error')?.textContent).toContain(
        '未找到 PDF 原件'
      );
    });
    expect(pdfMocks.getDocument).not.toHaveBeenCalled();
  });
});

describe('MobileImageCanvas', () => {
  it('renders the original image through createObjectURL, zooms and revokes on unmount', async () => {
    const blob = makeImageBlob();
    const onProgress = vi.fn();
    const target = render(MobileImageCanvas, {
      title: '板书照片',
      blob,
      onProgress
    });

    await vi.waitFor(() => expect(target.querySelector('.m-image-el')).not.toBeNull());
    expect(createObjectURLMock).toHaveBeenCalledWith(blob);
    const img = target.querySelector<HTMLImageElement>('.m-image-el')!;
    expect(img.getAttribute('src')).toBe('blob:mock-object-1');
    expect(img.getAttribute('alt')).toBe('板书照片');

    Object.defineProperty(img, 'naturalWidth', { configurable: true, value: 1200 });
    Object.defineProperty(img, 'naturalHeight', { configurable: true, value: 1600 });
    img.dispatchEvent(new Event('load'));
    flushSync();
    const canvas = target.querySelector('.m-image-canvas')!;
    expect(canvas.getAttribute('data-natural-width')).toBe('1200');
    expect(canvas.getAttribute('data-natural-height')).toBe('1600');

    target.querySelector<HTMLButtonElement>('button[aria-label="放大"]')!.click();
    flushSync();
    expect(canvas.getAttribute('data-image-zoom')).toBe('1.25');
    target.querySelector<HTMLButtonElement>('button[aria-label="缩小"]')!.click();
    flushSync();
    expect(canvas.getAttribute('data-image-zoom')).toBe('1.00');

    expect(clampMobileImageZoom(9)).toBe(MOBILE_IMAGE_ZOOM_MAX);
    expect(clampMobileImageZoom(0.1)).toBe(MOBILE_IMAGE_ZOOM_MIN);

    unmount(app!);
    app = null;
    expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-object-1');
    expect(revokeObjectURLMock).toHaveBeenCalledTimes(1);
    expect(onProgress).not.toHaveBeenCalledWith(NaN);
  });

  it('shows a clear empty-original error when no image source is provided', async () => {
    const target = render(MobileImageCanvas, { articleId: '' });
    await vi.waitFor(() => {
      expect(target.querySelector('.m-image-state.is-error')?.textContent).toContain(
        '未找到图片原件'
      );
    });
    expect(createObjectURLMock).not.toHaveBeenCalled();
  });
});

describe('MobileReaderShell 三模态与内存释放', () => {
  it('prefers the real PDF canvas first, then allows switching to plain-text digest and back', async () => {
    const target = render(MobileReaderShell, {
      title: 'PDF 课件',
      paragraphs: ['PDF digest text for lookup.', 'Second paragraph.'],
      kind: 'pdf',
      articleId: 'pdf-shell-1',
      pdfBlob: makePdfBlob(),
      resolveLookup: (word: string) => ({ word, definition: '有韧性的' })
    });

    await vi.waitFor(() => expect(target.querySelector('.m-pdf-canvas')).not.toBeNull());
    expect(target.querySelector('[data-reader-kind="pdf"]')).not.toBeNull();
    expect(target.querySelector('.m-reader-article')).toBeNull();
    expect(target.querySelector('.m-reader-topbar')).toBeNull();
    const toggle = target.querySelector<HTMLButtonElement>(
      '.m-pdf-toolbar .m-reader-source-toggle'
    )!;
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.textContent).toContain('纯文本提要');

    toggle.click();
    flushSync();
    expect(target.querySelector('.m-reader-article')?.textContent).toContain(
      'PDF digest text for lookup.'
    );
    expect(target.querySelector('[data-reader-mode="canvas"]')).toBeNull();
    expect(target.querySelector('.m-reader-topbar')).not.toBeNull();
    expect(hapticCalls).toContain('toggle');

    const wordButton = Array.from(
      target.querySelectorAll<HTMLButtonElement>('.m-reader-word')
    ).find((node) => node.textContent === 'PDF')!;
    wordButton.click();
    flushSync();
    expect(target.querySelector('.m-word-popover')?.textContent).toContain('有韧性的');

    target.querySelector<HTMLButtonElement>('.m-reader-source-toggle')!.click();
    flushSync();
    await vi.waitFor(() => expect(target.querySelector('.m-pdf-canvas')).not.toBeNull());
    expect(target.querySelector('.m-reader-article')).toBeNull();
    expect(target.querySelector('.m-reader-topbar')).toBeNull();
  });

  it('prefers the image canvas first and revokes object URLs on text switch and unmount', async () => {
    const target = render(MobileReaderShell, {
      title: '课堂板书',
      paragraphs: ['图片文字提要内容'],
      kind: 'image',
      articleId: 'img-shell-1',
      imageBlob: makeImageBlob()
    });

    await vi.waitFor(() => expect(target.querySelector('.m-image-el')).not.toBeNull());
    expect(target.querySelector('[data-reader-kind="image"]')).not.toBeNull();
    expect(target.querySelector('.m-reader-topbar')).toBeNull();
    expect(createObjectURLMock).toHaveBeenCalledTimes(1);
    const toggle = target.querySelector<HTMLButtonElement>(
      '.m-image-toolbar .m-reader-source-toggle'
    )!;
    expect(toggle.getAttribute('aria-label')).toBe('切换到纯文本提要');

    toggle.click();
    flushSync();
    expect(target.querySelector('.m-reader-article')?.textContent).toContain('图片文字提要内容');
    expect(target.querySelector('.m-image-el')).toBeNull();
    expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-object-1');

    target.querySelector<HTMLButtonElement>('.m-reader-source-toggle')!.click();
    flushSync();
    await vi.waitFor(() => expect(target.querySelector('.m-image-el')).not.toBeNull());
    expect(createObjectURLMock).toHaveBeenCalledTimes(2);

    unmount(app!);
    app = null;
    expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-object-2');
  });

  it('keeps long-form prose in text mode with paragraph rendering and word lookup, without canvas host', () => {
    const paragraphs = Array.from(
      { length: 36 },
      (_, index) =>
        `Paragraph ${index + 1}: resilient learners consolidate knowledge across long sessions.`
    );
    const target = render(MobileReaderShell, {
      title: '长文精读',
      paragraphs,
      kind: 'text',
      resolveLookup: (word: string) => ({ word, phonetic: '/rɪˈzɪliənt/', definition: '有韧性的' })
    });

    expect(target.querySelector('[data-reader-mode="canvas"]')).toBeNull();
    expect(target.querySelector('.m-reader-source-toggle')).toBeNull();
    expect(target.querySelectorAll('.m-reader-para').length).toBe(36);
    expect(target.querySelector('.m-reader-article')?.textContent).toContain('Paragraph 36');

    const wordButton = Array.from(
      target.querySelectorAll<HTMLButtonElement>('.m-reader-word')
    ).find((node) => node.textContent === 'resilient')!;
    wordButton.click();
    flushSync();
    expect(target.querySelector('.m-word-popover')?.textContent).toContain('有韧性的');
    expect(createObjectURLMock).not.toHaveBeenCalled();
  });

  it('resolves split article modality from kind/mime and revokes image URLs when split panes unmount', async () => {
    expect(
      resolveSplitArticleModality({
        id: 'p',
        title: 'PDF',
        paragraphs: [],
        kind: 'pdf'
      })
    ).toEqual({ kind: 'pdf', articleId: 'p', pdfBlob: null, imageBlob: null });
    expect(
      resolveSplitArticleModality({
        id: 'i',
        title: 'IMG',
        paragraphs: [],
        blob: makeImageBlob()
      })
    ).toMatchObject({ kind: 'image', articleId: 'i' });
    expect(
      resolveSplitArticleModality({
        id: 't',
        title: 'TEXT',
        paragraphs: ['hello'],
        kind: 'text',
        blob: makeImageBlob()
      })
    ).toEqual({ kind: 'text', articleId: 't', pdfBlob: null, imageBlob: null });

    const target = render(MobileSplitReader, {
      articles: [
        {
          id: 'p1',
          title: 'PDF Pane',
          paragraphs: ['PDF digest'],
          kind: 'pdf',
          pdfBlob: makePdfBlob()
        },
        {
          id: 'i1',
          title: 'Image Pane',
          paragraphs: ['Image digest'],
          kind: 'image',
          imageBlob: makeImageBlob()
        }
      ],
      formFactor: 'tablet-landscape',
      activeId: 'p1',
      split: true
    });
    await tick();
    flushSync();

    await vi.waitFor(() =>
      expect(target.querySelector('[data-article-id="p1"] .m-pdf-canvas')).not.toBeNull()
    );
    await vi.waitFor(() =>
      expect(target.querySelector('[data-article-id="i1"] .m-image-el')).not.toBeNull()
    );
    expect(createObjectURLMock).toHaveBeenCalledTimes(1);
    await vi.waitFor(() =>
      expect(
        target.querySelector('[data-article-id="p1"] .m-pdf-canvas')?.getAttribute('data-pdf-pages')
      ).toBe('5')
    );

    unmount(app!);
    app = null;
    expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-object-1');
    expect(pdfMocks.loadingTask.destroy).toHaveBeenCalled();
  });

  it('hides the redundant multi-tab bar when only a single article is open', () => {
    const target = render(MobileSplitReader, {
      articles: [
        {
          id: 'single-pdf',
          title: 'Single PDF',
          subtitle: 'PDF',
          paragraphs: ['body']
        }
      ],
      formFactor: 'tablet-portrait',
      activeId: 'single-pdf'
    });
    expect(target.querySelector('[role="tablist"]')).toBeNull();
  });
});

describe('MobilePdfCanvas 满屏自适应、连续虚拟化、双指缩放与平板对开', () => {
  it('tracks ResizeObserver width edge-to-edge and reflows spread availability', async () => {
    const target = render(MobilePdfCanvas, { blob: makePdfBlob(), title: '自适应 PDF' });
    await vi.waitFor(() =>
      expect(
        target.querySelector('.m-pdf-canvas')?.getAttribute('data-pdf-pages')
      ).toBe('5')
    );
    await tick();
    flushSync();

    const observer = FakeResizeObserver.instances.at(-1)!;
    expect(observer).toBeTruthy();
    observer.emit(390, 844);
    flushSync();
    await tick();
    flushSync();

    const root = target.querySelector<HTMLElement>('.m-pdf-canvas')!;
    expect(root.dataset.containerWidth).toBe('390');
    expect(root.dataset.canSpread).toBe('false');
    const slot1 = target.querySelector<HTMLElement>('.m-pdf-page-slot[data-pdf-page="1"]')!;
    expect(slot1.style.width).toBe('390px');
    await vi.waitFor(() =>
      expect(
        target.querySelector<HTMLElement>('.m-pdf-page-slot[data-pdf-page="1"] .m-pdf-canvas-el')
          ?.style.width
      ).toBe('390px')
    );
    expect(target.querySelector('.m-pdf-spread-toggle')).toBeNull();

    observer.emit(920, 844);
    flushSync();
    await tick();
    flushSync();
    expect(root.dataset.containerWidth).toBe('920');
    expect(root.dataset.canSpread).toBe('true');
    expect(target.querySelector<HTMLElement>('.m-pdf-page-slot[data-pdf-page="1"]')!.style.width).toBe(
      '920px'
    );
    expect(target.querySelector('.m-pdf-spread-toggle')).not.toBeNull();

    observer.emit(390, 844);
    flushSync();
    await tick();
    flushSync();
    expect(root.dataset.containerWidth).toBe('390');
    expect(root.dataset.canSpread).toBe('false');
    expect(target.querySelector('.m-pdf-spread-toggle')).toBeNull();
  });

  it('virtualizes continuous pages to current ±1 and drops far canvases when paging', async () => {
    expect(PDF_VIRTUAL_RADIUS).toBe(1);
    expect(computeVirtualPdfPages(1, 8)).toEqual([1, 2]);
    expect(computeVirtualPdfPages(4, 8)).toEqual([3, 4, 5]);
    expect(computeVirtualPdfPages(8, 8)).toEqual([7, 8]);
    expect(computeVirtualPdfWindow(4, 8)).toEqual({ start: 3, end: 5, pages: [3, 4, 5] });
    expect(computeVirtualPdfPages(4, 0)).toEqual([]);
    expect(computeVirtualPdfWindow(4, 0)).toEqual({ start: 0, end: 0, pages: [] });
    expect(computeVirtualPdfPages(4, 8, 2)).toEqual([2, 3, 4, 5, 6]);

    pdfMocks.doc.numPages = 8;
    const target = render(MobilePdfCanvas, { blob: makePdfBlob(), title: '连续多页' });
    const root = () => target.querySelector<HTMLElement>('.m-pdf-canvas')!;
    await vi.waitFor(() => expect(root().getAttribute('data-pdf-pages')).toBe('8'));
    await vi.waitFor(() => expect(root().dataset.renderedPages).toBe('1,2'));
    flushSync();

    expect(target.querySelectorAll('.m-pdf-page-slot').length).toBe(8);
    expect(target.querySelectorAll('.m-pdf-canvas-el').length).toBe(2);
    expect(
      target.querySelector<HTMLElement>('.m-pdf-page-slot[data-pdf-page="1"]')?.dataset.pdfRendered
    ).toBe('true');
    expect(
      target.querySelector('.m-pdf-page-slot[data-pdf-page="8"] [data-pdf-placeholder="8"]')
    ).not.toBeNull();

    const input = target.querySelector<HTMLInputElement>('.m-pdf-page-input')!;
    input.value = '5';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    target.querySelector<HTMLButtonElement>('button[aria-label="跳转到指定页"]')!.click();
    flushSync();

    await vi.waitFor(() => expect(root().getAttribute('data-pdf-page')).toBe('5'));
    await vi.waitFor(() => expect(root().dataset.renderedPages).toBe('4,5,6'));
    await vi.waitFor(() => expect(target.querySelectorAll('.m-pdf-canvas-el').length).toBe(3));
    await vi.waitFor(() => expect(pdfMocks.page.cleanup).toHaveBeenCalled());
    expect(target.querySelector('.m-pdf-page-slot[data-pdf-page="1"] canvas')).toBeNull();
    expect(
      target.querySelector('.m-pdf-page-slot[data-pdf-page="1"] [data-pdf-placeholder="1"]')
    ).not.toBeNull();
    expect(target.querySelector('.m-pdf-page-slot[data-pdf-page="8"] canvas')).toBeNull();
    expect(
      target.querySelector('.m-pdf-page-slot[data-pdf-page="4"] .m-pdf-canvas-el')
    ).not.toBeNull();
    expect(
      target.querySelector('.m-pdf-page-slot[data-pdf-page="6"] .m-pdf-canvas-el')
    ).not.toBeNull();
  });

  it('clamps two-finger pinch zoom to 0.75x–3x and double-tap resets to fit', async () => {
    expect(MOBILE_PDF_ZOOM_MIN).toBe(0.75);
    expect(MOBILE_PDF_ZOOM_MAX).toBe(3);
    expect(clampMobilePdfZoom(2.75)).toBe(2.75);
    expect(clampMobilePdfZoom(0.1)).toBe(0.75);
    expect(clampMobilePdfZoom(9)).toBe(3);
    expect(clampMobilePdfZoom(Number.NaN)).toBe(1);

    const target = render(MobilePdfCanvas, { blob: makePdfBlob(), title: '捏合缩放' });
    await vi.waitFor(() =>
      expect(
        target.querySelector('.m-pdf-canvas')?.getAttribute('data-pdf-pages')
      ).toBe('5')
    );
    await tick();
    flushSync();
    const root = target.querySelector<HTMLElement>('.m-pdf-canvas')!;
    const scroll = target.querySelector<HTMLElement>('.m-pdf-scroll')!;

    dispatchTouch(scroll, 'touchstart', [
      { x: 100, y: 200 },
      { x: 200, y: 200 }
    ]);
    dispatchTouch(scroll, 'touchmove', [
      { x: 0, y: 200 },
      { x: 900, y: 200 }
    ]);
    flushSync();
    expect(root.dataset.zoom).toBe('3.00');
    const flow = target.querySelector<HTMLElement>('[data-pdf-flow="true"]')!;
    expect(flow.getAttribute('style')).toMatch(/transform:\s*scale\(/);
    dispatchTouch(scroll, 'touchend', []);
    flushSync();
    expect(root.dataset.zoom).toBe('3.00');
    expect(hapticCalls).toContain('selection');

    dispatchTouch(scroll, 'touchstart', [
      { x: 0, y: 200 },
      { x: 300, y: 200 }
    ]);
    dispatchTouch(scroll, 'touchmove', [
      { x: 149, y: 200 },
      { x: 151, y: 200 }
    ]);
    flushSync();
    expect(root.dataset.zoom).toBe('0.75');
    dispatchTouch(scroll, 'touchend', []);
    flushSync();
    expect(root.dataset.zoom).toBe('0.75');

    scroll.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    flushSync();
    expect(root.dataset.zoom).toBe('1.00');
  });

  it('supports tablet spread mode pairs, virtual window and narrow single fallback', async () => {
    expect(PDF_SPREAD_MIN_WIDTH).toBe(820);
    expect(canUsePdfSpread(819)).toBe(false);
    expect(canUsePdfSpread(820)).toBe(true);
    expect(computePdfSpreadRows(5)).toEqual([[1, 2], [3, 4], [5]]);
    expect(computePdfSpreadRows(6)).toEqual([[1, 2], [3, 4], [5, 6]]);
    expect(pdfSpreadRowForPage(2, 5)).toEqual([1, 2]);
    expect(pdfSpreadRowForPage(5, 5)).toEqual([5]);
    expect(pdfSpreadRowForPage(99, 5)).toEqual([5]);
    expect(computeSpreadVirtualPages(1, 5)).toEqual([1, 2, 3]);
    expect(computeSpreadVirtualPages(4, 5)).toEqual([2, 3, 4, 5]);

    const singleLayout = computeMobilePdfLayout({
      numPages: 5,
      pageSizes: {},
      defaultSize: { width: 600, height: 800 },
      containerWidth: 920,
      zoom: 1,
      mode: 'single'
    });
    expect(singleLayout.rows[0].slots[0]).toMatchObject({ page: 1, left: 0, width: 920 });
    const zoomedOutLayout = computeMobilePdfLayout({
      numPages: 5,
      pageSizes: {},
      defaultSize: { width: 600, height: 800 },
      containerWidth: 1120,
      zoom: 0.75,
      mode: 'single'
    });
    expect(zoomedOutLayout.rows[0].slots[0]).toMatchObject({
      page: 1,
      left: 140,
      width: 840
    });
    const spreadLayout = computeMobilePdfLayout({
      numPages: 5,
      pageSizes: {},
      defaultSize: { width: 600, height: 800 },
      containerWidth: 920,
      zoom: 1,
      mode: 'spread'
    });
    expect(spreadLayout.rows[0].pages).toEqual([1, 2]);
    expect(spreadLayout.rows[0].slots[0].top).toBe(spreadLayout.rows[0].slots[1].top);
    expect(spreadLayout.rows[0].slots[1].left).toBeGreaterThan(
      spreadLayout.rows[0].slots[0].left
    );
    expect(spreadLayout.rows[0].slots[0].width).toBe(456);
    expect(spreadLayout.rows[0].slots[1].width).toBe(456);
    const fallbackLayout = computeMobilePdfLayout({
      numPages: 5,
      pageSizes: {},
      defaultSize: { width: 600, height: 800 },
      containerWidth: 800,
      zoom: 1,
      mode: 'spread'
    });
    expect(fallbackLayout.rows[0].pages).toEqual([1]);
    expect(fallbackLayout.rows[0].slots[0].width).toBe(800);

    const target = render(MobilePdfCanvas, { blob: makePdfBlob(), title: '双页对开' });
    await vi.waitFor(() =>
      expect(
        target.querySelector('.m-pdf-canvas')?.getAttribute('data-pdf-pages')
      ).toBe('5')
    );
    await tick();
    flushSync();
    const observer = FakeResizeObserver.instances.at(-1)!;
    observer.emit(920, 844);
    flushSync();
    await tick();
    flushSync();

    const root = target.querySelector<HTMLElement>('.m-pdf-canvas')!;
    expect(root.dataset.canSpread).toBe('true');
    expect(root.dataset.layoutMode).toBe('single');
    const toggle = target.querySelector<HTMLButtonElement>('.m-pdf-spread-toggle')!;
    expect(toggle).not.toBeNull();
    expect(toggle.getAttribute('aria-label')).toBe('切换双页对开');

    toggle.click();
    flushSync();
    await tick();
    flushSync();
    expect(root.dataset.layoutMode).toBe('spread');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(hapticCalls).toContain('toggle');
    await vi.waitFor(() => expect(root.dataset.renderedPages).toBe('1,2,3'));
    await vi.waitFor(() => expect(target.querySelectorAll('.m-pdf-canvas-el').length).toBe(3));

    const slot1 = target.querySelector<HTMLElement>('.m-pdf-page-slot[data-pdf-page="1"]')!;
    const slot2 = target.querySelector<HTMLElement>('.m-pdf-page-slot[data-pdf-page="2"]')!;
    const slot3 = target.querySelector<HTMLElement>('.m-pdf-page-slot[data-pdf-page="3"]')!;
    expect(slot1.style.top).toBe(slot2.style.top);
    expect(slot1.style.left).not.toBe(slot2.style.left);
    expect(parseFloat(slot1.style.width)).toBeCloseTo(456, 0);
    expect(parseFloat(slot3.style.top)).toBeGreaterThan(parseFloat(slot1.style.top));

    const input = target.querySelector<HTMLInputElement>('.m-pdf-page-input')!;
    input.value = '4';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    target.querySelector<HTMLButtonElement>('button[aria-label="跳转到指定页"]')!.click();
    flushSync();
    await vi.waitFor(() => expect(root.dataset.pdfPage).toBe('4'));
    await vi.waitFor(() => expect(root.dataset.renderedPages).toBe('2,3,4,5'));
    await vi.waitFor(() => expect(target.querySelectorAll('.m-pdf-canvas-el').length).toBe(4));

    observer.emit(800, 844);
    flushSync();
    await tick();
    flushSync();
    expect(root.dataset.canSpread).toBe('false');
    expect(root.dataset.layoutMode).toBe('single');
    expect(target.querySelector('.m-pdf-spread-toggle')).toBeNull();
    await vi.waitFor(() => expect(root.dataset.renderedPages).toBe('3,4,5'));
  });
});

describe('Android 文件阅读器 HTML 富文本支持', () => {
  const richHtml = `
    <article>
      <h1 id="top">Chapter 1</h1>
      <p>Resilient learners keep going.</p>
      <h2>Details</h2>
      <ul><li>First item</li><li>Second item</li></ul>
      <blockquote>Quoted line</blockquote>
      <pre><code>const x = 1;</code></pre>
      <table>
        <thead><tr><th>Name</th><th>Score</th></tr></thead>
        <tbody><tr><td>Ann</td><td>95</td></tr></tbody>
      </table>
      <details open><summary>More</summary><p>Hidden text</p></details>
      <p><img src="data:image/png;base64,iVBORw0KGgo=" alt="Chart"></p>
      <p><a href="https://example.com/read">Read more</a></p>
    </article>
  `;

  it('renders whitelist HTML AST with blocks, word lookup, tables, code and safe images', () => {
    const onSelectWord = vi.fn<(selection: ReaderWordSelection | null) => void>();
    const target = render(MobileReaderShell, {
      title: 'HTML Article',
      paragraphs: [
        'Chapter 1',
        'Resilient learners keep going.',
        'Details',
        'First item',
        'Second item',
        'Quoted line',
        'const x = 1;',
        'Name | Score',
        'Ann | 95',
        'More',
        'Hidden text'
      ],
      html: richHtml,
      resolveLookup: (word: string) => ({ word, phonetic: '/rɪˈzɪliənt/', definition: '有韧性的' }),
      onSelectWord
    });

    expect(target.querySelector('.m-reader-html')?.getAttribute('data-reader-format')).toBe('html');
    const h1 = target.querySelector<HTMLElement>('h1')!;
    expect(h1.textContent).toBe('Chapter 1');
    expect(h1.classList.contains('m-reader-para')).toBe(true);
    expect(h1.dataset.paraIndex).toBe('0');
    expect(h1.getAttribute('id')).toBe('top');
    const para = target.querySelector<HTMLElement>('p.m-html-p')!;
    expect(para.textContent).toContain('Resilient learners keep going.');
    expect(para.dataset.paraIndex).toBe('1');
    expect(target.querySelectorAll('ul li').length).toBe(2);
    expect(target.querySelector('blockquote')?.textContent).toBe('Quoted line');
    expect(target.querySelector('pre code')?.textContent).toBe('const x = 1;');
    expect(target.querySelectorAll('table th').length).toBe(2);
    expect(target.querySelector('td')?.textContent).toBe('Ann');
    expect(target.querySelector('details')?.hasAttribute('open')).toBe(true);
    expect(target.querySelector('summary')?.textContent).toBe('More');

    const img = target.querySelector<HTMLImageElement>('.m-html-img')!;
    expect(img).not.toBeNull();
    expect(img.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(img.getAttribute('alt')).toBe('Chart');
    expect(img.getAttribute('loading')).toBe('lazy');

    const link = target.querySelector<HTMLAnchorElement>('a.m-html-link')!;
    expect(link.getAttribute('href')).toBe('https://example.com/read');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');

    const wordButton = Array.from(target.querySelectorAll<HTMLButtonElement>('.m-reader-word'))
      .find((node) => node.textContent === 'Resilient')!;
    expect(wordButton).toBeTruthy();
    expect(target.querySelector('pre .m-reader-word')).toBeNull();
    expect(target.querySelector('a .m-reader-word')).toBeNull();
    wordButton.click();
    flushSync();
    expect(target.querySelector('.m-word-popover')?.textContent).toContain('有韧性的');
    expect(wordButton.classList.contains('is-selected')).toBe(true);
    expect(onSelectWord).toHaveBeenCalledWith(
      expect.objectContaining({
        word: 'Resilient',
        paragraphIndex: 1,
        context: 'Resilient learners keep going.'
      })
    );
  });

  it('HTML 文档选中文字同样支持向 Ice 提问', () => {
    const onAskIce = vi.fn();
    const target = render(MobileReaderShell, {
      title: 'HTML Selection',
      paragraphs: ['Chapter', 'HTML learners keep going.'],
      html: '<h1>Chapter</h1><p>HTML learners keep going.</p>',
      onAskIce
    });

    const para = target.querySelector<HTMLElement>('p.m-html-p')!;
    mockDomSelection(para, 'HTML learners keep going.');
    document.dispatchEvent(new Event('selectionchange'));
    flushSync();

    const askButton = target.querySelector<HTMLButtonElement>('[data-action="ask-ice-selection"]');
    expect(askButton).not.toBeNull();
    askButton!.click();
    flushSync();

    expect(onAskIce).toHaveBeenCalledTimes(1);
    const ctx = onAskIce.mock.calls[0][0];
    expect(ctx.label).toBe('选中文字提问');
    expect(ctx.quote).toBe('HTML learners keep going.');
    expect(onAskIce.mock.calls[0][1]).toMatchObject({
      paragraphIndex: 1,
      context: 'HTML learners keep going.'
    });
  });

  it('strips scripts, event handlers, iframes and remote resources from untrusted HTML', () => {
    const dirty = `
      <p onclick="alert(1)">Hello <strong onmouseover="alert(2)">safe</strong></p>
      <script>alert(3)</script>
      <iframe title="frame"></iframe>
      <a href="javascript:alert(4)">bad link</a>
      <p><img src="https://evil.example/remote.png" alt="Remote"></p>
      <p><img src="x" onerror="alert(5)" alt="Local"></p>
    `;
    const target = render(MobileReaderShell, {
      title: 'Dirty HTML',
      paragraphs: ['Hello safe'],
      html: dirty
    });

    expect(target.querySelector('script')).toBeNull();
    expect(target.querySelector('iframe')).toBeNull();
    expect(target.querySelector('img')).toBeNull();
    expect(target.textContent).not.toContain('alert(3)');
    expect(target.querySelector('[onclick]')).toBeNull();
    expect(target.querySelector('[onmouseover]')).toBeNull();
    expect(target.querySelector('[onerror]')).toBeNull();
    expect(target.querySelector('a.m-html-link')).toBeNull();
    expect(target.textContent).toContain('bad link');
    const placeholders = Array.from(target.querySelectorAll('.m-html-image-placeholder')).map(
      (node) => node.textContent
    );
    expect(placeholders.join(' ')).toContain('Remote（离线阅读不加载外部图片或本地文件）');
    expect(placeholders.join(' ')).toContain('Local（离线阅读不加载外部图片或本地文件）');
  });

  it('routes html links through the native bridge, handles anchors and ignores unsafe hrefs', () => {
    const opened: string[] = [];
    window.__LO_ANDROID__ = {
      openExternalUrl: (url: string) => {
        opened.push(url);
        return true;
      }
    };
    const target = render(MobileReaderShell, {
      title: 'Links',
      paragraphs: ['section', 'anchor'],
      html: `<p>section</p><p id="sec">anchor</p><p><a href="https://example.com/doc">External</a></p><p><a href="#sec">Jump</a></p><p><a href="javascript:alert(1)">Unsafe</a></p>`
    });

    const links = Array.from(target.querySelectorAll<HTMLAnchorElement>('a.m-html-link'));
    expect(links.length).toBe(2);
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    links[0].dispatchEvent(event);
    flushSync();
    expect(event.defaultPrevented).toBe(true);
    expect(opened).toEqual(['https://example.com/doc']);

    const jump = new MouseEvent('click', { bubbles: true, cancelable: true });
    links[1].dispatchEvent(jump);
    flushSync();
    expect(jump.defaultPrevented).toBe(true);
    expect(opened).toEqual(['https://example.com/doc']);

    delete window.__LO_ANDROID__;
    const fallbackOpen = vi.fn(() => null);
    const originalOpen = window.open;
    window.open = fallbackOpen as unknown as typeof window.open;
    try {
      links[0].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      flushSync();
      expect(fallbackOpen).toHaveBeenCalledWith('https://example.com/doc', '_blank', 'noopener,noreferrer');
    } finally {
      window.open = originalOpen;
    }
  });

  it('falls back to plain paragraphs for empty html and dims non-focused html blocks in focus mode', () => {
    const plain = render(MobileReaderShell, {
      title: 'Plain',
      paragraphs: ['Plain fallback text.'],
      html: '   '
    });
    expect(plain.querySelector('.m-reader-html')).toBeNull();
    expect(plain.querySelector('.m-reader-para')?.textContent).toBe('Plain fallback text.');

    const target = render(MobileReaderShell, {
      title: 'Focus HTML',
      paragraphs: ['First block.', 'Second block.'],
      html: '<p>First block.</p><p>Second block.</p>'
    });
    const blocks = () => Array.from(target.querySelectorAll<HTMLElement>('.m-reader-para'));
    expect(blocks().every((node) => !node.classList.contains('is-dimmed'))).toBe(true);
    target.querySelector<HTMLButtonElement>('.m-reader-focus-ball')!.click();
    flushSync();
    expect(blocks()[0].classList.contains('is-dimmed')).toBe(false);
    expect(blocks()[1].classList.contains('is-dimmed')).toBe(true);
  });

  it('passes html through split panes for single and dual reading', async () => {
    const target = render(MobileSplitReader, {
      articles: [
        {
          id: 'h1',
          title: 'HTML One',
          paragraphs: ['First html paragraph.'],
          html: '<h1>Heading One</h1><p>First html paragraph.</p>'
        },
        {
          id: 'h2',
          title: 'HTML Two',
          paragraphs: ['Second html paragraph.'],
          html: '<p>Second html paragraph with <strong>bold</strong>.</p>'
        }
      ],
      formFactor: 'tablet-landscape',
      activeId: 'h1',
      split: true
    });
    await tick();
    flushSync();
    expect(target.querySelector('[data-article-id="h1"] .m-reader-html h1')?.textContent).toBe(
      'Heading One'
    );
    expect(target.querySelector('[data-article-id="h2"] .m-reader-html strong')?.textContent).toBe(
      'bold'
    );
  });
});

describe('安卓阅读器逐段翻译与朗读', () => {
  it('把中文译文逐段显示在对应英文段落下方，可切换隐藏且跳过中文段落', async () => {
    const translateParagraph = vi.fn(async (text: string, _title?: string) => {
      if (text.startsWith('First')) return '第一段中文译文。';
      return '第二段中文译文。';
    });
    const target = render(MobileReaderShell, {
      title: 'English Article',
      paragraphs: ['First English paragraph.', '这一句已经是中文。', 'Second English paragraph.'],
      translateParagraph
    });

    const toggle = target.querySelector<HTMLButtonElement>('[data-action="toggle-translation"]')!;
    expect(toggle).not.toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(target.querySelector('.m-reader-translation')).toBeNull();

    toggle.click();
    flushSync();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    await vi.waitFor(() => {
      expect(target.querySelectorAll('.m-reader-translation')).toHaveLength(2);
      expect(target.querySelector('.m-reader-translation.is-pending')).toBeNull();
      expect(target.querySelector('[data-translation-index="2"]')?.textContent).toBe(
        '第二段中文译文。'
      );
    });

    expect(translateParagraph).toHaveBeenCalledTimes(2);
    expect(translateParagraph.mock.calls.map((call) => call[0])).toEqual([
      'First English paragraph.',
      'Second English paragraph.'
    ]);
    expect(translateParagraph.mock.calls[0][1]).toBe('English Article');

    const paragraphs = target.querySelectorAll<HTMLElement>('p.m-reader-para');
    expect(paragraphs[0].nextElementSibling?.getAttribute('data-translation-index')).toBe('0');
    expect(paragraphs[0].nextElementSibling?.textContent).toBe('第一段中文译文。');
    expect(paragraphs[0].nextElementSibling?.getAttribute('lang')).toBe('zh-CN');
    expect(paragraphs[0].classList.contains('has-translation')).toBe(true);
    expect(paragraphs[1].classList.contains('has-translation')).toBe(false);
    expect(target.querySelector('[data-translation-index="1"]')).toBeNull();
    expect(paragraphs[1].nextElementSibling).toBe(paragraphs[2]);
    expect(paragraphs[2].nextElementSibling?.getAttribute('data-translation-index')).toBe('2');
    expect(paragraphs[2].nextElementSibling?.textContent).toBe('第二段中文译文。');

    toggle.click();
    flushSync();
    expect(target.querySelector('.m-reader-translation')).toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
  });

  it('翻译失败时展示可理解的提示并可重试', async () => {
    const translateParagraph = vi
      .fn<(text: string) => Promise<string>>()
      .mockRejectedValueOnce(new Error('还没有设置 AI，暂时无法翻译'))
      .mockResolvedValueOnce('重试后的中文译文。');
    const target = render(MobileReaderShell, {
      title: 'Retry Article',
      paragraphs: ['Only English paragraph.'],
      translateParagraph
    });

    target.querySelector<HTMLButtonElement>('[data-action="toggle-translation"]')!.click();
    flushSync();
    await vi.waitFor(() => {
      expect(target.querySelector('[data-translation-error]')).not.toBeNull();
    });
    expect(target.querySelector('[data-translation-error]')?.textContent).toContain(
      '还没有可用的翻译引擎'
    );
    expect(target.querySelectorAll('.m-reader-translation')).toHaveLength(0);

    target.querySelector<HTMLButtonElement>('[data-action="retry-translation"]')!.click();
    flushSync();
    await vi.waitFor(() => {
      expect(target.querySelector('[data-translation-index="0"]')?.textContent).toBe(
        '重试后的中文译文。'
      );
    });
    expect(target.querySelector('[data-translation-error]')).toBeNull();
    expect(translateParagraph).toHaveBeenCalledTimes(2);
  });

  it('在 HTML 富文本块内渲染逐段中文译文', async () => {
    const target = render(MobileReaderShell, {
      title: 'HTML Bilingual',
      paragraphs: ['Chapter Title', 'English body.', 'List item.'],
      html: '<h1>Chapter Title</h1><p>English body.</p><ul><li>List item.</li></ul>',
      translateParagraph: async (text: string) => `译文：${text}`
    });

    target.querySelector<HTMLButtonElement>('[data-action="toggle-translation"]')!.click();
    flushSync();
    await vi.waitFor(() => {
      expect(target.querySelectorAll('.m-reader-translation')).toHaveLength(3);
    });
    expect(target.querySelector('h1 .m-reader-translation')?.textContent).toBe('译文：Chapter Title');
    expect(target.querySelector('p .m-reader-translation')?.textContent).toBe('译文：English body.');
    expect(target.querySelector('li .m-reader-translation')?.textContent).toBe('译文：List item.');
  });

  it('从当前段落起顺序朗读英文段落并高亮正在朗读的段落，结束后复位', async () => {
    const spoken: string[] = [];
    let releaseFirst!: () => void;
    const firstDone = new Promise<{ ok: boolean }>((resolve) => {
      releaseFirst = () => resolve({ ok: true });
    });
    const speakSpy = vi.spyOn(androidBridge, 'speakEnglish').mockImplementation((text) => {
      spoken.push(text);
      return spoken.length === 1 ? firstDone : Promise.resolve({ ok: true });
    });
    const target = render(MobileReaderShell, {
      title: 'Read Aloud',
      paragraphs: ['First sentence. Second sentence!', '中文段落不朗读。', 'Last sentence.']
    });

    const readButton = target.querySelector<HTMLButtonElement>('[data-action="toggle-read-aloud"]')!;
    readButton.click();
    flushSync();
    expect(readButton.getAttribute('aria-pressed')).toBe('true');
    expect(readButton.textContent).toContain('停止');
    expect(spoken).toEqual(['First sentence.']);
    expect(target.querySelector('[data-para-index="0"]')?.classList.contains('is-reading')).toBe(true);
    expect(target.querySelector('[data-para-index="2"]')?.classList.contains('is-reading')).toBe(false);

    releaseFirst();
    await vi.waitFor(() => {
      expect(spoken).toEqual(['First sentence.', 'Second sentence!', 'Last sentence.']);
    });
    await vi.waitFor(() => {
      expect(readButton.getAttribute('aria-pressed')).toBe('false');
    });
    expect(speakSpy).toHaveBeenCalledTimes(3);
    expect(speakSpy.mock.calls[0]?.[1]).toMatchObject({
      voiceId: 'ljspeech',
      rate: 1,
      prefetch: 'Second sentence!'
    });
    expect(speakSpy.mock.calls[1]?.[1]).toMatchObject({ prefetch: 'Last sentence.' });
    expect(speakSpy.mock.calls[2]?.[1]?.prefetch).toBeUndefined();
    expect(target.querySelector('.m-reader-para.is-reading')).toBeNull();
    expect(readButton.textContent).toContain('朗读');
  });

  it('中英混排段落只朗读可读英文并清洗停顿符号，页面原文保持不变', async () => {
    const spoken: string[] = [];
    const speakSpy = vi.spyOn(androidBridge, 'speakEnglish').mockImplementation(async (text) => {
      spoken.push(text);
      return { ok: true };
    });
    const mixed =
      '问好 + 抛题 Good morning/afternoon, everyone.';
    const target = render(MobileReaderShell, {
      title: 'Mixed Material',
      paragraphs: [
        '模块一：开场与亮立场（3 句 · ~30s）',
        mixed,
        'User: tool → expert → pro',
        'Dr. Lee met U.S. students. They talked.'
      ]
    });

    target.querySelector<HTMLButtonElement>('[data-action="toggle-read-aloud"]')!.click();
    flushSync();
    await vi.waitFor(() => {
      expect(spoken).toEqual([
        'Good morning, afternoon, everyone.',
        'User: tool, expert, pro',
        'Dr. Lee met U.S. students.',
        'They talked.'
      ]);
    });
    expect(speakSpy.mock.calls[0]?.[1]?.prefetch).toBe('User: tool, expert, pro');
    expect(speakSpy.mock.calls[0]?.[0]).not.toMatch(/[\u4e00-\u9fff]/);
    expect(target.querySelector('[data-para-index="1"]')?.textContent).toContain(mixed);
  });

  it('朗读中再次点击会停止语音并清除高亮；失败时给出提示', async () => {
    let release!: () => void;
    const pending = new Promise<{ ok: boolean }>((resolve) => {
      release = () => resolve({ ok: true });
    });
    const speakSpy = vi.spyOn(androidBridge, 'speakEnglish').mockImplementation(() => pending);
    const stopSpy = vi.spyOn(androidBridge, 'stopSpeaking').mockImplementation(() => {});
    const target = render(MobileReaderShell, {
      title: 'Stop Reading',
      paragraphs: ['First English paragraph.', 'Second English paragraph.']
    });
    const readButton = target.querySelector<HTMLButtonElement>('[data-action="toggle-read-aloud"]')!;
    readButton.click();
    flushSync();
    expect(readButton.getAttribute('aria-pressed')).toBe('true');
    readButton.click();
    flushSync();
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(readButton.getAttribute('aria-pressed')).toBe('false');
    expect(target.querySelector('.m-reader-para.is-reading')).toBeNull();
    release();
    await Promise.resolve();
    expect(speakSpy).toHaveBeenCalledTimes(1);

    speakSpy.mockResolvedValueOnce({ ok: false, error: '语音引擎尚未安装' });
    readButton.click();
    flushSync();
    await vi.waitFor(() => {
      expect(target.querySelector('[data-read-error]')?.textContent).toContain('语音引擎尚未安装');
    });
    expect(readButton.getAttribute('aria-pressed')).toBe('false');
  });

  it('分屏阅读器把逐段翻译能力透传给每个窗格', async () => {
    const translateParagraph = vi.fn(async (text: string) => `译：${text}`);
    const target = render(MobileSplitReader, {
      articles: [
        { id: 'p1', title: 'Pane One', paragraphs: ['First pane paragraph.'] },
        { id: 'p2', title: 'Pane Two', paragraphs: ['Second pane paragraph.'] }
      ],
      formFactor: 'tablet-landscape',
      activeId: 'p1',
      split: true,
      translateParagraph
    });
    await tick();
    flushSync();
    const toggle = target.querySelector<HTMLButtonElement>(
      '[data-article-id="p2"] [data-action="toggle-translation"]'
    )!;
    toggle.click();
    flushSync();
    await vi.waitFor(() => {
      expect(
        target.querySelector('[data-article-id="p2"] .m-reader-translation')?.textContent
      ).toBe('译：Second pane paragraph.');
    });
    expect(translateParagraph).toHaveBeenCalledWith('Second pane paragraph.', 'Pane Two');
  });
});
