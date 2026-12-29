// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startService } from '../server/index.mjs';
import {
  applyCmvn,
  applyLfr,
  decodeCtcGreedy,
  extractFbank,
  parseSenseVoiceMetadata,
  parseTokens,
  readOnnxMetadataMap
} from '../server/sensevoice-dsp.mjs';

function encodeVarint(num) {
  const bytes = [];
  let n = num;
  while (n >= 0x80) {
    bytes.push((n % 0x80) | 0x80);
    n = Math.floor(n / 0x80);
  }
  bytes.push(n);
  return Buffer.from(bytes);
}

function encodeFieldBytes(fieldNum, payload) {
  const tag = encodeVarint(fieldNum * 8 + 2);
  const len = encodeVarint(payload.length);
  return Buffer.concat([tag, len, payload]);
}

function encodeStringEntry(key, value) {
  return Buffer.concat([
    encodeFieldBytes(1, Buffer.from(key, 'utf8')),
    encodeFieldBytes(2, Buffer.from(value, 'utf8'))
  ]);
}

describe('sensevoice-dsp', () => {
  it('extracts 80-dim Kaldi Fbank with snip_edges=true and handles both Float32 and Int16 PCM', () => {
    expect(extractFbank(new Int16Array(399)).numFrames).toBe(0);

    // 1 second @ 16 kHz: 1 + floor((16000 - 400) / 160) = 98 frames
    const toneF32 = new Float32Array(16000);
    const toneI16 = new Int16Array(16000);
    for (let i = 0; i < 16000; i++) {
      const sample = (Math.sin((2 * Math.PI * 440 * i) / 16000) + 0.3 * Math.sin((2 * Math.PI * 1800 * i) / 16000)) * 0.4;
      toneI16[i] = Math.round(sample * 32768);
      toneF32[i] = toneI16[i] / 32768;
    }
    const f32 = extractFbank(toneF32, { normalizeSamples: false });
    const i16 = extractFbank(toneI16, { normalizeSamples: false });
    expect(f32.numFrames).toBe(98);
    expect(f32.featDim).toBe(80);
    expect(f32.data.length).toBe(98 * 80);
    expect(i16.numFrames).toBe(98);
    for (let i = 0; i < f32.data.length; i++) {
      expect(Number.isFinite(f32.data[i])).toBe(true);
      expect(Math.abs(f32.data[i] - i16.data[i])).toBeLessThan(1e-5);
    }
  });

  it('stacks LFR frames with exact left/right boundary clamping and applies CMVN', () => {
    const input = new Float32Array(20);
    for (let t = 0; t < 10; t++) {
      input[t * 2] = t;
      input[t * 2 + 1] = t + 100;
    }
    const lfr = applyLfr(input, 10, 2, 7, 6);
    expect(lfr.numFrames).toBe(2);
    expect(lfr.featDim).toBe(14);
    expect(Array.from(lfr.data.subarray(0, 14))).toEqual([
      0, 100, 0, 100, 0, 100, 0, 100, 1, 101, 2, 102, 3, 103
    ]);
    expect(Array.from(lfr.data.subarray(14, 28))).toEqual([
      3, 103, 4, 104, 5, 105, 6, 106, 7, 107, 8, 108, 9, 109
    ]);

    const negMean = new Float32Array(14).fill(-1);
    const invStddev = new Float32Array(14).fill(0.5);
    applyCmvn(lfr.data, 2, negMean, invStddev);
    expect(lfr.data[0]).toBeCloseTo(-0.5, 5);
    expect(lfr.data[1]).toBeCloseTo(49.5, 5);
    expect(lfr.data[27]).toBeCloseTo(54, 5);
  });

  it('decodes CTC greedy logits, skips 4 control tokens and restores SentencePiece spaces', () => {
    const tokens = parseTokens([
      '<unk> 0',
      '<|zh|> 1',
      '<|NEUTRAL|> 2',
      '<|Speech|> 3',
      '<|withitn|> 4',
      '你好 5',
      '， 6',
      '▁Sense 7',
      'Voice 8',
      '！ 9'
    ].join('\n'));
    const vocabSize = 10;
    const seq = [1, 2, 3, 4, 0, 5, 5, 0, 6, 7, 8, 0, 9];
    const logits = new Float32Array(seq.length * vocabSize).fill(-10);
    seq.forEach((id, t) => { logits[t * vocabSize + id] = 5; });
    const decoded = decodeCtcGreedy(logits, seq.length, vocabSize, tokens, 0);
    expect(decoded).toEqual({
      text: '你好， SenseVoice！',
      lang: '<|zh|>',
      emotion: '<|NEUTRAL|>',
      event: '<|Speech|>'
    });
  });

  it('streams past large ONNX graph fields and parses SenseVoice metadata_props', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'lo-sv-meta-'));
    try {
      const file = path.join(dir, 'model.onnx');
      const negMean = Array.from({ length: 560 }, (_, i) => (-i * 0.01).toFixed(4)).join(',');
      const invStddev = Array.from({ length: 560 }, () => '0.25').join(',');
      const proto = Buffer.concat([
        encodeVarint(1 * 8 + 0), encodeVarint(8),
        encodeFieldBytes(7, Buffer.alloc(128 * 1024, 0xab)),
        encodeFieldBytes(14, encodeStringEntry('lfr_window_size', '7')),
        encodeFieldBytes(14, encodeStringEntry('lfr_window_shift', '6')),
        encodeFieldBytes(14, encodeStringEntry('normalize_samples', '0')),
        encodeFieldBytes(14, encodeStringEntry('lang_auto', '0')),
        encodeFieldBytes(14, encodeStringEntry('lang_zh', '3')),
        encodeFieldBytes(14, encodeStringEntry('lang_en', '4')),
        encodeFieldBytes(14, encodeStringEntry('with_itn', '14')),
        encodeFieldBytes(14, encodeStringEntry('without_itn', '15')),
        encodeFieldBytes(14, encodeStringEntry('neg_mean', negMean)),
        encodeFieldBytes(14, encodeStringEntry('inv_stddev', invStddev))
      ]);
      writeFileSync(file, proto);
      const raw = readOnnxMetadataMap(file);
      expect(raw.lfr_window_size).toBe('7');
      const parsed = parseSenseVoiceMetadata(file);
      expect(parsed.lfrWindowSize).toBe(7);
      expect(parsed.lfrWindowShift).toBe(6);
      expect(parsed.normalizeSamples).toBe(false);
      expect(parsed.lang2id.zh).toBe(3);
      expect(parsed.lang2id.en).toBe(4);
      expect(parsed.withItnId).toBe(14);
      expect(parsed.negMean.length).toBe(560);
      expect(parsed.negMean[10]).toBeCloseTo(-0.1, 4);
      expect(parsed.invStddev[0]).toBeCloseTo(0.25, 4);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('sensevoice HTTP routes', () => {
  let service, tmp, base, token;

  beforeEach(async () => {
    tmp = mkdtempSync(path.join(tmpdir(), 'lo-sv-srv-'));
    service = await startService({ port: 0, data: tmp });
    base = 'http://127.0.0.1:' + service.port;
    token = readFileSync(path.join(tmp, '.token'), 'utf8');
  });

  afterEach(async () => {
    await service?.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  const post = (endpoint, body, headers = {}) => fetch(base + '/api/v1' + endpoint, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, origin: base, ...headers },
    body
  });

  it('enforces auth, origin, input validation and reports MODEL_MISSING without spawning a worker', async () => {
    const pcm = Buffer.alloc(640);
    expect((await post('/asr/sensevoice/warm', undefined, { authorization: '' })).status).toBe(401);
    expect((await post('/asr/sensevoice/warm', undefined, { origin: 'http://other.test' })).status).toBe(403);
    expect((await post('/asr/sensevoice/transcribe?language=zh', pcm, { authorization: '' })).status).toBe(401);
    expect((await post('/asr/sensevoice/transcribe?language=zh', pcm, { origin: 'http://other.test' })).status).toBe(403);

    expect((await post('/asr/sensevoice/transcribe?language=invalid', pcm)).status).toBe(400);
    expect((await post('/asr/sensevoice/transcribe?language=zh', Buffer.alloc(0))).status).toBe(400);
    expect((await post('/asr/sensevoice/transcribe?language=zh', Buffer.alloc(3))).status).toBe(400);

    const warmMissing = await post('/asr/sensevoice/warm');
    expect(warmMissing.status).toBe(409);
    expect((await warmMissing.json()).error).toMatchObject({ code: 'MODEL_MISSING' });

    const missing = await post('/asr/sensevoice/transcribe?language=zh&itn=1', pcm);
    expect(missing.status).toBe(409);
    expect((await missing.json()).error).toMatchObject({ code: 'MODEL_MISSING' });
  });
});
