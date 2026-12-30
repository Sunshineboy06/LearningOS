// First-screen barrel. App.svelte, main.ts, TodayView and the other modules that load before
// the first paint import from here instead of `./index`, so the full contract barrel (which
// statically re-exports Ice runtime, diagram/3D, Markdown, print-html, ts-fsrs, …) stays in
// lazily loaded view chunks. Keep this file limited to modules the home screen really needs.
export * from './types';

export { getCurrentUser, getSyncStatus, onAccountChanged, onSyncStatus } from './account';
export { onProvidersChanged, syncHfutAi4sHelper, ensureBetaDefaultProvider } from './ai-providers';
export { ensureSampleArticle, listArticles, onArticlesChanged, emitArticlesChanged } from './articles';
export { getDataBackendStatus, onDataBackendChanged } from './data-backend';
export {
  isDesktopShell,
  onDesktopOpenCompanion,
  closeWindow,
  minimizeWindow,
  onWindowMaximizedChanged,
  startWindowDragging,
  toggleMaximizeWindow,
  openReadingBrowser
} from './desktop-api';
export { checkDesktopUpdate, installDesktopUpdate } from './desktop-update';
export { listExamPlans, onExamPlansChanged } from './exam-plans';
export { listDiagnosticSessions, listExams } from './exams';
export { dueFlashcardCount, onFlashcardsChanged } from './flashcards';
export { gatewayNames, autoClaimGatewayCheckins, restoreGateways } from './gateway';
export { onInquiriesChanged } from './inquiries';
export { recordPageView, saveSectionRoute, getLastLearningLocation } from './location';
export { onNotificationsChanged, refreshNotifications, unreadNotificationCount } from './notifications';
export { onPlannerChanged, listStudyTasks } from './planner';
export { dueCount } from './review';
export { onSpacesChanged, listSpaces } from './spaces';
export { onStatsChanged, getHomeStats } from './stats';
export { getTodayDigest } from './today';
export { onTrashChanged } from './trash';
export { onWordsChanged } from './words';

// Same wrapper as in ./index (English Coach stays a dynamic import).
export async function listEnglishCoachSessions(limit?: number) {
  return (await import('./english-coach')).listEnglishCoachSessions(limit);
}

// Reading shelf bookshelf API (daily push + settings): the module is heavy, so it stays a lazy
// import behind the already-async calls the Today reading entry makes.
type BookshelfModule = typeof import('./ice/bookshelf');
export async function getBookshelfDaily(): ReturnType<BookshelfModule['getBookshelfDaily']> {
  return (await import('./ice/bookshelf')).getBookshelfDaily();
}
export async function refreshBookshelf(
  ...args: Parameters<BookshelfModule['refreshBookshelf']>
): ReturnType<BookshelfModule['refreshBookshelf']> {
  return (await import('./ice/bookshelf')).refreshBookshelf(...args);
}
export async function getBookshelfSettings(): ReturnType<BookshelfModule['getBookshelfSettings']> {
  return (await import('./ice/bookshelf')).getBookshelfSettings();
}
export async function setBookshelfSettings(
  ...args: Parameters<BookshelfModule['setBookshelfSettings']>
): ReturnType<BookshelfModule['setBookshelfSettings']> {
  return (await import('./ice/bookshelf')).setBookshelfSettings(...args);
}
export async function confirmDeleteExpiredDailyPushes(
  ...args: Parameters<BookshelfModule['confirmDeleteExpiredDailyPushes']>
): ReturnType<BookshelfModule['confirmDeleteExpiredDailyPushes']> {
  return (await import('./ice/bookshelf')).confirmDeleteExpiredDailyPushes(...args);
}
export async function snoozeExpiredDailyPushes(
  ...args: Parameters<BookshelfModule['snoozeExpiredDailyPushes']>
): ReturnType<BookshelfModule['snoozeExpiredDailyPushes']> {
  return (await import('./ice/bookshelf')).snoozeExpiredDailyPushes(...args);
}
export async function saveBookshelfItem(
  ...args: Parameters<BookshelfModule['saveBookshelfItem']>
): ReturnType<BookshelfModule['saveBookshelfItem']> {
  return (await import('./ice/bookshelf')).saveBookshelfItem(...args);
}

// Lazy Android realtime lightweight sync lifecycle (kept out of first-screen desktop bundle).
export async function startAndroidRealtimeSync(): Promise<() => void> {
  return (await import('./storage/companion')).startAndroidRealtimeSync();
}

// Lazy desktop runner that executes mobile-delegated companion tasks.
export async function startCompanionTaskRunner(): Promise<() => void> {
  return (await import('./companion-tasks')).startCompanionTaskRunner();
}

// Lazy one-time PDF block self-check; keeps pdf.js and the repair logic out of the first-screen chunk.
export async function runPdfBlockSelfCheck() {
  return (await import('./import/pdf-reblock')).runPdfBlockSelfCheck();
}
