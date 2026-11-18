/* Learning OS service worker: makes the installed app open and work without a network.
 *
 * - App shell: every file listed in precache.json (written at build time) is cached on install,
 *   one cache per build version; old versions are removed on activate.
 * - Dictionary: dict/*.json lives in its own cache. The page asks for it (see offline.svelte.ts);
 *   lookups also fill it on demand. It is dropped only when dict/meta.json changes.
 * - Navigation: network first (short timeout), falling back to the cached index.html.
 * - Requests to other origins (the user's AI provider) are never touched.
 */
const SHELL_PREFIX = 'lo-shell-';
const DICT_CACHE = 'lo-dict';
const NAV_TIMEOUT_MS = 3000;

const scopeUrl = (path) => new URL(path, self.registration.scope).href;

async function readPrecache() {
  const res = await fetch(scopeUrl('precache.json'), { cache: 'no-store' });
  if (!res.ok) throw new Error(`precache.json HTTP ${res.status}`);
  return res.json();
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const { version, files } = await readPrecache();
      const cache = await caches.open(SHELL_PREFIX + version);
      // Fetch with cache: 'reload' so a stale HTTP cache never ends up in the offline copy.
      await cache.addAll(files.map((f) => new Request(scopeUrl(f), { cache: 'reload' })));
      await cache.put(scopeUrl('precache.json'), new Response(JSON.stringify({ version, files })));
    })()
  );
  // The page decides when to switch (update prompt), except on the very first install.
  if (!self.registration.active) self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      let current = null;
      try {
        current = SHELL_PREFIX + (await readPrecache()).version;
      } catch {
        // Offline while activating: keep every shell cache rather than delete the only good one.
      }
      if (current) {
        for (const key of await caches.keys()) {
          if (key.startsWith(SHELL_PREFIX) && key !== current) await caches.delete(key);
        }
      }
      await refreshDictionaryIfChanged();
      await self.clients.claim();
    })()
  );
});

/** Drop the cached dictionary when the published one has a different build stamp. */
async function refreshDictionaryIfChanged() {
  try {
    const fresh = await fetch(scopeUrl('dict/meta.json'), { cache: 'no-store' });
    if (!fresh.ok) return;
    const cache = await caches.open(DICT_CACHE);
    const cached = await cache.match(scopeUrl('dict/meta.json'));
    const freshText = await fresh.clone().text();
    if (cached && (await cached.text()) !== freshText) {
      await caches.delete(DICT_CACHE);
      await (await caches.open(DICT_CACHE)).put(scopeUrl('dict/meta.json'), fresh);
    } else if (!cached) {
      await cache.put(scopeUrl('dict/meta.json'), fresh);
    }
  } catch {
    // Offline: keep what we have.
  }
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'skip-waiting') self.skipWaiting();
});

async function shellCache() {
  const keys = (await caches.keys()).filter((k) => k.startsWith(SHELL_PREFIX));
  return keys.length ? caches.open(keys[keys.length - 1]) : null;
}

async function matchShell(request) {
  for (const key of await caches.keys()) {
    if (!key.startsWith(SHELL_PREFIX)) continue;
    const hit = await (await caches.open(key)).match(request, { ignoreSearch: true });
    if (hit) return hit;
  }
  return undefined;
}

async function handleNavigation(request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NAV_TIMEOUT_MS);
  try {
    const res = await fetch(request, { signal: controller.signal });
    if (res.ok) return res;
    throw new Error(`HTTP ${res.status}`);
  } catch {
    return (
      (await matchShell(scopeUrl('index.html'))) ??
      (await matchShell(scopeUrl('./'))) ??
      new Response('<h1>Learning OS 暂时无法打开</h1><p>请连上网络后再试。</p>', {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      })
    );
  } finally {
    clearTimeout(timer);
  }
}

async function handleDictionary(request) {
  const cache = await caches.open(DICT_CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

async function handleStatic(request) {
  const hit = await matchShell(request);
  if (hit) return hit;
  const res = await fetch(request);
  // Hashed build files never change, so anything fetched late (e.g. after an update) is kept.
  if (res.ok && new URL(request.url).pathname.includes('/assets/')) {
    const cache = await shellCache();
    if (cache) await cache.put(request, res.clone());
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
  } else if (url.pathname.includes('/dict/') && url.pathname.endsWith('.json')) {
    event.respondWith(handleDictionary(request));
  } else if (!url.pathname.endsWith('/precache.json')) {
    event.respondWith(handleStatic(request));
  }
});
