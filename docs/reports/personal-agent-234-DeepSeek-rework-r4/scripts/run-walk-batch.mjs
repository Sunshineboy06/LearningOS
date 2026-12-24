import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const REPO = process.cwd();
const EV = path.join(REPO, 'docs/reports/personal-agent-234-DeepSeek-rework-r4');
const LOGS = path.join(EV, 'logs');
const TMP = path.join(os.tmpdir(), 'lo-r4-rework-deepseek-walk');
const CHROME = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1248', 'chrome-win64', 'chrome.exe');
const PORTS = { vite: 5580, fakeAi: 5581, cdp: 5582, data: 5583, gateway: 5584 };
const CONFIG = 'docs/reports/personal-agent-234-DeepSeek-rework-r4/isolated.config.ts';
const BATCH = process.argv[2] || 'w7';
const BATCHES = {
  w7: {
    fakeAi: 'docs/reports/personal-agent-234-DeepSeek-rework-r4/walk/fake-ai.mjs',
    script: 'docs/reports/personal-agent-234-DeepSeek-rework-r4/walk/walk7-context.mjs',
    timeoutMs: 420000
  },
  p234: {
    fakeAi: 'docs/reports/personal-agent-234-DeepSeek-rework-r4/walk-p234/fake-ai.mjs',
    script: 'docs/reports/personal-agent-234-DeepSeek-rework-r4/walk-p234/walk-p234.mjs',
    timeoutMs: 600000
  }
};
if (!BATCHES[BATCH]) throw new Error(`unknown batch ${BATCH}`);
fs.mkdirSync(LOGS, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    const done = (v) => { socket.destroy(); resolve(v); };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(800, () => done(false));
  });
}
async function waitPort(port, wantOpen, timeout = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if ((await portOpen(port)) === wantOpen) return true;
    await sleep(150);
  }
  return false;
}
function killTree(proc) {
  return new Promise((resolve) => {
    if (!proc || !proc.pid) return resolve();
    const k = spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    k.once('exit', () => resolve());
    k.once('error', () => resolve());
  });
}
function startDaemon(cmd, args, env, logStream) {
  const proc = spawn(cmd, args, { cwd: REPO, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  proc.stdout.on('data', (d) => logStream.write(d));
  proc.stderr.on('data', (d) => logStream.write(d));
  return proc;
}

const cfg = BATCHES[BATCH];
const logFile = path.join(LOGS, `walk-${BATCH}.log`);
const logStream = fs.createWriteStream(logFile, { flags: 'w' });
const fakeLogFile = path.join(TMP, `fake-ai-${BATCH}.jsonl`);
const env = {
  LO_DATA_PORT: String(PORTS.data),
  LO_GATEWAY_PORT: String(PORTS.gateway),
  LO_FAKE_AI_PORT: String(PORTS.fakeAi),
  LO_FAKE_AI_LOG: fakeLogFile,
  LO_BASE_URL: `http://127.0.0.1:${PORTS.vite}/`,
  LO_CDP_PORT: String(PORTS.cdp)
};
let vite, chrome, fakeAi, scriptProc;
let summary = { batch: BATCH, exitCode: null, signal: null, timedOut: false, ms: 0 };
try {
  for (const p of [PORTS.vite, PORTS.fakeAi, PORTS.cdp, PORTS.data, PORTS.gateway]) {
    if (await portOpen(p)) throw new Error(`port ${p} busy`);
  }
  const profileDir = path.join(TMP, `profile-${BATCH}`);
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.mkdirSync(profileDir, { recursive: true });
  fs.rmSync(fakeLogFile, { force: true });
  console.log(`START batch=${BATCH} vite=${PORTS.vite} fake=${PORTS.fakeAi} cdp=${PORTS.cdp}`);
  const viteBin = path.join(REPO, 'node_modules', 'vite', 'bin', 'vite.js');
  vite = startDaemon(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(PORTS.vite), '--mode', 'development', '--strictPort', '--config', CONFIG], env, logStream);
  fakeAi = startDaemon(process.execPath, [path.join(REPO, cfg.fakeAi)], env, logStream);
  chrome = startDaemon(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    `--remote-debugging-port=${PORTS.cdp}`, '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${profileDir}`, '--window-size=1280,800', 'about:blank'
  ], env, logStream);
  const [vOk, fOk, cOk] = await Promise.all([
    waitPort(PORTS.vite, true, 30000),
    waitPort(PORTS.fakeAi, true, 15000),
    waitPort(PORTS.cdp, true, 20000)
  ]);
  if (!vOk || !fOk || !cOk) throw new Error(`daemons vite=${vOk} fakeAi=${fOk} chrome=${cOk}`);
  await sleep(1000);
  const started = Date.now();
  scriptProc = spawn(process.execPath, [path.join(REPO, cfg.script)], { cwd: REPO, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  scriptProc.stdout.on('data', (d) => logStream.write(d));
  scriptProc.stderr.on('data', (d) => logStream.write(d));
  let timedOut = false;
  const timer = setTimeout(async () => {
    timedOut = true;
    logStream.write(`\n[TIMEOUT after ${cfg.timeoutMs}ms]\n`);
    console.log(`TIMEOUT batch=${BATCH}`);
    await killTree(scriptProc);
  }, cfg.timeoutMs);
  await new Promise((resolve) => {
    scriptProc.once('exit', (code, signal) => {
      clearTimeout(timer);
      summary = { batch: BATCH, exitCode: code, signal, timedOut, ms: Date.now() - started };
      logStream.write(`\n===== WALK END exit=${code} timedOut=${timedOut} ms=${summary.ms} =====\n`);
      resolve();
    });
    scriptProc.once('error', (err) => {
      clearTimeout(timer);
      summary = { batch: BATCH, exitCode: -1, error: err.message, timedOut, ms: Date.now() - started };
      logStream.write(`\n===== WALK ERROR ${err.message} =====\n`);
      resolve();
    });
  });
  console.log(`END batch=${BATCH} exit=${summary.exitCode} timedOut=${summary.timedOut} ms=${summary.ms}`);
} catch (err) {
  summary.error = String(err?.stack || err);
  logStream.write(`\nORCHESTRATOR ERROR: ${summary.error}\n`);
  console.error('ORCHESTRATOR ERROR', err);
  process.exitCode = 1;
} finally {
  await Promise.all([killTree(scriptProc), killTree(chrome), killTree(fakeAi), killTree(vite)]);
  await Promise.all([PORTS.vite, PORTS.fakeAi, PORTS.cdp, PORTS.data, PORTS.gateway].map((p) => waitPort(p, false, 8000)));
  await new Promise((r) => logStream.end(r));
  fs.writeFileSync(path.join(LOGS, `walk-${BATCH}-summary.json`), JSON.stringify({ generatedAt: new Date().toISOString(), ...summary }, null, 2) + '\n');
}