// Pure-JS DSP, ONNX metadata reader, and CTC greedy decoder for SenseVoiceSmall
// (csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17).
// Strictly matches sherpa-onnx / kaldi-native-fbank preprocessing and decoding.
import fs from 'node:fs';

const SAMPLE_RATE = 16000;
const FRAME_LENGTH = 400; // 25 ms @ 16 kHz
const FRAME_SHIFT = 160;  // 10 ms @ 16 kHz
const FFT_SIZE = 512;     // next power of two >= 400
const NUM_FFT_BINS = FFT_SIZE >> 1; // 256 (0..255, matches Kaldi MelBanks)
const NUM_MEL_BINS = 80;
const LOW_FREQ = 20.0;
const HIGH_FREQ = 8000.0;
const PREEMPH_COEFF = 0.97;
const FLT_EPSILON = 1.1920928955078125e-7;

// Precomputed Hamming window (length 400)
const HAMMING = new Float32Array(FRAME_LENGTH);
for (let i = 0; i < FRAME_LENGTH; i++) {
  HAMMING[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FRAME_LENGTH - 1));
}

// Precomputed 512-point radix-2 FFT bit-reversal and twiddle tables
const BIT_REV = new Uint16Array(FFT_SIZE);
{
  const bits = Math.log2(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    BIT_REV[i] = r;
  }
}
const COS_TABLE = new Float32Array(FFT_SIZE >> 1);
const SIN_TABLE = new Float32Array(FFT_SIZE >> 1);
for (let i = 0; i < (FFT_SIZE >> 1); i++) {
  const angle = (-2 * Math.PI * i) / FFT_SIZE;
  COS_TABLE[i] = Math.cos(angle);
  SIN_TABLE[i] = Math.sin(angle);
}

// Precomputed sparse Kaldi 80-bin Mel filterbank
function melScale(freq) {
  return 1127.0 * Math.log(1.0 + freq / 700.0);
}
const MEL_FILTERS = (() => {
  const fftBinWidth = SAMPLE_RATE / FFT_SIZE;
  const melLow = melScale(LOW_FREQ);
  const melHigh = melScale(HIGH_FREQ);
  const melDelta = (melHigh - melLow) / (NUM_MEL_BINS + 1);
  const filters = new Array(NUM_MEL_BINS);
  for (let bin = 0; bin < NUM_MEL_BINS; bin++) {
    const leftMel = melLow + bin * melDelta;
    const centerMel = melLow + (bin + 1) * melDelta;
    const rightMel = melLow + (bin + 2) * melDelta;
    let first = -1;
    const weights = [];
    for (let k = 0; k < NUM_FFT_BINS; k++) {
      const m = melScale(k * fftBinWidth);
      if (m > leftMel && m < rightMel) {
        const w = m <= centerMel
          ? (m - leftMel) / (centerMel - leftMel)
          : (rightMel - m) / (rightMel - centerMel);
        if (first < 0) first = k;
        weights.push(w);
      } else if (first >= 0) {
        break;
      }
    }
    filters[bin] = { first: Math.max(0, first), weights: Float32Array.from(weights) };
  }
  return filters;
})();

function fft512(re, im) {
  for (let i = 0; i < FFT_SIZE; i++) {
    const j = BIT_REV[i];
    if (j > i) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let size = 2; size <= FFT_SIZE; size <<= 1) {
    const half = size >> 1;
    const step = FFT_SIZE / size;
    for (let i = 0; i < FFT_SIZE; i += size) {
      let tableIdx = 0;
      for (let j = 0; j < half; j++) {
        const c = COS_TABLE[tableIdx];
        const s = SIN_TABLE[tableIdx];
        tableIdx += step;
        const a = i + j;
        const b = a + half;
        const tRe = re[b] * c - im[b] * s;
        const tIm = re[b] * s + im[b] * c;
        re[b] = re[a] - tRe;
        im[b] = im[a] - tIm;
        re[a] += tRe;
        im[a] += tIm;
      }
    }
  }
}

/**
 * Extracts 80-dim Kaldi Log-Mel Filterbank features from 16 kHz mono PCM.
 * When `normalizeSamples` is false (SenseVoice default), samples are expected in [-32768, 32767]:
 * - Int16Array inputs are used directly at scale 1.0
 * - Float32Array inputs in [-1, 1] are scaled by 32768.0
 */
export function extractFbank(samples, { normalizeSamples = false } = {}) {
  const length = samples?.length ?? 0;
  if (length < FRAME_LENGTH) {
    return { data: new Float32Array(0), numFrames: 0, featDim: NUM_MEL_BINS };
  }
  const isInt16 = samples instanceof Int16Array;
  const scale = normalizeSamples
    ? (isInt16 ? 1 / 32768 : 1)
    : (isInt16 ? 1 : 32768);
  const numFrames = 1 + Math.floor((length - FRAME_LENGTH) / FRAME_SHIFT);
  const out = new Float32Array(numFrames * NUM_MEL_BINS);
  const frame = new Float32Array(FRAME_LENGTH);
  const re = new Float32Array(FFT_SIZE);
  const im = new Float32Array(FFT_SIZE);
  const power = new Float32Array(NUM_FFT_BINS);

  for (let t = 0; t < numFrames; t++) {
    const start = t * FRAME_SHIFT;
    let sum = 0;
    for (let i = 0; i < FRAME_LENGTH; i++) {
      const v = samples[start + i] * scale;
      frame[i] = v;
      sum += v;
    }
    const mean = sum / FRAME_LENGTH;
    for (let i = 0; i < FRAME_LENGTH; i++) frame[i] -= mean;
    for (let i = FRAME_LENGTH - 1; i >= 1; i--) frame[i] -= PREEMPH_COEFF * frame[i - 1];
    frame[0] -= PREEMPH_COEFF * frame[0];

    for (let i = 0; i < FRAME_LENGTH; i++) re[i] = frame[i] * HAMMING[i];
    re.fill(0, FRAME_LENGTH);
    im.fill(0);
    fft512(re, im);

    for (let k = 0; k < NUM_FFT_BINS; k++) {
      power[k] = re[k] * re[k] + im[k] * im[k];
    }

    const rowOffset = t * NUM_MEL_BINS;
    for (let bin = 0; bin < NUM_MEL_BINS; bin++) {
      const { first, weights } = MEL_FILTERS[bin];
      let energy = 0;
      for (let j = 0; j < weights.length; j++) {
        energy += power[first + j] * weights[j];
      }
      out[rowOffset + bin] = Math.log(energy > FLT_EPSILON ? energy : FLT_EPSILON);
    }
  }

  return { data: out, numFrames, featDim: NUM_MEL_BINS };
}

/**
 * Low Frame Rate (LFR) stacking matching sherpa-onnx/csrc/lfr.cc.
 * Default SenseVoiceSmall: m=7, n=6 -> 560-dim output.
 */
export function applyLfr(input, numFrames, inputDim = NUM_MEL_BINS, windowSize = 7, windowShift = 6) {
  const outputDim = inputDim * windowSize;
  if (numFrames <= 0 || input.length === 0) {
    return { data: new Float32Array(0), numFrames: 0, featDim: outputDim };
  }
  const outputFrames = 1 + Math.floor((numFrames - 1) / windowShift);
  const output = new Float32Array(outputFrames * outputDim);
  const leftContext = Math.floor((windowSize - 1) / 2);

  let dst = 0;
  for (let i = 0; i < outputFrames; i++) {
    const center = i * windowShift;
    for (let j = 0; j < windowSize; j++) {
      const idx = center - leftContext + j;
      const frame = idx < 0 ? 0 : idx >= numFrames ? numFrames - 1 : idx;
      const src = frame * inputDim;
      output.set(input.subarray(src, src + inputDim), dst);
      dst += inputDim;
    }
  }
  return { data: output, numFrames: outputFrames, featDim: outputDim };
}

/**
 * In-place CMVN matching sherpa-onnx OfflineRecognizerSenseVoiceImpl::ApplyCMVN:
 * out = (in + neg_mean) * inv_stddev
 */
export function applyCmvn(data, numFrames, negMean, invStddev) {
  const dim = negMean.length;
  for (let t = 0; t < numFrames; t++) {
    const base = t * dim;
    for (let c = 0; c < dim; c++) {
      data[base + c] = (data[base + c] + negMean[c]) * invStddev[c];
    }
  }
  return data;
}

/** Parses sherpa-onnx tokens.txt (`<piece> <id>`) into an id-indexed array. */
export function parseTokens(text) {
  const tokens = [];
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    const sep = line.lastIndexOf(' ');
    if (sep < 0) continue;
    const piece = line.slice(0, sep);
    const id = Number(line.slice(sep + 1));
    if (Number.isInteger(id) && id >= 0) tokens[id] = piece;
  }
  return tokens;
}

/**
 * Greedy CTC decoding + SenseVoice control-token stripping.
 * Matches sherpa-onnx OfflineCtcGreedySearchDecoder + ConvertSenseVoiceResult.
 */
export function decodeCtcGreedy(logits, numFrames, vocabSize, tokens, blankId = 0) {
  const emitted = [];
  let prev = -1;
  for (let t = 0; t < numFrames; t++) {
    const base = t * vocabSize;
    let bestId = 0;
    let bestVal = logits[base];
    for (let v = 1; v < vocabSize; v++) {
      const val = logits[base + v];
      if (val > bestVal) {
        bestVal = val;
        bestId = v;
      }
    }
    if (bestId !== blankId && bestId !== prev) {
      emitted.push(bestId);
    }
    prev = bestId;
  }

  const lang = emitted.length >= 1 ? (tokens[emitted[0]] ?? '') : '';
  const emotion = emitted.length >= 2 ? (tokens[emitted[1]] ?? '') : '';
  const event = emitted.length >= 3 ? (tokens[emitted[2]] ?? '') : '';

  const start = 4;
  let text = '';
  for (let i = start; i < emitted.length; i++) {
    const sym = tokens[emitted[i]];
    if (!sym) continue;
    if (sym.startsWith('<|') && sym.endsWith('|>')) continue;
    text += sym.startsWith('\u2581') ? ' ' + sym.slice(1) : sym;
  }

  text = text
    .replace(/<\|[^|<>]*\|>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return { text, lang, emotion, event };
}

function readVarintFromBuffer(buf, offset) {
  let val = 0;
  let mult = 1;
  let pos = offset;
  while (pos < buf.length) {
    const b = buf[pos++];
    val += (b & 0x7f) * mult;
    if ((b & 0x80) === 0) return { val, next: pos };
    mult *= 128;
  }
  throw new Error('Unexpected EOF reading protobuf varint');
}

function parseStringStringEntry(buf) {
  let pos = 0;
  let key = '';
  let value = '';
  while (pos < buf.length) {
    const tag = readVarintFromBuffer(buf, pos);
    pos = tag.next;
    const field = Math.floor(tag.val / 8);
    const wire = tag.val % 8;
    if (wire === 2) {
      const len = readVarintFromBuffer(buf, pos);
      pos = len.next;
      const slice = buf.subarray(pos, pos + len.val).toString('utf8');
      pos += len.val;
      if (field === 1) key = slice;
      else if (field === 2) value = slice;
    } else if (wire === 0) {
      pos = readVarintFromBuffer(buf, pos).next;
    } else if (wire === 1) {
      pos += 8;
    } else if (wire === 5) {
      pos += 4;
    } else {
      break;
    }
  }
  return { key, value };
}

/**
 * Reads `ModelProto.metadata_props` (field 14) directly from an ONNX file by seeking past
 * large fields (such as field 7 `graph`) without loading the 239 MB weights into memory.
 */
export function readOnnxMetadataMap(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const totalSize = fs.fstatSync(fd).size;
    const small = Buffer.alloc(16);
    const readVarintAt = (offset) => {
      const n = fs.readSync(fd, small, 0, Math.min(16, totalSize - offset), offset);
      if (n <= 0) throw new Error('Unexpected EOF reading ONNX header');
      const { val, next } = readVarintFromBuffer(small.subarray(0, n), 0);
      return { val, next: offset + next };
    };

    const map = {};
    let pos = 0;
    while (pos < totalSize) {
      const tag = readVarintAt(pos);
      pos = tag.next;
      const field = Math.floor(tag.val / 8);
      const wire = tag.val % 8;
      if (wire === 0) {
        pos = readVarintAt(pos).next;
      } else if (wire === 1) {
        pos += 8;
      } else if (wire === 5) {
        pos += 4;
      } else if (wire === 2) {
        const len = readVarintAt(pos);
        pos = len.next;
        if (field === 14 && len.val > 0 && len.val <= 4 * 1024 * 1024) {
          const entryBuf = Buffer.alloc(len.val);
          let read = 0;
          while (read < len.val) {
            const got = fs.readSync(fd, entryBuf, read, len.val - read, pos + read);
            if (got <= 0) break;
            read += got;
          }
          const { key, value } = parseStringStringEntry(entryBuf.subarray(0, read));
          if (key) map[key] = value;
        }
        pos += len.val;
      } else {
        throw new Error(`Unsupported ONNX protobuf wire type ${wire}`);
      }
    }
    return map;
  } finally {
    fs.closeSync(fd);
  }
}

export function parseSenseVoiceMetadata(filePath) {
  const raw = readOnnxMetadataMap(filePath);
  const parseFloats = (str) => {
    if (!str) throw new Error('SenseVoice 模型缺少 CMVN 参数');
    const arr = Float32Array.from(str.split(',').map((v) => Number(v.trim())));
    if (!arr.length || arr.some((v) => !Number.isFinite(v))) {
      throw new Error('SenseVoice 模型 CMVN 参数无效');
    }
    return arr;
  };
  const negMean = parseFloats(raw.neg_mean);
  const invStddev = parseFloats(raw.inv_stddev);
  const lfrWindowSize = Number(raw.lfr_window_size ?? 7);
  const lfrWindowShift = Number(raw.lfr_window_shift ?? 6);
  if (negMean.length !== invStddev.length || negMean.length !== NUM_MEL_BINS * lfrWindowSize) {
    throw new Error('SenseVoice 模型 CMVN 维度不匹配');
  }
  const intOr = (v, fallback) => {
    const n = Number(v);
    return Number.isInteger(n) ? n : fallback;
  };
  return {
    lfrWindowSize,
    lfrWindowShift,
    normalizeSamples: intOr(raw.normalize_samples, 0) !== 0,
    negMean,
    invStddev,
    blankId: 0,
    withItnId: intOr(raw.with_itn, 14),
    withoutItnId: intOr(raw.without_itn, 15),
    lang2id: {
      auto: intOr(raw.lang_auto, 0),
      zh: intOr(raw.lang_zh, 3),
      en: intOr(raw.lang_en, 4),
      yue: intOr(raw.lang_yue, 7),
      ja: intOr(raw.lang_ja, 11),
      ko: intOr(raw.lang_ko, 12),
      nospeech: intOr(raw.lang_nospeech, 13)
    }
  };
}
