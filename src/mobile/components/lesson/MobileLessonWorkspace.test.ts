import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import MobileLessonWorkspace from './MobileLessonWorkspace.svelte';
import {
  formatLessonTime,
  type LessonBoardPhoto,
  type LessonTranscriptSegment
} from './MobileLiveTranscript.svelte';
import { buildLocalLessonOverview } from './MobileClassOverviewCard.svelte';

vi.mock('../../../lib', () => ({
  getArticle: vi.fn(async () => ({
    blocks: [
      { type: 'paragraph', text: 'Continuous functions are resilient learners.' },
      { type: 'paragraph', text: 'Limit and continuity definition.' }
    ]
  }))
}));

vi.mock('../reader/mobileFileImporter', () => ({
  getMaterialBlob: vi.fn(async () => null)
}));

const SEGMENTS: LessonTranscriptSegment[] = [
  { id: 'seg-1', timeMs: 5000, text: '今天我们讲极限的定义与 ε-δ 语言。' },
  { id: 'seg-2', timeMs: 42000, text: '注意这个定理的适用条件，考试常考。' },
  { id: 'seg-3', timeMs: 125000, text: '作业是第三章习题 1 到 5 题。' }
];

const MATERIALS: ComponentProps<typeof MobileLessonWorkspace>['materials'] = [
  { id: 'mat-1', title: '极限与连续.pdf', kind: 'pdf', pages: 24, cached: true },
  { id: 'mat-2', title: '第一讲幻灯片', kind: 'slides', pages: 18, cached: false }
];

interface MountedEntry {
  target: HTMLDivElement;
  destroy: () => void;
}

let mounted: MountedEntry[] = [];
let haptics: string[] = [];

function mountWorkspace(overrides: Partial<ComponentProps<typeof MobileLessonWorkspace>> = {}) {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const props: ComponentProps<typeof MobileLessonWorkspace> = {
    formFactor: 'phone',
    title: '高等数学 · 第 12 讲',
    subtitle: '极限与连续',
    segments: SEGMENTS.map((segment) => ({ ...segment })),
    materials: MATERIALS,
    autoTick: false,
    ...overrides
  };
  const comp = mount(MobileLessonWorkspace, { target, props });
  const entry: MountedEntry = {
    target,
    destroy: () => {
      unmount(comp);
      target.remove();
    }
  };
  mounted.push(entry);
  return entry;
}

function button(root: ParentNode, selector: string): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>(selector);
  if (!node) throw new Error(`找不到按钮: ${selector}`);
  return node;
}

function click(node: Element | null) {
  if (!node) throw new Error('找不到可点击元素');
  (node as HTMLElement).click();
  flushSync();
}

beforeEach(() => {
  haptics = [];
  window.__LO_ANDROID__ = {
    haptic: (pattern: string) => {
      haptics.push(pattern);
    }
  };
});

afterEach(() => {
  for (const entry of mounted) entry.destroy();
  mounted = [];
  delete window.__LO_ANDROID__;
  vi.restoreAllMocks();
});

describe('MobileLessonWorkspace 双端分工', () => {
  it('平板无转写时可以独立记下问题，不生成伪转写', () => {
    const onAnchor = vi.fn();
    const { target } = mountWorkspace({ formFactor: 'tablet-portrait', segments: [], onAnchor });
    const note = target.querySelector<HTMLInputElement>('[data-lesson-note]')!;
    expect(button(target, '[data-save-note]').disabled).toBe(true);
    note.value = '为什么要先固定 ε？';
    note.dispatchEvent(new Event('input'));
    flushSync();
    click(button(target, '[data-save-note]'));
    expect(onAnchor).toHaveBeenCalledWith('confused', expect.objectContaining({ text: '为什么要先固定 ε？' }));
    expect(target.querySelector('.mlt-anchor-text')?.textContent).toBe('为什么要先固定 ε？');
    expect(target.querySelectorAll('.mlt-seg')).toHaveLength(0);
  });

  it('平板筛选标记后能回到完整转写', () => {
    const { target } = mountWorkspace({ formFactor: 'tablet-portrait', anchors: [
      { id: 'one', tag: 'confused', timeMs: 42000, segmentId: 'seg-2' }
    ] });
    click(button(target, '[data-stream="marks"]'));
    expect(target.querySelectorAll('.mlt-seg')).toHaveLength(1);
    expect(target.querySelector('.mlt-seg')?.textContent).toContain('考试常考');
    click(button(target, '[data-stream="all"]'));
    expect(target.querySelectorAll('.mlt-seg')).toHaveLength(3);
  });

  it('手机专注实时转写与拍照，不渲染课件区与展示资料入口', () => {
    const { target } = mountWorkspace({ formFactor: 'phone' });
    expect(target.querySelector('[data-action="toggle-material"]')).toBeNull();
    expect(target.querySelector('.mlw-material-pane')).toBeNull();
    expect(target.querySelector('.mlw [data-region="transcript"] .mlt')).not.toBeNull();
    expect(target.querySelectorAll('.mlt-seg').length).toBe(3);
    expect(target.textContent).toContain('暂停录音');
    expect(target.textContent).toContain('一键拍照');
    expect(target.textContent).not.toContain('展示资料');
    expect(target.textContent).not.toContain('课程资料');
  });

  it('平板横屏默认展示阅读资料与右侧录音转写台，收起后恢复宽敞转写', () => {
    const { target } = mountWorkspace({ formFactor: 'tablet-landscape' });
    const toggle = button(target, '[data-action="toggle-material"]');
    expect(toggle.textContent).toContain('收起资料');
    expect(target.querySelector('.mlw')?.classList.contains('is-material-open')).toBe(true);
    expect(target.querySelector('.mlw-split .mlw-material-pane')).not.toBeNull();
    expect(target.querySelector('.mlw-side-pane .mlt')).not.toBeNull();
    expect(target.querySelector('.mlw-side-pane .mlt')?.classList.contains('is-compact')).toBe(true);
    expect(target.querySelector('.mlw-side-pane .mlt-seg')).not.toBeNull();
    expect(target.querySelector('.mlw-side-pane .mlw-stream')).toBeNull();
    expect(target.querySelector('.mlw-rail-tools')).toBeNull();
    expect(target.querySelector('.mlw-rail-tool')).toBeNull();
    expect(target.querySelector('.mlw-note')).toBeNull();
    expect(target.querySelector('[data-region="lesson-lookup"]')).toBeNull();
    expect(target.querySelector('[data-region="lesson-ice"]')).toBeNull();
    expect(target.querySelector('.mlw-main')).toBeNull();
    expect(target.querySelector('.mlw-recorder-dock')).toBeNull();

    const recorder = target.querySelector('[data-region="lesson-recorder"]');
    expect(recorder?.querySelector('[data-action="cycle-channel"]')?.textContent).toContain('电脑远端');
    expect(recorder?.querySelector('[data-action="toggle-pause"]')?.textContent).toContain('暂停录音');
    expect(recorder?.querySelector('[data-action="capture-photo"]')?.getAttribute('aria-label')).toBe('拍照');
    expect(recorder?.querySelector('[data-action="capture-photo"]')?.textContent?.trim()).toBe('');
    expect(recorder?.querySelector('[data-action="end-class"]')?.textContent).toContain('下课');
    expect(recorder?.querySelectorAll('.mcr-anchor')).toHaveLength(0);
    click(recorder!.querySelector('[data-action="capture-photo"]'));
    expect(target.querySelectorAll('.mlt .mlt-photo').length).toBe(1);

    expect(target.textContent).toContain('极限与连续.pdf');
    expect(target.textContent).toContain('本机已缓存');

    const tabs = target.querySelectorAll<HTMLButtonElement>('.mlw-material-tab');
    expect(tabs.length).toBe(2);
    click(tabs[1]);
    expect(target.querySelector('.mlw-material-view')?.textContent).toContain('第一讲幻灯片');
    expect(target.querySelector('.mlw-material-view')?.textContent).toContain('仅云端');

    click(toggle);
    expect(target.querySelector('.mlw-material-pane')).toBeNull();
    expect(target.querySelector('.mlw-main .mlt')).not.toBeNull();
    expect(target.querySelector('.mlw-side-pane')).toBeNull();
    expect(target.querySelector('.mlw-recorder-dock .mcr')).not.toBeNull();
    expect(target.querySelector('.mlw-recorder-dock [data-action="capture-photo"]')?.textContent).toContain(
      '一键拍照'
    );

    click(toggle);
    expect(target.querySelector('.mlw-split .mlw-material-pane')).not.toBeNull();
    expect(target.querySelector('.mlw-side-pane .mlt')).not.toBeNull();
    expect(target.querySelector('.mlw-recorder-dock')).toBeNull();
    expect(haptics).toContain('selection');
  });

  it('平板竖屏打开资料后展示底部实时字幕条，可拉起完整转写', () => {
    const { target } = mountWorkspace({ formFactor: 'tablet-portrait' });
    click(button(target, '[data-action="toggle-material"]'));
    expect(target.querySelector('.mlw-material-pane')).not.toBeNull();
    expect(target.querySelector('.mlw-subtitle-bar')?.textContent).toContain('作业是第三章习题');
    expect(target.querySelector('.mlw-side-pane')).toBeNull();

    click(button(target, '[data-action="expand-transcript"]'));
    expect(target.querySelector('.mlw-portrait-expanded .mlt')).not.toBeNull();
    click(button(target, '.mlw-collapse-transcript'));
    expect(target.querySelector('.mlw-subtitle-bar')).not.toBeNull();
  });
});

describe('锚点打标与转写高亮', () => {
  it('底部 3 枚速记锚点给最新段落打标，并触发 toggle 震动', () => {
    const { target } = mountWorkspace({ formFactor: 'phone' });
    expect(target.querySelectorAll('.mcr-anchor').length).toBe(3);
    click(button(target, '[data-anchor="confused"]'));
    const latest = target.querySelector('.mlt-seg[data-segment-id="seg-3"]');
    expect(latest?.classList.contains('is-marked')).toBe(true);
    expect(latest?.getAttribute('data-mark')).toBe('confused');
    expect(latest?.textContent).toContain('没听懂');
    expect(haptics).toContain('toggle');
    expect(target.querySelector('[data-anchor="confused"] .mcr-anchor-count')?.textContent).toBe('1');
  });

  it('轻点转写段落弹出三档标记，选中高亮、再点取消', () => {
    const { target } = mountWorkspace({ formFactor: 'phone' });
    click(target.querySelector('.mlt-seg[data-segment-id="seg-1"] .mlt-seg-btn'));
    const picker = target.querySelector('.mlt-seg[data-segment-id="seg-1"] .mlt-picker');
    expect(picker).not.toBeNull();
    expect(picker?.querySelectorAll('button').length).toBe(3);
    expect(picker?.textContent).toContain('没听懂');
    expect(picker?.textContent).toContain('老师强调');
    expect(picker?.textContent).toContain('回头看');

    click(target.querySelector('.mlt-seg[data-segment-id="seg-1"] [data-tag="important"]'));
    const marked = target.querySelector('.mlt-seg[data-segment-id="seg-1"]');
    expect(marked?.classList.contains('is-marked')).toBe(true);
    expect(marked?.getAttribute('data-mark')).toBe('important');
    expect(marked?.textContent).toContain('老师强调');
    expect(haptics.filter((item) => item === 'toggle').length).toBeGreaterThanOrEqual(1);

    click(target.querySelector('.mlt-seg[data-segment-id="seg-1"] .mlt-seg-btn'));
    click(target.querySelector('.mlt-seg[data-segment-id="seg-1"] [data-tag="important"]'));
    expect(
      target.querySelector('.mlt-seg[data-segment-id="seg-1"]')?.classList.contains('is-marked')
    ).toBe(false);
  });
});

describe('一键拍照与照片时间线', () => {
  it('拍照生成缩略图卡嵌入时间线且不中断录音', () => {
    const { target } = mountWorkspace({ formFactor: 'phone' });
    click(button(target, '[data-action="capture-photo"]'));
    const photos = target.querySelectorAll('.mlt .mlt-photo');
    expect(photos.length).toBe(1);
    expect(photos[0].textContent).toContain('板书 1');
    expect(photos[0].textContent).toContain('02:05');
    expect(target.querySelector('.mlw')?.getAttribute('data-status')).toBe('recording');
    expect(button(target, '[data-action="toggle-pause"]').textContent).toContain('暂停录音');
    expect(haptics).toContain('tap');
  });

  it('父级拍照回调返回照片时直接采用其数据', async () => {
    const photo: LessonBoardPhoto = {
      id: 'photo-custom',
      timeMs: 65000,
      src: 'blob:board-photo',
      caption: '黑板重点'
    };
    const { target } = mountWorkspace({
      formFactor: 'phone',
      onCapturePhoto: () => Promise.resolve(photo)
    });
    button(target, '[data-action="capture-photo"]').click();
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    const card = target.querySelector('.mlt-photo[data-photo-id="photo-custom"]');
    expect(card).not.toBeNull();
    expect(card?.textContent).toContain('黑板重点');
    expect(card?.querySelector('img')?.getAttribute('src')).toBe('blob:board-photo');
  });
});

describe('下课二次确认与知识概览', () => {
  it('「下课」需二次确认，确认后聚合转写/锚点/板书渲染概览并隐藏录音栏', () => {
    const onEnded = vi.fn();
    const onJumpToTime = vi.fn();
    const { target } = mountWorkspace({ formFactor: 'phone', onEnded, onJumpToTime });

    click(target.querySelector('.mlt-seg[data-segment-id="seg-2"] .mlt-seg-btn'));
    click(target.querySelector('.mlt-seg[data-segment-id="seg-2"] [data-tag="confused"]'));
    click(button(target, '[data-anchor="important"]'));
    click(button(target, '[data-action="capture-photo"]'));

    const endBtn = button(target, '[data-action="end-class"]');
    click(endBtn);
    expect(endBtn.textContent).toContain('确认下课');
    expect(target.querySelector('.mlo')).toBeNull();

    click(endBtn);
    const overviewEl = target.querySelector('.mlo');
    expect(overviewEl).not.toBeNull();
    expect(overviewEl?.textContent).toContain('本课知识概览');
    expect(overviewEl?.textContent).toContain('核心知识脉络');
    expect(overviewEl?.textContent).toContain('今天我们讲极限的定义');
    expect(overviewEl?.textContent).toContain('注意这个定理的适用条件');
    expect(overviewEl?.textContent).toContain('向 Ice 定向拆解');
    expect(overviewEl?.querySelectorAll('.mlo-gallery-item').length).toBe(1);
    expect(overviewEl?.querySelector('[data-kind="exam"]')?.textContent).toContain('老师强调');
    expect(overviewEl?.querySelector('[data-kind="homework"]')?.textContent).toContain(
      '作业是第三章习题'
    );
    expect(target.querySelector('.mcr')).toBeNull();
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(onEnded.mock.calls[0][0].pendingSync).toBe(true);

    click(button(target, '.mlo-topic[data-time="5000"]'));
    expect(onJumpToTime).toHaveBeenCalledWith(5000, 'seg-1');
  });

  it('外部 onEndClass 返回概览时优先展示 AI 结果', async () => {
    const onEndClass = vi.fn(async () => ({
      title: '高等数学 · 第 12 讲',
      pendingSync: false,
      topics: [{ id: 't-ai', timeMs: 5000, title: 'AI 核心脉络', segmentId: 'seg-1' }],
      confusions: [],
      examPoints: ['AI 提取考点'],
      homework: [],
      boardGallery: []
    }));
    const { target } = mountWorkspace({ formFactor: 'phone', onEndClass });
    const endBtn = button(target, '[data-action="end-class"]');
    endBtn.click();
    flushSync();
    expect(onEndClass).not.toHaveBeenCalled();
    endBtn.click();
    expect(onEndClass).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(target.querySelector('.mlo')?.textContent).toContain('AI 核心脉络');
    expect(target.querySelector('.mlo')?.textContent).toContain('AI 提取考点');
    expect(target.querySelector('.mlo-pending')).toBeNull();
  });
});

describe('转写通道、滚动锁定与本地概览整理', () => {
  it('一键循环切换实时转写通道', () => {
    const onChannelChange = vi.fn();
    const { target } = mountWorkspace({ formFactor: 'phone', onChannelChange });
    const cycle = button(target, '[data-action="cycle-channel"]');
    expect(cycle.textContent).toContain('电脑远端');
    click(cycle);
    expect(cycle.textContent).toContain('本地引擎');
    expect(onChannelChange).toHaveBeenLastCalledWith('local');
    click(cycle);
    expect(cycle.textContent).toContain('仅存录音');
    expect(onChannelChange).toHaveBeenLastCalledWith('recorder-only');
    click(cycle);
    expect(cycle.textContent).toContain('电脑远端');
    expect(onChannelChange).toHaveBeenLastCalledWith('companion');
    expect(haptics.filter((item) => item === 'selection').length).toBe(3);
  });

  it('向上回看锁定自动滚动并浮现「回最新」，点击后解锁', () => {
    const { target } = mountWorkspace({ formFactor: 'phone' });
    const list = target.querySelector<HTMLElement>('.mlt');
    if (!list) throw new Error('找不到转写流');
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 1200 });
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 400 });
    flushSync();
    list.scrollTop = 120;
    list.dispatchEvent(new Event('scroll'));
    flushSync();
    const pill = target.querySelector('.mlt-latest-pill');
    expect(pill).not.toBeNull();
    expect(pill?.textContent).toContain('回最新');
    expect(target.querySelector('.mlt-seg.is-latest')?.getAttribute('data-segment-id')).toBe('seg-3');

    click(pill);
    expect(target.querySelector('.mlt-latest-pill')).toBeNull();
    expect(haptics).toContain('tap');
  });

  it('空转写时可显示转写降级提示', () => {
    const { target } = mountWorkspace({
      formFactor: 'phone',
      segments: [],
      transcriptHint: '正在纯录音保存：仅存录音模式'
    });
    expect(target.querySelector('.mlt-empty')?.textContent).toContain('正在纯录音保存');
  });

  it('暂停与继续录音切换状态文案', () => {    const { target } = mountWorkspace({ formFactor: 'phone' });
    const pause = button(target, '[data-action="toggle-pause"]');
    click(pause);
    expect(target.querySelector('.mlw')?.getAttribute('data-status')).toBe('paused');
    expect(pause.textContent).toContain('继续录音');
    expect(target.querySelector('.mcr-live')?.getAttribute('data-status')).toBe('paused');
    click(pause);
    expect(target.querySelector('.mlw')?.getAttribute('data-status')).toBe('recording');
    expect(pause.textContent).toContain('暂停录音');
  });

  it('本地整理解析真实转写与锚点，不编造内容', () => {
    const overview = buildLocalLessonOverview({
      title: '测试课',
      segments: SEGMENTS,
      photos: [{ id: 'p1', timeMs: 60000, caption: '板书 1' }],
      anchors: [
        { id: 'a1', timeMs: 42000, tag: 'confused', text: SEGMENTS[1].text, segmentId: 'seg-2' },
        { id: 'a2', timeMs: 125000, tag: 'important', text: SEGMENTS[2].text, segmentId: 'seg-3' }
      ],
      durationMs: 130000
    });
    expect(overview.pendingSync).toBe(true);
    expect(overview.topics.length).toBe(3);
    expect(overview.confusions[0].text).toContain('注意这个定理');
    expect(overview.examPoints.some((item) => item.includes('老师强调'))).toBe(true);
    expect(overview.homework.some((item) => item.includes('作业'))).toBe(true);
    expect(overview.boardGallery.length).toBe(1);
    expect(formatLessonTime(125000)).toBe('02:05');
    expect(formatLessonTime(3661000)).toBe('1:01:01');
  });
});

describe('平板课堂工作台：看课件与直接转写', () => {
  it('右栏直接展示转写，课件点词用浮卡查词、朗读、生词本与问 Ice', async () => {
    const onAskIce = vi.fn();
    const onSpeakWord = vi.fn();
    const onToggleVocab = vi.fn();
    const { target } = mountWorkspace({
      formFactor: 'tablet-landscape',
      savedWords: [],
      resolveLookup: (word: string) => ({
        word,
        phonetic: '/rɪˈzɪliənt/',
        definition: '有韧性的；能恢复的'
      }),
      onSpeakWord,
      onToggleVocab,
      onAskIce
    });
    await vi.waitFor(() => expect(target.querySelectorAll('.mlw-word').length).toBeGreaterThan(0));

    const side = target.querySelector('[data-region="side-transcript"]')!;
    expect(side.querySelectorAll('.mlt-seg')).toHaveLength(3);
    expect(side.querySelector('.mlt-seg')?.textContent).toContain('今天我们讲极限');

    const word = Array.from(target.querySelectorAll<HTMLButtonElement>('.mlw-word')).find(
      (node) => node.textContent === 'resilient'
    )!;
    click(word);
    const popover = target.querySelector('.m-word-popover');
    expect(popover).not.toBeNull();
    expect(popover?.textContent).toContain('有韧性的');
    expect(popover?.textContent).toContain('/rɪˈzɪliənt/');
    expect(target.querySelector('.mlw-word.is-selected')?.textContent).toBe('resilient');
    expect(side.querySelectorAll('.mlt-seg')).toHaveLength(3);

    click(popover!.querySelector('[aria-label="朗读 resilient"]'));
    expect(onSpeakWord).toHaveBeenCalledWith('resilient');

    click(popover!.querySelector('.m-word-action'));
    expect(onToggleVocab).toHaveBeenCalledWith('resilient', true);
    expect(popover!.textContent).toContain('已在生词本');

    click(popover!.querySelector('[aria-label="向 Ice 提问：resilient"]'));
    expect(onAskIce).toHaveBeenCalledTimes(1);
    expect(onAskIce.mock.calls[0][0].label).toBe('查词：resilient');
    expect(onAskIce.mock.calls[0][0].prompt).toContain('resilient');
    expect(onAskIce.mock.calls[0][0].prompt).toContain('Continuous functions');
  });

  it('转写流可直接点段落标记，问 Ice 走顶部入口，无需切换标签或笔记条', () => {
    const onAskIce = vi.fn();
    const { target } = mountWorkspace({ formFactor: 'tablet-landscape', onAskIce });
    click(target.querySelector('.mlt-seg[data-segment-id="seg-2"] .mlt-seg-btn'));
    click(target.querySelector('.mlt-seg[data-segment-id="seg-2"] [data-tag="important"]'));
    expect(
      target.querySelector('.mlt-seg[data-segment-id="seg-2"]')?.classList.contains('is-marked')
    ).toBe(true);
    expect(target.querySelector('.mlt-seg[data-segment-id="seg-2"]')?.getAttribute('data-mark')).toBe(
      'important'
    );
    click(button(target, '[data-action="ask-ice-class"]'));
    expect(onAskIce).toHaveBeenCalledTimes(1);
    expect(onAskIce.mock.calls[0][0].label).toBe('课堂 · 高等数学 · 第 12 讲');
  });

  it('平板未打开资料时顶部「问 Ice」交回全景 Ice 抽屉', () => {
    const onAskIce = vi.fn();
    const { target } = mountWorkspace({
      formFactor: 'tablet-landscape',
      materials: [],
      onAskIce
    });
    expect(target.querySelector('.mlw-main')).not.toBeNull();
    click(button(target, '[data-action="ask-ice-class"]'));
    expect(onAskIce).toHaveBeenCalledWith(expect.objectContaining({ label: '课堂 · 高等数学 · 第 12 讲' }));
  });
});
