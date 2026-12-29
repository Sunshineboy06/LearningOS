import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { androidBridge, type HapticPattern, type IceOrbMood } from '../../bridge';
import {
  createStreamHapticController,
  DONE_JUMP_DURATION_MS,
  STREAM_PULSE_MIN_INTERVAL_MS,
  TOOL_NOD_DURATION_MS
} from './streamHaptics';

function firedPatterns(spy: ReturnType<typeof vi.spyOn>): HapticPattern[] {
  return spy.mock.calls.map((call) => call[0] as HapticPattern);
}

describe('createStreamHapticController', () => {
  let hapticSpy: ReturnType<typeof vi.spyOn>;
  let moods: IceOrbMood[];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    hapticSpy = vi.spyOn(androidBridge, 'haptic').mockImplementation(() => {});
    moods = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('onStart 切入 think，首个非空 token 触发 streamFirstToken 并切入 talk', () => {
    const controller = createStreamHapticController((mood) => moods.push(mood));

    controller.onStart();
    expect(moods).toEqual(['think']);

    controller.onToken('');
    expect(hapticSpy).not.toHaveBeenCalled();
    expect(moods).toEqual(['think']);

    controller.onToken('你');
    expect(firedPatterns(hapticSpy)).toEqual(['streamFirstToken']);
    expect(moods).toEqual(['think', 'talk']);

    controller.dispose();
  });

  it('高频 token 下流式脉搏按 95ms 节流，且不再重复首字震动', () => {
    const controller = createStreamHapticController((mood) => moods.push(mood));

    controller.onStart();
    controller.onToken('a');
    controller.onToken('b');
    controller.onToken('c');
    expect(firedPatterns(hapticSpy)).toEqual(['streamFirstToken']);

    vi.advanceTimersByTime(STREAM_PULSE_MIN_INTERVAL_MS - 1);
    controller.onToken('d');
    expect(firedPatterns(hapticSpy)).toEqual(['streamFirstToken']);

    vi.advanceTimersByTime(1);
    controller.onToken('e');
    expect(firedPatterns(hapticSpy)).toEqual(['streamFirstToken', 'streamPulse']);

    controller.onToken('f');
    expect(firedPatterns(hapticSpy)).toEqual(['streamFirstToken', 'streamPulse']);

    vi.advanceTimersByTime(STREAM_PULSE_MIN_INTERVAL_MS);
    controller.onToken('g');
    expect(firedPatterns(hapticSpy)).toEqual([
      'streamFirstToken',
      'streamPulse',
      'streamPulse'
    ]);
    expect(moods).toEqual(['think', 'talk']);

    controller.dispose();
  });

  it('onToolDone 触发 toolDone 并短暂 nod 后回到 talk', () => {
    const controller = createStreamHapticController((mood) => moods.push(mood));

    controller.onStart();
    controller.onToken('开始');
    moods = [];

    controller.onToolDone();
    expect(hapticSpy).toHaveBeenCalledWith('toolDone');
    expect(moods).toEqual(['nod']);

    vi.advanceTimersByTime(TOOL_NOD_DURATION_MS - 1);
    expect(moods).toEqual(['nod']);

    vi.advanceTimersByTime(1);
    expect(moods).toEqual(['nod', 'talk']);

    controller.dispose();
  });

  it('onDone 触发 streamDone 并短暂 jump 后回到 idle', () => {
    const controller = createStreamHapticController((mood) => moods.push(mood));

    controller.onStart();
    controller.onToken('完成');
    moods = [];

    controller.onDone();
    expect(hapticSpy).toHaveBeenCalledWith('streamDone');
    expect(moods).toEqual(['jump']);

    vi.advanceTimersByTime(DONE_JUMP_DURATION_MS);
    expect(moods).toEqual(['jump', 'idle']);

    controller.dispose();
  });

  it('onDone 会取消尚未执行的 nod 回切定时器', () => {
    const controller = createStreamHapticController((mood) => moods.push(mood));

    controller.onStart();
    controller.onToken('进度');
    moods = [];
    controller.onToolDone();
    controller.onDone();

    expect(moods).toEqual(['nod', 'jump']);
    vi.advanceTimersByTime(DONE_JUMP_DURATION_MS * 2);
    expect(moods).toEqual(['nod', 'jump', 'idle']);
    expect(moods).not.toContain('talk');

    controller.dispose();
  });

  it('onError 触发 error 并立即回到 idle，且清理挂起定时器', () => {
    const controller = createStreamHapticController((mood) => moods.push(mood));

    controller.onStart();
    controller.onToken('生成中');
    controller.onToolDone();
    moods = [];

    controller.onError();
    expect(hapticSpy).toHaveBeenCalledWith('error');
    expect(moods).toEqual(['idle']);

    vi.advanceTimersByTime(DONE_JUMP_DURATION_MS);
    expect(moods).toEqual(['idle']);

    controller.dispose();
  });

  it('下一次流开始前清理旧定时器，状态可完整重置', () => {
    const controller = createStreamHapticController((mood) => moods.push(mood));

    controller.onStart();
    controller.onToken('第一轮');
    controller.onDone();
    moods = [];

    controller.onStart();
    expect(moods).toEqual(['think']);
    vi.advanceTimersByTime(DONE_JUMP_DURATION_MS);
    expect(moods).toEqual(['think']);

    controller.onToken('第二轮');
    expect(firedPatterns(hapticSpy)).toContain('streamFirstToken');
    expect(moods).toEqual(['think', 'talk']);

    controller.dispose();
  });
});
