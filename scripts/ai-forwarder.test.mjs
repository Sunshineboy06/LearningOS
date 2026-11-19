// @vitest-environment node
import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { afterEach, expect, it, vi } from 'vitest';
import { aiForwarder } from './ai-forwarder.mjs';

const servers = [];

async function listen(handler) {
  const server = createServer(handler).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  return server.address().port;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  }));
});

async function setup(handler, timeout) {
  const upstreamPort = await listen(handler);
  const handle = aiForwarder([], timeout);
  const proxyPort = await listen((req, res) => handle(req, res, () => res.writeHead(404).end()));
  return `http://127.0.0.1:${proxyPort}/local-ai/${upstreamPort}`;
}

it('limits method and path, sends only allowed headers, and does not follow redirects', async () => {
  const observed = [];
  const proxy = await setup((req, res) => {
    observed.push({ url: req.url, headers: req.headers });
    res.writeHead(302, {
      'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Retry-After': '1', 'Set-Cookie': 'fixture=1',
      Location: '/redirected', 'X-Private': 'fixture'
    }).end(gzipSync('{}'));
  });
  expect((await fetch(proxy + '/v1/chat/completions')).status).toBe(405);
  expect((await fetch(proxy + '/v1/models', { method: 'POST' })).status).toBe(404);
  const response = await fetch(proxy + '/v1/chat/completions?fixture=1', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer fixture', 'Content-Type': 'application/json', Accept: 'application/json',
      Cookie: 'fixture=1', Origin: 'https://fixture.example.test', 'X-Private': 'fixture'
    },
    body: '{}'
  });
  expect(response.status).toBe(302);
  expect(response.headers.get('retry-after')).toBe('1');
  expect(response.headers.get('content-type')).toBe('application/json');
  expect(response.headers.get('content-encoding')).toBe('gzip');
  expect(await response.text()).toBe('{}');
  for (const name of ['set-cookie', 'location', 'x-private']) expect(response.headers.has(name)).toBe(false);
  expect(observed).toHaveLength(1);
  expect(observed[0]).toMatchObject({ url: '/v1/chat/completions?fixture=1', headers: {
    authorization: 'Bearer fixture', 'content-type': 'application/json', accept: 'application/json'
  } });
  for (const name of ['cookie', 'origin', 'x-private', 'user-agent']) expect(observed[0].headers[name]).toBeUndefined();
});

it('ends a stalled upstream at the deadline and reports a gateway timeout', async () => {
  const closed = vi.fn();
  const proxy = await setup((_req, res) => res.once('close', closed), 100);
  const response = await fetch(proxy + '/v1/chat/completions', { method: 'POST', body: '{}' });
  expect(response.status).toBe(504);
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
});

it('closes the upstream connection when the client cancels', async () => {
  const opened = vi.fn();
  const closed = vi.fn();
  const proxy = await setup((_req, res) => {
    res.once('close', closed);
    opened();
  });
  const controller = new AbortController();
  const pending = fetch(proxy + '/v1/chat/completions', { method: 'POST', body: '{}', signal: controller.signal })
    .catch((error) => error.name);
  await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
  controller.abort();
  expect(await pending).toBe('AbortError');
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
});

it('closes the upstream even when the client aborts before finishing the request body', async () => {
  const closed = vi.fn();
  const received = vi.fn();
  const proxy = await setup((req, res) => {
    req.once('data', received);
    res.once('close', closed);
  });
  const client = request(proxy + '/v1/chat/completions', { method: 'POST' });
  client.on('error', () => {});
  client.write('{"partial":');
  try {
    await vi.waitFor(() => expect(received).toHaveBeenCalledOnce());
  } finally {
    client.destroy();
  }
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
});
