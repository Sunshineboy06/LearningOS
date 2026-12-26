// Shared types for the root-level Ice host (Z2). No Svelte or core imports here so the effect
// executor and action registry stay directly unit-testable.

export type IceDomEffectType = 'focus' | 'highlight' | 'scroll' | 'open_panel' | 'fill';

export interface IceActionOutcome {
  ok: boolean;
  visible?: boolean;
  message?: string;
}

/** A semantic page action declared in IcePageContext.availablePageActions. */
export interface IcePageAction {
  label: string;
  /** Execute the action (used by ui.open_panel and the generic `open_panel` effect). */
  run: (
    params?: Record<string, unknown>,
    signal?: AbortSignal
  ) => IceActionOutcome | Promise<IceActionOutcome>;
  /** Element the action refers to, for focus / scroll / highlight. */
  resolve?: () => Element | null;
  focus?: (
    params?: Record<string, unknown>,
    signal?: AbortSignal
  ) => IceActionOutcome | Promise<IceActionOutcome>;
  scroll?: (
    params?: Record<string, unknown>,
    signal?: AbortSignal
  ) => IceActionOutcome | Promise<IceActionOutcome>;
  highlight?: (
    params?: Record<string, unknown>,
    signal?: AbortSignal
  ) => IceActionOutcome | Promise<IceActionOutcome>;
  fill?: (
    params?: Record<string, unknown>,
    signal?: AbortSignal
  ) => IceActionOutcome | Promise<IceActionOutcome>;
}

/** Everything the authorization card shows; parameters are rendered as plain text only. */
export interface IceAuthorizationRequest {
  capability: string;
  title: string;
  stepLabel?: string;
  params: Record<string, unknown>;
}

/** Context passed to a custom Ice orb visual when the caller provides a visual snippet. */
export interface IceOrbVisualProps {
  phase: 'idle' | 'running' | 'done' | 'error';
  open: boolean;
  dragging: boolean;
  side: 'left' | 'right';
  stepLabel: string;
  stepIndex: number;
  stepCount: number;
}

export type IceAuthorizationDecision =
  | { approved: true; scope: 'once' | 'session'; choice?: string }
  | { approved: false; message?: string };

/** Observable host step state (for tests / optional consumers). */
export interface IceHostStepState {
  phase: 'idle' | 'running' | 'done' | 'error';
  stepLabel: string;
  stepIndex: number;
  stepCount: number;
}
