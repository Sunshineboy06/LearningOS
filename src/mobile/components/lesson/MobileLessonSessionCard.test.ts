import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import MobileLessonSessionCard from './MobileLessonSessionCard.svelte';
import type { LessonSessionView } from './lessonSessionView';

const SESSION: LessonSessionView = {
  sessionId: 'lesson-s1-live-1700000000000',
  spaceId: 's1',
  title: '空间解析几何',
  startedAt: 1700000000000,
  durationMs: 95000,
  segments: [
    { id: 'seg-1', timeMs: 2000, text: '今天我们讲平面方程。' },
    { id: 'seg-2', timeMs: 9000, text: '注意法向量的方向。' }
  ],
  photos: [
    {
      id: 'p1',
      timeMs: 5000,
      src: 'https://appassets.learningos.local/captures/s1/a.jpg',
      caption: '板书 1'
    }
  ],
  anchors: [
    { id: 'a1', timeMs: 9000, tag: 'important', text: '注意法向量的方向。', segmentId: 'seg-2' }
  ],
  recordings: [
    {
      fileName: '0000-a.ogg',
      url: 'https://appassets.learningos.local/recordings/s1/0000-a.ogg',
      bytes: 12000,
      modifiedAt: 1700000000000
    },
    {
      fileName: '0001-b.ogg',
      url: 'https://appassets.learningos.local/recordings/s1/0001-b.ogg',
      bytes: 12000,
      modifiedAt: 1700000008000
    }
  ],
  overview: null
};

let app: ReturnType<typeof mount> | null = null;
let target: HTMLDivElement;

function render(props: { expanded?: boolean; onToggle?: () => void; session?: LessonSessionView } = {}) {
  target = document.createElement('div');
  document.body.appendChild(target);
  app = mount(MobileLessonSessionCard, {
    target,
    props: {
      session: props.session ?? SESSION,
      expanded: props.expanded ?? false,
      onToggle: props.onToggle
    }
  });
  flushSync();
  return target;
}

beforeEach(() => {
  document.body.innerHTML = '';
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
});

afterEach(() => {
  if (app) {
    unmount(app);
    app = null;
  }
  vi.restoreAllMocks();
});

describe('MobileLessonSessionCard 课堂记录回看', () => {
  it('收起时只显示标题、时间与录音/板书/转写徽标，点击切换展开', () => {
    const onToggle = vi.fn();
    render({ onToggle });
    expect(target.querySelector('.mls')?.classList.contains('is-expanded')).toBe(false);
    expect(target.textContent).toContain('空间解析几何');
    expect(target.querySelector('[data-badge="audio"]')?.textContent).toContain('录音');
    expect(target.querySelector('[data-badge="photos"]')?.textContent).toContain('板书 1');
    expect(target.querySelector('[data-badge="transcript"]')?.textContent).toContain('转写 2 段');
    expect(target.querySelector('.mls-body')).toBeNull();
    target.querySelector<HTMLButtonElement>('[data-action="toggle-session"]')!.click();
    flushSync();
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('展开后显示录音播放器、板书照片、转写文字与标记，并可放大板书', async () => {
    render({ expanded: true });
    expect(target.querySelectorAll('[data-audio-player]')).toHaveLength(1);
    expect(target.querySelector('[data-audio-player]')?.getAttribute('data-parts')).toBe('2');
    expect(target.querySelector('.mls-transcript')?.textContent).toContain('今天我们讲平面方程');
    expect(target.querySelector('.mls-seg[data-segment-id="seg-2"] .mls-mark')?.textContent).toContain('老师强调');

    const playBtn = target.querySelector<HTMLButtonElement>('[data-action="toggle-audio"]')!;
    playBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    expect(playBtn.getAttribute('aria-label')).toBe('暂停录音');

    const photoBtn = target.querySelector<HTMLButtonElement>('[data-photo-index="0"]')!;
    expect(photoBtn.querySelector('img')?.getAttribute('src')).toContain('/captures/s1/a.jpg');
    photoBtn.click();
    flushSync();
    const viewer = target.querySelector('.mls-viewer');
    expect(viewer?.querySelector('img')?.getAttribute('src')).toContain('/captures/s1/a.jpg');
    target.querySelector<HTMLButtonElement>('[data-action="close-photo"]')!.click();
    flushSync();
    expect(target.querySelector('.mls-viewer')).toBeNull();
  });

  it('Ogg 分段时长未知时用原生扫描的分段时长显示总时长', () => {
    render({
      expanded: true,
      session: {
        ...SESSION,
        recordings: SESSION.recordings.map((part, index) => ({
          ...part,
          durationMs: index === 0 ? 2000 : 4000
        }))
      }
    });
    const times = Array.from(target.querySelectorAll('.lap-time')).map((node) => node.textContent?.trim());
    expect(times).toEqual(['00:00', '00:02']);
    expect(target.querySelector('.lap-parts')?.textContent).toContain('共 00:06');
  });

  it('没有转写时明确提示录音已保存可稍后补转', () => {
    render({
      expanded: true,
      session: { ...SESSION, segments: [], anchors: [], photos: [] }
    });
    expect(target.querySelector('[data-audio-player]')?.getAttribute('data-parts')).toBe('2');
    expect(target.querySelector('[data-session-no-transcript]')?.textContent).toContain('录音保存在本机');
  });
});
