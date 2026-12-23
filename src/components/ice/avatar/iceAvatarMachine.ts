import type { IceStreamEvent, IceToolStep } from '../../../lib';

/** Character states for the replaceable Ice avatar placeholder. */
export type IceAvatarState =
  | 'idle'
  | 'thinking'
  | 'tool'
  | 'navigating'
  | 'speaking'
  | 'done'
  | 'error'
  | 'cancelled';

export const ICE_AVATAR_STATES: readonly IceAvatarState[] = [
  'idle',
  'thinking',
  'tool',
  'navigating',
  'speaking',
  'done',
  'error',
  'cancelled'
];

export const ICE_AVATAR_LABELS: Record<IceAvatarState, string> = {
  idle: '待机',
  thinking: '思考中',
  tool: '调用能力',
  navigating: '正在导航',
  speaking: '正在回答',
  done: '已完成',
  error: '出错了',
  cancelled: '已停止'
};

/** Context passed to a custom Ice avatar visual; the outer shell keeps accessibility and sizing. */
export interface IceAvatarVisualProps {
  state: IceAvatarState;
  stateLabel: string;
  size: number;
  name: string;
}

export type IceAvatarEvent =
  | { type: 'reset' }
  | { type: 'send' }
  | { type: 'thinking' }
  | { type: 'speaking' }
  | { type: 'navigate' }
  | { type: 'success' }
  | { type: 'failure' }
  | { type: 'stop' }
  | { type: 'step'; step: Pick<IceToolStep, 'name' | 'status'> }
  | { type: 'stream'; event: IceStreamEvent };

/**
 * Named capabilities whose manifest effect is `navigate` (or that move the page/panel focus).
 * Keep this in sync with `src/lib/ice/manifest.ts`: `ui.highlight` and `ui.toast` are feedback
 * effects, not navigation, so they stay in the normal tool state.
 */
const NAVIGATION_CAPABILITIES: ReadonlySet<string> = new Set([
  'review.open_review',
  'library.open_article',
  'settings.open_section',
  'english.handoff_to_coach',
  'english.open_coach',
  'exam.create_plan',
  'ui.focus',
  'ui.scroll',
  'ui.open_panel'
]);

/** Navigation capabilities put the avatar into the navigating state (floating ball / page steps). */
export function isNavigationStep(name: string): boolean {
  const clean = (name ?? '').trim();
  if (!clean) return false;
  return clean.startsWith('nav.') || NAVIGATION_CAPABILITIES.has(clean);
}

/**
 * Pure state machine driven by runtime events/state. Never inspects natural-language input:
 * callers pass structured events or explicit phase transitions.
 */
export function nextIceAvatarState(current: IceAvatarState, event: IceAvatarEvent): IceAvatarState {
  switch (event.type) {
    case 'reset':
      return 'idle';
    case 'send':
    case 'thinking':
      return 'thinking';
    case 'navigate':
      return 'navigating';
    case 'speaking':
      return 'speaking';
    case 'success':
      return 'done';
    case 'failure':
      return 'error';
    case 'stop':
      return 'cancelled';
    case 'step': {
      const status = event.step?.status;
      if (status === 'running') return isNavigationStep(event.step.name) ? 'navigating' : 'tool';
      if (status === 'error') return 'error';
      if (status === 'cancelled') return 'cancelled';
      // A completed step means the runtime is thinking about the next step or reply.
      if (current === 'tool' || current === 'navigating') return 'thinking';
      return current;
    }
    case 'stream':
      return applyIceStreamEventToAvatar(current, event.event);
    default:
      return current;
  }
}

/** Applies one structured Ice stream event to the avatar state. */
export function applyIceStreamEventToAvatar(
  current: IceAvatarState,
  event: IceStreamEvent
): IceAvatarState {
  switch (event.type) {
    case 'thinking':
      return nextIceAvatarState(current, { type: 'thinking' });
    case 'delta':
    case 'replace':
      return nextIceAvatarState(current, { type: 'speaking' });
    case 'step':
      return nextIceAvatarState(current, { type: 'step', step: event.step });
    case 'done':
      return nextIceAvatarState(current, { type: event.result.ok ? 'success' : 'failure' });
    case 'error':
      return nextIceAvatarState(current, { type: 'failure' });
    case 'cancelled':
      return nextIceAvatarState(current, { type: 'stop' });
    default:
      return current;
  }
}

/** Maps a plain avatar-state label for status chips / aria labels. */
export function iceAvatarStateLabel(state: IceAvatarState): string {
  return ICE_AVATAR_LABELS[state] ?? ICE_AVATAR_LABELS.idle;
}
