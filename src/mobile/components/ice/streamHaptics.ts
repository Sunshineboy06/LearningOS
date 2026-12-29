import { androidBridge } from '../../bridge';
import type { IceOrbMood } from '../../bridge';

export const STREAM_PULSE_MIN_INTERVAL_MS = 95;
export const TOOL_NOD_DURATION_MS = 220;
export const DONE_JUMP_DURATION_MS = 320;

export interface StreamHapticController {
  onStart(): void;
  onToken(delta: string): void;
  onToolDone(): void;
  onDone(): void;
  onError(): void;
  dispose(): void;
}

/**
 * AI 流式回复全周期触觉与 Ice 表情编排：
 * onStart → think；首字 → streamFirstToken + talk；
 * 后续增量 → 节流 streamPulse；onToolDone → toolDone + nod → talk；
 * onDone → streamDone + jump → idle；onError → error + idle。
 */
export function createStreamHapticController(
  onMoodChange?: (mood: IceOrbMood) => void
): StreamHapticController {
  let mood: IceOrbMood = 'idle';
  let streaming = false;
  let sawToken = false;
  let lastPulseAt = Number.NEGATIVE_INFINITY;
  let moodTimer: ReturnType<typeof setTimeout> | null = null;
  let generation = 0;

  function emitMood(next: IceOrbMood) {
    if (next === mood) return;
    mood = next;
    onMoodChange?.(next);
  }

  function cancelPendingMood() {
    generation += 1;
    if (moodTimer !== null) {
      clearTimeout(moodTimer);
      moodTimer = null;
    }
  }

  function scheduleMood(next: IceOrbMood, delayMs: number) {
    const gen = generation;
    moodTimer = setTimeout(() => {
      moodTimer = null;
      if (gen === generation) emitMood(next);
    }, delayMs);
  }

  return {
    onStart() {
      cancelPendingMood();
      streaming = true;
      sawToken = false;
      lastPulseAt = Number.NEGATIVE_INFINITY;
      emitMood('think');
    },

    onToken(delta: string) {
      if (!delta) return;
      const now = Date.now();
      if (!streaming || !sawToken) {
        cancelPendingMood();
        streaming = true;
        sawToken = true;
        lastPulseAt = now;
        androidBridge.haptic('streamFirstToken');
        emitMood('talk');
        return;
      }
      if (now - lastPulseAt < STREAM_PULSE_MIN_INTERVAL_MS) return;
      lastPulseAt = now;
      androidBridge.haptic('streamPulse');
    },

    onToolDone() {
      cancelPendingMood();
      androidBridge.haptic('toolDone');
      emitMood('nod');
      scheduleMood(streaming ? 'talk' : 'idle', TOOL_NOD_DURATION_MS);
    },

    onDone() {
      cancelPendingMood();
      streaming = false;
      sawToken = false;
      androidBridge.haptic('streamDone');
      emitMood('jump');
      scheduleMood('idle', DONE_JUMP_DURATION_MS);
    },

    onError() {
      cancelPendingMood();
      streaming = false;
      sawToken = false;
      androidBridge.haptic('error');
      emitMood('idle');
    },

    dispose() {
      cancelPendingMood();
    }
  };
}
