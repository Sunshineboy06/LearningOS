// Lightweight motion primitives (Svelte 5 + CSS/light JS, no third-party dependency).
// Consumers import from '@/components/motion' or a relative '../motion' path.
// All primitives respect prefers-reduced-motion and use design tokens only.

export { default as TextShimmer } from './TextShimmer.svelte';
export { default as ShinyText } from './ShinyText.svelte';
export { default as BlurText, splitBlurWords } from './BlurText.svelte';
export { default as CountUp } from './CountUp.svelte';
export { default as SlidingNumber } from './SlidingNumber.svelte';
export { default as SpotlightCard } from './SpotlightCard.svelte';
export {
  default as ScrollProgress,
  clampProgress,
  computeScrollProgress,
  scrollToProgress
} from './ScrollProgress.svelte';
export { default as AnimatedList } from './AnimatedList.svelte';
export { default as BorderTrail } from './BorderTrail.svelte';
export { default as TransitionPanel } from './TransitionPanel.svelte';
export { default as AnimatedBackground } from './AnimatedBackground.svelte';
export { default as Tilt } from './Tilt.svelte';
export { default as InView } from './InView.svelte';
export {
  REDUCED_MOTION_QUERY,
  prefersReducedMotion,
  observeReducedMotion,
  prefersHover
} from './motionPref';
