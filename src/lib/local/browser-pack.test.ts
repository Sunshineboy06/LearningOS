import { afterEach, expect, it, vi } from 'vitest';
import { installLocalModel, listLocalModels, removeLocalModel } from '../local-ai';

// A tiny Git blob with known contents lets this run offline, including the hash check.
vi.mock('../../../server/packs.json', () => ({
  default: {
    embedding: {
      modelId: 'Xenova/multilingual-e5-small',
      revision: 'fixture',
      files: [{ name: 'config.json', size: 6, hash: 'ce013625030ba8dba906f756967f9e9ca394464a' }]
    }
  }
}));

afterEach(() => vi.unstubAllGlobals());

it('publishes the browser cache only after verification and cleans up on cancellation or removal', async () => {
  vi.stubGlobal('Worker', class {});
  const cache = new Map<string, Response>();
  let open = false;
  vi.stubGlobal('caches', {
    has: async () => open,
    open: async () => {
      open = true;
      return {
        keys: async () => Array.from(cache.keys()),
        match: async (name: string) => cache.get(name)?.clone(),
        put: async (name: string, body: Response) => { cache.set(name, body); }
      };
    },
    delete: async () => { open = false; cache.clear(); }
  });
  const upstream = vi.fn(async () => new Response('hello\n'));
  vi.stubGlobal('fetch', upstream);
  const signal = new AbortController();
  await expect(installLocalModel('embedding', { signal: signal.signal, onProgress: () => signal.abort() }))
    .rejects.toMatchObject({ name: 'AbortError' });
  expect(cache.size).toBe(0);
  expect((await listLocalModels())[0].state).toBe('not-installed');
  upstream.mockResolvedValueOnce(new Response('wrong\n'));
  await expect(installLocalModel('embedding')).rejects.toThrow('哈希');
  expect(cache.size).toBe(0);
  expect(await installLocalModel('embedding')).toMatchObject({ location: 'browser', state: 'installed', installedBytes: 6 });
  expect(await cache.get('/config.json')?.text()).toBe('hello\n');
  await removeLocalModel('embedding');
  expect(cache.size).toBe(0);
  expect(upstream).toHaveBeenCalledTimes(3);
});
