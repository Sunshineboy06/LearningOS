import { request } from 'node:http';
import { request as httpsRequest } from 'node:https';

const REQUEST_HEADERS = ['authorization', 'content-type', 'accept'];
const RESPONSE_HEADERS = ['content-type', 'content-encoding', 'retry-after'];
const selectHeaders = (headers, names) => Object.fromEntries(
  names.filter((name) => headers[name] !== undefined).map((name) => [name, headers[name]])
);

function forward(req, res, target, failure, timeoutMs) {
  const fail = (status, message) => {
    if (res.destroyed || res.writableEnded) return;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: { message } }));
  };
  const send = target.secure ? httpsRequest : request;
  const upstream = send({
    host: target.host, port: target.port, path: target.path, method: 'POST',
    headers: selectHeaders(req.headers, REQUEST_HEADERS)
  }, (incoming) => {
    incoming.on('error', () => fail(502, failure));
    res.writeHead(incoming.statusCode ?? 502, selectHeaders(incoming.headers, RESPONSE_HEADERS));
    incoming.pipe(res);
  });
  const timer = setTimeout(() => {
    fail(504, 'AI 服务响应超时，请稍后再试');
    upstream.destroy();
  }, timeoutMs);
  const cancel = () => {
    clearTimeout(timer);
    if (!res.writableFinished) upstream.destroy();
  };
  req.once('aborted', cancel);
  req.once('error', cancel);
  res.once('close', cancel);
  res.once('finish', () => clearTimeout(timer));
  upstream.on('error', () => fail(502, failure));
  req.pipe(upstream);
}

export function aiForwarder(hosts, timeoutMs = 60_000) {
  return (req, res, next) => {
    const [pathname, query] = (req.url ?? '').split(/\?(.*)/s, 2);
    const route = /^\/(local-ai|ai-proxy)\/([^/]+)(\/.*)$/.exec(pathname);
    if (!route) return next();
    const [, prefix, destination, path] = route;
    if (!path.endsWith('/chat/completions')) return next();
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' }).end();
      return;
    }
    const fullPath = query === undefined ? path : `${path}?${query}`;
    if (prefix === 'local-ai' && /^\d{2,5}$/.test(destination)) {
      const port = Number(destination);
      if (port > 0 && port <= 65535) {
        return forward(req, res, { secure: false, host: '127.0.0.1', port, path: fullPath },
          `本机端口 ${port} 上没有运行的 AI 服务`, timeoutMs);
      }
    }
    if (prefix === 'ai-proxy' && hosts.includes(destination)) {
      return forward(req, res, { secure: true, host: destination, path: fullPath },
        '无法连接 AI 服务，请检查网络后重试', timeoutMs);
    }
    next();
  };
}
