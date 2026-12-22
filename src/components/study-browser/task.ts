/** Shared host-generated task id for the controlled study browser inside a lesson / exam / course. */
export function browserTaskIdFor(ctx: {
  lessonId?: string;
  examPlanId?: string;
  spaceId?: string;
}): string {
  if (ctx.lessonId) return `lesson:${ctx.lessonId}`;
  if (ctx.examPlanId) return `exam:${ctx.examPlanId}`;
  if (ctx.spaceId) return `space:${ctx.spaceId}`;
  return 'companion';
}
