import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { resolve } from 'node:path';

const EVIDENCE_DIR = resolve('docs/reports/personal-agent-234-Antigravity-rework-r2');
const LOGS_DIR = resolve(EVIDENCE_DIR, 'logs');
mkdirSync(LOGS_DIR, { recursive: true });

const DUMMY_KEY = 'sk-dummy-antigravity-r2-local-only';

function startLoopbackStub({ port, delayMs, replyContent, withUsage, logPath }) {
  const requests = [];
  writeFileSync(logPath, '', 'utf8');
  const server = http.createServer((req, res) => {
    const entry = `${new Date().toISOString()} ${req.method} ${req.url}`;
    requests.push(entry);
    writeFileSync(logPath, requests.join('\n') + '\n', 'utf8');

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
        const payload = {
          id: `stub-${port}-${requests.length}`,
          object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content: replyContent }, finish_reason: 'stop' }],
          ...(withUsage ? { usage: { prompt_tokens: 15, completion_tokens: 5, total_tokens: 20 } } : {})
        };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      if (delayMs > 0) setTimeout(send, delayMs);
      else send();
    });
  });

  return new Promise((resolvePromise, reject) => {
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolvePromise({ server, requests });
    });
  });
}

function runEval(label, args, outJsonPath) {
  return new Promise((resolvePromise) => {
    const startedAt = Date.now();
    const child = spawn(
      process.execPath,
      ['scripts/agent-eval.mjs', ...args, `--out=${outJsonPath}`],
      {
        env: { ...process.env, LO_EVAL_API_KEY: DUMMY_KEY },
        stdio: ['ignore', 'pipe', 'pipe']
      }
    );
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
    }, 120_000);
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const elapsedMs = Date.now() - startedAt;
      const combinedLog = [
        `EXIT_CODE=${code}`,
        `ELAPSED_MS=${elapsedMs}`,
        '=== STDOUT ===',
        stdout,
        '=== STDERR ===',
        stderr
      ].join('\n');
      writeFileSync(resolve(LOGS_DIR, `${label}.log`), combinedLog, 'utf8');
      resolvePromise({ status: code, elapsedMs, stdout, stderr });
    });
  });
}

async function main() {
  const summary = {};

  // 1. Fast stub on 127.0.0.1:5520 (with usage)
  const fast = await startLoopbackStub({
    port: 5520,
    delayMs: 0,
    replyContent: 'local stub reply: uniform convergence required',
    withUsage: true,
    logPath: resolve(LOGS_DIR, 'stub-5520-requests.log')
  });
  try {
    const lessonOut = resolve(EVIDENCE_DIR, 'eval-real-fast.json');
    const rLesson = await runEval(
      'eval-real-fast',
      ['--mode=real', '--confirm-real-usage', '--base-url', 'http://127.0.0.1:5520/v1', '--model', 'local-stub', '--categories=lesson', '--limit=1'],
      lessonOut
    );
    const lessonJson = readFileSync(lessonOut, 'utf8');
    const lessonHasSecret = lessonJson.includes(DUMMY_KEY) || rLesson.stdout.includes(DUMMY_KEY) || rLesson.stderr.includes(DUMMY_KEY);
    summary.fastLesson = {
      exitCode: rLesson.status,
      elapsedMs: rLesson.elapsedMs,
      stubRequestCount: fast.requests.length,
      firstStubRequest: fast.requests[0] ?? null,
      hasSecretLeak: lessonHasSecret,
      summary: JSON.parse(lessonJson).summary
    };

    const reqBeforeEn = fast.requests.length;
    const enOut = resolve(EVIDENCE_DIR, 'eval-real-english-metrics.json');
    const rEn = await runEval(
      'eval-real-english-metrics',
      ['--mode=real', '--confirm-real-usage', '--base-url', 'http://127.0.0.1:5520/v1', '--model', 'local-stub', '--categories=english', '--limit=2'],
      enOut
    );
    const enJson = readFileSync(enOut, 'utf8');
    const enHasSecret = enJson.includes(DUMMY_KEY) || rEn.stdout.includes(DUMMY_KEY) || rEn.stderr.includes(DUMMY_KEY);
    summary.fastEnglish = {
      exitCode: rEn.status,
      elapsedMs: rEn.elapsedMs,
      stubRequestCount: fast.requests.length - reqBeforeEn,
      hasSecretLeak: enHasSecret,
      summary: JSON.parse(enJson).summary,
      results: JSON.parse(enJson).results
    };
  } finally {
    await new Promise((r) => fast.server.close(() => r()));
  }

  // 2. Slow 6s stub on 127.0.0.1:5521 (expects >6s runtime without 5s timeout, exit 1 due to L2 assertion failure)
  const slow = await startLoopbackStub({
    port: 5521,
    delayMs: 6000,
    replyContent: 'slow local stub reply',
    withUsage: true,
    logPath: resolve(LOGS_DIR, 'stub-5521-requests.log')
  });
  try {
    const slowOut = resolve(EVIDENCE_DIR, 'eval-real-slow6s.json');
    const rSlow = await runEval(
      'eval-real-slow6s',
      ['--mode=real', '--confirm-real-usage', '--base-url', 'http://127.0.0.1:5521/v1', '--model', 'local-stub', '--categories=lesson', '--limit=2'],
      slowOut
    );
    const slowJson = readFileSync(slowOut, 'utf8');
    const slowHasSecret = slowJson.includes(DUMMY_KEY) || rSlow.stdout.includes(DUMMY_KEY) || rSlow.stderr.includes(DUMMY_KEY);
    summary.slow6sLesson2 = {
      exitCode: rSlow.status,
      elapsedMs: rSlow.elapsedMs,
      stubRequestCount: slow.requests.length,
      requests: slow.requests,
      hasSecretLeak: slowHasSecret,
      summary: JSON.parse(slowJson).summary
    };
  } finally {
    await new Promise((r) => slow.server.close(() => r()));
  }

  writeFileSync(resolve(EVIDENCE_DIR, 'loopback-eval-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
