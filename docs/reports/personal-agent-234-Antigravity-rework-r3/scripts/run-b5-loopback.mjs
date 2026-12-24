// Loopback-only B5 evaluation executor mechanism verification (ports 5520-5522, zero external network).
import http from 'node:http';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = process.cwd();
const outDir = resolve(root, 'docs/reports/personal-agent-234-Antigravity-rework-r3');
const logDir = join(outDir, 'logs');
mkdirSync(logDir, { recursive: true });

const DUMMY_KEY = 'sk-dummy-r3-loopback-never-real-123456';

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
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*'
        });
        res.end(JSON.stringify({
          id: `r3-stub-${port}`,
          object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content: 'local stub reply' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 }
        }));
      };
      if (delayMs > 0) setTimeout(send, delayMs);
      else send();
    });
  });

  return new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(port, '127.0.0.1', () => {
      appendFileSync(logFile, `LISTEN 127.0.0.1:${port}\n`, 'utf8');
      resolvePromise({ server, requests, logFile });
    });
  });
}

function closeServer(server) {
  return new Promise((res) => server.close(() => res()));
}

function runEval(args, extraEnv = {}, logFile = null) {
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
      if (logFile) writeFileSync(logFile, combined, 'utf8');
      resolvePromise({ code, elapsedMs, stdout, stderr, hasSecretLeak: combined.includes(DUMMY_KEY) });
    });
  });
}

async function main() {
  const report = {};

  // 1. Mock 24-case suite
  const mockOut = join(outDir, 'eval-mock.json');
  const mockRun = await runEval(
    ['--mode=mock', `--out=${mockOut}`],
    { LO_EVAL_API_KEY: '' },
    join(logDir, 'eval-mock.log')
  );
  const mockJson = existsSync(mockOut) ? JSON.parse(readFileSync(mockOut, 'utf8')) : null;
  report.mock = {
    exitCode: mockRun.code,
    elapsedMs: mockRun.elapsedMs,
    summary: mockJson?.summary
  };

  // 2. Four gate checks (all must exit 2)
  const gates = [
    ['missingArgs', ['--mode=real'], { LO_EVAL_API_KEY: '' }],
    ['invalidUrl', ['--mode=real', '--confirm-real-usage', '--base-url', 'http://example.invalid/v1', '--model', 'm'], { LO_EVAL_API_KEY: DUMMY_KEY }],
    ['unknownCategory', ['--mode=mock', '--categories=nonexistent'], {}],
    ['mdOut', ['--mode=mock', '--out=docs/reports/personal-agent-234-Antigravity-rework-r3/should-not-write.md'], {}]
  ];
  report.gates = {};
  for (const [name, args, env] of gates) {
    const res = await runEval(args, env, join(logDir, `eval-gate-${name}.log`));
    report.gates[name] = { exitCode: res.code, hasSecretLeak: res.hasSecretLeak };
  }

  // 3. Fast loopback (5520)
  const stubFast = await startStub({ port: 5520, delayMs: 0, logName: 'stub-5520-requests.log' });
  try {
    const fastOut = join(outDir, 'eval-real-fast.json');
    const fastRun = await runEval(
      ['--mode=real', '--confirm-real-usage', '--base-url', 'http://127.0.0.1:5520/v1', '--model', 'local-stub', '--categories=lesson', '--limit=1', `--out=${fastOut}`],
      { LO_EVAL_API_KEY: DUMMY_KEY },
      join(logDir, 'eval-real-fast.log')
    );
    const fastText = existsSync(fastOut) ? readFileSync(fastOut, 'utf8') : '';
    const fastJson = fastText ? JSON.parse(fastText) : null;
    report.fast = {
      exitCode: fastRun.code,
      elapsedMs: fastRun.elapsedMs,
      requestCount: stubFast.requests.length,
      optionsCount: stubFast.requests.filter((r) => r.method === 'OPTIONS').length,
      requests: stubFast.requests,
      hasSecretLeak: fastRun.hasSecretLeak || fastText.includes(DUMMY_KEY),
      summary: fastJson?.summary
    };
  } finally {
    await closeServer(stubFast.server);
  }

  // 4. Slow 6s loopback (5521)
  const stubSlow = await startStub({ port: 5521, delayMs: 6000, logName: 'stub-5521-requests.log' });
  try {
    const slowOut = join(outDir, 'eval-real-slow6s.json');
    const slowRun = await runEval(
      ['--mode=real', '--confirm-real-usage', '--base-url', 'http://127.0.0.1:5521/v1', '--model', 'local-stub', '--categories=lesson', '--limit=2', `--out=${slowOut}`],
      { LO_EVAL_API_KEY: DUMMY_KEY },
      join(logDir, 'eval-real-slow6s.log')
    );
    const slowText = existsSync(slowOut) ? readFileSync(slowOut, 'utf8') : '';
    const slowJson = slowText ? JSON.parse(slowText) : null;
    report.slow6s = {
      exitCode: slowRun.code,
      elapsedMs: slowRun.elapsedMs,
      requestCount: stubSlow.requests.length,
      optionsCount: stubSlow.requests.filter((r) => r.method === 'OPTIONS').length,
      requests: stubSlow.requests,
      hasSecretLeak: slowRun.hasSecretLeak || slowText.includes(DUMMY_KEY),
      summary: slowJson?.summary
    };
  } finally {
    await closeServer(stubSlow.server);
  }

  // 5. English loopback (5522)
  const stubEn = await startStub({ port: 5522, delayMs: 0, logName: 'stub-5522-requests.log' });
  try {
    const enOut = join(outDir, 'eval-real-english.json');
    const enRun = await runEval(
      ['--mode=real', '--confirm-real-usage', '--base-url', 'http://127.0.0.1:5522/v1', '--model', 'local-stub', '--categories=english', `--out=${enOut}`],
      { LO_EVAL_API_KEY: DUMMY_KEY },
      join(logDir, 'eval-real-english.log')
    );
    const enText = existsSync(enOut) ? readFileSync(enOut, 'utf8') : '';
    const enJson = enText ? JSON.parse(enText) : null;
    report.english = {
      exitCode: enRun.code,
      elapsedMs: enRun.elapsedMs,
      requestCount: stubEn.requests.length,
      optionsCount: stubEn.requests.filter((r) => r.method === 'OPTIONS').length,
      requests: stubEn.requests,
      hasSecretLeak: enRun.hasSecretLeak || enText.includes(DUMMY_KEY),
      summary: enJson?.summary,
      en1en2Metrics: enJson?.results
        ?.filter((r) => r.id === 'P01-EN1' || r.id === 'P01-EN2')
        .map((r) => ({ id: r.id, passed: r.passed, metrics: r.metrics }))
    };
  } finally {
    await closeServer(stubEn.server);
  }

  writeFileSync(join(outDir, 'loopback-eval-summary.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    mock: { exit: report.mock.exitCode, passed: `${report.mock.summary?.passedCount}/${report.mock.summary?.sampleCount}` },
    gates: report.gates,
    fast: { exit: report.fast.exitCode, reqs: report.fast.requestCount, opts: report.fast.optionsCount, firstMs: report.fast.summary?.firstOutputMsMedian, usageKnown: report.fast.summary?.usageKnownCount, leak: report.fast.hasSecretLeak },
    slow6s: { exit: report.slow6s.exitCode, elapsed: report.slow6s.elapsedMs, reqs: report.slow6s.requestCount, opts: report.slow6s.optionsCount, firstMs: report.slow6s.summary?.firstOutputMsMedian, passed: `${report.slow6s.summary?.passedCount}/${report.slow6s.summary?.sampleCount}`, leak: report.slow6s.hasSecretLeak },
    english: { exit: report.english.exitCode, reqs: report.english.requestCount, opts: report.english.optionsCount, passed: `${report.english.summary?.passedCount}/${report.english.summary?.sampleCount}`, usageKnown: report.english.summary?.usageKnownCount, leak: report.english.hasSecretLeak }
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
