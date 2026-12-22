/* Learning OS service worker. The build pins the complete offline shell to this worker. */
const manifest = /* BUILD_MANIFEST */ null;
const SHELL_PREFIX = 'lo-shell-';
const SHELL_CACHE = SHELL_PREFIX + manifest?.version;
const LEGACY_DICT = 'lo-dict';
const DICT_PREFIX = 'lo-dict-';
const DICT_LETTERS = [...'abcdefghijklmnopqrstuvwxyz'];
const DICT_SHARDS = DICT_LETTERS.map((letter) => `${letter}.json`);
const TTS_CACHE = 'lo-tts-v1';
const NAV_TIMEOUT_MS = 3000;

const scopeUrl = (path) => new URL(path, self.registration.scope).href;
const metaUrl = scopeUrl('dict/meta.json');
const dictRankedUrl = scopeUrl('dict/ranked.txt');
const extMetaUrl = scopeUrl('dict/ext/meta.json');
const dictVersionUrl = scopeUrl('dict/.version');
const activeDictionaryUrl = scopeUrl('dict/.active');
const DICT_ASSET_PATH = /^(?:dict\/(?:meta|[a-z])\.json|dict\/ranked\.txt|dict\/ext\/(?:meta|[a-z])\.json)$/;
// All shell entries are static same-origin files. The installation request and a
// crossorigin module request can have different Origin headers (Vite sends Vary: Origin).
const staticMatch = { ignoreSearch: true, ignoreVary: true };

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    if (!manifest) throw new Error('Missing build manifest');
    const cache = await caches.open(SHELL_CACHE);
    try {
      // A static host may return its HTML fallback with status 200 for a missing asset.
      // Verify each response against the build before committing the cache batch.
      await cache.addAll(manifest.files.map((file) => new Request(scopeUrl(file), {
        cache: 'reload', mode: 'same-origin', integrity: manifest.integrity[file]
      })));
    } catch (error) {
      await caches.delete(SHELL_CACHE);
      throw error;
    }
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(SHELL_PREFIX) && key !== SHELL_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

async function activeDictionary() {
  const pointer = await caches.match(activeDictionaryUrl, { cacheName: LEGACY_DICT });
  if (pointer) {
    const name = await pointer.text();
    if (await caches.has(name)) return name;
  }
  return (await caches.has(LEGACY_DICT) ? LEGACY_DICT : null);
}

async function sha256Hex(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function fetchFresh(url, signal) {
  const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal });
  if (!response.ok) throw new Error(`Dictionary HTTP ${response.status}`);
  return response;
}

async function updateDictionary() {
  const signal = AbortSignal.timeout(60_000);
  const previous = await activeDictionary();

  // Stage the complete dictionary as one generation: base metadata + 26 base shards,
  // ranked index, extension metadata + 26 extension shards. A failure anywhere discards
  // the staged generation and leaves the previous active generation untouched.
  const [baseMetaRes, extMetaRes, rankedRes] = await Promise.all([
    fetchFresh(metaUrl, signal),
    fetchFresh(extMetaUrl, signal),
    fetchFresh(dictRankedUrl, signal)
  ]);
  const [baseMetaText, extMetaText, rankedText] = await Promise.all([
    baseMetaRes.clone().text(),
    extMetaRes.clone().text(),
    rankedRes.clone().text()
  ]);
  const metadata = JSON.parse(baseMetaText);
  const extMetadata = JSON.parse(extMetaText);
  if (!metadata?.shardHashes || !extMetadata?.shardHashes || typeof extMetadata.version !== 'string') {
    throw new Error('Invalid dictionary metadata');
  }
  if (!/^zk,[^\r\n]*\r?\n/.test(rankedText) || rankedText.split(/\r?\n/).length < 2) {
    throw new Error('Invalid ranked index');
  }
  const rankedHash = await sha256Hex(rankedText);
  const version = await sha256Hex(`${baseMetaText}\n${extMetaText}\n${rankedHash}`);
  if (previous?.startsWith(DICT_PREFIX)) {
    const oldVersion = await caches.match(dictVersionUrl, { cacheName: previous, ...staticMatch });
    if (oldVersion && (await oldVersion.text()) === version) return false;
  }

  const generation = DICT_PREFIX + crypto.randomUUID();
  const staged = await caches.open(generation);
  try {
    for (const file of DICT_SHARDS) {
      const url = scopeUrl('dict/' + file);
      const shard = await fetchFresh(url, signal);
      const bytes = await shard.clone().arrayBuffer();
      if (metadata.shardHashes) {
        const hash = await sha256Hex(bytes);
        if (hash !== metadata.shardHashes[file]) throw new Error(`Dictionary shard version mismatch: ${file}`);
      } else {
        const payload = JSON.parse(new TextDecoder().decode(bytes));
        if (!payload?.e || !payload?.f) throw new Error(`Invalid dictionary shard: ${file}`);
      }
      await staged.put(url, shard);
    }
    for (const letter of DICT_LETTERS) {
      const file = `${letter}.json`;
      const url = scopeUrl('dict/ext/' + file);
      const shard = await fetchFresh(url, signal);
      const bytes = await shard.clone().arrayBuffer();
      const expected = extMetadata.shardHashes[letter] ?? extMetadata.shardHashes[file];
      if (!expected) throw new Error(`Missing extension shard hash: ${file}`);
      const hash = await sha256Hex(bytes);
      if (hash !== expected) throw new Error(`Extension shard version mismatch: ${file}`);
      await staged.put(url, shard);
    }
    const [latestBase, latestExt, latestRanked] = await Promise.all([
      fetchFresh(metaUrl, signal).then((res) => res.text()),
      fetchFresh(extMetaUrl, signal).then((res) => res.text()),
      fetchFresh(dictRankedUrl, signal).then((res) => res.text())
    ]);
    if (latestBase !== baseMetaText || latestExt !== extMetaText || await sha256Hex(latestRanked) !== rankedHash) {
      throw new Error('Dictionary changed during download');
    }
    await staged.put(metaUrl, baseMetaRes);
    await staged.put(extMetaUrl, extMetaRes);
    await staged.put(dictRankedUrl, rankedRes);
    await staged.put(dictVersionUrl, new Response(version));
    await (await caches.open(LEGACY_DICT)).put(activeDictionaryUrl, new Response(generation));
  } catch (error) {
    await caches.delete(generation);
    throw error;
  }

  // Everything is visible at once, through one pointer. Never serve staged files.
  if (previous === LEGACY_DICT) {
    const legacy = await caches.open(LEGACY_DICT);
    for (const key of await legacy.keys()) if (key.url !== activeDictionaryUrl) await legacy.delete(key);
  } else if (previous) {
    await caches.delete(previous);
  }
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of clients) client.postMessage({ type: 'dictionary-updated' });
  return true;
}

let dictionaryUpdate;
self.addEventListener('message', (event) => {
  if (event.data?.type === 'skip-waiting') {
    event.waitUntil(Promise.resolve(self.skipWaiting()).catch(() => {}));
  } else if (event.data?.type === 'refresh-dictionary') {
    dictionaryUpdate ??= updateDictionary().finally(() => { dictionaryUpdate = undefined; });
    event.waitUntil(dictionaryUpdate.then(
      () => event.ports[0]?.postMessage({ ok: true }),
      () => event.ports[0]?.postMessage({ ok: false })
    ));
  }
});

const matchShell = (request) => caches.match(request, { cacheName: SHELL_CACHE, ...staticMatch });
const cachedIndex = () => matchShell(scopeUrl('index.html'));

async function handleNavigation(request, path) {
  // App routes use the hash. Keep the entry document and its assets on the active build,
  // including while the next build is still being downloaded or waiting for activation.
  if (path === '' || path === 'index.html') {
    const index = await cachedIndex();
    if (index) return index;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NAV_TIMEOUT_MS);
  try {
    const res = await fetch(request, { signal: controller.signal });
    if (res.ok) return res;
  } catch {
    // Offline or the server is unavailable.
  } finally {
    clearTimeout(timer);
  }
  return (await cachedIndex()) ??
    new Response('<h1>Learning OS 暂时无法打开</h1><p>请连上网络后再试。</p>', {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
}

async function handleDictionary(request) {
  const name = await activeDictionary();
  if (!name) return fetch(request);
  const hit = await caches.match(request, { cacheName: name, ...staticMatch });
  if (hit) return hit;
  // The pointer may have switched while an older cache was being read.
  const current = await activeDictionary();
  if (current && current !== name) {
    const replacement = await caches.match(request, { cacheName: current, ...staticMatch });
    if (replacement) return replacement;
  }
  // A legacy partial cache stays readable but is never filled with another version.
  return new Response(null, { status: 503 });
}

// Large offline TTS assets stay out of the shell precache; cache them on first use so the
// installed app can read aloud offline after the model has been fetched once.
async function handleTts(request) {
  const cache = await caches.open(TTS_CACHE);
  const hit = await cache.match(request, staticMatch);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || /(?:^|\/)(?:api|gw)(?:\/|$)/.test(url.pathname)) return;
  const path = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request, path));
  } else if (DICT_ASSET_PATH.test(path)) {
    event.respondWith(handleDictionary(request));
  } else if (path.startsWith('tts/')) {
    event.respondWith(handleTts(request));
  } else if (manifest?.files.includes('./' + path) || path.startsWith('assets/')) {
    event.respondWith(matchShell(request).then((hit) => hit ?? fetch(request)));
  }
});
