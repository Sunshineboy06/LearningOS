import { parseEnv } from 'node:util';
import { readFileSync } from 'node:fs';
import { aiForwarder } from './ai-forwarder.mjs';

export function devDeepSeek(req, res, next) {
  if (req.url !== '/__dev/deepseek/v1/chat/completions') return next();
  const h = req.headers;
  if (req.method !== 'POST' || h.host !== '127.0.0.1:5373' ||
      h.origin !== 'http://127.0.0.1:5373' || h.authorization !== 'Bearer dev-beta-local' ||
      h['sec-fetch-site'] !== 'same-origin' || !/^application\/json(?:;|$)/i.test(h['content-type'] || '')) {
    return res.writeHead(403).end();
  }
  let key;
  try {
    key = parseEnv(readFileSync('.env.beta.local', 'utf8')).VITE_LO_BETA_DEEPSEEK_API_KEY;
  } catch { /* Report only readiness, never the file or credentials. */ }
  if (!/^sk-[a-zA-Z0-9_-]+$/.test(key || '')) return res.writeHead(503).end();
  req.url = '/ai-proxy/api.deepseek.com/v1/chat/completions';
  req.headers.authorization = 'Bearer ' + key;
  return aiForwarder(['api.deepseek.com'], 120000)(req, res, () => res.writeHead(502).end());
}
