// Orchestrates isolated browser walks (5a->5b->5c->5d) strictly serially on ports 5700/5701/5702.
// Kills only child trees spawned by this script via PID.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const REPO = process.cwd();
const EV = path.join(REPO, 'docs/reports/personal-agent-234-acceptance-r5');
const LOGS = path.join(EV, 'logs');
const TMP = path.join(os.tmpdir(), 'lo-accept-234-r5');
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
  const proc = spawn(cmd, args, {
    cwd: REPO,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  proc.stdout.on('data', (d) => logStream.write(d));
  proc.stderr.on('data', (d) => logStream.write(d));
  return proc;
}

function runScript(scriptRel, env, logStream, timeoutMs = 180000) {
  return new Promise((resolve) => {
    const started = Date.now();
    logStream.write(`\n===== RUN ${scriptRel} (${new Date().toISOString()}) =====\n`);
    console.log(`START ${scriptRel}`);
    const proc = spawn(process.execPath, [path.join(REPO, scriptRel)], {
      cwd: REPO,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    let outBuf = '';
    const onData = (d) => {
      const s = d.toString();
      logStream.write(s);
      outBuf += s;
      if (outBuf.length > 4000) outBuf = outBuf.slice(-4000);
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    let timedOut = false;
    const timer = setTimeout(async () => {
      timedOut = true;
      logStream.write(`\n[TIMEOUT after ${timeoutMs}ms] killing ${scriptRel}\n`);
      await killTree(proc);
    }, timeoutMs);
    proc.once('exit', (code, signal) => {
      clearTimeout(timer);
      const ms = Date.now() - started;
      const summary = { script: scriptRel, exitCode: code, signal, timedOut, ms };
      logStream.write(`===== END ${scriptRel} exit=${code} timedOut=${timedOut} ms=${ms} =====\n`);
      console.log(`END ${scriptRel} exit=${code} timedOut=${timedOut} ms=${ms}`);
      resolve(summary);
    });
    proc.once('error', (err) => {
      clearTimeout(timer);
      const ms = Date.now() - started;
      logStream.write(`===== ERROR ${scriptRel} ${err.message} =====\n`);
      resolve({ script: scriptRel, exitCode: -1, error: err.message, timedOut, ms });
    });
  });
}

async function ensurePortsFree(ports) {
  for (const p of ports) {
    if (await portOpen(p)) {
      throw new Error(`Port ${p} is already in use before starting walk phase`);
    }
  }
}

const results = [];
const ONLY = process.env.LO_WALK_ONLY || '';
const want = (n) => !ONLY || ONLY === n;

async function runBatch(name, fakeAiRel, scripts, fakeLogFile, logFile) {
  const logStream = fs.createWriteStream(path.join(LOGS, logFile), { flags: 'w' });
  const env = {
    LO_DATA_PORT: '5708',
    LO_GATEWAY_PORT: '5709',
    LO_FAKE_AI_PORT: '5701',
    LO_FAKE_AI_LOG: fakeLogFile
  };
  let vite, chrome, fakeAi;
  try {
    await ensurePortsFree([5700, 5701, 5702]);
    const profileDir = path.join(TMP, `profile-${name}`);
    fs.rmSync(profileDir, { recursive: true, force: true });
    fs.mkdirSync(profileDir, { recursive: true });
    fs.rmSync(fakeLogFile, { force: true });

    console.log(`\n=== BATCH ${name}: starting Vite(5700), fake-ai(5701), Chrome(5702) ===`);
    const viteBin = path.join(REPO, 'node_modules', 'vite', 'bin', 'vite.js');
    vite = startDaemon(process.execPath, [viteBin, '--config', 'docs/reports/personal-agent-234-acceptance-r5/isolated.config.ts', '--host', '127.0.0.1', '--port', '5700', '--mode', 'development', '--strictPort'], env, logStream);
    fakeAi = startDaemon(process.execPath, [path.join(REPO, fakeAiRel)], env, logStream);
    chrome = startDaemon(CHROME, [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=5702',
      '--remote-debugging-address=127.0.0.1',
      `--user-data-dir=${profileDir}`,
      '--window-size=1280,800',
      'about:blank'
    ], env, logStream);

    const [vOk, fOk, cOk] = await Promise.all([
      waitPort(5700, true, 25000),
      waitPort(5701, true, 15000),
      waitPort(5702, true, 20000)
    ]);
    if (!vOk || !fOk || !cOk) {
      throw new Error(`Batch ${name} failed to start daemons: vite=${vOk} fakeAi=${fOk} chrome=${cOk}`);
    }
    await sleep(600);

    for (const s of scripts) {
      const r = await runScript(s, env, logStream, 240000);
      results.push({ batch: name, ...r });
    }
  } finally {
    await Promise.all([killTree(chrome), killTree(fakeAi), killTree(vite)]);
    await Promise.all([waitPort(5700, false, 8000), waitPort(5701, false, 8000), waitPort(5702, false, 8000)]);
    await new Promise((r) => logStream.end(r));
  }
}

try {
  // 5a: Phase-1 browser regression W1-W9/WA1-WA3/WR5
  if (want('phase1')) await runBatch(
    '5a-phase1',
    'docs/reports/personal-agent-234-acceptance-r5/walk/fake-ai.mjs',
    [
      'docs/reports/personal-agent-234-acceptance-r5/walk/walk1-lesson.mjs',
      'docs/reports/personal-agent-234-acceptance-r5/walk/walk2-exam.mjs',
      'docs/reports/personal-agent-234-acceptance-r5/walk/walk3-scale.mjs',
      'docs/reports/personal-agent-234-acceptance-r5/walk/walk4-errors.mjs',
      'docs/reports/personal-agent-234-acceptance-r5/walk/walk5-rework.mjs',
      'docs/reports/personal-agent-234-acceptance-r5/walk/walk6-intent.mjs',
      'docs/reports/personal-agent-234-acceptance-r5/walk/walk7-context.mjs',
      'docs/reports/personal-agent-234-acceptance-r5/walk/walk8-scope.mjs',
      'docs/reports/personal-agent-234-acceptance-r5/walk/walk9-authz-r4.mjs',
      'docs/reports/personal-agent-234-acceptance-r5/walk/walk9-r4-scope.mjs',
      'docs/reports/personal-agent-234-acceptance-r5/walk/walk9-r5-compare.mjs'
    ],
    path.join(TMP, 'fake-ai-w19.jsonl'),
    'walks-phase1.log'
  );

  // 5b: P234, D1, and independent extra walk
  if (want('p234')) await runBatch(
    '5b-p234',
    'docs/reports/personal-agent-234-acceptance-r5/walk-p234/fake-ai.mjs',
    [
      'docs/reports/personal-agent-234-acceptance-r5/walk-p234/walk-p234.mjs',
      'docs/reports/personal-agent-234-acceptance-r5/walk-p234/walk-d1.mjs',
      'docs/reports/personal-agent-234-acceptance-r5/scripts/walk-independent-extra.mjs'
    ],
    path.join(TMP, 'fake-ai-p234.jsonl'),
    'walks-p234.log'
  );

  // 5c: English Coach B01-B08 walk
  if (want('coach')) await runBatch(
    '5c-coach',
    'docs/reports/personal-agent-234-acceptance-r5/walk-coach/fake-ai.mjs',
    ['docs/reports/personal-agent-234-acceptance-r5/walk-coach/walk-coach.mjs'],
    path.join(TMP, 'fake-ai-coach.jsonl'),
    'walks-coach.log'
  );

  // 5d: Dictionary UI Q04-Q07 (script manages its own Vite 5700 & Chrome 5702)
  if (want('dict')) {
  await ensurePortsFree([5700, 5701, 5702]);
  const dictLog = fs.createWriteStream(path.join(LOGS, 'walks-dict-ui.log'), { flags: 'w' });
  const rDict = await runScript(
    'docs/reports/personal-agent-234-acceptance-r5/walk-dict-ui/verify-dictionary-ui.mjs',
    { LO_DATA_PORT: '5708', LO_GATEWAY_PORT: '5709' },
    dictLog,
    240000
  );
  results.push({ batch: '5d-dict-ui', ...rDict });
  await new Promise((r) => dictLog.end(r));
  }

  fs.writeFileSync(path.join(EV, ONLY ? `walk-orchestrator-summary-${ONLY}.json` : 'walk-orchestrator-summary.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
  console.log('\nALL_WALKS_FINISHED', JSON.stringify(results));
} catch (err) {
  console.error('ORCHESTRATOR_ERROR:', err);
  fs.writeFileSync(path.join(EV, 'walk-orchestrator-summary.json'), JSON.stringify({ generatedAt: new Date().toISOString(), error: String(err), results }, null, 2));
  process.exit(1);
}
