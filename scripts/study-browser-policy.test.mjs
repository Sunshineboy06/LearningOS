// @vitest-environment node
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';

const source = readFileSync(new URL('../src-tauri/src/study-browser.cjs', import.meta.url), 'utf8');
const load = createRequire(import.meta.url);
const origin = new URL('https://example.org/');
// Evaluate only the checked-in reader with all network modules replaced.
function harness(ips = ['93.184.216.34'], reply = {}) {
  const calls = [];
  const dns = {
    promises: {
      async resolve4(host) {
        calls.push(host);
        return ips;
      }
    }
  };
  const https = {
    request(url, options, cb) {
      calls.push({ url, options });
      const req = new EventEmitter();
      req.end = () =>
        cb(
          Object.assign(Readable.from([Buffer.from(reply.body ?? 'test')]), {
            statusCode: reply.status ?? 200,
            headers: reply.headers ?? { 'content-type': 'text/plain' },
            complete: true
          })
        );
      return req;
    }
  };
  const api = runInNewContext(source.replace(/serve\(\);?\s*$/, '({address,request,extract})'), {
    require: (name) => (name === 'node:dns' ? dns : name === 'node:https' ? https : load(name)),
    URL,
    Buffer,
    AbortSignal,
    TextDecoder
  });
  return { ...api, calls };
}
test('refuses non-public, credentialed, private, cross-origin and active targets before transport', () => {
  const { address, calls } = harness();
  for (const value of [
    'http://example.org',
    'https://user@example.org',
    'https://127.1',
    'https://2130706433',
    'https://[::1]',
    'https://tauri.localhost',
    'https://x.local',
    'https://x.internal',
    'file:///C:/',
    'javascript:alert(1)',
    'data:text/html,x',
    'https://example.org:8443',
    'https://example.org/?secret=x',
    'https://example.org.evil.com/',
    '//evil.com/',
    '/path\\evil'
  ])
    assert.throws(() => address(value, origin), /denied/);
  assert.equal(address('/math#PRIVATE', origin).href, 'https://example.org/math');
  assert.equal(calls.length, 0);
});
test('mixed DNS answers deny the entire request, including fake-IP and metadata', async () => {
  for (const ip of [
    '0.0.0.0',
    '127.0.0.1',
    '10.1.1.1',
    '100.64.0.1',
    '169.254.169.254',
    '168.63.129.16',
    '172.31.255.255',
    '192.168.1.1',
    '192.0.2.1',
    '198.18.0.1',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::ffff:127.0.0.1'
  ]) {
    const h = harness(['93.184.216.34', ip]);
    await assert.rejects(h.request(origin, 'GET', 'page'), /denied/);
    assert.deepEqual(h.calls, ['example.org.']);
  }
});
test('socket lookup stays pinned and never consults DNS twice', async () => {
  const h = harness();
  const { body } = await h.request(origin, 'GET', 'txt');
  assert.equal(body.toString(), 'test');
  const { url, options } = h.calls[1];
  assert.equal(url.href, origin.href);
  assert.equal(options.agent, false);
  assert.equal(options.rejectUnauthorized, true);
  assert.deepEqual(Object.keys(options.headers), ['Accept', 'Accept-Encoding']);
  options.lookup('example.org', {}, (error, ip) => {
    assert.equal(error, null);
    assert.equal(ip, '93.184.216.34');
  });
  assert.equal(h.calls.length, 2);
});
test('blocks redirect egress, attachment, oversized response, truncated file and binary disguised as text', async () => {
  for (const [reply, kind] of [
    [{ status: 302, headers: { location: 'https://other.example.org/' } }, 'page'],
    [{ status: 307, headers: { location: '/other.pdf' } }, 'pdf'],
    [{ headers: { 'content-type': 'text/html', 'content-disposition': 'attachment' } }, 'page'],
    [{ headers: { 'content-type': 'text/plain', 'content-length': '3000000' } }, 'txt'],
    [{ headers: { 'content-type': 'text/plain', 'content-length': '100' } }, 'txt'],
    [{ body: 'MZ\u0000binary' }, 'txt'],
    [{ body: '<html>login' }, 'txt'],
    [{ headers: { 'content-type': 'application/pdf' }, body: '%PDF-1.4' }, 'pdf']
  ]) {
    const h = harness(undefined, reply);
    await assert.rejects(h.request(origin, 'GET', kind), /denied|format/);
    assert.equal(h.calls.length, 2);
  }
});
test('extracts inert text and opaque handles without returning raw targets', () => {
  const { extract } = harness();
  const { page, targets } = extract(
    '<title>Title</title><script>PRIVATE</script><style>PRIVATE</style>' +
      '<iframe src="/private">PRIVATE</iframe><p>A &amp; B</p><a href="/path">Next</a>' +
      '<a href="/file.pdf">PDF</a><a href="/file.txt">TXT</a><a href="/?key=PRIVATE">ignored</a>',
    origin
  );
  assert.equal(page.title, 'Title');
  assert.equal(page.paragraphs[0].text, 'A & B');
  assert.equal(page.links.map((l) => l.kind).join(','), 'page,pdf,txt');
  assert.equal(targets.get(page.links[0].handle).target.pathname, '/path');
  assert.doesNotMatch(JSON.stringify(page), /PRIVATE|\/path|<script/);
});
