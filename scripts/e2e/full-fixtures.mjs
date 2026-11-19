import { createServer } from 'node:http';
import { once } from 'node:events';
import { access, copyFile, mkdir, truncate, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';

export const aiUrl = 'http://127.0.0.1:5182/v1';
export const translation = { translation: '刻意回忆使记忆更稳固。', notes: ['effortful：需要付出努力的'] };
export const explanation = { meaning: '在此处指记住信息的能力。', pos: '名词', note: '近义表达：记忆力。' };

export async function mockAi({ appOrigin = 'http://127.0.0.1:5181', port = 5182 } = {}) {
  const state = { mode: 'success', requests: [], cors: true };
  const service = createServer(async (request, response) => {
    const cors = state.cors ? {
      'Access-Control-Allow-Origin': appOrigin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Cache-Control': 'no-store'
    } : { 'Cache-Control': 'no-store' };
    if (request.url !== '/v1/chat/completions') {
      response.writeHead(404, cors).end();
      return;
    }
    if (request.method === 'OPTIONS') {
      state.requests.push({ method: 'OPTIONS' });
      response.writeHead(204, cors).end();
      return;
    }
    if (request.method !== 'POST') {
      response.writeHead(405, cors).end();
      return;
    }
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const prompt = data.messages?.[0]?.content ?? '';
      const type = prompt.includes('"translation"') ? 'translation' : prompt.includes('"meaning"') ? 'context' : 'connection';
      const mode = request.headers.authorization === 'Bearer test-key' ? state.mode : '401';
      const entry = { method: 'POST', mode, type, input: data.messages?.at(-1)?.content, aborted: false,
        received: Object.fromEntries(['host', 'origin', 'referer', 'cookie'].map((key) => [key, request.headers[key] ?? null])) };
      state.requests.push(entry);
      response.once('close', () => { entry.aborted = !response.writableEnded; });
      if (mode === 'timeout') return;
      const json = (status, body) => response.writeHead(status, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      if (/^(401|429|500)$/.test(mode)) {
        json(Number(mode), { error: { message: 'fixture HTTP ' + mode } });
        return;
      }
      if (mode === 'non-json') {
        response.writeHead(200, { ...cors, 'Content-Type': 'text/plain' }).end('fixture response is not JSON');
        return;
      }
      const value = type === 'translation' ? translation : type === 'context' ? explanation : 'OK';
      let content = typeof value === 'string' ? value : JSON.stringify(value);
      if (mode === 'fenced') content = '\x60\x60\x60json\n' + content + '\n\x60\x60\x60';
      json(200, { choices: [{ message: { content } }] });
    } catch {
      if (!response.headersSent && !response.destroyed) response.writeHead(400, cors).end();
    }
  });
  service.listen(port, '127.0.0.1');
  await once(service, 'listening');
  state.baseUrl = 'http://127.0.0.1:' + service.address().port + '/v1';
  state.close = () => {
    service.closeAllConnections();
    return new Promise((done) => service.close(done));
  };
  return state;
}

function imagePdf() {
  const raster = deflateSync(Buffer.from([
    0, 255, 0, 255, 255, 0, 255, 0, 0, 255, 0, 255, 255, 0, 255, 0
  ]));
  const draw = 'q 200 0 0 200 40 50 cm /Image1 Do Q';
  const image = Buffer.concat([
    Buffer.from('<< /Type /XObject /Subtype /Image /Width 4 /Height 4 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ' +
      raster.length + ' >>\nstream\n'),
    raster,
    Buffer.from('\nendstream')
  ]);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 280 300] /Resources << /XObject << /Image1 4 0 R >> >> /Contents 5 0 R >>',
    image, '<< /Length ' + draw.length + ' >>\nstream\n' + draw + '\nendstream'
  ];
  const parts = [Buffer.from('%PDF-1.4\n')];
  let position = parts[0].length;
  const offsets = objects.map((object, i) => {
    const start = position;
    const entry = Buffer.concat([Buffer.from((i + 1) + ' 0 obj\n'), Buffer.from(object), Buffer.from('\nendobj\n')]);
    parts.push(entry);
    position += entry.length;
    return start;
  });
  const xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n' +
    offsets.map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + position + '\n%%EOF\n';
  return Buffer.concat([...parts, Buffer.from(xref)]);
}

// One blank page encrypted for this test using pypdf 6.21.4, RC4-128.
const encryptedPdf = 'JVBERi0xLjMKJeLjz9MKMSAwIG9iago8PAovUHJvZHVjZXIgPDY5NDFjYmM1Y2Y+Cj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9UeXBlIC9QYWdlcwovQ291bnQgMQovS2lkcyBbIDQgMCBSIF0KPj4KZW5kb2JqCjMgMCBvYmoKPDwKL1R5cGUgL0NhdGFsb2cKL1BhZ2VzIDIgMCBSCj4+CmVuZG9iago0IDAgb2JqCjw8Ci9UeXBlIC9QYWdlCi9SZXNvdXJjZXMgPDwKPj4KL01lZGlhQm94IFsgMC4wIDAuMCAzMDAgNDAwIF0KL1BhcmVudCAyIDAgUgo+PgplbmRvYmoKNSAwIG9iago8PAovViAyCi9SIDMKL0xlbmd0aCAxMjgKL1AgNDI5NDk2NzI5MgovRmlsdGVyIC9TdGFuZGFyZAovTyA8MTU1NjI4YTU4ODA2MjA1ZDNkMjlmMmNiMmIzMmViOTI0NWQ4ODE5ZDQ2YWFkOWI0YjA3NGY2MTM2YjIwZjk3Yz4KL1UgPGY2NjViMjU1YTYyYjI3NmM3ZGRmYTZjMjdiYWY5NTE1MjhiZjRlNWU0ZTc1OGE0MTY0MDA0ZTU2ZmZmYTAxMDg+Cj4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMTUgMDAwMDAgbiAKMDAwMDAwMDA1OSAwMDAwMCBuIAowMDAwMDAwMTE4IDAwMDAwIG4gCjAwMDAwMDAxNjcgMDAwMDAgbiAKMDAwMDAwMDI2MSAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9TaXplIDYKL1Jvb3QgMyAwIFIKL0luZm8gMSAwIFIKL0lEIFsgPDM2MzczMjY0MzYzODM0MzczMTM4NjM2MjMwMzE2NDMzMzgzNTYyNjUzNjMyNjYzMTMwNjIzMjMwMzY2NjM3Mzk+IDwzNjM3MzI2NDM2MzgzNDM3MzEzODYzNjIzMDMxNjQzMzM4MzU2MjY1MzYzMjY2MzEzMDYyMzIzMDM2NjYzNzM5PiBdCi9FbmNyeXB0IDUgMCBSCj4+CnN0YXJ0eHJlZgo0NzYKJSVFT0YK';

export async function fixtures(cache) {
  const dir = join(cache, 'fixtures');
  await mkdir(dir, { recursive: true });
  const samples = {
    'coast.txt': 'Storms reshape the coast.\n\nNotes remain in the field diary.',
    'coast.md': 'Coastal research begins with careful observation.\n\nTeams keep a daily log.',
    'coast.html': '<title>Coastline observations</title><article><h1>Coastline observations</h1>' +
      '<p>Storms leave clear patterns in the coastal landscape. Volunteers document the changing coastline from fixed positions on the shore.</p>' +
      '<p>Each observer keeps written notes about recent tides, the shape of the dunes and any evidence of erosion after a storm.</p></article>',
    'wrong.docx': 'A deliberately unsupported test file.',
    'large.txt': '',
    'scanned.pdf': imagePdf(),
    'encrypted.pdf': Buffer.from(encryptedPdf, 'base64'),
    'corrupt.pdf': '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\n'
  };
  await Promise.all(Object.entries(samples).map(([name, content]) => writeFile(join(dir, name), content)));
  await truncate(join(dir, 'large.txt'), 50 * 1024 * 1024 + 1);
  return dir;
}

export async function resnet(cache) {
  const file = join(cache, '1512.03385.pdf');
  if (await access(file).then(() => true, () => false)) return file;
  try {
    await copyFile(resolve('scripts/.cache/verify-M4/1512.03385.pdf'), file);
  } catch {
    const response = await fetch('https://arxiv.org/pdf/1512.03385', { signal: AbortSignal.timeout(25000) });
    if (!response.ok) throw new Error('ResNet 下载失败 HTTP ' + response.status);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error('ResNet 响应不是 PDF');
    await writeFile(file, bytes);
  }
  return file;
}

export async function axeSource(cache) {
  const version = '4.14.1';
  const asset = join(cache, 'axe-core-' + version + '.tgz');
  if (!await access(asset).then(() => true, () => false)) {
    const response = await fetch('https://registry.npmjs.org/axe-core/-/axe-core-' + version + '.tgz', { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error('axe-core 下载失败 HTTP ' + response.status);
    await writeFile(asset, Buffer.from(await response.arrayBuffer()));
  }
  return execFileSync('tar.exe', ['-xOf', asset, 'package/axe.min.js'], { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
}
