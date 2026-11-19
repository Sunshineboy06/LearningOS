// Installable + offline support on the page side: service worker registration, the "new version"
// prompt, the browser's install prompt, online state, and downloading the dictionary for offline use.

const DICT_CACHE = 'lo-dict';
export const DICT_SHARDS = 'abcdefghijklmnopqrstuvwxyz'.split('');

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const offline = $state({
  /** Service workers are available here (needs https or localhost). */
  supported: false,
  /** The app shell is cached and the worker controls this page. */
  ready: false,
  /** A new version finished installing and waits for a reload. */
  updateReady: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  /** Running as an installed app (own window). */
  installed: false,
  /** The browser offered an install prompt we can show. */
  canInstall: false,
  dictCached: 0,
  dictTotal: DICT_SHARDS.length,
  dictDownloading: false,
  dictError: ''
});

let installEvent: InstallPromptEvent | null = null;
let waitingWorker: ServiceWorker | null = null;

function watchForUpdate(reg: ServiceWorkerRegistration) {
  const mark = (worker: ServiceWorker | null) => {
    // Only an update when a worker already controls the page; the first install is silent.
    if (worker && navigator.serviceWorker.controller) {
      waitingWorker = worker;
      offline.updateReady = true;
    }
  };
  if (reg.waiting) mark(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const worker = reg.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') mark(worker);
    });
  });
}

export function initOffline(): void {
  if (typeof window === 'undefined') return;

  const standalone = window.matchMedia('(display-mode: standalone)');
  offline.installed = standalone.matches;
  standalone.addEventListener('change', (e) => (offline.installed = e.matches));

  window.addEventListener('online', () => {
    offline.online = true;
    void downloadDictionary();
  });
  window.addEventListener('offline', () => (offline.online = false));

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as InstallPromptEvent;
    offline.canInstall = true;
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    offline.canInstall = false;
    offline.installed = true;
  });

  // Only production builds register the worker; in dev it would cache stale modules.
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  offline.supported = true;
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'dictionary-updated') void refreshDictionaryStatus().catch(() => {});
  });

  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !offline.updateReady) return;
    const worker = navigator.serviceWorker.controller;
    if (!worker) return;
    reloading = true;
    if (worker.state === 'activated') window.location.reload();
    else worker.addEventListener('statechange', () => {
      if (worker.state === 'activated') window.location.reload();
    });
  });

  void navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then(async (reg) => {
      watchForUpdate(reg);
      await navigator.serviceWorker.ready;
      offline.ready = true;
      await refreshDictionaryStatus().catch(() => {});
      if (navigator.onLine) void downloadDictionary();
      setInterval(() => {
        if (navigator.onLine) void downloadDictionary();
      }, 5 * 60 * 1000);
      // Check for a new version now and then while the app stays open.
      setInterval(() => void reg.update().catch(() => {}), 60 * 60 * 1000);
    })
    .catch(() => {
      offline.supported = false;
    });
}

/** Switch to the new version: the waiting worker takes over and the page reloads. */
export function applyUpdate(): void {
  waitingWorker?.postMessage({ type: 'skip-waiting' });
}

export async function promptInstall(): Promise<boolean> {
  if (!installEvent) return false;
  await installEvent.prompt();
  const { outcome } = await installEvent.userChoice;
  installEvent = null;
  offline.canInstall = false;
  return outcome === 'accepted';
}

export async function refreshDictionaryStatus(): Promise<void> {
  if (!('caches' in window)) return;
  const pointer = await caches.match(new URL('dict/.active', document.baseURI), { cacheName: DICT_CACHE });
  const name = pointer ? await pointer.text() : DICT_CACHE;
  if (!await caches.has(name)) {
    offline.dictCached = 0;
    return;
  }
  const cache = await caches.open(name);
  const keys = await cache.keys();
  const names = new Set(keys.map((r) => new URL(r.url).pathname.split('/').pop()));
  offline.dictCached = DICT_SHARDS.filter((s) => names.has(`${s}.json`)).length;
}

/** Check the published dictionary and have the worker stage any replacement. */
export async function downloadDictionary(): Promise<void> {
  if (offline.dictDownloading || !offline.ready) return;
  offline.dictDownloading = true;
  offline.dictError = '';
  try {
    const worker = navigator.serviceWorker.controller ?? (await navigator.serviceWorker.ready).active;
    if (!worker) return;
    const channel = new MessageChannel();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const ok = await new Promise<boolean>((resolve) => {
        timeout = setTimeout(() => resolve(false), 65_000);
        channel.port1.onmessage = (event) => resolve(event.data.ok === true);
        worker.postMessage({ type: 'refresh-dictionary' }, [channel.port2]);
      });
      if (!ok) throw new Error('Dictionary update failed');
    } finally {
      clearTimeout(timeout);
      channel.port1.close();
    }
    await refreshDictionaryStatus();
  } catch {
    offline.dictError = offline.online ? '词典下载中断，请稍后重试' : '当前离线，联网后再下载';
  } finally {
    offline.dictDownloading = false;
  }
}
