// Orchestrates an isolated Vite + headless Chromium acceptance walk for 319.1.0.
// Uses only its own ports (5710/5712) and a temp browser profile; never touches user data.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const EV = path.join(ROOT, 'docs/reports/beta-319.1.0-automation');
const LOGS = path.join(EV, 'logs');
const TMP = path.join(os.tmpdir(), 'lo-beta-3191-e2e');
const CHROME = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1248', 'chrome-win64', 'chrome.exe');
fs.mkdirSync(LOGS, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });
fs.rmSync(path.join(EV, 'evidence'), { recursive: true, force: true });
fs.mkdirSync(path.join(EV, 'evidence'), { recursive: true });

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

async function waitPort(port, wantOpen, timeout = 25000) {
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
  const proc = spawn(cmd, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  proc.stdout.on('data', (d) => logStream.write(d));
  proc.stderr.on('data', (d) => logStream.write(d));
  return proc;
}

const logStream = fs.createWriteStream(path.join(LOGS, 'e2e.log'), { flags: 'w' });
let vite;
let chrome;
let summary = { startedAt: new Date().toISOString(), exitCode: null, ms: 0 };
const started = Date.now();
try {
  for (const p of [5710, 5712]) {
    if (await portOpen(p)) throw new Error(`port ${p} already in use`);
  }
  const profileDir = path.join(TMP, `profile-${Date.now()}`);
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.mkdirSync(profileDir, { recursive: true });
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  vite = startDaemon(process.execPath, [viteBin, '--config', 'docs/reports/beta-319.1.0-automation/isolated.config.ts', '--host', '127.0.0.1', '--port', '5710', '--mode', 'development', '--strictPort'], {}, logStream);
  chrome = startDaemon(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=5712',
    '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${profileDir}`,
    '--window-size=1440,900',
    'about:blank'
  ], {}, logStream);
  const [vOk, cOk] = await Promise.all([waitPort(5710, true), waitPort(5712, true)]);
  if (!vOk || !cOk) throw new Error(`daemons failed: vite=${vOk} chrome=${cOk}`);
  await sleep(500);

  const script = path.join(EV, 'scripts/walk-3191.mjs');
  const env = { ...process.env, LO_BASE_URL: 'http://127.0.0.1:5710/', LO_CDP_PORT: '5712' };
  summary = await new Promise((resolve) => {
    logStream.write(`\n===== RUN walk-3191.mjs (${new Date().toISOString()}) =====\n`);
    const proc = spawn(process.execPath, [script], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    proc.stdout.on('data', (d) => { logStream.write(d); process.stdout.write(d); });
    proc.stderr.on('data', (d) => { logStream.write(d); process.stderr.write(d); });
    const timer = setTimeout(async () => {
      logStream.write('\n[TIMEOUT after 300000ms]\n');
      await killTree(proc);
    }, 300000);
    proc.once('exit', (code) => {
      clearTimeout(timer);
      resolve({ startedAt: new Date(started).toISOString(), exitCode: code, ms: Date.now() - started });
    });
  });
} catch (error) {
  summary = { startedAt: new Date(started).toISOString(), exitCode: -1, ms: Date.now() - started, error: String(error?.stack || error) };
  logStream.write(`\nFATAL ${summary.error}\n`);
  console.error(summary.error);
} finally {
  await Promise.all([killTree(chrome), killTree(vite)]);
  await Promise.all([waitPort(5710, false, 8000), waitPort(5712, false, 8000)]);
  await new Promise((r) => logStream.end(r));
  fs.writeFileSync(path.join(LOGS, 'e2e-summary.json'), JSON.stringify(summary, null, 2));
  console.log(`E2E summary: exit=${summary.exitCode} ms=${summary.ms}`);
}
process.exit(summary.exitCode ?? 1);
