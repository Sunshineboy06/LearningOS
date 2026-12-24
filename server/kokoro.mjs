// On-demand Kokoro natural-voice synthesis. A child process holds the ONNX session, serves
// requests one line at a time, and exits after 60 s idle so the full model memory is reclaimed by
// the OS. Only works with the optional `tts-natural` pack installed under models/tts-natural.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireValid } from './files.mjs';

const WORKER = fileURLToPath(new URL('./kokoro-worker.mjs', import.meta.url));
const IDLE_MS = 60_000;
const REQUEST_TIMEOUT_MS = 120_000;
const VOICES = new Set(['af_heart', 'bf_emma', 'bm_fable']);
const REQUIRED = ['onnx/model_quantized.onnx', 'tokenizer.json', ...['af_heart', 'bf_emma', 'bm_fable'].map((v) => 'voices/' + v + '.bin')];

export function createKokoro(root, inside) {
  let child = null;
  let buffer = '';
  let seq = 0;
  let idle = null;
  const pending = new Map();
  const modelDir = inside(root, 'models/tts-natural');

  function clearIdle() {
    if (idle) {
      clearTimeout(idle);
      idle = null;
    }
  }

  function failPending(message) {
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.reject(new Error(message));
    }
    pending.clear();
  }

  function stop() {
    clearIdle();
    const target = child;
    child = null;
    buffer = '';
    if (target) {
      try { target.kill(); } catch { /* already gone */ }
    }
    failPending('自然语音引擎已停止');
  }

  function onLine(line) {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const item = pending.get(msg.id);
    if (!item) return;
    pending.delete(msg.id);
    clearTimeout(item.timer);
    if (msg.error) item.reject(new Error(msg.error));
    else item.resolve({ wav: Buffer.from(msg.wav, 'base64'), duration: msg.duration, sampleRate: msg.sampleRate || 24000 });
  }

  function ensure() {
    if (child && !child.killed) return child;
    buffer = '';
    child = spawn(process.execPath, [WORKER], {
      env: { ...process.env, LO_KOKORO_DIR: modelDir },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        onLine(line);
      }
    });
    child.stderr.on('data', () => { /* swallowed; synthesis errors are reported over stdout */ });
    child.on('error', () => {
      if (child) {
        child = null;
        failPending('自然语音引擎启动失败');
      }
    });
    child.on('exit', () => {
      if (child) {
        child = null;
        failPending('自然语音引擎意外退出');
      }
    });
    return child;
  }

  function synthesize({ text, voice, rate }) {
    const proc = ensure();
    clearIdle();
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('自然语音合成超时'));
        stop();
      }, REQUEST_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      proc.stdin.write(JSON.stringify({ id, text, voice, rate }) + '\n', (err) => {
        if (!err) return;
        pending.delete(id);
        clearTimeout(timer);
        reject(new Error('自然语音引擎写入失败'));
      });
    });
  }

  function scheduleIdle() {
    clearIdle();
    idle = setTimeout(stop, IDLE_MS);
    idle.unref?.();
  }

  async function handle(req, res, body, json) {
    requireValid(Number(req.headers['content-length'] ?? 0) <= 16 * 1024, '朗读文本过长', 413, 'TOO_LARGE');
    const payload = await body(req);
    const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
    requireValid(text.length > 0 && text.length <= 1500, '朗读文本无效', 400, 'INPUT');
    const voice = String(payload?.voice ?? '');
    requireValid(VOICES.has(voice), '未知自然语音音色', 400, 'INPUT');
    const rate = payload?.rate === undefined ? 1 : Number(payload.rate);
    requireValid(Number.isFinite(rate) && rate >= 0.5 && rate <= 2, '语速无效', 400, 'INPUT');
    requireValid(REQUIRED.every((name) => fs.existsSync(inside(modelDir, name))), '请先下载自然语音包', 409, 'MODEL_MISSING');

    let result;
    try {
      result = await synthesize({ text, voice, rate });
    } catch (error) {
      requireValid(false, error?.message === '自然语音合成超时' ? error.message : '自然语音合成失败，请稍后重试', 503, 'TTS');
    } finally {
      if (child && !child.killed) scheduleIdle();
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', result.wav.length);
    res.setHeader('X-LO-Audio-Duration', String(result.duration));
    res.setHeader('X-LO-Sample-Rate', String(result.sampleRate));
    res.end(result.wav);
  }

  return { handle, close: stop };
}