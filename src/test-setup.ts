// Gives tests a real IndexedDB implementation under happy-dom.
import 'fake-indexeddb/auto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Serve the generated dictionary shards (public/dict/*.json) to code that fetches them, so
// tests can exercise the real dictionary. Tests that stub `fetch` themselves override this.
const realFetch = globalThis.fetch?.bind(globalThis);
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost:3000/');
  const shard = url.pathname.match(/\/dict\/([a-z]+|meta)\.json$/);
  if (shard) {
    try {
      const body = await readFile(resolve(process.cwd(), 'public/dict', `${shard[1]}.json`));
      return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch {
      return new Response('not found', { status: 404 });
    }
  }
  if (!realFetch) throw new TypeError(`fetch unavailable for ${url}`);
  return realFetch(input, init);
}) as typeof fetch;
