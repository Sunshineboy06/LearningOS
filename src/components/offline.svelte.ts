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

  window.addEventListener('online', () => (offline.online = true));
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

  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !offline.updateReady) return;
    reloading = true;
    window.location.reload();
  });

  void navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then(async (reg) => {
      watchForUpdate(reg);
      await navigator.serviceWorker.ready;
      offline.ready = true;
      await refreshDictionaryStatus();
      scheduleDictionaryDownload();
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
  const cache = await caches.open(DICT_CACHE);
  const keys = await cache.keys();
  const names = new Set(keys.map((r) => new URL(r.url).pathname.split('/').pop()));
  offline.dictCached = DICT_SHARDS.filter((s) => names.has(`${s}.json`)).length;
}

/** Fetch every shard once; the worker stores them in the dictionary cache. */
export async function downloadDictionary(): Promise<void> {
  if (offline.dictDownloading || !offline.ready) return;
  offline.dictDownloading = true;
  offline.dictError = '';
  try {
    await refreshDictionaryStatus();
    const cache = await caches.open(DICT_CACHE);
    for (const shard of DICT_SHARDS) {
      const url = new URL(`dict/${shard}.json`, document.baseURI).href;
      if (await cache.match(url)) continue;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await res.arrayBuffer();
      offline.dictCached += 1;
    }
    await refreshDictionaryStatus();
  } catch {
    offline.dictError = offline.online ? '词典下载中断，请稍后重试' : '当前离线，联网后再下载';
  } finally {
    offline.dictDownloading = false;
  }
}

// Download the dictionary in the background once the app has settled, so lookups work offline
// without the user having to find the button. About 6.5 MB, fetched one shard at a time.
function scheduleDictionaryDownload() {
  if (offline.dictCached >= offline.dictTotal) return;
  const run = () => {
    if (navigator.onLine) void downloadDictionary();
  };
  const win = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  setTimeout(() => (win.requestIdleCallback ? win.requestIdleCallback(run, { timeout: 10_000 }) : run()), 8000);
}
