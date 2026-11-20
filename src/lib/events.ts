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
