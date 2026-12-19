import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { EnglishCoachMaterial, ReadAloudController } from '../../../lib';

const mocks = vi.hoisted(() => ({
  readAloud: vi.fn(),
  stopSpeaking: vi.fn()
}));

vi.mock('../../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib')>();
  return { ...actual, ...mocks };
});

import CoachShadowWorkbench from './CoachShadowWorkbench.svelte';

const material: EnglishCoachMaterial = {
  id: 'material-1',
  sessionId: 'session-1',
  title: 'A Study Habit',
  sourceType: 'text',
  blocks: [
    { type: 'p', text: 'First paragraph for shadowing.' },
    { type: 'p', text: 'Second paragraph for shadowing.' }
  ],
  createdAt: 1
};

let controllers: Array<{
  stop: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  resume: ReturnType<typeof vi.fn>;
}> = [];

let app: ReturnType<typeof mount> | null = null;

function mountView() {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(CoachShadowWorkbench, {
    target: document.body,
    props: { material }
  });
  flushSync();
}

function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
    node.textContent?.includes(label)
  );
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

function click(el: Element) {
  (el as HTMLElement).click();
  flushSync();
}

function text(): string {
  return document.body.textContent ?? '';
}

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  state = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: BlobEvent) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(public stream: MediaStream) {
    FakeMediaRecorder.instances.push(this);
  }

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['fake-audio'], { type: 'audio/webm' }) } as BlobEvent);
    this.onstop?.();
  }
}

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

function setMediaDevices(getUserMedia: ReturnType<typeof vi.fn> | undefined) {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: getUserMedia ? { getUserMedia } : undefined
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  controllers = [];
  FakeMediaRecorder.instances = [];
  document.body.innerHTML = '';
  mocks.readAloud.mockImplementation(() => {
    const controller = { stop: vi.fn(), pause: vi.fn(), resume: vi.fn() };
    controllers.push(controller);
    return {
      ...controller,
      get playing() {
        return false;
      }
    } as unknown as ReadAloudController;
  });
  mocks.stopSpeaking.mockImplementation(() => {});
  setMediaDevices(vi.fn());
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:fake-recording')
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: vi.fn()
  });
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  if (originalMediaDevices) Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
  else Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: originalCreateObjectURL
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: originalRevokeObjectURL
  });
});

describe('CoachShadowWorkbench', () => {
  it('shows no auto playback or microphone until clicked, then reads, pauses and stops demo audio', () => {
    mountView();
    expect(text()).toContain('当前仅录音回放，发音评分将在评分包接入后提供。');
    expect(text()).toContain('First paragraph for shadowing.');
    expect(mocks.readAloud).not.toHaveBeenCalled();
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();

    click(button('读整段'));
    expect(mocks.readAloud).toHaveBeenCalledTimes(1);
    expect(mocks.readAloud.mock.calls[0][0]).toEqual(material.blocks);
    expect(mocks.readAloud.mock.calls[0][1]).toBe(0);
    expect(text()).toContain('正在播放示范朗读…');

    click(button('暂停'));
    expect(controllers[0].pause).toHaveBeenCalled();
    expect(text()).toContain('示范朗读已暂停');
    click(button('继续'));
    expect(controllers[0].resume).toHaveBeenCalled();

    click(button('停止'));
    expect(controllers[0].stop).toHaveBeenCalled();
    expect(mocks.stopSpeaking).toHaveBeenCalled();
    expect(text()).not.toContain('正在播放示范朗读…');

    // Per-paragraph playback sends just that block.
    const paragraphButtons = [...document.querySelectorAll<HTMLButtonElement>('.passage-play')];
    expect(paragraphButtons).toHaveLength(2);
    click(paragraphButtons[1]);
    expect(mocks.readAloud).toHaveBeenCalledTimes(2);
    expect(mocks.readAloud.mock.calls[1][0]).toEqual([material.blocks[1]]);
  });

  it('records, plays back a blob URL and releases the microphone tracks', async () => {
    const stopTrack = vi.fn();
    const fakeStream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
    const getUserMedia = vi.fn(async () => fakeStream);
    setMediaDevices(getUserMedia);
    mountView();

    click(button('开始录音'));
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledWith({ audio: true }));
    await vi.waitFor(() => expect(text()).toContain('正在录音…'));

    click(button('停止录音'));
    await vi.waitFor(() => expect(document.querySelector('audio')?.getAttribute('src')).toBe('blob:fake-recording'));
    expect(stopTrack).toHaveBeenCalled();
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(text()).toContain('回放刚才的录音');

    // A second recording is stopped and its track/URL released when the workbench unmounts.
    const secondStopTrack = vi.fn();
    const secondStream = { getTracks: () => [{ stop: secondStopTrack }] } as unknown as MediaStream;
    getUserMedia.mockResolvedValueOnce(secondStream);
    click(button('开始录音'));
    await vi.waitFor(() => expect(text()).toContain('正在录音…'));
    if (app) unmount(app);
    app = null;
    expect(secondStopTrack).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake-recording');
    expect(FakeMediaRecorder.instances.length).toBe(2);
  });

  it('shows a Chinese error when microphone permission is denied', async () => {
    const getUserMedia = vi.fn(async () => {
      throw { name: 'NotAllowedError' };
    });
    setMediaDevices(getUserMedia);
    mountView();

    click(button('开始录音'));
    await vi.waitFor(() => expect(text()).toContain('没有麦克风权限'));
    expect(text()).not.toContain('正在录音…');
  });
});
