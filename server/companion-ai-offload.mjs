// Isolated, single-request adapter for the desktop Pronunciada worker.
// Bundle with server/build-pronunciation.mjs before shipping the Node sidecar.
import { parentPort, workerData } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

globalThis.self = globalThis;
globalThis.postMessage = message => parentPort.postMessage(message);
globalThis.fetch = async () => { throw new Error('offline'); };
globalThis.caches = {
  async open() {
    return {
      async match(key) {
        const entry = workerData.files.find(file => '/' + file.name === key);
        if (!entry) throw new Error('unknown file');
        const bytes = readFileSync(join(workerData.dir, entry.name));
        if (bytes.length !== entry.size || createHash('sha256').update(bytes).digest('hex') !== entry.hash)
          throw new Error('invalid pack');
        return new Response(bytes);
      }
    };
  }
};
await import('../src/lib/local/pronunciation.worker.ts');
const { pcm, text } = workerData;
const samples = Float32Array.from(new Int16Array(pcm), sample => sample / 32768);
await self.onmessage({ data: { id: 1, storage: { cache: 'local' }, text, samples } });

