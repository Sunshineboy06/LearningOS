// Installable + offline support on the page side: service worker registration, the "new version"
// prompt, the browser's install prompt, online state, and downloading the dictionary for offline use.

import { isDesktopShell } from '../lib/light';
import { DICTIONARY_CACHE_TOTAL, countCachedDictionaryFiles } from './offline-dict-files';

export { DICT_SHARDS, DICTIONARY_CACHE_FILES, DICTIONARY_CACHE_TOTAL } from './offline-dict-files';

const DICT_CACHE = 'lo-dict';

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
  /** The update button is waiting for the new worker to take over. */
  updating: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  /** Running as an installed app (own window). */
  installed: false,
  /** The browser offered an install prompt we can show. */
  canInstall: false,
  dictCached: 0,
  dictTotal: DICTIONARY_CACHE_TOTAL,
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
  const watchInstalling = () => {
    const worker = reg.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') mark(worker);
    });
  };
  reg.addEventListener('updatefound', watchInstalling);
  watchInstalling();
  mark(reg.waiting);
}

export function initOffline(): void {
  if (typeof window === 'undefined') return;

  const standalone = window.matchMedia('(display-mode: standalone)');
  offline.installed = standalone.matches;
  standalone.addEventListener('change', (e) => (offline.installed = e.matches));

  window.addEventListener('online', () => {
    offline.online = true;
    if (!isDesktopShell()) void downloadDictionary();
  });
  window.addEventListener('offline', () => (offline.online = false));

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as InstallPromptEvent;
    offline.canInstall = offline.ready && !offline.installed;
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    offline.canInstall = false;
    offline.installed = true;
  });

  // The desktop shell bundles the page and dictionary assets; WebView2 cannot install this
  // service worker against the app protocol, and it has no browser install prompt either.
  // Only production browser builds register the worker; in dev it would cache stale modules.
  if (isDesktopShell() || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  offline.supported = true;
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'dictionary-updated') void refreshDictionaryStatus().catch(() => {});
  });

  const markReady = () => {
    if (offline.ready) return;
    offline.ready = true;
    offline.canInstall = !!installEvent && !offline.installed;
    void refreshDictionaryStatus().catch(() => {});
    if (navigator.onLine) void downloadDictionary();
  };

  let previousController = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const worker = navigator.serviceWorker.controller;
    if (!worker) return;
    const upgraded = previousController && previousController !== worker;
    previousController = worker;
    const onActivated = () => {
      if (worker.state !== 'activated') return;
      worker.removeEventListener('statechange', onActivated);
      if (upgraded) window.location.reload();
      else markReady();
    };
    worker.addEventListener('statechange', onActivated);
    onActivated();
  });

  void navigator.serviceWorker
    .register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then((reg) => {
      watchForUpdate(reg);
      if (navigator.serviceWorker.controller?.state === 'activated') markReady();
      // Check immediately on load instead of waiting for the first hourly tick.
      void reg.update().catch(() => {});
      const checkUpdate = () => {
        if (navigator.onLine) void reg.update().catch(() => {});
      };
      setInterval(() => {
        if (navigator.onLine) void downloadDictionary();
      }, 5 * 60 * 1000);
      setInterval(checkUpdate, 10 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkUpdate();
      });
      window.addEventListener('online', checkUpdate);
    })
    .catch(() => {
      // An existing controller can still serve the app if registration fails offline.
      if (navigator.serviceWorker.controller?.state === 'activated') markReady();
      else offline.supported = false;
    });
}

async function waitForInstalledWorker(reg: ServiceWorkerRegistration): Promise<ServiceWorker | null> {
  const installing = reg.installing;
  if (!installing) return reg.waiting ?? null;
  if (installing.state === 'installed') return reg.waiting ?? installing;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      installing.removeEventListener('statechange', onState);
      resolve();
    };
    const onState = () => {
      if (installing.state === 'installed' || installing.state === 'redundant' || installing.state === 'activated') {
        done();
      }
    };
    const timer = setTimeout(done, 5000);
    installing.addEventListener('statechange', onState);
    onState();
  });
  const stateAfterWait = installing.state as string;
  return reg.waiting ?? (stateAfterWait === 'installed' ? installing : null);
}

function waitForControllerChange(): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (changed: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener('controllerchange', onChange);
      resolve(changed);
    };
    const onChange = () => done(!!navigator.serviceWorker.controller);
    const timer = setTimeout(() => done(false), 5000);
    navigator.serviceWorker.addEventListener('controllerchange', onChange);
  });
}

async function clearShellCaches(): Promise<void> {
  if (!('caches' in window)) return;
  const keys = await caches.keys();
  await Promise.all(keys.filter((key) => key.startsWith('lo-shell-')).map((key) => caches.delete(key)));
}

/** Switch to the new version: the waiting worker takes over and the page reloads. */
export async function applyUpdate(): Promise<void> {
  if (offline.updating) return;
  offline.updating = true;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    window.location.reload();
    return;
  }
  let reg: ServiceWorkerRegistration | null = null;
  try {
    reg = (await navigator.serviceWorker.getRegistration()) ?? null;
    // A stale waiting worker may be behind a newer build; check for the latest before activating.
    await reg?.update().catch(() => {});
  } catch {
    // Fall back to the cached reference below.
  }
  const worker = reg ? await waitForInstalledWorker(reg) : null;
  const cached = waitingWorker?.state === 'installed' ? waitingWorker : null;
  const target = worker ?? cached;
  if (!target) {
    // Never reload under the old worker if it would serve the cached shell again.
    await clearShellCaches();
    offline.updating = false;
    window.location.reload();
    return;
  }
  const controllerChanged = waitForControllerChange();
  target.postMessage({ type: 'skip-waiting' });
  if (await controllerChanged) return;

  // The worker may have been replaced while we waited. Try the current one once more.
  try {
    const live = await navigator.serviceWorker.getRegistration();
    const latest = live?.waiting ?? live?.installing ?? null;
    if (latest) {
      const retry = waitForControllerChange();
      latest.postMessage({ type: 'skip-waiting' });
      if (await retry) return;
    }
  } catch {
    // Fall through to clearing the shell cache and reloading from the network.
  }
  await clearShellCaches();
  offline.updating = false;
  window.location.reload();
}

export async function promptInstall(): Promise<boolean> {
  if (!installEvent || !offline.ready) return false;
  await installEvent.prompt();
  const { outcome } = await installEvent.userChoice;
  installEvent = null;
  offline.canInstall = false;
  return outcome === 'accepted';
}

export async function refreshDictionaryStatus(): Promise<void> {
  if (isDesktopShell() || typeof caches === 'undefined') return;
  let name = '';
  const pointer = await caches.match(new URL('dict/.active', document.baseURI), { cacheName: DICT_CACHE }).catch(() => undefined);
  if (pointer) {
    const generation = (await pointer.text()).trim();
    if (generation && await caches.has(generation)) name = generation;
  }
  // Older caches have no generation pointer; mirror public/sw.js and fall back to lo-dict.
  if (!name && await caches.has(DICT_CACHE)) name = DICT_CACHE;
  if (!name) {
    offline.dictCached = 0;
    return;
  }
  const cache = await caches.open(name);
  const keys = await cache.keys();
  offline.dictCached = countCachedDictionaryFiles(
    keys.map((request) => request.url),
    document.baseURI
  );
}

/** Check the published dictionary and have the worker stage any replacement. */
export async function downloadDictionary(): Promise<void> {
  if (isDesktopShell() || offline.dictDownloading || !offline.ready) return;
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
