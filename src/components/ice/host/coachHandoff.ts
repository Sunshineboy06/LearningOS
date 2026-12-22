// Helpers for the Ice → English Coach session handoff (Z2 P2-A).
//
// EnglishView consumes the sessionStorage handoff once on mount and renders `.coach-workspace`
// after its async boot succeeds. App remounts EnglishView for same-route handoffs and uses this
// poll to verify the requested workspace actually opened instead of trusting the route alone.

export interface CoachWorkspaceWaitOptions {
  /** Document to inspect (defaults to the global document). */
  doc?: Document | undefined;
  /** Optional check so navigation away/abort stops polling early. */
  isCoachRoute?: () => boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Test seam for custom timers (defaults to the document view's setTimeout). */
  schedule?: (callback: () => void, ms: number) => unknown;
}

/** True when the English Coach workspace (not the loading/error/home state) is on screen. */
export function isEnglishCoachWorkspaceVisible(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined
): boolean {
  if (!doc) return true;
  const root = doc.querySelector('.main-area') ?? doc;
  const page = root.querySelector('.english-coach-page');
  if (!page) return false;
  if (page.querySelector('.coach-loading')) return false;
  return Boolean(page.querySelector('.coach-workspace'));
}

/** Poll until the Coach workspace opens, the navigation is aborted, or the timeout expires. */
export function waitForEnglishCoachWorkspace(
  options: CoachWorkspaceWaitOptions = {}
): Promise<boolean> {
  const doc = 'doc' in options ? options.doc : typeof document !== 'undefined' ? document : undefined;
  const timeoutMs = options.timeoutMs ?? 2500;
  const { signal, isCoachRoute } = options;
  const schedule =
    options.schedule ??
    (doc?.defaultView?.setTimeout
      ? doc.defaultView.setTimeout.bind(doc.defaultView)
      : (callback: () => void, ms: number) => setTimeout(callback, ms));

  if (!doc) return Promise.resolve(true);
  if (signal?.aborted) return Promise.resolve(false);
  if (isCoachRoute && !isCoachRoute()) return Promise.resolve(false);

  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(ok);
    };
    const onAbort = () => done(false);
    signal?.addEventListener('abort', onAbort, { once: true });
    const started = Date.now();
    const check = () => {
      if (signal?.aborted || (isCoachRoute && !isCoachRoute())) {
        done(false);
        return;
      }
      if (isEnglishCoachWorkspaceVisible(doc)) {
        done(true);
        return;
      }
      if (Date.now() - started >= timeoutMs) {
        done(false);
        return;
      }
      timer = schedule(check, 24) as ReturnType<typeof setTimeout>;
    };
    check();
  });
}
