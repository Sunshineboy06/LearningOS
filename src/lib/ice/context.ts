import type { IcePageContext, IceUiHandler } from '../types';

export const ICE_ROUTE_TARGETS = ['today', 'space', 'lesson', 'article', 'exam', 'review', 'words', 'footprints', 'english_coach', 'settings', 'search', 'import', 'reading'] as const;
let current: IcePageContext = { page: 'ice', route: '#/ice', title: 'Ice' };
let handler: IceUiHandler | undefined;
// Project only the documented fields: UI stores can contain unrelated settings.
export function snapshot(value: IcePageContext): IcePageContext {
  const { page, title } = value;
  const route = value.route.split('?')[0].slice(0, 512);
  const ctx: IcePageContext = { page, title: title.slice(0, 200), route };
  for (const key of ['tab', 'spaceId', 'lessonId', 'articleId', 'examPlanId', 'wordbookId', 'selection', 'pending'] as const) {
    if (typeof value[key] === 'string') ctx[key] = value[key].slice(0, key === 'selection' ? 4000 : 256);
  }
  for (const key of ['visibleItems', 'availablePageActions'] as const) {
    if (Array.isArray(value[key])) ctx[key] = value[key].filter(v => typeof v === 'string').slice(0, 80).map(v => v.slice(0, 200));
  }
  return ctx;
}
export function setIcePageContext(context: IcePageContext) { current = snapshot(context); }
export function getIcePageContext() { return snapshot(current); }
export function setIceUiHandler(next: IceUiHandler) {
  handler = next;
  return () => { if (handler === next) handler = undefined; };
}
export function getHandler() { return handler; }
