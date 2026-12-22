#!/usr/bin/env node
/**
 * Local evaluation entrypoint for Personal Agent Harness (P01 / P02 / B5).
 *
 * - Default (`--mode=mock`): runs real isolated Vitest replay against all 24 frozen cases
 *   with synthetic data (zero keys, zero network, zero hard-coded passes).
 * - Explicit real mode (`--mode=real`): REFUSES to run unless the user explicitly passes
 *   `--confirm-real-usage --base-url <url> --model <name>` and supplies `LO_EVAL_API_KEY` via env.
 *   Only allows `https://` endpoints or loopback `http://127.0.0.1` / `http://localhost`.
 *   Never reads `.env` files, personal databases, or stored user credentials.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

function parseArgs(argv) {
  const opts = {
    mode: 'mock',
    out: '',
    confirmRealUsage: false,
    baseUrl: '',
    model: '',
    limit: '',
    categories: ''
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--mode=')) opts.mode = arg.slice(7);
    else if (arg === '--mode' && argv[i + 1]) opts.mode = argv[++i];
    else if (arg.startsWith('--out=')) opts.out = arg.slice(6);
    else if (arg === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (arg === '--confirm-real-usage') opts.confirmRealUsage = true;
    else if (arg.startsWith('--base-url=')) opts.baseUrl = arg.slice(11);
    else if (arg === '--base-url' && argv[i + 1]) opts.baseUrl = argv[++i];
    else if (arg.startsWith('--model=')) opts.model = arg.slice(8);
    else if (arg === '--model' && argv[i + 1]) opts.model = argv[++i];
    else if (arg.startsWith('--limit=')) opts.limit = arg.slice(8);
    else if (arg === '--limit' && argv[i + 1]) opts.limit = argv[++i];
    else if (arg.startsWith('--categories=')) opts.categories = arg.slice(13);
    else if (arg === '--categories' && argv[i + 1]) opts.categories = argv[++i];
  }
  return opts;
}

function validateRealBaseUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return '端点地址不是合法 URL';
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return '端点地址不得包含内嵌凭据、查询参数或片段';
  }
  if (parsed.protocol === 'https:') return '';
  if (
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]')
  ) {
    return '';
  }
  return '真实评测端点仅允许 https:// 或本机回环 http://127.0.0.1 / localhost';
}

function redactSecrets(text, secret) {
  let out = String(text ?? '');
  if (secret && secret.length >= 4) {
    out = out.replaceAll(secret, '[已隐藏]');
  }
  return out
    .replace(/\bBearer[ \t]+[A-Za-z0-9._~+/=-]{6,}/gi, 'Bearer [已隐藏]')
    .replace(/\bsk-[a-z0-9_-]{12,}/gi, '[已隐藏]');
}

const VALID_CATEGORIES = new Set(['lesson', 'exam', 'cross_course', 'english', 'plan', 'web']);

const opts = parseArgs(process.argv.slice(2));
const apiKey = (process.env.LO_EVAL_API_KEY ?? '').trim();

if (opts.categories) {
  const cats = opts.categories.split(',').map((s) => s.trim()).filter(Boolean);
  const unknown = cats.filter((c) => !VALID_CATEGORIES.has(c));
  if (cats.length === 0 || unknown.length > 0) {
    console.error(`拒绝发起评测：未知或空 categories 参数：${opts.categories}`);
    process.exit(2);
  }
}

if (opts.out && /\.md$/i.test(opts.out.trim())) {
  console.error('拒绝发起评测：--out 应为 JSON 输出路径（不得以 .md 结尾）。');
  process.exit(2);
}

if (opts.mode === 'real') {
  if (!opts.confirmRealUsage || !opts.baseUrl || !opts.model || !apiKey) {
    console.error(
      [
        '拒绝发起真实模型评测：需要显式授权全部参数且不读取本地 .env 或私人密钥。',
        '用法：',
        '  LO_EVAL_API_KEY=<临时密钥> node scripts/agent-eval.mjs \\',
        '    --mode=real --confirm-real-usage --base-url https://<endpoint>/v1 --model <model>'
      ].join('\n')
    );
    process.exit(2);
  }
  const urlErr = validateRealBaseUrl(opts.baseUrl);
  if (urlErr) {
    console.error(`拒绝发起真实模型评测：${urlErr}`);
    process.exit(2);
  }
} else if (opts.mode !== 'mock') {
  console.error(`不支持的评测模式：${opts.mode}（仅支持 mock 或 real）`);
  process.exit(2);
}

const outPath = opts.out ? resolve(opts.out) : '';
const env = {
  ...process.env,
  LO_AGENT_EVAL_MODE: opts.mode,
  ...(outPath ? { LO_AGENT_EVAL_OUT: outPath } : {}),
  ...(opts.limit ? { LO_AGENT_EVAL_LIMIT: opts.limit } : {}),
  ...(opts.categories ? { LO_AGENT_EVAL_CATEGORIES: opts.categories } : {}),
  ...(opts.mode === 'real'
    ? {
        LO_AGENT_EVAL_CONFIRMED: '1',
        LO_AGENT_EVAL_BASE_URL: opts.baseUrl.trim(),
        LO_AGENT_EVAL_MODEL: opts.model.trim()
      }
    : {})
};

const vitestBin = resolve('node_modules/vitest/vitest.mjs');
const vitestArgs =
  opts.mode === 'real'
    ? [vitestBin, 'run', 'src/lib/agent/agent-phase234.test.ts', '-t', 'P01:', '--testTimeout=600000', '--reporter=verbose']
    : [vitestBin, 'run', 'src/lib/agent/agent-phase234.test.ts', '--reporter=verbose'];

const res = spawnSync(process.execPath, vitestArgs, {
  stdio: ['ignore', 'pipe', 'pipe'],
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
  env
});

if (res.stdout) process.stdout.write(redactSecrets(res.stdout, apiKey));
if (res.stderr) process.stderr.write(redactSecrets(res.stderr, apiKey));

if (outPath) {
  try {
    const rawText = redactSecrets(readFileSync(outPath, 'utf8'), apiKey);
    writeFileSync(outPath, rawText, 'utf8');
    const raw = JSON.parse(rawText);
    const mdPath = /\.json$/i.test(outPath) ? outPath.replace(/\.json$/i, '.md') : `${outPath}.md`;
    const summary = raw.summary;
    const usageKnownCount = typeof summary.usageKnownCount === 'number' ? summary.usageKnownCount : 0;
    const usageText = summary.usage.known
      ? `prompt=${summary.usage.promptTokens}, completion=${summary.usage.completionTokens}, total=${summary.usage.totalTokens}（已知样本 ${usageKnownCount} / ${summary.sampleCount}）`
      : `未知（已知样本 ${usageKnownCount} / ${summary.sampleCount}）`;
    const failures = Array.isArray(summary.failures) ? summary.failures : [];
    const lines = [
      summary.mode === 'real'
        ? '# Personal Agent 真实模型评测汇总（real）'
        : '# Personal Agent 本地模拟评测汇总（mock）',
      '',
      `- 题集版本：\`${summary.datasetVersion}\``,
      `- 样本量：${summary.sampleCount}`,
      `- 通过数：${summary.passedCount} / ${summary.sampleCount}（${(summary.completionRate * 100).toFixed(1)}%）`,
      `- 首个有效输出：中位数 ${summary.firstOutputMsMedian ?? '未知'} ms / P95 ${summary.firstOutputMsP95 ?? '未知'} ms`,
      `- 总耗时：中位数 ${summary.totalMsMedian} ms / P95 ${summary.totalMsP95} ms`,
      `- 模型请求总数：${summary.totalModelCalls}`,
      `- 工具调用总数：${summary.totalToolCalls}`,
      `- Token 用量：${usageText}`,
      ''
    ];
    if (failures.length > 0) {
      lines.push('## 失败明细', '');
      for (const f of failures) {
        lines.push(`- \`${f.id}\` (${f.category}): ${redactSecrets(f.reason, apiKey)}`);
      }
      lines.push('');
    }
    lines.push(
      summary.mode === 'real'
        ? '> 说明：本报告在显式授权的端点上真实执行，不含 API 密钥。'
        : '> 说明：本报告为隔离合成环境下的真实代码回放结果（模拟模型响应），不代表真实大模型表现。'
    );
    mkdirSync(dirname(mdPath), { recursive: true });
    writeFileSync(mdPath, lines.join('\n') + '\n', 'utf8');
  } catch (err) {
    console.warn('生成评测 Markdown 汇总时跳过：', err instanceof Error ? err.message : String(err));
  }
}

if (res.status !== 0) {
  process.exit(res.status ?? 1);
}
