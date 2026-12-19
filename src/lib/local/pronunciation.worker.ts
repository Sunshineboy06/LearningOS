// Dedicated worker for Pronunciada pronunciation scoring. Loads only the installed local pack,
// never touches the network, keeps the WASM scorer between jobs, and frees it on reset.
import createPronunciadaModule from '../pronunciation/pronunciada-module.mjs';
import { PRONUNCIATION_CORE_BYTES, PRONUNCIATION_CORE_FILES, PRONUNCIATION_FILE_SIZES, PRONUNCIATION_PACK, type PronunciationStorage, type PronunciationWorkerRequest, type PronunciationWorkerResponse } from '../pronunciation/protocol';
import { mapPronunciationResult } from '../pronunciation/result';
import { createEnglishTargetGenerator, type EnglishTargetGenerator, type PronunciadaTarget } from '../pronunciation/t2p';

interface EmscriptenModule {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  lengthBytesUTF8(text: string): number;
  stringToUTF8(text: string, pointer: number, maxBytes: number): void;
  UTF8ToString(pointer: number): string;
  _PronunciadaWasmCreateFromBuffers(
    modelPointer: number, modelLength: number,
    bundlePointer: number, bundleLength: number,
    threads: number
  ): number;
  _PronunciadaWasmScore(
    handle: number, samplesPointer: number, sampleCount: number,
    sampleRate: number, targetPointer: number, strictness: number
  ): number;
  _PronunciadaWasmDestroy(handle: number): void;
}

interface PronunciadaScorer {
  score(samples: Float32Array, target: PronunciadaTarget | string, strictness?: number): unknown;
  free(): void;
}

const send = (message: PronunciationWorkerResponse) => {
  (self as unknown as { postMessage(data: PronunciationWorkerResponse): void }).postMessage(message);
};
const offline = async (): Promise<Response> => {
  throw new Error('英语发音评分期间禁止联网');
};

let nativeFetch: typeof fetch | undefined;
function lockFetch(): void {
  if (!nativeFetch) {
    const current = typeof self !== 'undefined' && typeof (self as unknown as { fetch?: typeof fetch }).fetch === 'function'
      ? (self as unknown as { fetch: typeof fetch }).fetch.bind(self)
      : typeof fetch === 'function'
        ? fetch.bind(globalThis)
        : undefined;
    if (current) nativeFetch = current;
  }
  if (typeof self !== 'undefined') {
    (self as unknown as { fetch: typeof fetch }).fetch = offline;
  }
}

async function readFile(name: string, storage: PronunciationStorage): Promise<Uint8Array> {
  if (!Object.prototype.hasOwnProperty.call(PRONUNCIATION_FILE_SIZES, name)) {
    throw new Error('不允许读取未知的发音评分文件');
  }
  if ('cache' in storage) {
    if (typeof caches === 'undefined') throw new Error('当前环境无法读取英语发音评分包');
    const cache = await caches.open(storage.cache);
    const response = await cache.match('/' + name);
    if (!response) throw new Error('英语发音评分包文件缺失，请重新安装');
    return new Uint8Array(await response.arrayBuffer());
  }
  if (!nativeFetch) throw new Error('当前环境无法读取本地评分服务');
  const response = await nativeFetch(
    storage.origin + '/api/v1/models/' + PRONUNCIATION_PACK + '/' + name,
    {
      headers: { Authorization: 'Bearer ' + storage.token },
      credentials: 'omit',
      redirect: 'error'
    }
  );
  if (!response.ok) throw new Error('英语发音评分包文件缺失，请重新安装');
  return new Uint8Array(await response.arrayBuffer());
}

let generator: EnglishTargetGenerator | undefined;
let scorer: PronunciadaScorer | undefined;
let loadedStorageKey = '';

function resetScorer(): void {
  try {
    scorer?.free();
  } catch {
    // Best effort: the worker may be terminating anyway.
  }
  scorer = undefined;
  generator = undefined;
  loadedStorageKey = '';
}

function createScorer(Module: EmscriptenModule, model: Uint8Array, bundle: Uint8Array): PronunciadaScorer {
  const alloc = (size: number): number => {
    const pointer = Module._malloc(size);
    if (!pointer) throw new Error('内存不足，无法加载英语发音评分模型');
    return pointer;
  };
  const copyIn = (bytes: Uint8Array): number => {
    const pointer = alloc(bytes.length);
    Module.HEAPU8.set(bytes, pointer);
    return pointer;
  };
  const modelPointer = copyIn(model);
  const bundlePointer = copyIn(bundle);
  let handle = 0;
  try {
    handle = Module._PronunciadaWasmCreateFromBuffers(
      modelPointer, model.length, bundlePointer, bundle.length, 1
    );
  } finally {
    Module._free(modelPointer);
    Module._free(bundlePointer);
  }
  if (!handle) throw new Error('无法加载英语发音评分模型，请重新安装功能包');
  let freed = false;
  return {
    score(samples, target, strictness = 0.5) {
      if (freed) throw new Error('评分器已释放');
      const text = typeof target === 'string' ? target : JSON.stringify(target);
      const bytes = Module.lengthBytesUTF8(text) + 1;
      const targetPointer = alloc(bytes);
      Module.stringToUTF8(text, targetPointer, bytes);
      let samplesPointer = 0;
      try {
        samplesPointer = alloc(Math.max(samples.length, 1) * 4);
        Module.HEAPF32.set(samples, samplesPointer / 4);
        const output = Module._PronunciadaWasmScore(
          handle, samplesPointer, samples.length, 16000, targetPointer, strictness
        );
        const json = Module.UTF8ToString(output);
        Module._free(output);
        const result = JSON.parse(json) as { error?: string };
        if (result.error) throw new Error(result.error);
        delete (result as { nativeness?: unknown }).nativeness;
        return result;
      } finally {
        if (samplesPointer) Module._free(samplesPointer);
        Module._free(targetPointer);
      }
    },
    free() {
      if (!freed) Module._PronunciadaWasmDestroy(handle);
      freed = true;
    }
  };
}

async function ensureLoaded(storage: PronunciationStorage, jobId: number): Promise<void> {
  const key = JSON.stringify(storage);
  if (scorer && generator && loadedStorageKey === key) return;
  resetScorer();
  loadedStorageKey = key;
  const bytes = new Map<string, Uint8Array>();
  let loadedBytes = 0;
  for (const name of PRONUNCIATION_CORE_FILES) {
    send({
      id: jobId,
      progress: {
        stage: 'loading',
        loadedBytes,
        totalBytes: PRONUNCIATION_CORE_BYTES,
        file: name
      }
    });
    const data = await readFile(name, storage);
    if (!data.byteLength) throw new Error('英语发音评分包文件不完整，请重新安装');
    bytes.set(name, data);
    loadedBytes += PRONUNCIATION_FILE_SIZES[name];
  }
  send({
    id: jobId,
    progress: { stage: 'loading', loadedBytes, totalBytes: PRONUNCIATION_CORE_BYTES }
  });
  const model = bytes.get('pronunciada-model-q4.onnx')!;
  const bundle = bytes.get('pronunciada-en.bin')!;
  const wasm = bytes.get('pronunciada-module.wasm')!;
  const words = bytes.get('pronunciada-en-words.json.gz')!;
  const lts = bytes.get('pronunciada-en-lts.tsv.gz')!;
  generator = await createEnglishTargetGenerator({ wordsGz: words, ltsGz: lts });
  const Module = await createPronunciadaModule({ wasmBinary: wasm }) as unknown as EmscriptenModule;
  scorer = createScorer(Module, model, bundle);
}

self.onmessage = async ({ data }: MessageEvent<PronunciationWorkerRequest>) => {
  if (!data || typeof data.id !== 'number') return;
  const id = data.id;
  try {
    lockFetch();
    if (typeof data.text !== 'string' || !data.text.trim()) throw new Error('请输入要评测的英文文本');
    if (!(data.samples instanceof Float32Array) || !data.samples.length) throw new Error('没有录到声音，请重试');
    await ensureLoaded(data.storage, id);
    send({ id, progress: { stage: 'scoring' } });
    const target = generator!.phonesFor(data.text.trim());
    if (!target.words.length) throw new Error('没有可评测的英文单词，请检查文本');
    const raw = scorer!.score(data.samples, target, 0.5);
    send({ id, result: mapPronunciationResult(raw) });
  } catch (error) {
    resetScorer();
    const message = error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
      ? error.message
      : '英语发音评分失败，请检查功能包是否完整或重新录音';
    send({ id, error: message });
  }
};
