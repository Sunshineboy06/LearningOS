/* Offline Piper English TTS worker.
 * Runs espeak-ng phonemization (piper_phonemize) and ONNX Runtime Web inference locally.
 * Beta builds bundle the standard female and male voices beside this file under /tts/. Release
 * builds strip the *.onnx models: the selected voice is then read from its installed local pack
 * through the authenticated loopback data service; never the network.
 */
/* global createPiperPhonemize, ort */
'use strict';

const BASE = new URL('./', self.location.href).href;
importScripts(new URL('piper_phonemize.js', BASE).href);

const DEFAULT_VOICE = 'tts-std-female';
const VOICES = {
  'tts-std-female': {
    pack: 'tts-std-female',
    model: 'en_US-ljspeech-medium.onnx',
    config: 'en_US-ljspeech-medium.onnx.json',
    bundled: true
  },
  'tts-std-male': {
    pack: 'tts-std-male',
    model: 'en_US-joe-medium.onnx',
    config: 'en_US-joe-medium.onnx.json',
    bundled: true
  },
  'tts-std-gb-female': {
    pack: 'tts-std-gb-female',
    model: 'en_GB-cori-medium.onnx',
    config: 'en_GB-cori-medium.onnx.json',
    bundled: false
  }
};

function normalizeVoice(key) {
  if (key === 'bundled') return DEFAULT_VOICE;
  return Object.prototype.hasOwnProperty.call(VOICES, key) ? key : DEFAULT_VOICE;
}

let ortPromise = null;
let phonemizerPromise = null;
let phonemeCallback = null;
let currentEngine = null;

function getOrt() {
  if (!ortPromise) {
    ortPromise = (async () => {
      const ortMod = await import(new URL('ort.wasm.min.mjs', BASE).href);
      const ortRuntime = ortMod.default ?? ortMod;
      ortRuntime.env.wasm.wasmPaths = BASE;
      ortRuntime.env.wasm.numThreads = 1;
      ortRuntime.env.wasm.simd = true;
      return ortRuntime;
    })().catch((err) => {
      ortPromise = null;
      throw err;
    });
  }
  return ortPromise;
}

function getPhonemizer() {
  if (!phonemizerPromise) {
    phonemizerPromise = createPiperPhonemize({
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
    }).catch((err) => {
      phonemizerPromise = null;
      throw err;
    });
  }
  return phonemizerPromise;
}

function looksLikeHtml(bytes) {
  const head = new TextDecoder()
    .decode(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 256)))
    .trimStart()
    .toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html');
}

async function readVoiceBytes(voiceKey, name, storage) {
  const voice = VOICES[voiceKey];
  if (voice.bundled) {
    try {
      const response = await fetch(new URL(name, BASE));
      if (response.ok) {
        // Tauri serves .onnx assets with a text/html content-type even when the binary is
        // valid, so inspect the body instead: a missing asset returns the SPA HTML fallback.
        const bytes = await response.arrayBuffer();
        if (!looksLikeHtml(bytes)) return bytes;
      }
    } catch {
      // Bundled files are stripped from release builds; fall through to the installed pack.
    }
  }
  if (!storage || !storage.origin || !storage.token) {
    if (voice.bundled) throw new Error(`内置语音文件 ${name} 不可用`);
    throw new Error('英语语音包需要在桌面版中读取');
  }
  const response = await fetch(`${storage.origin}/api/v1/models/${voice.pack}/${encodeURIComponent(name)}`, {
    headers: { Authorization: 'Bearer ' + storage.token },
    credentials: 'omit',
    redirect: 'error'
  });
  if (!response.ok) throw new Error('英语语音包未安装或文件不完整');
  return response.arrayBuffer();
}

async function initEngine(voiceKey, storage) {
  const voice = VOICES[voiceKey];
  // Read voice files first so a missing pack fails fast without loading ORT/phonemizer (~29 MB).
  const [configBytes, modelBytes] = await Promise.all([
    readVoiceBytes(voiceKey, voice.config, storage),
    readVoiceBytes(voiceKey, voice.model, storage)
  ]);
  const config = JSON.parse(new TextDecoder().decode(configBytes));
  const [ortRuntime, phonemizer] = await Promise.all([getOrt(), getPhonemizer()]);
  const session = await ortRuntime.InferenceSession.create(modelBytes, {
    executionProviders: ['wasm']
  });
  return { ort: ortRuntime, session, config, phonemizer, key: voiceKey };
}

function disposeEngine() {
  const old = currentEngine;
  currentEngine = null;
  if (!old) return;
  old.promise
    .then((engine) => {
      try {
        engine.session.release?.();
      } catch {
        // ignore
      }
    })
    .catch(() => {});
}

function getEngine(voiceKey, storage) {
  if (currentEngine && currentEngine.key === voiceKey) return currentEngine.promise;
  disposeEngine();
  let promise;
  promise = initEngine(voiceKey, storage).catch((err) => {
    if (currentEngine && currentEngine.promise === promise) currentEngine = null;
    throw err;
  });
  currentEngine = { key: voiceKey, promise };
  return promise;
}

function phonemize(engine, text) {
  return new Promise((resolve, reject) => {
    phonemeCallback = { resolve, reject };
    try {
      engine.phonemizer.callMain([
        '-l',
        engine.config.espeak?.voice || 'en-us',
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

async function resolveEngine(voiceKey, storage) {
  const requested = normalizeVoice(voiceKey);
  try {
    return await getEngine(requested, storage);
  } catch (err) {
    if (requested === DEFAULT_VOICE) throw err;
    // Missing/invalid selected voice: never break all reading; fall back to the default voice
    // (bundled in Beta builds, or the installed standard female pack in release builds).
    try {
      return await getEngine(DEFAULT_VOICE, storage);
    } catch {
      throw err;
    }
  }
}

// The bundled phonemizer predates Piper 1.5 and encodes diphthongs as separate IDs.
function modelPhonemeIds(data, config) {
  if (!config.vowel_clusters?.length) return data.phoneme_ids;
  const phones = data.phonemes;
  if (!Array.isArray(phones) || !phones.length) throw new Error('Missing Piper phonemes');

  const clusters = [...config.vowel_clusters].sort((a, b) => b.length - a.length);
  const map = config.phoneme_id_map;
  const ids = [...map['^'], ...map['_']];
  for (let i = 0; i < phones.length;) {
    const match = clusters.find(parts =>
      parts.length && parts.every((part, offset) => phones[i + offset] === part)
    );
    const symbol = match ? match.join('') : phones[i];
    i += match ? match.length : 1;
    for (const phone of config.phoneme_map?.[symbol] ?? [symbol]) {
      const encoded = map[phone];
      if (encoded?.length) ids.push(...encoded, ...map['_']);
    }
  }
  ids.push(...map['$']);
  return ids;
}

async function synthesize(text, rate, voiceKey, storage) {
  const engine = await resolveEngine(voiceKey, storage);
  const trimmed = String(text ?? '').trim();
  if (!trimmed) throw new Error('Empty text');
  const data = await phonemize(engine, trimmed);
  const ids = modelPhonemeIds(data, engine.config);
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
  return {
    wav,
    sampleRate: config.audio.sample_rate,
    duration: samples.length / config.audio.sample_rate,
    voice: engine.key
  };
}

let chain = Promise.resolve();

async function handleMessage(msg) {
  if (msg.type === 'prewarm') {
    try {
      const engine = await resolveEngine(msg.voice, msg.storage);
      self.postMessage({ type: 'prewarmed', ok: true, voice: engine.key });
    } catch (err) {
      self.postMessage({ type: 'prewarmed', ok: false, error: String(err?.message || err) });
    }
    return;
  }
  if (msg.type === 'synthesize') {
    try {
      const result = await synthesize(msg.text, msg.rate, msg.voice, msg.storage);
      self.postMessage(
        { type: 'result', id: msg.id, wav: result.wav, sampleRate: result.sampleRate, duration: result.duration, voice: result.voice },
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
