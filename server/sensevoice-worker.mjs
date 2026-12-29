// SenseVoiceSmall offline ASR worker. Spawned on demand by the local data service;
// reads installed model files from LO_SENSEVOICE_DIR and answers one JSON request per stdin line.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import * as ort from 'onnxruntime-node';
import {
  applyCmvn,
  applyLfr,
  decodeCtcGreedy,
  extractFbank,
  parseSenseVoiceMetadata,
  parseTokens
} from './sensevoice-dsp.mjs';

let state = null;

async function getEngine() {
  if (state) return state;
  const dir = process.env.LO_SENSEVOICE_DIR;
  if (!dir) throw new Error('Missing SenseVoice model directory');
  const modelPath = path.join(dir, 'model.int8.onnx');
  const tokensPath = path.join(dir, 'tokens.txt');
  const meta = parseSenseVoiceMetadata(modelPath);
  const tokens = parseTokens(fs.readFileSync(tokensPath, 'utf8'));
  const threads = Math.min(8, Math.max(1, os.availableParallelism?.() ?? os.cpus().length));
  const session = await ort.InferenceSession.create(modelPath, {
    intraOpNumThreads: threads,
    interOpNumThreads: 1,
    executionMode: 'sequential'
  });
  state = { session, meta, tokens };
  return state;
}

async function transcribe({ pcmBase64, language = 'auto', useItn = true }) {
  const { session, meta, tokens } = await getEngine();
  const buf = Buffer.from(String(pcmBase64 ?? ''), 'base64');
  if (buf.byteLength < 2 || buf.byteLength % 2 !== 0) {
    return { text: '' };
  }
  const samples = new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2);
  const fbank = extractFbank(samples, { normalizeSamples: meta.normalizeSamples });
  if (fbank.numFrames === 0) return { text: '' };

  const lfr = applyLfr(fbank.data, fbank.numFrames, fbank.featDim, meta.lfrWindowSize, meta.lfrWindowShift);
  if (lfr.numFrames === 0) return { text: '' };
  applyCmvn(lfr.data, lfr.numFrames, meta.negMean, meta.invStddev);

  const langId = meta.lang2id[language] ?? meta.lang2id.auto;
  const textNormId = useItn ? meta.withItnId : meta.withoutItnId;
  const feeds = {
    x: new ort.Tensor('float32', lfr.data, [1, lfr.numFrames, lfr.featDim]),
    x_length: new ort.Tensor('int32', Int32Array.from([lfr.numFrames]), [1]),
    language: new ort.Tensor('int32', Int32Array.from([langId]), [1]),
    text_norm: new ort.Tensor('int32', Int32Array.from([textNormId]), [1])
  };
  const outputs = await session.run(feeds);
  const logitsTensor = outputs.logits ?? outputs[session.outputNames[0]];
  const [, outFrames, vocabSize] = logitsTensor.dims;
  const decoded = decodeCtcGreedy(logitsTensor.data, outFrames, vocabSize, tokens, meta.blankId);
  return { text: decoded.text, lang: decoded.lang, emotion: decoded.emotion, event: decoded.event };
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let chain = Promise.resolve();
rl.on('line', (line) => {
  if (!line.trim()) return;
  chain = chain.then(async () => {
    let msg;
    try {
      msg = JSON.parse(line);
      if (msg.action === 'warm') {
        await getEngine();
        process.stdout.write(JSON.stringify({ id: msg.id, ready: true }) + '\n');
      } else {
        const result = await transcribe(msg);
        process.stdout.write(JSON.stringify({ id: msg.id, ...result }) + '\n');
      }
    } catch (err) {
      process.stdout.write(JSON.stringify({ id: msg?.id, error: err?.message || String(err) }) + '\n');
    }
  });
});
rl.on('close', () => chain.finally(() => process.exit(0)));
