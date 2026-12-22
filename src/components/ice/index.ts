// Public visual seams for Ice. Character art/animation can be supplied through the `visual`
// snippet props without changing the runtime contract, interaction shell, or accessibility.
export { default as IceAvatar } from './avatar/IceAvatar.svelte';
export {
  ICE_AVATAR_LABELS,
  ICE_AVATAR_STATES,
  applyIceStreamEventToAvatar,
  iceAvatarStateLabel,
  isNavigationStep,
  nextIceAvatarState,
  type IceAvatarEvent,
  type IceAvatarState,
  type IceAvatarVisualProps
} from './avatar/iceAvatarMachine';
export { default as IceOrb } from './host/IceOrb.svelte';
export type { IceOrbVisualProps } from './host/types';
export { default as IceGenerationProgress } from './progress/IceGenerationProgress.svelte';
export {
  ICE_GENERATION_PHASES,
  ICE_PROGRESS_COPY,
  iceGenerationPhaseLabel,
  liveGenerationPhase,
  type IceGenerationPhase,
  type IceProgressIndicatorProps,
  type LiveGenerationSignal
} from './progress/iceProgress';
