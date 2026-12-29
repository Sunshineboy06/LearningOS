import { expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startService } from './index.mjs';

async function pairDevice(origin, master, service, deviceId, deviceName) {
  const pair = await (await fetch(origin + '/api/v1/companion/pair/start', {
    method: 'POST', headers: { origin, authorization: master }
  })).json();
  const base = 'http://127.0.0.1:' + service.companionPort + '/api/v1/companion/';
  const res = await fetch(base + 'pair/complete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pin: pair.pin, nonce: pair.nonce, deviceId, deviceName, platform: 'android-phone' })
  }).then((response) => response.json());
  return res.deviceToken;
}

async function withTasks(run) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'lo-tasks-'));
  const service = await startService({ data, port: 0, companionPort: 0, gatewayPort: 0 });
  try {
    const origin = 'http://127.0.0.1:' + service.port;
    const master = 'Bearer ' + fs.readFileSync(path.join(data, '.token'), 'utf8').trim();
    const tokenA = await pairDevice(origin, master, service, 'phone-aaa', 'Phone A');
    const tokenB = await pairDevice(origin, master, service, 'phone-bbb', 'Phone B');
    const base = 'http://127.0.0.1:' + service.companionPort + '/api/v1/companion/';
    const deviceFetch = (token, deviceId) => async (route, init = {}) => {
      const headers = {
        ...(init.headers ?? {}),
        ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...(deviceId ? { 'x-lo-device-id': deviceId } : {})
      };
      return fetch(base + route, { ...init, headers });
    };
    const postJson = (fetchFn) => (route, body) =>
      fetchFn(route, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
    const A = deviceFetch(tokenA, 'phone-aaa');
    const B = deviceFetch(tokenB, 'phone-bbb');
    const masterFetch = (route, init = {}) =>
      fetch(origin + '/api/v1/companion/' + route, {
        ...init,
        headers: {
          ...(init.headers ?? {}),
          authorization: master,
          ...(init.method === 'POST' ? { origin } : {})
        }
      });
    await run({ service, origin, master, base, A, B, masterFetch, postJson });
  } finally {
    await service.close();
    fs.rmSync(data, { recursive: true, force: true });
  }
}

it('lets a paired device create a task, blocks cross-device access, and lets desktop claim/update it', () =>
  withTasks(async ({ A, B, masterFetch, postJson }) => {
    const createA = postJson(A);
    const created = await createA('tasks', {
      prompt: '帮我生成一份期末复习讲义并导出 PDF',
      kind: 'text',
      title: '生成讲义',
      context: { label: '高等数学' }
    });
    expect(created.status).toBe(200);
    const task = await created.json();
    expect(task).toMatchObject({
      prompt: '帮我生成一份期末复习讲义并导出 PDF',
      kind: 'text',
      title: '生成讲义',
      status: 'pending',
      context: { label: '高等数学' }
    });
    expect(task.id).toMatch(/^[A-Za-z0-9_-]{8,}$/);

    const readA = () => A('tasks/' + task.id);
    expect((await readA()).status).toBe(200);
    expect((await B('tasks/' + task.id)).status).toBe(404);
    expect((await postJson(B)('tasks/' + task.id + '/cancel', {})).status).toBe(403);

    const pending = await (await masterFetch('tasks?status=pending')).json();
    expect(pending.tasks.map((item) => item.id)).toContain(task.id);
    const claimed = await masterFetch('tasks/' + task.id + '/claim', { method: 'POST' });
    expect(claimed.status).toBe(200);
    expect((await claimed.json()).status).toBe('running');
    expect((await masterFetch('tasks/' + task.id + '/claim', { method: 'POST' })).status).toBe(409);

    const update = (patch) =>
      masterFetch('tasks/' + task.id + '/update', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch)
      });
    const progress = await (await update({ status: 'running', progress: '读取资料…', content: '讲义前半段' })).json();
    expect(progress).toMatchObject({ status: 'running', progress: '读取资料…', content: '讲义前半段' });
    const done = await (await update({ status: 'done', content: '最终讲义', progress: '已完成' })).json();
    expect(done).toMatchObject({ status: 'done', content: '最终讲义', progress: '已完成' });
    const finalRead = await (await readA()).json();
    expect(finalRead).toMatchObject({ status: 'done', content: '最终讲义' });
  }));

it('keeps cancelled tasks cancelled and validates task input and ownership', () =>
  withTasks(async ({ A, B, masterFetch, postJson, base }) => {
    const createA = postJson(A);
    const created = await (await createA('tasks', { prompt: '整理电脑上的文件夹', kind: 'local' })).json();
    const cancelled = await (await postJson(A)('tasks/' + created.id + '/cancel', {})).json();
    expect(cancelled.status).toBe('cancelled');
    const late = await (await masterFetch('tasks/' + created.id + '/update', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'done', content: '不应覆盖' })
    })).json();
    expect(late.status).toBe('cancelled');
    expect(late.content).toBeUndefined();

    expect((await createA('tasks', { prompt: 'x', kind: 'other' })).status).toBe(400);
    expect((await createA('tasks', { prompt: '', kind: 'text' })).status).toBe(400);
    expect((await createA('tasks', { prompt: 'x'.repeat(20_001), kind: 'text' })).status).toBe(400);
    expect((await createA('tasks', { prompt: 'x', kind: 'text', extra: true })).status).toBe(400);
    expect((await A('tasks/not-found-id')).status).toBe(404);

    // Device tokens cannot manage the queue or impersonate the master token on loopback routes.
    expect((await A('tasks?status=pending')).status).toBe(403);
    const master = (await fetch(base + 'tasks', { method: 'POST' })).status;
    expect(master).toBe(401);
    // Another device cannot reuse an existing task id.
    const duplicate = await postJson(B)('tasks', { id: created.id, prompt: '重复', kind: 'text' });
    expect(duplicate.status).toBe(409);
  }));
