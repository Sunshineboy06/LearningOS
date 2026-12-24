// Clean rerun of Coach walk and dictionary UI walk with no concurrent heavy jobs.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const REPO = process.cwd();
const EV = path.join(REPO, 'docs/reports/personal-agent-234-acceptance-r5');
const LOGS = path.join(EV, 'logs');
const TMP = path.join(os.tmpdir(), 'lo-accept-234-r5-clean');
const CHROME = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1248', 'chrome-win64', 'chrome.exe');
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
function runScript(scriptRel, env, logStream, timeoutMs = 300000) {
  return new Promise((resolve) => {
    const started = Date.now();
    logStream.write(`\n===== RUN ${scriptRel} (${new Date().toISOString()}) =====\n`);
    console.log(`START ${scriptRel}`);
    const proc = spawn(process.execPath, [path.join(REPO, scriptRel)], { cwd: REPO, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    proc.stdout.on('data', (d) => logStream.write(d));
    proc.stderr.on('data', (d) => logStream.write(d));
    const timer = setTimeout(async () => { logStream.write(`\n[TIMEOUT after ${timeoutMs}ms]\n`); await killTree(proc); }, timeoutMs);
    proc.once('exit', (code, signal) => {
      clearTimeout(timer);
      const summary = { script: scriptRel, exitCode: code, signal, timedOut: false, ms: Date.now() - started };
      logStream.write(`===== END ${scriptRel} exit=${code} ms=${summary.ms} =====\n`);
      console.log(`END ${scriptRel} exit=${code} ms=${summary.ms}`);
      resolve(summary);
    });
  });
}
const results = [];
async function runCoach() {
  const logStream = fs.createWriteStream(path.join(LOGS, 'walks-coach-clean.log'), { flags: 'w' });
  const env = { LO_DATA_PORT: '5708', LO_GATEWAY_PORT: '5709', LO_FAKE_AI_PORT: '5701', LO_FAKE_AI_LOG: path.join(TMP, 'fake-ai-coach.jsonl') };
  let vite, chrome, fakeAi;
  try {
    for (const p of [5700, 5701, 5702]) if (await portOpen(p)) throw new Error(`port ${p} busy`);
    const profileDir = path.join(TMP, 'profile-coach');
    fs.rmSync(profileDir, { recursive: true, force: true });
    fs.mkdirSync(profileDir, { recursive: true });
    fs.rmSync(env.LO_FAKE_AI_LOG, { force: true });
    vite = startDaemon(process.execPath, [path.join(REPO, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', '5700', '--mode', 'development', '--strictPort'], env, logStream);
    fakeAi = startDaemon(process.execPath, [path.join(REPO, 'docs/reports/personal-agent-234-acceptance-r5/walk-coach/fake-ai.mjs')], env, logStream);
    chrome = startDaemon(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=5702', '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profileDir}`, '--window-size=1280,800', 'about:blank'], env, logStream);
    const [vOk, fOk, cOk] = await Promise.all([waitPort(5700, true, 25000), waitPort(5701, true, 15000), waitPort(5702, true, 20000)]);
    if (!vOk || !fOk || !cOk) throw new Error(`coach daemons vite=${vOk} fake=${fOk} chrome=${cOk}`);
    await sleep(1800);
    results.push({ batch: 'coach-clean', ...(await runScript('docs/reports/personal-agent-234-acceptance-r5/walk-coach/walk-coach.mjs', env, logStream)) });
  } finally {
    await Promise.all([killTree(chrome), killTree(fakeAi), killTree(vite)]);
    await Promise.all([waitPort(5700, false, 8000), waitPort(5701, false, 8000), waitPort(5702, false, 8000)]);
    await new Promise((r) => logStream.end(r));
  }
}
try {
  await runCoach();
  await sleep(1200);
  const dictLog = fs.createWriteStream(path.join(LOGS, 'walks-dict-ui-clean.log'), { flags: 'w' });
  const rDict = await runScript('docs/reports/personal-agent-234-acceptance-r5/walk-dict-ui/verify-dictionary-ui.mjs', { LO_DATA_PORT: '5708', LO_GATEWAY_PORT: '5709' }, dictLog);
  results.push({ batch: 'dict-ui-clean', ...rDict });
  await new Promise((r) => dictLog.end(r));
  fs.writeFileSync(path.join(EV, 'rework-walks-clean-summary.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2) + '\n');
  console.log('\nCLEAN_WALKS_FINISHED', JSON.stringify(results));
} catch (err) {
  console.error('CLEAN_ORCHESTRATOR_ERROR:', err);
  fs.writeFileSync(path.join(EV, 'rework-walks-clean-summary.json'), JSON.stringify({ generatedAt: new Date().toISOString(), error: String(err), results }, null, 2) + '\n');
  process.exit(1);
}