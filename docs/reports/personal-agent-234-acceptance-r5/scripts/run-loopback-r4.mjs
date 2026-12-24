// R4 independent loopback-only eval mechanism check (ports 5710-5712, zero external network).
import http from 'node:http';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = process.cwd();
const outDir = resolve(root, 'docs/reports/personal-agent-234-acceptance-r5');
const logDir = join(outDir, 'logs');
mkdirSync(logDir, { recursive: true });
const DUMMY_KEY = 'sk-dummy-r4-loopback-never-real-123456';

function startStub({ port, delayMs = 0, logName }) {
  const logFile = join(logDir, logName);
  writeFileSync(logFile, '', 'utf8');
  const requests = [];
  const server = http.createServer((req, res) => {
    const entry = { ts: new Date().toISOString(), method: req.method, url: req.url };
    requests.push(entry);
    appendFileSync(logFile, `${entry.ts} #${requests.length} ${req.method} ${req.url}\n`, 'utf8');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'authorization, content-type'
      });
      res.end();
      return;
    }
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const send = () => {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({
          id: `r4-stub-${port}`,
          object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content: 'local stub reply' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 }
        }));
      };
      if (delayMs > 0) setTimeout(send, delayMs); else send();
    });
  });
  return new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(port, '127.0.0.1', () => {
      appendFileSync(logFile, `LISTEN 127.0.0.1:${port}\n`, 'utf8');
      resolvePromise({ server, requests });
    });
  });
}

function closeServer(server) {
  return new Promise((res) => server.close(() => res()));
}

function runEval(args, extraEnv, logFile) {
  return new Promise((resolvePromise) => {
    const started = Date.now();
    const child = spawn(process.execPath, ['scripts/agent-eval.mjs', ...args], {
      cwd: root,
      env: { ...process.env, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('close', (code) => {
      const elapsedMs = Date.now() - started;
      const combined = `EXIT=${code} ELAPSED_MS=${elapsedMs}\n---STDOUT---\n${stdout}\n---STDERR---\n${stderr}\n`;
      writeFileSync(logFile, combined, 'utf8');
      resolvePromise({ code, elapsedMs, hasSecretLeak: combined.includes(DUMMY_KEY) });
    });
  });
}

async function one(name, { port, delayMs, args, logName, outName }) {
  const stub = await startStub({ port, delayMs, logName });
  try {
    const outPath = join(outDir, outName);
    const run = await runEval(
      ['--mode=real', '--confirm-real-usage', '--base-url', `http://127.0.0.1:${port}/v1`, '--model', 'local-stub', ...args, `--out=${outPath}`],
      { LO_EVAL_API_KEY: DUMMY_KEY },
      join(logDir, `real-mode-loopback-${name}.log`)
    );
    const text = existsSync(outPath) ? readFileSync(outPath, 'utf8') : '';
    const json = text ? JSON.parse(text) : null;
    return {
      exitCode: run.code,
      elapsedMs: run.elapsedMs,
      requestCount: stub.requests.length,
      optionsCount: stub.requests.filter((r) => r.method === 'OPTIONS').length,
      requests: stub.requests,
      hasSecretLeak: run.hasSecretLeak || text.includes(DUMMY_KEY),
      summary: json?.summary,
      failures: json?.summary?.failures ?? json?.failures ?? [],
      en1en2Metrics: json?.results?.filter((r) => r.id === 'P01-EN1' || r.id === 'P01-EN2')
        .map((r) => ({ id: r.id, passed: r.passed, metrics: r.metrics }))
    };
  } finally {
    await closeServer(stub.server);
  }
}

async function main() {
  const report = {};
  report.fast = await one('fast', {
    port: 5710, delayMs: 0, args: ['--categories=lesson', '--limit=1'],
    logName: 'local-eval-stub-fast-requests.log', outName: 'eval-real-loopback-fast.json'
  });
  report.slow = await one('slow', {
    port: 5711, delayMs: 6000, args: ['--categories=lesson', '--limit=2'],
    logName: 'local-eval-stub-slow-requests.log', outName: 'eval-real-loopback-slow.json'
  });
  report.english = await one('english', {
    port: 5712, delayMs: 0, args: ['--categories=english'],
    logName: 'local-eval-stub-english-requests.log', outName: 'eval-real-loopback-english.json'
  });
  writeFileSync(join(outDir, 'loopback-r4-summary.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    fast: { exit: report.fast.exitCode, reqs: report.fast.requestCount, opts: report.fast.optionsCount, firstMs: report.fast.summary?.firstOutputMsMedian, usageKnown: report.fast.summary?.usageKnownCount, leak: report.fast.hasSecretLeak },
    slow: { exit: report.slow.exitCode, elapsed: report.slow.elapsedMs, reqs: report.slow.requestCount, opts: report.slow.optionsCount, firstMs: report.slow.summary?.firstOutputMsMedian, passed: `${report.slow.summary?.passedCount}/${report.slow.summary?.sampleCount}`, leak: report.slow.hasSecretLeak, failures: report.slow.failures },
    english: { exit: report.english.exitCode, reqs: report.english.requestCount, opts: report.english.optionsCount, firstMs: report.english.summary?.firstOutputMsMedian, passed: `${report.english.summary?.passedCount}/${report.english.summary?.sampleCount}`, usageKnown: report.english.summary?.usageKnownCount, leak: report.english.hasSecretLeak, failures: report.english.failures, en1en2: report.english.en1en2Metrics }
  }, null, 2));
}
main().catch((err) => { console.error(err); process.exit(1); });