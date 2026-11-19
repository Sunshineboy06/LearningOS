import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { until } from './full-browser.mjs';

const exec = promisify(execFile);
const python = process.env.VERIFY_PYTHON ?? 'python';
export const aiHost = 'chat.intern-ai.org.cn';
export const fakeKey = 's2-fixture-key';

export async function startFixture(directory) {
  const requests = [];
  const upstream = createServer(async (req, res) => {
    const parts = [];
    for await (const chunk of req) parts.push(chunk);
    const body = JSON.parse(Buffer.concat(parts).toString());
    requests.push({ path: req.url, model: body.model, fixtureKey: req.headers.authorization === 'Bearer ' + fakeKey,
      forwardedClientHeaders: ['cookie', 'origin', 'referer', 'x-lo-client'].filter((key) => key in req.headers) });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: '本机模拟上游响应' } }] }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const database = join(directory, 'local.sqlite').replaceAll('\\', '/');
  const env = {
    ...process.env, DATABASE_URL: 'sqlite:///' + database, SECRET_RATE_LIMIT: 'verify-s2-fixture-rate-limit-key',
    REGISTRATION_OPEN: '1', COOKIE_SECURE: '0', TRUST_PROXY: '0', PYTHONIOENCODING: 'utf-8',
    VERIFY_S2_UPSTREAM_PORT: String(upstream.address().port)
  };
  let processHandle;
  let port = 0;
  let logs = '';

  async function start() {
    assert.ok(!processHandle);
    const child = processHandle = spawn(python, ['-B', '-u', '-c', `
import http.client, os, sys
from server.app import create_app
from server.models import Base
from werkzeug.serving import make_server
app = create_app()
Base.metadata.create_all(app.extensions["database"].engine)
app.extensions["upstream_connection"] = lambda _host, timeout: http.client.HTTPConnection(
    "127.0.0.1", int(os.environ["VERIFY_S2_UPSTREAM_PORT"]), timeout=timeout
)
service = make_server("127.0.0.1", int(sys.argv[1]), app, threaded=True)
print(f"PORT={service.server_port}", flush=True)
service.serve_forever()
`, String(port)], { env, windowsHide: true });
    let ready = '';
    let error;
    child.on('error', (failure) => { error = failure; });
    child.stdout.on('data', (data) => { ready += data; });
    child.stderr.on('data', (data) => { logs = (logs + data).slice(-16000); });
    port = Number(await until(() => {
      if (error || child.exitCode !== null) throw error ?? new Error(logs);
      return ready.match(/PORT=(\d+)/)?.[1];
    }, '启动本机 SQLite 账号服务', 15000));
  }

  async function stop() {
    const child = processHandle;
    processHandle = undefined;
    if (child?.pid && child.exitCode === null && !child.signalCode) {
      const done = once(child, 'exit');
      child.kill();
      await done;
    }
  }

  const command = async (...args) => (await exec(python, ['-B', ...args], { env, windowsHide: true })).stdout.trim();
  const inspect = async (username, id = '') => JSON.parse(await command('-c', `
import json, sqlite3, sys
from contextlib import closing
with closing(sqlite3.connect(sys.argv[1])) as db:
    user = db.execute("SELECT id FROM users WHERE username = ?", (sys.argv[2],)).fetchone()
    user_id = user[0] if user else sys.argv[3]
    counts = {table: db.execute(f"SELECT COUNT(*) FROM {table} WHERE user_id = ?", (user_id,)).fetchone()[0]
              for table in ("login_sessions", "sync_records", "sync_receipts")}
    counts["active_words"] = db.execute("SELECT COUNT(*) FROM sync_records WHERE user_id = ? AND kind = 'word' AND deleted = 0",
                                        (user_id,)).fetchone()[0]
    print(json.dumps(dict(id=user[0] if user else None, **counts)))
`, database, username, String(id)));

  async function resetPassword(username) {
    const output = await command('-m', 'flask', '--app', 'server.app', 'reset-password', username);
    const temporary = output.match(/：([A-Za-z0-9_-]+)$/)?.[1];
    assert.ok(temporary, '重置命令应生成一次性临时密码');
    return temporary;
  }

  async function clearRateWindows() {
    await command('-c', 'import sqlite3, sys; db = sqlite3.connect(sys.argv[1]); db.execute("DELETE FROM rate_windows"); db.commit()', database);
  }

  async function close() {
    await stop();
    upstream.closeAllConnections();
    await new Promise((done) => upstream.close(done));
  }

  try {
    await start();
    return { origin: 'http://127.0.0.1:' + port, start, stop, close, clearRateWindows, inspect, resetPassword, requests };
  } catch (error) {
    await close();
    throw error;
  }
}
