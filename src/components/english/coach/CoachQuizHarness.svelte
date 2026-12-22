<script lang="ts">
  import { untrack } from 'svelte';
  import CoachQuizPanel from './CoachQuizPanel.svelte';
  import type { EnglishCoachMaterial, EnglishCoachQuizState } from '../../../lib';

  interface Props {
    initialQuiz: EnglishCoachQuizState;
    material?: EnglishCoachMaterial | null;
    pendingGrades?: Record<string, string>;
    onHint: (questionId: string) => Promise<EnglishCoachQuizState>;
    onSubmit: (questionId: string, answer: string) => Promise<EnglishCoachQuizState>;
    onRetryGrade?: (questionId: string) => Promise<EnglishCoachQuizState> | void;
    onReplayEvidence?: (blockIndex: number, quote?: string) => void;
  }

  let {
    initialQuiz,
    material,
    pendingGrades = {},
    onHint,
    onSubmit,
    onRetryGrade,
    onReplayEvidence
  }: Props = $props();
  let quiz = $state(untrack(() => initialQuiz));

  async function handleHint(questionId: string) {
    const next = await onHint(questionId);
    if (next) quiz = next;
  }

  async function handleSubmit(questionId: string, answer: string) {
    const next = await onSubmit(questionId, answer);
    if (next) quiz = next;
  }

  async function handleRetry(questionId: string) {
    const next = await onRetryGrade?.(questionId);
    if (next) quiz = next;
  }
</script>

<CoachQuizPanel {quiz} {material} {pendingGrades} onHint={handleHint} onSubmit={handleSubmit} onRetryGrade={onRetryGrade ? handleRetry : undefined} {onReplayEvidence} />
