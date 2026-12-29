// On-demand SenseVoiceSmall offline ASR. A child process holds the ONNX session, serves
// requests one line at a time, and exits after 60 s idle so the full model memory is reclaimed
// by the OS. Only works with the optional `asr-sensevoice` pack installed under models/asr-sensevoice.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { requireValid } from './files.mjs';

const WORKER = fileURLToPath(new URL('./sensevoice-worker.mjs', import.meta.url));
const IDLE_MS = 60_000;
const REQUEST_TIMEOUT_MS = 180_000;
const MAX_PCM_BYTES = 8 * 1024 * 1024; // ~4 minutes of 16 kHz mono Int16 PCM per chunk
const LANGUAGES = new Set(['auto', 'zh', 'en', 'yue', 'ja', 'ko']);
const REQUIRED = ['model.int8.onnx', 'tokens.txt', 'installed.json'];

export function createSenseVoice(root, inside) {
  let child = null;
  let buffer = '';
  let seq = 0;
  let idle = null;
  const pending = new Map();
  const modelDir = inside(root, 'models/asr-sensevoice');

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
    failPending('语音转写引擎已停止');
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
    else item.resolve(msg);
  }

  function ensure() {
    if (child && !child.killed) return child;
    buffer = '';
    child = spawn(process.execPath, [WORKER], {
      env: { ...process.env, LO_SENSEVOICE_DIR: modelDir },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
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
    child.stderr.on('data', () => { /* swallowed; inference errors are reported over stdout */ });
    child.on('error', () => {
      if (child) {
        child = null;
        failPending('语音转写引擎启动失败');
      }
    });
    child.on('exit', () => {
      if (child) {
        child = null;
        failPending('语音转写引擎意外退出');
      }
    });
    return child;
  }

  function sendCommand(payload) {
    const proc = ensure();
    clearIdle();
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('语音转写超时'));
        stop();
      }, REQUEST_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      proc.stdin.write(JSON.stringify({ id, ...payload }) + '\n', (err) => {
        if (!err) return;
        pending.delete(id);
        clearTimeout(timer);
        reject(new Error('语音转写引擎写入失败'));
      });
    });
  }

  function scheduleIdle() {
    clearIdle();
    idle = setTimeout(stop, IDLE_MS);
    idle.unref?.();
  }

  function assertInstalled() {
    requireValid(
      REQUIRED.every((name) => fs.existsSync(inside(modelDir, name))),
      '请先在设置 › 数据 › 本地功能包 安装 SenseVoiceSmall 语音转写功能包',
      409,
      'MODEL_MISSING'
    );
  }

  async function readBinary(req) {
    const declared = Number(req.headers['content-length'] ?? 0);
    requireValid(declared <= MAX_PCM_BYTES, '单段音频超出大小限制', 413, 'TOO_LARGE');
    const chunks = [];
    let size = 0;
    for await (const part of req) {
      size += part.length;
      requireValid(size <= MAX_PCM_BYTES, '单段音频超出大小限制', 413, 'TOO_LARGE');
      chunks.push(part);
    }
    return Buffer.concat(chunks);
  }

  async function handleWarm(req, res, json) {
    assertInstalled();
    try {
      await sendCommand({ action: 'warm' });
    } catch (error) {
      requireValid(false, error?.message === '语音转写超时' ? error.message : '语音转写引擎预热失败，请稍后重试', 503, 'ASR');
    } finally {
      if (child && !child.killed) scheduleIdle();
    }
    return json({ ok: true });
  }

  async function handleTranscribe(req, res, params, json) {
    const language = String(params.get('language') ?? 'auto').trim().toLowerCase() || 'auto';
    requireValid(LANGUAGES.has(language), '不支持的语音识别语言', 400, 'INPUT');
    const itnParam = params.get('itn');
    const useItn = itnParam === null ? true : itnParam !== '0' && itnParam !== 'false';
    const pcm = await readBinary(req);
    requireValid(pcm.byteLength >= 2 && pcm.byteLength % 2 === 0, '音频数据无效', 400, 'INPUT');
    assertInstalled();

    let result;
    try {
      result = await sendCommand({
        action: 'transcribe',
        pcmBase64: pcm.toString('base64'),
        language,
        useItn
      });
    } catch (error) {
      requireValid(false, error?.message === '语音转写超时' ? error.message : '本地语音转写失败，请稍后重试', 503, 'ASR');
    } finally {
      if (child && !child.killed) scheduleIdle();
    }
    return json({
      text: result.text ?? '',
      lang: result.lang ?? '',
      emotion: result.emotion ?? '',
      event: result.event ?? ''
    });
  }

  return { handleWarm, handleTranscribe, close: stop };
}
