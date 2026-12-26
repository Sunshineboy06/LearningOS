export type Unsubscribe = () => void;

/** Minimal change notifier used by the stores so the UI can refresh lists. */
export function createSignal() {
  const listeners = new Set<() => void>();
  return {
    subscribe(cb: () => void): Unsubscribe {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    emit() {
      for (const cb of listeners) cb();
    }
  };
}

export const reviewCompleted = createSignal();
export const exercisesChanged = createSignal();
export const spacesChanged = createSignal();
export const flashcardsChanged = createSignal();
export const capturesChanged = createSignal();
export const chatChanged = createSignal();
export const knowledgeChanged = createSignal();
export const plannerChanged = createSignal();
export const examsChanged = createSignal();
export const memoryChanged = createSignal();
export const timelineChanged = createSignal();
export const notificationsChanged = createSignal();
export const trashChanged = createSignal();
export const providersChanged = createSignal();
export const lessonsChanged = createSignal();
export const englishChanged = createSignal();
export const englishCoachChanged = createSignal();
export const onEnglishCoachChanged = englishCoachChanged.subscribe;
export const notesChanged = createSignal();
export const inquiriesChanged = createSignal();
export const insightsChanged = createSignal();
export const examplansChanged = createSignal();
export const iceTasksChanged = createSignal();
export const onIceTasksChangedSignal = iceTasksChanged.subscribe;
