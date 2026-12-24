// Kokoro-82M English TTS worker. Spawned on demand by the local data service; reads installed
// model files from LO_KOKORO_DIR and answers one JSON request per stdin line with a WAV payload.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import * as ort from 'onnxruntime-node';
import { phonemize } from 'phonemizer';

const SAMPLE_RATE = 24000;
const MAX_TOKENS = 512;
const PUNCT = ';:,.!?¡¿—…"«»“”(){}[]';
const SPLIT_RE = new RegExp(`(\\s*[${PUNCT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}]+\\s*)+`, 'g');

const VOICES = new Map([
  ['af_heart', { file: 'voices/af_heart.bin', lang: 'a' }],
  ['bf_emma', { file: 'voices/bf_emma.bin', lang: 'b' }],
  ['bm_fable', { file: 'voices/bm_fable.bin', lang: 'b' }],
]);

function numberWord(word) {
  if (word.includes('.')) return word;
  if (word.includes(':')) {
    const [hour, minute] = word.split(':').map(Number);
    return minute === 0 ? `${hour} o'clock` : minute < 10 ? `${hour} oh ${minute}` : `${hour} ${minute}`;
  }
  const year = parseInt(word.slice(0, 4), 10);
  if (year < 1100 || year % 1000 < 10) return word;
  const century = word.slice(0, 2);
  const rest = parseInt(word.slice(2, 4), 10);
  const plural = word.endsWith('s') ? 's' : '';
  if (year % 1000 >= 100 && year % 1000 <= 999) {
    if (rest === 0) return `${century} hundred${plural}`;
    if (rest < 10) return `${century} oh ${rest}${plural}`;
  }
  return `${century} ${rest}${plural}`;
}

function currencyWord(word) {
  const unit = word[0] === '$' ? 'dollar' : 'pound';
  if (Number.isNaN(Number(word.slice(1)))) return `${word.slice(1)} ${unit}s`;
  if (!word.includes('.')) {
    const plural = word.slice(1) === '1' ? '' : 's';
    return `${word.slice(1)} ${unit}${plural}`;
  }
  const [whole, fraction] = word.slice(1).split('.');
  const cents = parseInt(fraction.padEnd(2, '0'), 10);
  const minor = word[0] === '$' ? (cents === 1 ? 'cent' : 'cents') : cents === 1 ? 'penny' : 'pence';
  return `${whole} ${unit}${whole === '1' ? '' : 's'} and ${cents} ${minor}`;
}

function decimalWord(word) {
  const [whole, fraction] = word.split('.');
  return `${whole} point ${fraction.split('').join(' ')}`;
}

function normalizeText(raw) {
  return raw
    .replace(/[‘’]/g, "'")
    .replace(/«/g, '“')
    .replace(/»/g, '”')
    .replace(/[“”]/g, '"')
    .replace(/\(/g, '«')
    .replace(/\)/g, '»')
    .replace(/、/g, ', ')
    .replace(/。/g, '. ')
    .replace(/！/g, '! ')
    .replace(/，/g, ', ')
    .replace(/：/g, ': ')
    .replace(/；/g, '; ')
    .replace(/？/g, '? ')
    .replace(/[^\S \n]/g, ' ')
    .replace(/  +/g, ' ')
    .replace(/(?<=\n) +(?=\n)/g, '')
    .replace(/\bD[Rr]\.(?= [A-Z])/g, 'Doctor')
    .replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, 'Mister')
    .replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, 'Miss')
    .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, 'Mrs')
    .replace(/\betc\.(?! [A-Z])/gi, 'etc')
    .replace(/\b(y)eah?\b/gi, "$1e'a")
    .replace(/\d*\.\d+|\b\d{4}s?\b|(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, (m) => numberWord(m))
    .replace(/(?<=\d),(?=\d)/g, '')
    .replace(
      /[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d\d?\b/gi,
      (m) => currencyWord(m)
    )
    .replace(/\d*\.\d+/g, (m) => decimalWord(m))
    .replace(/(?<=\d)-(?=\d)/g, ' to ')
    .replace(/(?<=\d)S/g, ' S')
    .replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S")
    .replace(/(?<=X')S\b/g, 's')
    .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, (m) => m.replace(/\./g, '-'))
    .replace(/(?<=[A-Z])\.(?=[A-Z])/gi, '-')
    .trim();
}

const ALLOWED_RE = new RegExp('[^$;:,.!?\u2014\u2026"()\u201c\u201d \u0303\u02a3\u02a5\u02a6\u02a8\u1d5d\uab67AIOQSTWY\u1d4aabcdefhijklmnopqrstuvwxyz\u0251\u0250\u0252\u00e6\u03b2\u0254\u0255\u00e7\u0256\u00f0\u02a4\u0259\u025a\u025b\u025c\u025f\u0261\u0265\u0268\u026a\u029d\u026f\u0270\u014b\u0273\u0272\u0274\u00f8\u0278\u03b8\u0153\u0279\u027e\u027b\u0281\u027d\u0282\u0283\u0288\u02a7\u028a\u028b\u028c\u0263\u0264\u03c7\u028e\u0292\u0294\u02c8\u02cc\u02d0\u02b0\u02b2\u2193\u2192\u2197\u2198\u1d7b]', 'g');

async function textToPhonemes(raw, lang) {
  const text = normalizeText(raw);
  const parts = [];
  let cursor = 0;
  for (const match of text.matchAll(SPLIT_RE)) {
    if (match.index > cursor) parts.push({ punct: false, text: text.slice(cursor, match.index) });
    parts.push({ punct: true, text: match[0] });
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) parts.push({ punct: false, text: text.slice(cursor) });
  const espeakVoice = lang === 'a' ? 'en-us' : 'en';
  const converted = await Promise.all(
    parts.map(async (part) => (part.punct ? part.text : (await phonemize(part.text, espeakVoice)).join(' ')))
  );
  let phones = converted.join('')
    .replace(/kəkˈoːɹoʊ/g, 'kˈoʊkəɹoʊ')
    .replace(/kəkˈɔːɹəʊ/g, 'kˈəʊkəɹəʊ')
    .replace(/ʲ/g, 'j')
    .replace(/r/g, 'ɹ')
    .replace(/x/g, 'k')
    .replace(/ɬ/g, 'l')
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ')
    .replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, 'z');
  if (lang === 'a') phones = phones.replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di');
  return phones.trim();
}

let session = null;
let vocab = null;
const voiceCache = new Map();

async function getSession() {
  if (session) return session;
  const dir = process.env.LO_KOKORO_DIR;
  if (!dir) throw new Error('Missing Kokoro model directory');
  const tokenizer = JSON.parse(fs.readFileSync(path.join(dir, 'tokenizer.json'), 'utf8'));
  vocab = tokenizer.model.vocab;
  const threads = Math.min(8, Math.max(1, os.availableParallelism?.() ?? os.cpus().length));
  session = await ort.InferenceSession.create(path.join(dir, 'onnx', 'model_quantized.onnx'), {
    intraOpNumThreads: threads,
    interOpNumThreads: 1,
    executionMode: 'sequential',
  });
  return session;
}

function toIds(phones) {
  const clean = phones.replace(ALLOWED_RE, '');
  const ids = [0];
  for (const ch of clean) {
    const id = vocab[ch];
    if (id !== undefined) ids.push(id);
  }
  ids.push(0);
  return ids;
}

function loadVoice(name) {
  if (voiceCache.has(name)) return voiceCache.get(name);
  const dir = process.env.LO_KOKORO_DIR;
  const spec = VOICES.get(name);
  if (!spec) throw new Error('Unknown Kokoro voice');
  const bytes = fs.readFileSync(path.join(dir, spec.file));
  const data = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  voiceCache.set(name, data);
  return data;
}

async function runIds(ids, voiceData, speed) {
  const s = await getSession();
  const offset = 256 * Math.min(Math.max(ids.length - 2, 0), 509);
  const style = voiceData.slice(offset, offset + 256);
  const feeds = {
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map((id) => BigInt(id))), [1, ids.length]),
    style: new ort.Tensor('float32', style, [1, 256]),
    speed: new ort.Tensor('float32', Float32Array.from([speed]), [1]),
  };
  const outputs = await s.run(feeds);
  return outputs.waveform.data;
}

function splitIdGroups(ids) {
  if (ids.length <= MAX_TOKENS) return [ids];
  // Phonemes are space-separated by word; keep each inference under the 510-token limit.
  const body = ids.slice(1, -1);
  const groups = [];
  let cur = [];
  for (const id of body) {
    cur.push(id);
    if (id === 16 && cur.length >= MAX_TOKENS - 16) {
      groups.push([0, ...cur, 0]);
      cur = [];
    }
  }
  if (cur.length) groups.push([0, ...cur, 0]);
  return groups;
}

function encodeWav(samples) {
  const header = 44;
  const buffer = Buffer.alloc(header + samples.length * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(v * 32767), header + i * 2);
  }
  return buffer;
}

async function synthesize({ text, voice, rate = 1 }) {
  const spec = VOICES.get(voice);
  if (!spec) throw new Error('Unknown Kokoro voice');
  await getSession();
  const speed = Number.isFinite(rate) && rate > 0 ? rate : 1;
  const phones = await textToPhonemes(String(text ?? ''), spec.lang);
  const ids = toIds(phones);
  if (ids.length <= 2) throw new Error('Empty phoneme sequence');
  const voiceData = loadVoice(voice);
  const parts = [];
  for (const group of splitIdGroups(ids)) {
    parts.push(await runIds(group, voiceData, speed));
  }
  let total = 0;
  for (const p of parts) total += p.length;
  const samples = new Float32Array(total);
  let pos = 0;
  for (const p of parts) {
    samples.set(p, pos);
    pos += p.length;
  }
  const wav = encodeWav(samples);
  return { wav, duration: samples.length / SAMPLE_RATE, sampleRate: SAMPLE_RATE };
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let chain = Promise.resolve();
rl.on('line', (line) => {
  if (!line.trim()) return;
  chain = chain.then(async () => {
    let msg;
    try {
      msg = JSON.parse(line);
      const result = await synthesize(msg);
      process.stdout.write(
        JSON.stringify({ id: msg.id, duration: result.duration, sampleRate: result.sampleRate, wav: result.wav.toString('base64') }) + '\n'
      );
    } catch (err) {
      process.stdout.write(JSON.stringify({ id: msg?.id, error: err?.message || String(err) }) + '\n');
    }
  });
});
rl.on('close', () => chain.finally(() => process.exit(0)));