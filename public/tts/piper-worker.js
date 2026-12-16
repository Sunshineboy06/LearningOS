/* Offline Piper English TTS worker.
 * Runs espeak-ng phonemization (piper_phonemize) and ONNX Runtime Web inference locally.
 * All assets live beside this file under /tts/, so no network is needed at runtime.
 */
/* global createPiperPhonemize, ort */
'use strict';

const BASE = new URL('./', self.location.href).href;
const VOICE = 'en_US-lessac-medium';
importScripts(new URL('piper_phonemize.js', BASE).href);
let enginePromise = null;
let phonemeCallback = null;

function initEngine() {
  if (enginePromise) return enginePromise;
  enginePromise = (async () => {
    const ortMod = await import(new URL('ort.wasm.min.mjs', BASE).href);
    const ortRuntime = ortMod.default ?? ortMod;
    ortRuntime.env.wasm.wasmPaths = BASE;
    ortRuntime.env.wasm.numThreads = 1;
    ortRuntime.env.wasm.simd = true;

    const [configRes, modelRes] = await Promise.all([
      fetch(new URL(`${VOICE}.onnx.json`, BASE)),
      fetch(new URL(`${VOICE}.onnx`, BASE))
    ]);
    if (!configRes.ok) throw new Error(`Voice config HTTP ${configRes.status}`);
    if (!modelRes.ok) throw new Error(`Voice model HTTP ${modelRes.status}`);
    const config = await configRes.json();
    const modelBytes = await modelRes.arrayBuffer();

    const phonemizer = await createPiperPhonemize({
      print: (line) => {
        const cb = phonemeCallback;
        phonemeCallback = null;
        if (!cb) return;
        try {
          cb.resolve(JSON.parse(line));
        } catch (err) {
          cb.reject(err);
        }
      },
      printErr: (message) => {
        const cb = phonemeCallback;
        phonemeCallback = null;
        if (cb) cb.reject(new Error(String(message)));
      },
      locateFile: (url) => {
        if (url.endsWith('.wasm')) return new URL('piper_phonemize.wasm', BASE).href;
        if (url.endsWith('.data')) return new URL('piper_phonemize.data', BASE).href;
        return new URL(url, BASE).href;
      }
    });

    const session = await ortRuntime.InferenceSession.create(modelBytes, {
      executionProviders: ['wasm']
    });
    return { ort: ortRuntime, session, config, phonemizer };
  })().catch((err) => {
    enginePromise = null;
    throw err;
  });
  return enginePromise;
}

function phonemize(engine, text) {
  return new Promise((resolve, reject) => {
    phonemeCallback = { resolve, reject };
    try {
      engine.phonemizer.callMain([
        '-l',
        engine.config.espeak.voice,
        '--input',
        JSON.stringify([{ text }]),
        '--espeak_data',
        '/espeak-ng-data'
      ]);
    } catch (err) {
      phonemeCallback = null;
      reject(err);
    }
  });
}

function encodeWav(samples, sampleRate) {
  const header = 44;
  const buffer = new ArrayBuffer(header + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  let pos = header;
  for (let i = 0; i < samples.length; i++) {
    let s = samples[i];
    if (s > 1) s = 1;
    else if (s < -1) s = -1;
    view.setInt16(pos, Math.round(s * 32767), true);
    pos += 2;
  }
  return buffer;
}

async function synthesize(text, rate) {
  const engine = await initEngine();
  const trimmed = String(text ?? '').trim();
  if (!trimmed) throw new Error('Empty text');
  const data = await phonemize(engine, trimmed);
  const ids = data.phoneme_ids;
  if (!Array.isArray(ids) || ids.length === 0) throw new Error('Empty phoneme sequence');

  const { ort, session, config } = engine;
  const inputIds = BigInt64Array.from(ids.map((id) => BigInt(id)));
  const feeds = {
    input: new ort.Tensor('int64', inputIds, [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor(
      'float32',
      Float32Array.from([
        config.inference.noise_scale,
        config.inference.length_scale / (rate > 0 ? rate : 1),
        config.inference.noise_w
      ]),
      [3]
    )
  };
  if (config.num_speakers > 1) {
    feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
  }
  const outputs = await session.run(feeds);
  const output = outputs.output ?? outputs[Object.keys(outputs)[0]];
  const samples = output.data;
  const wav = encodeWav(samples, config.audio.sample_rate);
  return { wav, sampleRate: config.audio.sample_rate, duration: samples.length / config.audio.sample_rate };
}

let chain = Promise.resolve();

async function handleMessage(msg) {
  if (msg.type === 'prewarm') {
    try {
      await initEngine();
      self.postMessage({ type: 'prewarmed', ok: true });
    } catch (err) {
      self.postMessage({ type: 'prewarmed', ok: false, error: String(err?.message || err) });
    }
    return;
  }
  if (msg.type === 'synthesize') {
    try {
      const result = await synthesize(msg.text, msg.rate);
      self.postMessage(
        { type: 'result', id: msg.id, wav: result.wav, sampleRate: result.sampleRate, duration: result.duration },
        [result.wav]
      );
    } catch (err) {
      self.postMessage({ type: 'error', id: msg.id, error: String(err?.message || err) });
    }
  }
}

self.onmessage = (event) => {
  const msg = event.data || {};
  chain = chain.then(() => handleMessage(msg)).catch(() => {});
};
