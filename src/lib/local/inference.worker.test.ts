import { expect, it, vi } from 'vitest';
import { env } from './offline.fixture';

it('locks embedding worker fetch during inference and rejects non-embedding tasks', async () => {
  const postMessage = vi.fn(), fetch = vi.fn();
  const worker = { postMessage, fetch, onmessage: async (_event: unknown) => {} };
  vi.stubGlobal('self', worker);
  try {
    await import('./inference.worker');
    await worker.onmessage({ data: { pack: 'embedding', texts: ['query: 本地问题'], storage: { cache: 'test' }, runtime: './offline.fixture.ts' } });
    expect(postMessage).toHaveBeenCalledWith({ result: [expect.any(Float32Array)] });
    expect(env).toMatchObject({ allowRemoteModels: false, backends: { onnx: { wasm: { wasmPaths: location.origin + '/ort/' } } } });
    expect(fetch).not.toHaveBeenCalled();
    await expect(worker.fetch('/anywhere')).rejects.toThrow('禁止联网');

    await worker.onmessage({ data: { pack: 'asr-sensevoice', texts: [], storage: { cache: 'test' }, runtime: './offline.fixture.ts' } });
    expect(postMessage).toHaveBeenLastCalledWith({ error: '不支持的浏览器端推理任务。' });
    expect(fetch).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});
