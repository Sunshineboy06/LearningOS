<script lang="ts">
  interface Props {
    title?: string;
    sessionTitle?: string;
    emptyHint?: string;
    spaceId?: string;
    lessonId?: string;
    examPlanId?: string;
    articleId?: string;
    selection?: string;
    avatarVisual?: unknown;
    onClose?: () => void;
    onGoSettings?: () => void;
  }
  let {
    title = 'Ice',
    sessionTitle = '',
    emptyHint = '',
    spaceId,
    lessonId,
    examPlanId,
    articleId,
    selection,
    onClose
  }: Props = $props();
</script>

<div
  class="panel-stub"
  data-panel-stub
  data-space-id={spaceId ?? ''}
  data-lesson-id={lessonId ?? ''}
  data-exam-plan-id={examPlanId ?? ''}
  data-article-id={articleId ?? ''}
  data-selection={selection ?? ''}
>
  <strong>{title}</strong>
  <span>{sessionTitle}</span>
  <p>{emptyHint}</p>
  {#if onClose}
    <button type="button" data-panel-close onclick={onClose}>收起</button>
  {/if}
</div>
