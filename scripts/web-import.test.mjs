// @vitest-environment node
import { vi, afterEach, beforeEach, it, expect } from 'vitest';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startService } from '../server/index.mjs';

let service, tmp, base, token;
const nativeFetch = globalThis.fetch;

beforeEach(async () => {
  tmp = mkdtempSync(path.join(tmpdir(), 'lo-web-'));
  service = await startService({ port: 0, data: path.join(tmp, 'data') });
  base = 'http://127.0.0.1:' + service.port;
  token = readFileSync(path.join(tmp, 'data', '.token'), 'utf8');
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await service?.close();
  if (path.dirname(path.resolve(tmp)) === path.resolve(tmpdir()) && /^lo-web-\w+$/.test(path.basename(tmp))) {
    rmSync(tmp, { recursive: true, force: true });
  }
});

const post = (body) =>
  nativeFetch(base + '/api/v1/web-import', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, origin: base, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });

it('fetches a user-supplied public webpage only with a token and blocks local addresses', async () => {
  expect((await nativeFetch(base + '/api/v1/web-import', {
    method: 'POST',
    headers: { origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'https://example.test/a' })
  })).status).toBe(401);

  expect((await post({ url: 'http://127.0.0.1:5181/secret' })).status).toBe(400);
  expect((await post({ url: 'http://192.168.1.2/' })).status).toBe(400);
  expect((await post({ url: 'ftp://example.test/a' })).status).toBe(400);
  expect((await post({ url: 'not a url' })).status).toBe(400);

  const calls = [];
  vi.stubGlobal('fetch', async (target, init) => {
    calls.push([target.href, init.redirect]);
    return new Response('<!doctype html><title>Wetlands</title><article><p>' + 'Reading '.repeat(40) + '</p></article>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' }
    });
  });
  const ok = await post({ url: 'https://example.test/article' });
  expect(ok.status).toBe(200);
  const page = await ok.json();
  expect(page.url).toBe('https://example.test/article');
  expect(page.html).toContain('Wetlands');
  expect(calls).toEqual([['https://example.test/article', 'manual']]);
});

it('follows one public redirect and rejects local redirects or oversized pages', async () => {
  vi.stubGlobal('fetch', async (target) => {
    if (target.href === 'https://example.test/start') {
      return new Response(null, { status: 302, headers: { location: 'https://example.test/final' } });
    }
    if (target.href === 'https://example.test/final') {
      return new Response('<html><body>ok</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
    }
    return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:5181/' } });
  });
  const ok = await post({ url: 'https://example.test/start' });
  expect(ok.status).toBe(200);
  expect((await ok.json()).url).toBe('https://example.test/final');

  const loop = await post({ url: 'https://example.test/loop' });
  expect(loop.status).toBe(400);
});

it('downloads supported file links as original bytes with filename and source headers', async () => {
  const pdfBytes = new TextEncoder().encode('%PDF-1.4\nsample pdf bytes');
  const mdBytes = new TextEncoder().encode('# Notes\n\nA short markdown file.');
  const csvBytes = new TextEncoder().encode('a,b\n1,2\n');
  vi.stubGlobal('fetch', async (target) => {
    if (target.href === 'https://example.test/paper.pdf') {
      return new Response(pdfBytes, {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': 'attachment; filename="paper.pdf"'
        }
      });
    }
    if (target.href === 'https://example.test/notes.md') {
      return new Response(mdBytes, { status: 200, headers: { 'content-type': 'application/octet-stream' } });
    }
    if (target.href === 'https://example.test/table') {
      return new Response(csvBytes, {
        status: 200,
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': "attachment; filename*=UTF-8''%E6%88%90%E7%BB%A9%E5%8D%95.csv"
        }
      });
    }
    return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/png' } });
  });

  const pdf = await post({ url: 'https://example.test/paper.pdf' });
  expect(pdf.status).toBe(200);
  expect(pdf.headers.get('content-type')).toBe('application/octet-stream');
  expect(decodeURIComponent(pdf.headers.get('x-lo-file-name') || '')).toBe('paper.pdf');
  expect(decodeURIComponent(pdf.headers.get('x-lo-web-url') || '')).toBe('https://example.test/paper.pdf');
  expect(pdf.headers.get('x-lo-source-type')).toBe('application/pdf');
  expect(new Uint8Array(await pdf.arrayBuffer())).toEqual(pdfBytes);

  const md = await post({ url: 'https://example.test/notes.md' });
  expect(md.status).toBe(200);
  expect(decodeURIComponent(md.headers.get('x-lo-file-name') || '')).toBe('notes.md');
  expect(new Uint8Array(await md.arrayBuffer())).toEqual(mdBytes);

  const csv = await post({ url: 'https://example.test/table' });
  expect(csv.status).toBe(200);
  expect(decodeURIComponent(csv.headers.get('x-lo-file-name') || '')).toBe('成绩单.csv');
  expect(csv.headers.get('x-lo-source-type')).toBe('text/csv');
  expect(new Uint8Array(await csv.arrayBuffer())).toEqual(csvBytes);

  const unsupported = await post({ url: 'https://example.test/picture.png' });
  expect(unsupported.status).toBe(400);
  expect((await unsupported.json()).error.message).toContain('暂不支持');
});

it('returns RSS/Atom feed XML for strict daily-push sources', async () => {
  vi.stubGlobal('fetch', async () => new Response(
    '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><title>One</title></entry></feed>',
    { status: 200, headers: { 'content-type': 'application/atom+xml; charset=utf-8' } }
  ));
  const feed = await post({ url: 'https://example.test/feed.xml', strict: true });
  expect(feed.status).toBe(200);
  expect(feed.headers.get('content-type')).toContain('application/json');
  expect((await feed.json()).html).toContain('<feed');
});

it('returns PDF bytes for strict daily-push e-paper editions without following redirects', async () => {
  const pdfBytes = new TextEncoder().encode('%PDF-1.4\nepaper');
  vi.stubGlobal('fetch', async (target) => {
    if (target.href === 'https://paper.people.com.cn/rmrb/pc/attachement/test.pdf') {
      return new Response(pdfBytes, { status: 200, headers: { 'content-type': 'application/pdf' } });
    }
    return new Response(null, { status: 302, headers: { location: 'https://example.test/other.pdf' } });
  });
  const pdf = await post({ url: 'https://paper.people.com.cn/rmrb/pc/attachement/test.pdf', strict: true });
  expect(pdf.status).toBe(200);
  expect(pdf.headers.get('content-type')).toBe('application/octet-stream');
  expect(pdf.headers.get('x-lo-source-type')).toBe('application/pdf');
  expect(new Uint8Array(await pdf.arrayBuffer())).toEqual(pdfBytes);
  const redirect = await post({ url: 'https://paper.people.com.cn/rmrb/pc/layout/index.html', strict: true });
  expect(redirect.status).toBe(422);
});

it('decodes GBK filenames and GBK pages when the server sends a generic Latin-1 charset', async () => {
  const l1 = (bytes) => Buffer.from(bytes).toString('latin1');
  const gbkName = l1([0xce, 0xc4, 0xb5, 0xb5, 0x2e, 0x70, 0x64, 0x66]); // 文档.pdf
  const gbkText = l1([0xd6, 0xd0, 0xce, 0xc4, 0xb2, 0xe2, 0xca, 0xd4]); // 中文测试
  const gbkHtml = Buffer.concat([
    Buffer.from('<html><head><meta charset="gbk"><title>'),
    Buffer.from(gbkText, 'latin1'),
    Buffer.from('</title></head><body><main><p>'),
    Buffer.from(gbkText, 'latin1'),
    Buffer.from('</p></main></body></html>')
  ]);
  vi.stubGlobal('fetch', async (target) => {
    if (target.href === 'https://example.test/gbk.pdf') {
      const headers = new Headers();
      headers.set('content-type', 'application/pdf');
      headers.set('content-disposition', `attachment; filename="${gbkName}"`);
      return new Response(Buffer.from('%PDF-1.4'), { status: 200, headers });
    }
    if (target.href === 'https://example.test/gbk-page') {
      return new Response(gbkHtml, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=ISO-8859-1' }
      });
    }
    return new Response('not found', { status: 404 });
  });

  const pdf = await post({ url: 'https://example.test/gbk.pdf' });
  expect(pdf.status).toBe(200);
  expect(decodeURIComponent(pdf.headers.get('x-lo-file-name') || '')).toBe('文档.pdf');

  const page = await post({ url: 'https://example.test/gbk-page' });
  expect(page.status).toBe(200);
  expect((await page.json()).html).toContain('中文测试');
});
