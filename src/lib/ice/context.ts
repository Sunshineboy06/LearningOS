import type { IcePageContext, IceUiHandler } from '../types';

export const ICE_ROUTE_TARGETS = [
  'today',
  'courses',
  'space',
  'lesson',
  'article',
  'exams',
  'exam',
  'review',
  'words',
  'footprints',
  'english_coach',
  'settings',
  'search',
  'import',
  'reading',
  'notifications',
  'ice_appearance',
  'convert',
  'privacy'
] as const;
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
    if (Array.isArray(value[key])) ctx[key] = value[key].filter(v => typeof v === 'string').slice(0, key === 'availablePageActions' ? 420 : 80).map(v => v.slice(0, 200));
  }
  if (Array.isArray(value.controls)) {
    ctx.controls = value.controls.flatMap(raw => {
      if (!raw || typeof raw !== 'object') return [];
      const target = typeof raw.target === 'string' ? raw.target.slice(0, 160) : '';
      const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 120) : '';
      const role = typeof raw.role === 'string' ? raw.role.trim().slice(0, 24) : 'control';
      if (!/^[\p{L}\p{N}_.-]{1,160}$/u.test(target) || !label) return [];
      const control: NonNullable<IcePageContext['controls']>[number] = { target, label, role: role || 'control' };
      if (typeof raw.state === 'string' && raw.state.trim()) control.state = raw.state.trim().slice(0, 160);
      if (typeof raw.hint === 'string' && raw.hint.trim()) control.hint = raw.hint.trim().slice(0, 120);
      if (raw.disabled === true) control.disabled = true;
      if (Array.isArray(raw.options)) {
        const options = raw.options.filter(v => typeof v === 'string' && v.trim()).slice(0, 24).map(v => v.trim().slice(0, 60));
        if (options.length) control.options = options;
      }
      return [control];
    }).slice(0, 350);
    if (!ctx.controls.length) delete ctx.controls;
  }
  if (typeof value.articleTitle === 'string' && value.articleTitle.trim()) ctx.articleTitle = value.articleTitle.trim().slice(0, 200);
  for (const key of ['pageNumber', 'pageCount'] as const) {
    const n = value[key];
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) ctx[key] = Math.floor(n);
  }
  return ctx;
}
export function setIcePageContext(context: IcePageContext) { current = snapshot(context); }
export function getIcePageContext() { return snapshot(current); }
export function setIceUiHandler(next: IceUiHandler) {
  handler = next;
  return () => { if (handler === next) handler = undefined; };
}
export function getIceUiHandler() { return handler; }
export function getHandler() { return handler; }
