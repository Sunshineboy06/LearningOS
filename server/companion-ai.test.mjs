import { expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { startService } from './index.mjs';

async function withDevice(run, gatewayPort = 0) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'lo-offload-'));
  const service = await startService({ data, port: 0, companionPort: 0, gatewayPort });
  try {
    const origin = 'http://127.0.0.1:' + service.port;
    const master = 'Bearer ' + fs.readFileSync(path.join(data, '.token'), 'utf8').trim();
    const pair = await (await fetch(origin + '/api/v1/companion/pair/start', {
      method: 'POST', headers: { origin, authorization: master }
    })).json();
    const base = 'http://127.0.0.1:' + service.companionPort + '/api/v1/companion/';
    const deviceId = 'phone-001';
    const { deviceToken } = await (await fetch(base + 'pair/complete', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pin: pair.pin, nonce: pair.nonce, deviceId, deviceName: 'Phone', platform: 'android-phone' })
    })).json();
    expect(deviceToken).toMatch(/^lo_dev_/);
    const authorization = 'Bearer ' + deviceToken;
    const send = (route, body, token = authorization, url = base) => fetch(url + route, {
      method: 'POST', headers: { authorization: token, 'x-lo-device-id': deviceId }, body
    });
    const capabilities = () => fetch(base + 'capabilities', { headers: { authorization } }).then(r => r.json());
    const chat = input => send('ai/chat', new Blob([JSON.stringify(input)], { type: 'application/json' }));
    await run({ service, data, send, base, master, origin, authorization, deviceId, capabilities, chat });
  } finally {
    await service.close();
    fs.rmSync(data, { recursive: true, force: true });
  }
}

it('requires paired devices, validates slices and reports missing models', () =>
  withDevice(async ({ service, send, master, origin }) => {
    for (const route of ['asr/transcribe?language=en', 'pronunciation/score?text=hello']) {
      expect((await send(route, null, '')).status).toBe(401);
      expect((await send(route, null, master, origin + '/api/v1/companion/')).status).toBe(401);
      expect((await send(route, Buffer.alloc(1))).status).toBe(400);
      const missing = await send(route, Buffer.alloc(32000, 1));
      expect(missing.status).toBe(409);
      expect(await missing.json()).toMatchObject({ error: { code: 'MODEL_MISSING' } });
    }
    expect((await send('pronunciation/score', Buffer.alloc(32000))).status).toBe(400);
    expect((await send('asr/transcribe?language=bad', Buffer.alloc(2))).status).toBe(400);
    service.companion.revokeDevice('phone-001');
    expect((await send('pronunciation/score?text=hello', null)).status).toBe(401);
  }));

const sentence = 'Hello world. Welcome to the English class.';
function scoringRequest(bytes, mimeType) {
  return new Blob([JSON.stringify({ text: sentence, audioBase64: bytes.toString('base64'), mimeType })],
    { type: 'application/json' });
}

function lessonRequest(bytes, mime) {
  const form = new FormData();
  form.set('language', 'en');
  form.set('file', new Blob([bytes], { type: mime }), 'clip');
  return form;
}

it('accepts mobile JSON and multipart envelopes and rejects foreign origins', () =>
  withDevice(async ({ send, base, authorization }) => {
    const pcm = Buffer.alloc(32000, 1);
    expect((await send('pronunciation/score', scoringRequest(pcm, 'audio/pcm'))).status).toBe(409);
    expect((await send('asr/transcribe', lessonRequest(pcm, 'audio/pcm'))).status).toBe(409);
    expect((await send('asr/transcribe', new FormData())).status).toBe(400);
    expect((await fetch(base + 'asr/transcribe', {
      method: 'POST', headers: { authorization, origin: 'https://untrusted.example' }, body: pcm
    })).status).toBe(403);
  }));

// Opt in with fixtures only. No model downloads, microphone access or changes to personal data.
for (const pack of ['pronunciation-en', 'asr-sensevoice']) {
  const model = process.env.LO_TEST_MODELS && path.join(process.env.LO_TEST_MODELS, pack);
  const score = pack === 'pronunciation-en';
  const clip = process.env.LO_TEST_AUDIO && path.join(process.env.LO_TEST_AUDIO, score ? 'hello.webm' : 'hello.ogg');
  it.skipIf(!model || !clip || !fs.existsSync(model) || !fs.existsSync(clip))('runs offline ' + pack, () =>
    withDevice(async ({ data, send, capabilities }) => {
      fs.cpSync(model, path.join(data, 'models', pack), { recursive: true });
      expect((await capabilities())[score ? 'pronunciation' : 'asr']).toBe(true);
      const audio = fs.readFileSync(clip);
      const response = score
        ? await send('pronunciation/score', scoringRequest(audio, 'audio/webm'))
        : await send('asr/transcribe', lessonRequest(audio, 'audio/ogg'));
      const payload = await response.json();
      expect(response.status, JSON.stringify(payload.error)).toBe(200);
      if (score) {
        expect(payload.result.words.length).toBeGreaterThan(0);
        expect(Number.isFinite(payload.result.prob)).toBe(true);
      } else expect(payload.text).toMatch(/hello/i);
    }), 90000);
}

const messages = [{ role: 'system', content: '概览' }, { role: 'user', content: '你好' }];
async function upstream(handler, run) {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run(server.address().port); }
  finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

it('gates all companion compute routes before reading payloads, including revoked devices', () =>
  withDevice(async ({ base, service, origin, master, authorization, deviceId }) => {
    for (const [headers, status] of [
      [{}, 401], [{ authorization: master }, 401],
      [{ authorization, 'x-lo-device-id': 'wrong' }, 401],
      [{ authorization, origin: 'https://evil.example' }, 403],
      [{ authorization }, 401]
    ]) {
      if (Object.keys(headers).length === 1 && headers.authorization === authorization)
        service.companion.revokeDevice(deviceId);
      for (const route of ['capabilities', 'ai/chat', 'asr/transcribe', 'pronunciation/score']) {
        const url = headers.authorization === master ? origin + '/api/v1/companion/' : base;
        const res = await fetch(url + route, { method: route === 'capabilities' ? 'GET' : 'POST', headers });
        expect(res.status).toBe(status);
        expect(await res.json()).toMatchObject({ error: { code: expect.any(String), message: expect.stringMatching(/[一-龥]/) } });
      }
    }
  }));

it('reports only public readiness, checks OTA and rejects invalid or oversized chat', () =>
  withDevice(async ({ capabilities, data, chat }) => {
    const bundle = path.join(data, 'android-bundle');
    fs.mkdirSync(bundle, { recursive: true });
    expect(await capabilities()).toEqual({ ok: true, aiChat: false, aiLabel: '', gatewayOnline: false,
      asr: false, pronunciation: false, otaBundle: false, desktopTasks: true });
    fs.writeFileSync(path.join(bundle, 'manifest.json'), '{"bundleVersion":"v1","files":[]}');
    expect((await capabilities()).otaBundle).toBe(true);
    for (const input of [{ messages: [] }, { messages, apiKey: 'phone' }, { messages, baseUrl: 'http://localhost' },
      { messages: [{ role: 'tool', content: 'x' }] }, { messages: [{ ...messages[1], tool_calls: [] }] },
      { messages, temperature: 3 }, { messages, stream: 'yes' }, { messages, maxTokens: -1 }, { messages, model: {} }]) {
      expect((await chat(input)).status).toBe(400);
    }
    expect((await chat({ messages: [{ role: 'user', content: 'x'.repeat(1024 * 1024) }] })).status).toBe(413);
    const res = await chat({ messages });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: { code: 'AI_NOT_CONFIGURED' } });
  }));

it('uses the enabled desktop default, translates maxTokens and suppresses upstream secrets and redirects', async () => {
  const seen = [];
  await upstream(async (req, res) => {
    const body = [];
    for await (const part of req) body.push(part);
    seen.push([req.url, req.headers.authorization, JSON.parse(Buffer.concat(body))]);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('X-Debug', 'desktop-secret');
    if (seen.length === 2) res.statusCode = 401;
    if (seen.length === 3) { res.statusCode = 307; res.setHeader('Location', '/leak'); }
    res.end(JSON.stringify({ token: 'desktop-secret', choices: [{ message: { content: '概览' } }] }));
  }, port => withDevice(async ({ service, capabilities, chat }) => {
    const settings = { baseUrl: 'http://127.0.0.1:' + port + '/v1/', apiKey: 'desktop-secret', model: 'pc' };
    service.store.upsert('metadata', [{ key: 'lo.ai.providers', value: [
      { ...settings, enabled: false, model: 'disabled' }, { ...settings, isDefault: true }
    ] }]);
    const caps = await capabilities();
    expect(caps).toMatchObject({ aiChat: true, gatewayOnline: false });
    expect(JSON.stringify(caps)).not.toContain('desktop-secret');
    const res = await chat({ messages, temperature: 0, maxTokens: 1800 });
    expect(res.headers.get('x-debug')).toBeNull();
    const reply = await res.json();
    expect(reply.choices[0].message.content).toBe('概览');
    expect(JSON.stringify(reply)).not.toContain('desktop-secret');
    expect(seen[0]).toEqual(['/v1/chat/completions', 'Bearer desktop-secret',
      { model: 'pc', messages, temperature: 0, max_tokens: 1800, stream: false }]);
    for (const code of ['AI_AUTH', 'AI_UPSTREAM']) {
      const error = await chat({ messages });
      expect(error.status).toBe(502);
      const failure = await error.json();
      expect(failure.error.code).toBe(code);
      expect(JSON.stringify(failure)).not.toContain('desktop-secret');
    }
    expect(seen).toHaveLength(3);
  }));
});

it('uses the launcher account and model catalog and streams the first SSE event before completion', async () => {
  let finish, request;
  await upstream(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/gw/health') return res.end('{"ok":true,"providers":["trae"]}');
    if (req.headers['x-lo-gateway'] !== '1' || req.headers.authorization) return res.end('{}');
    if (req.url === '/gw/trae/account') return res.end('{"loggedIn":true,"token":"hidden-token"}');
    if (req.url === '/gw/trae/v1/models') return res.end('{"data":[{"id":"model-a"}]}');
    if (req.url !== '/gw/trae/v1/chat/completions') return res.end('{}');
    const parts = [];
    for await (const part of req) parts.push(part);
    request = JSON.parse(Buffer.concat(parts));
    res.setHeader('Content-Type', 'text/event-stream');
    finish = () => res.end('data: [DONE]\n\n');
    res.write('data: {"choices":[{"delta":{"content":"你好"}}],"token":"hidden-token"}\n\n');
  }, port => withDevice(async ({ capabilities, chat }) => {
    const caps = await capabilities();
    expect(caps).toMatchObject({ aiChat: true, gatewayOnline: true });
    expect(JSON.stringify(caps)).not.toContain('hidden-token');
    const res = await chat({ messages, stream: true });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toContain('你好');
    expect(first).not.toContain('hidden-token');
    expect(request).toEqual({ messages, stream: true, model: 'model-a' });
    finish();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('[DONE]');
    await reader.cancel();
  }, port));
});

it('reuses the successful desktop forward only while enabled, without persisting a credential', async () => {
  const seen = [];
  await upstream(async (req, res) => {
    const data = [];
    for await (const chunk of req) data.push(chunk);
    seen.push({ auth: req.headers.authorization, input: JSON.parse(Buffer.concat(data)) });
    res.setHeader('Content-Type', 'application/json');
    res.end('{"choices":[{"message":{"content":"ok"}}]}');
  }, port => withDevice(async ({ capabilities, chat, origin, master, service, base, authorization }) => {
    const headers = { origin, authorization: master, 'content-type': 'application/json' };
    const forward = await fetch(origin + '/api/v1/ai-forward', {
      method: 'POST', headers: { ...headers, 'x-ai-target': 'http://127.0.0.1:' + port + '/v1/chat/completions',
        'x-ai-authorization': 'Bearer ephemeral-test' }, body: JSON.stringify({ messages, model: 'desktop' })
    });
    expect(forward.status).toBe(200);
    await forward.json();
    expect((await capabilities()).aiChat).toBe(true);
    const reply = await fetch(base + 'ai/chat', {
      method: 'POST', headers: { authorization, 'content-type': 'application/json',
        'x-ai-target': 'http://127.0.0.1:1/', 'x-ai-authorization': 'Bearer phone' },
      body: JSON.stringify({ messages })
    });
    expect(reply.status).toBe(200);
    expect(seen[1]).toEqual({ auth: 'Bearer ephemeral-test', input: { messages, stream: false, model: 'desktop' } });
    expect(service.store.meta('lo.ai')).toBeUndefined();
    expect(service.store.row('metadata', 'lo.ai')).toBeUndefined();
    for (const enabled of [false, true]) {
      const result = await fetch(origin + '/api/v1/companion/toggle', {
        method: 'POST', headers, body: JSON.stringify({ enabled })
      });
      expect(result.status).toBe(200);
    }
    const caps = await fetch('http://127.0.0.1:' + service.companionPort + '/api/v1/companion/capabilities',
      { headers: { authorization } });
    expect((await caps.json()).aiChat).toBe(false);
  }));
});

it('rejects invalid desktop settings, redacts echoed credentials, and handles upstream timeouts', async () => {
  let count = 0;
  await upstream((req, res) => {
    req.resume();
    res.setHeader('Content-Type', 'application/json');
    if (++count === 2) res.statusCode = 504;
    res.end('{"choices":[{"message":{"content":"echo secret-test-key"}}]}');
  }, port => withDevice(async ({ service, chat, capabilities }) => {
    const config = { apiKey: 'secret-test-key', model: 'test' };
    service.store.setMeta('lo.ai', JSON.stringify({ ...config, baseUrl: 'file:///oops' }));
    expect((await capabilities()).aiChat).toBe(false);
    service.store.setMeta('lo.ai', JSON.stringify({ ...config, baseUrl: 'http://127.0.0.1:' + port }));
    const result = await chat({ messages });
    expect(result.status).toBe(200);
    expect(await result.text()).not.toContain(config.apiKey);
    const error = await chat({ messages });
    expect(error.status).toBe(504);
    expect(await error.json()).toMatchObject({ error: { code: 'AI_TIMEOUT', message: expect.stringContaining('超时') } });
  }));
});

it('reports a running launcher without signed-in accounts, without exposing account details', () =>
  upstream((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(req.url === '/gw/health' ? '{"ok":true,"providers":["trae"]}' : '{"loggedIn":false,"nickname":"private"}');
  }, port => withDevice(async ({ capabilities, chat }) => {
    expect(await capabilities()).toMatchObject({ aiChat: true, gatewayOnline: true });
    const response = await chat({ messages });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: 'GATEWAY_LOGIN' } });
  }, port)));

it('injects the desktop-library article text when a phone request carries reading activity', async () => {
  const seen = [];
  await upstream(async (req, res) => {
    const body = [];
    for await (const part of req) body.push(part);
    seen.push(JSON.parse(Buffer.concat(body)));
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: '概括完成' } }] }));
  }, port => withDevice(async ({ service, chat }) => {
    service.store.setMeta('lo.ai', JSON.stringify({
      baseUrl: 'http://127.0.0.1:' + port + '/v1', apiKey: 'desktop-secret', model: 'pc'
    }));
    service.store.upsert('articles', [{
      id: 'art-read-1',
      title: '高等数学讲义',
      kind: 'text',
      blocks: [
        { type: 'p', text: '极限描述变量趋近某一确定值的过程。' },
        { type: 'p', text: '导数刻画瞬时变化率。' }
      ],
      wordCount: 20,
      createdAt: 1,
      updatedAt: 2,
      progress: 0
    }]);
    const response = await chat({
      messages,
      activity: {
        kind: 'reading',
        label: '正在阅读《高等数学讲义》',
        articleId: 'art-read-1',
        articleTitle: '高等数学讲义',
        excerpt: '手机端节选'
      }
    });
    expect(response.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0].activity).toBeUndefined();
    const injected = seen[0].messages.find(
      (m) => m.role === 'system' && m.content.includes('电脑端资料库中的当前阅读资料')
    );
    expect(injected).toBeTruthy();
    expect(injected.content).toContain('极限描述变量趋近某一确定值的过程。');
    expect(injected.content).toContain('导数刻画瞬时变化率。');
    expect(injected.content).toContain('art-read-1');
    expect(injected.content).not.toContain('手机端节选');
  }));
});

it('validates activity payloads and falls back to the phone excerpt when the desktop lacks the article', async () => {
  const seen = [];
  await upstream(async (req, res) => {
    const body = [];
    for await (const part of req) body.push(part);
    seen.push(JSON.parse(Buffer.concat(body)));
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
  }, port => withDevice(async ({ service, chat }) => {
    service.store.setMeta('lo.ai', JSON.stringify({
      baseUrl: 'http://127.0.0.1:' + port + '/v1', apiKey: 'desktop-secret', model: 'pc'
    }));
    for (const activity of [{ kind: 'bad' }, { articleId: 5 }, { unknown: 1 }]) {
      expect((await chat({ messages, activity })).status).toBe(400);
    }
    const res = await chat({
      messages,
      activity: {
        kind: 'reading',
        label: '正在阅读《缺失资料》',
        articleId: 'missing-article',
        excerpt: '手机端节选正文'
      }
    });
    expect(res.status).toBe(200);
    const injected = seen[0].messages.find(
      (m) => m.role === 'system' && m.content.includes('手机端正在阅读')
    );
    expect(injected).toBeTruthy();
    expect(injected.content).toContain('手机端节选正文');
  }));
});

it('filters a key split between SSE frames and reports a broken stream without exposing details', () =>
  upstream((req, res) => {
    req.resume();
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const content of ['one test-', 'secret', '-value two']) {
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\r\n\r\n');
    }
    res.end('data: {"error":{"message":"private upstream error"}}\n\n');
  }, port => withDevice(async ({ service, chat }) => {
    service.store.setMeta('lo.ai', JSON.stringify({ baseUrl: 'http://127.0.0.1:' + port,
      model: 'test', apiKey: 'test-secret-value' }));
    const response = await chat({ messages, stream: true });
    const events = (await response.text()).trim().split('\n\n').map(line => JSON.parse(line.slice(6)));
    expect(events.at(-1).error.code).toBe('AI_RESPONSE');
    expect(events.slice(0, -1).map(event => event.choices[0].delta.content).join('')).toBe('one [已隐藏] two');
    expect(JSON.stringify(events)).not.toContain('private upstream error');
  })));

it('ends an active upstream stream when its paired device is revoked', async () => {
  const closed = Promise.withResolvers();
  await upstream((req, res) => {
    req.resume();
    res.on('close', closed.resolve);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n');
  }, port => withDevice(async ({ service, chat, origin, master, deviceId }) => {
    service.store.setMeta('lo.ai', JSON.stringify({ baseUrl: 'http://127.0.0.1:' + port,
      model: 'test', apiKey: 'test-secret-value' }));
    const response = await chat({ messages, stream: true });
    const revoke = await fetch(origin + '/api/v1/companion/devices/' + deviceId, {
      method: 'DELETE', headers: { origin, authorization: master }
    });
    expect(revoke.status).toBe(200);
    expect(await response.text()).toContain('TOKEN_REVOKED');
    await closed.promise;
  }));
});
