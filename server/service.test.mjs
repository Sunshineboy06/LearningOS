// @vitest-environment node
import { vi, beforeEach, afterEach, it, expect } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Readable } from 'node:stream';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { download } from './models.mjs';
import { installDependency } from './deps.mjs';
import { startService } from './index.mjs';
import { scanNotes } from './knowledge.mjs';
import { hash, backup, collectObjects } from './files.mjs';

let service, tmp, data, base, token;
beforeEach(async () => {
  tmp = mkdtempSync(path.join(tmpdir(),'lo-server-'));
  data = path.join(tmp,'data');
  const app = path.join(tmp,'app');
  mkdirSync(app);
  writeFileSync(path.join(app,'index.html'),'<head></head>');
  writeFileSync(path.join(app,'sw.js'),'const manifest = {"version":"old","integrity":{"./index.html":"sha256-old"}};');
  service = await startService({ port:0,data,app });
  base = 'http://127.0.0.1:' + service.port;
  token = readFileSync(path.join(data,'.token'),'utf8');
});
afterEach(async () => {
  await service?.close();
  if (path.dirname(path.resolve(tmp)) === path.resolve(tmpdir()) && /^lo-server-\w+$/.test(path.basename(tmp)))
    rmSync(tmp,{recursive:true,force:true});
});
const api = (url,method='GET',data,headers={}) => fetch(base+'/api/v1'+url,{
  method, headers:{authorization:'Bearer ' + token,origin:base,...headers},
  body:Buffer.isBuffer(data) ? data : JSON.stringify(data)
});
async function json(...args) {
  const r = await api(...args);
  const body = await r.json();
  expect(r.status, JSON.stringify(body)).toBe(200);
  return body;
}
it('installs approved dependencies only into the isolated Ice directory without a shell', async () => {
  const endpoint = '/ice-deps/install';
  expect((await api(endpoint, 'POST', { manager: 'npm', package: 'left-pad' }, { authorization: '' })).status).toBe(401);
  expect((await api(endpoint, 'POST', { manager: 'npm', package: 'left-pad' }, { origin: 'http://other.test' })).status).toBe(403);
  for (const packageName of ['--evil', 'left-pad;whoami', '../escape']) {
    const response = await api(endpoint, 'POST', { manager: 'npm', package: packageName });
    expect(response.status).toBe(400);
  }
  expect((await api(endpoint, 'POST', { manager: 'apt', package: 'curl' })).status).toBe(400);

  let captured;
  const fakeSpawn = (command, args, options) => {
    captured = { command, args, options };
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    queueMicrotask(() => {
      child.stdout.emit('data', 'added 1 package\n');
      child.emit('close', 0);
    });
    return child;
  };
  const result = await installDependency({ root: data, manager: 'npm', package: 'left-pad@1.3.0' }, { spawn: fakeSpawn });
  expect(result.ok).toBe(true);
  expect(result.targetDir).toBe(path.join(data, 'ice-deps'));
  expect(result.output).toContain('added 1 package');
  expect(captured.options.shell).toBe(false);
  expect(captured.options.windowsHide).toBe(true);
  expect(JSON.stringify(captured.args)).toContain('--ignore-scripts');
  expect(JSON.stringify(captured.args)).toContain('left-pad@1.3.0');
  await expect(installDependency({ root: data, manager: 'pip', package: 'bad package' }, { spawn: fakeSpawn }))
    .rejects.toThrow('不允许');
});

it('keeps model downloads authenticated, pinned, atomic and constrained on redirects',async()=>{
  const url='/models/embedding/install';
  expect((await api(url,'POST',{source:'official'},{authorization:''})).status).toBe(401);
  expect((await api(url,'POST',{source:'official'},{origin:'http://other.test'})).status).toBe(403);
  expect((await api(url,'POST',{source:'mirror',url:'https://outside.test'})).status).toBe(400);
  expect((await api('/models/unknown/install','POST',{source:'mirror'})).status).toBe(400);
  expect((await api('/models/embedding/private')).status).toBe(404);
  const native=fetch;
  let response;
  const calls=[];
  vi.stubGlobal('fetch',(target,init)=>{
    if (String(target).startsWith(base+'/')) return native(target,init);
    calls.push([target.hostname,init.redirect]);
    return Promise.resolve(response);
  });
  try {
    response=Response.redirect('https://outside.test/');
    expect(await (await api(url,'POST',{source:'mirror'})).text()).toContain('未获允许');
    response=Response.redirect('https://us.aws.cdn.hf.co/xet-bridge-us/aa/bb?Signature=x');
    expect(await (await api(url,'POST',{source:'official'})).text()).toContain('未获允许');
    response=new Response(new Uint8Array(658));
    expect(await (await api(url,'POST',{source:'official'})).text()).toContain('哈希');
    expect(calls).toEqual([['hf-mirror.com','manual'],['huggingface.co','manual'],['huggingface.co','manual']]);
    expect(await json('/models')).toEqual([]);
    expect(readdirSync(path.join(data,'models')).some(n=>n.startsWith('.partial'))).toBe(false);
    expect(readdirSync(path.join(data,'models/embedding'))).toEqual([]);
  } finally { vi.unstubAllGlobals(); }
});

it('only follows one signed LFS hop from the official host, never a mirror or a fourth host',async()=>{
  const target='https://us.aws.cdn.hf.co/xet-bridge-us/abc/def?Expires=4102444800&Signature=x&Policy=y&Key-Pair-Id=z';
  const hub=new URL('https://huggingface.co/file');
  const mock=vi.fn().mockImplementation(async()=>Response.redirect(target));
  vi.stubGlobal('fetch',mock);
  try {
    await expect(download(new URL('https://hf-mirror.com/file'),undefined,true)).rejects.toThrow('未获允许');
    await expect(download(hub,undefined,false)).rejects.toThrow('未获允许');
    await expect(download(hub,undefined,true)).rejects.toThrow('再次跳转');
    mock.mockResolvedValueOnce(Response.redirect(target.replace('4102444800','100')));
    await expect(download(hub,undefined,true)).rejects.toThrow('未获允许');
    mock.mockResolvedValueOnce(Response.redirect(target)).mockResolvedValueOnce(new Response('data'));
    expect(await new Response(await download(hub,undefined,true)).text()).toBe('data');
    expect(mock.mock.calls.every(([url,opts])=>url.protocol==='https:' && opts.redirect==='manual')).toBe(true);
  } finally { vi.unstubAllGlobals(); }
});

it('resumes with a Range request and tolerates servers that ignore it',async()=>{
  const calls=[];
  const full=Buffer.from('0123456789abcdef');
  const rangeOf=init=>init.headers ? new Headers(init.headers).get('range') : null;
  vi.stubGlobal('fetch',async(target,init)=>{
    const range=rangeOf(init);
    calls.push(range);
    if (range==='bytes=10-') return new Response(full.subarray(10),{status:206,headers:{'content-range':'bytes 10-15/16'}});
    if (range==='bytes=4-') return new Response(full,{status:200});
    if (range==='bytes=2-') return new Response(full.subarray(1),{status:206,headers:{'content-range':'bytes 1-15/16'}});
    return new Response(full,{status:200});
  });
  try {
    const hub=new URL('https://huggingface.co/file');
    expect(await new Response(await download(hub,undefined,true,{},10)).text()).toBe('abcdef');
    expect(await new Response(await download(hub,undefined,true,{},4)).text()).toBe('456789abcdef');
    await expect(download(hub,undefined,true,{},2)).rejects.toThrow('续传位置');
    expect(await new Response(await download(hub,undefined,true,{})).text()).toBe(full.toString());
    expect(calls).toEqual(['bytes=10-','bytes=4-','bytes=2-',null]);
  } finally { vi.unstubAllGlobals(); }
});

it('retries a dropped model file from the saved byte offset',async()=>{
  const native=fetch;
  const ranges=[];
  vi.stubGlobal('fetch',async(target,init)=>{
    if (String(target).startsWith(base+'/')) return native(target,init);
    ranges.push(init.headers?.Range ?? init.headers?.range ?? null);
    if (ranges.length===1) {
      let sent=false;
      return new Response(new ReadableStream({
        pull(controller) {
          if (!sent) { sent=true; controller.enqueue(new Uint8Array(100)); }
          else controller.error(new Error('connection reset'));
        }
      }));
    }
    return new Response(new Uint8Array(558),{status:206,headers:{'content-range':'bytes 100-657/658'}});
  });
  try {
    const result=await api('/models/embedding/install','POST',{source:'mirror'});
    const text=await result.text();
    expect(ranges).toEqual([null,'bytes=100-']);
    expect(text).toContain('loadedBytes":100');
    expect(text).toContain('哈希');
    expect(readdirSync(path.join(data,'models')).some(n=>n.startsWith('.partial'))).toBe(false);
    expect(await json('/models')).toEqual([]);
  } finally { vi.unstubAllGlobals(); }
});

it('aborts the upstream and removes partial files when the client cancels',async()=>{
  const native=fetch;
  let stopped=false;
  vi.stubGlobal('fetch',async(target,init)=>{
    if (String(target).startsWith(base+'/')) return native(target,init);
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(42));
        init.signal.addEventListener('abort',()=>{ stopped=true; controller.error(init.signal.reason); });
      }
    }));
  });
  try {
    const result=await api('/models/embedding/install','POST',{source:'mirror'});
    const reader=result.body.getReader();
    let received='';
    while (!received.includes('"loadedBytes":42')) {
      const {value,done}=await reader.read();
      if (done) throw Error('下载意外结束');
      received+=new TextDecoder().decode(value);
    }
    await reader.cancel();
    await vi.waitFor(()=>{
      expect(stopped).toBe(true);
      expect(readdirSync(path.join(data,'models')).some(n=>n.startsWith('.partial'))).toBe(false);
    });
    expect(await json('/models')).toEqual([]);
  } finally { vi.unstubAllGlobals(); }
});

it('stores derived vectors outside the study database and supports removal',async()=>{
  const row={id:'e5:test',value:Buffer.alloc(384*4).toString('base64')};
  expect(await json('/vectors','POST',{put:[row]})).toEqual({ok:true});
  expect(await json('/vectors','POST',{after:''})).toEqual([row]);
  expect(await json('/vectors','POST',{drop:[row.id]})).toEqual({ok:true});
  expect(await json('/vectors','POST',{after:''})).toEqual([]);
  expect(readdirSync(path.join(data,'database'))).toContain('vectors.db');
});

const put = (tbl,...rows) => json('/tables/'+tbl,'PUT',{rows});
it('isolates loopback credentials and patches shell integrity',async () => {
  const invalidHost = await new Promise((resolve,reject) => http.get(base,{headers:{host:'outside.test'}},
    res => { res.resume(); resolve(res.statusCode); }).on('error',reject));
  expect(invalidHost).toBe(403);
  const large = await new Promise((resolve,reject) => {
    const req = http.request(base+'/api/v1/tables/words',{method:'PUT',headers:{
      origin:base,authorization:'Bearer '+token,connection:'close','content-length':65*1024*1024
    }},res=>{res.resume();resolve(res.statusCode);});
    req.on('error',reject);
    req.end();
  });
  expect(large).toBe(413);
  expect((await api('/counts','GET',undefined,{authorization:''})).status).toBe(401);
  for (const origin of ['', 'null','http://localhost:80'])
    expect((await api('/backup','POST',undefined,{origin})).status).toBe(403);
  const health = await fetch(base+'/api/v1/health');
  expect((await health.json()).dataDir).toBeNull();
  expect(health.headers.get('access-control-allow-origin')).toBeNull();
  const html = await (await fetch(base)).text();
  expect(html).toContain(token);
  expect(await (await fetch(base+'/sw.js')).text()).toContain(createHash('sha256').update(html).digest('base64'));
  expect((await fetch(base+'/.token')).status).toBe(404);
});
it('paginates ties, compound keys, tombstones, LWW and physical deletions',async () => {
  await put('materialPages',{articleId:'a',page:3});
  expect((await json('/tables/materialPages')).rows[0].id).toBe('["a",3]');
  await put('lessons',{id:'a',title:'一',updatedAt:1},{id:'b',updatedAt:1});
  const page = await json('/tables/lessons?limit=1');
  expect(page.more).toBe(true);
  await put('lessons',{id:'b',updatedAt:3,deletedAt:3});
  expect((await put('lessons',{id:'b',updatedAt:2})).written).toBe(0);
  const next = await json('/tables/lessons?since='+page.cursor);
  expect(next.rows[0].record.deletedAt).toBe(3);
  await json('/tables/lessons/a','DELETE');
  expect((await json('/tables/lessons?since='+next.cursor)).rows[0].removed).toBe(true);
  const bad = await api('/tables/lessons','PUT',{rows:[{id:'c'},{}]});
  expect(bad.status).toBe(400);
  expect((await json('/counts')).lessons).toBe(1);
});
it('rejects oversized declared originals and cleans up interrupted chunked uploads', async () => {
  const url = base + '/api/v1/objects/' + '0'.repeat(64);
  const headers = { origin:base, authorization:'Bearer '+token, connection:'close' };
  const response = await new Promise((resolve,reject) => {
    const request = http.request(url, { method:'PUT', headers:{...headers,'content-length':210*1024*1024+1} },
      res => { res.resume(); resolve(res.statusCode); });
    request.on('error', reject);
    request.end();
  });
  expect(response).toBe(413);
  const temporary = () => readdirSync(path.join(data, 'cache/temporary'));
  expect(temporary()).toEqual([]);
  const upload = http.request(url, { method:'PUT', headers });
  upload.on('error', () => {});
  try {
    upload.write('partial');
    await vi.waitFor(() => expect(temporary()).toHaveLength(1));
  } finally {
    upload.destroy();
  }
  await vi.waitFor(() => expect(temporary()).toEqual([]));
});

it('streams large originals and cleans up rejected uploads before responding', async () => {
  const chunk = Buffer.alloc(1024*1024, 7);
  const digest = createHash('sha256');
  for (let i = 0; i < 70; i++) digest.update(chunk);
  const sha = digest.digest('hex');
  const route = '/objects/' + sha;
  const upload = (mb, extra = 0) => fetch(base + '/api/v1' + route, {
    method:'PUT', headers:{origin:base, authorization:'Bearer '+token}, duplex:'half',
    body:Readable.from([...Array(mb).fill(chunk), Buffer.alloc(extra)])
  });
  const temporary = () => readdirSync(path.join(data, 'cache/temporary'));
  expect((await upload(1)).status).toBe(422);
  expect(temporary()).toEqual([]);
  expect((await api(route)).status).toBe(404);
  expect((await upload(70)).status).toBe(200);
  expect(temporary()).toEqual([]);
  expect((await upload(210, 1)).status).toBe(413);
  expect(temporary()).toEqual([]);
  const saved = createHash('sha256');
  for await (const part of (await api(route)).body) saved.update(part);
  expect(saved.digest('hex')).toBe(sha);
}, 30000);

it('validates, deduplicates and delays garbage collection for seven days',async () => {
  const bytes = Buffer.from('one');
  const sha = hash(bytes), route = '/objects/'+sha;
  expect((await api(route,'PUT',Buffer.from('two'))).status).toBe(422);
  for (const deduplicated of [false,true])
    expect((await json(route+'?kind=images&mime=image/png','PUT',bytes)).deduplicated).toBe(deduplicated);
  await put('materialBlobs',{articleId:'a',data:{$blob:sha}},{articleId:'b',data:{$blob:sha}});
  await json('/tables/materialBlobs/a','DELETE');
  collectObjects(service.store,Date.now()+8*86400000);
  const res = await api(route);
  expect(res.headers.get('content-type')).toBe('image/png');
  expect(await res.text()).toBe('one');
  await json('/tables/materialBlobs/b','DELETE');
  collectObjects(service.store,Date.now()+6*86400000);
  expect((await api(route)).status).toBe(200);
  collectObjects(service.store,Date.now()+8*86400000);
  expect((await api(route)).status).toBe(404);
});
it('indexes split articles, short Chinese terms, phrases and all six content tables',async () => {
  await put('articles',{id:'a',blocks:[{text:'微积分基本定理'}]});
  await put('articleSummaries',{id:'a',title:'Calculus'});
  await put('lessons',{id:'b',notesMarkdown:'calculus'});
  await put('inquiries',{id:'c',text:'calculus'});
  await put('chatMessages',{id:'d',content:'calculus'});
  await put('lessonAssets',{id:'e',recognizedMarkdown:'calculus'});
  await put('knowledgeNotes',{id:'f',layer:'raw',markdown:'calculus'});
  expect(await json('/search?q=calculus')).toHaveLength(6);
  for (const term of ['积分','积分基本']) expect((await json('/search?q='+term))[0].title).toBe('Calculus');
  await put('articleSummaries',{id:'a',deletedAt:Date.now()});
  expect(await json('/search?q=积分')).toHaveLength(0);
});
it('imports external edits, keeps concurrent versions and blocks traversal',async () => {
  const n = {id:'n',layer:'knowledge',path:'courses/笔记.md',markdown:'原文',title:'笔记',createdAt:1,updatedAt:2};
  await put('knowledgeNotes',n);
  const file = (await json('/knowledge/files'))[0].absolutePath;
  expect(readFileSync(file,'utf8')).toContain('title: "笔记"');
  writeFileSync(file,'外部内容');
  scanNotes(service.store,true);
  const edited = service.store.row('knowledgeNotes','n');
  expect(edited).toMatchObject({userEdited:true,markdown:'外部内容'});
  writeFileSync(file,'并发内容');
  await put('knowledgeNotes',{...edited,markdown:'应用修改',updatedAt:edited.updatedAt+1});
  expect(readFileSync(file,'utf8')).toContain('应用修改');
  const copy = (await json('/knowledge/files')).find(f => f.path.includes('外部修改'));
  expect(readFileSync(copy.absolutePath,'utf8')).toBe('并发内容');
  expect((await json('/counts')).notifications).toBe(1);
  expect((await api('/tables/knowledgeNotes','PUT',{rows:[{...n,id:'x',path:'../x.md'}]})).status).toBe(400);
});
it('imports edits made with the service stopped and keeps untracked Markdown',async () => {
  await put('knowledgeNotes',{id:'n',path:'english/a.md',layer:'knowledge',title:'A',markdown:'English',updatedAt:1});
  await service.close();
  writeFileSync(path.join(data,'knowledge/english/a.md'),'离线编辑');
  writeFileSync(path.join(data,'knowledge/english/user.md'),'用户资料');
  service = await startService({port:0,data});
  expect(service.store.row('knowledgeNotes','n')).toMatchObject({markdown:'离线编辑',userEdited:true});
  expect(readFileSync(path.join(data,'knowledge/english/user.md'),'utf8')).toBe('用户资料');
  expect(readFileSync(path.join(data,'.token'),'utf8')).toBe(token);
});
it('keeps 14 daily and 8 weekly databases plus explicit snapshots',async () => {
  await put('words',{word:'hello'});
  expect((await json('/backup','POST')).counts.words).toBe(1);
  for (let i=1;i<=17;i++) backup(service.store,new Date(Date.now()+7*i*86400000));
  for (const dir of ['snapshots','manifests']) {
    const files = readdirSync(path.join(data,'backups',dir));
    expect(files.filter(f => /^\d/.test(f))).toHaveLength(14);
    expect(files.filter(f => f.startsWith('week-'))).toHaveLength(8);
    expect(files.filter(f => f.startsWith('manual-'))).toHaveLength(1);
  }
});
it('allows Tauri desktop origin CORS and forwards authenticated AI requests',async () => {
  const preflight = await fetch(base+'/api/v1/counts',{method:'OPTIONS',headers:{origin:'http://tauri.localhost'}});
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('access-control-allow-origin')).toBe('http://tauri.localhost');
  const evil = await fetch(base+'/api/v1/counts',{method:'OPTIONS',headers:{origin:'https://evil.example'}});
  expect(evil.status).toBe(403);
  const tauriRes = await api('/counts','GET',undefined,{origin:'http://tauri.localhost'});
  expect(tauriRes.status).toBe(200);
  expect(tauriRes.headers.get('access-control-allow-origin')).toBe('http://tauri.localhost');

  const upstream = http.createServer((req,res) => {
    expect(req.headers.authorization).toBe('Bearer user-key');
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({ choices:[{ message:{ content:'OK' } }] }));
  });
  await new Promise(resolve => upstream.listen(0,'127.0.0.1',resolve));
  try {
    const uPort = upstream.address().port;
    const ok = await api('/ai-forward','POST',{ model:'m',messages:[] },{
      origin:'http://tauri.localhost',
      'x-ai-target':`http://127.0.0.1:${uPort}/v1/chat/completions`,
      'x-ai-authorization':'Bearer user-key'
    });
    expect(ok.status).toBe(200);
    expect((await ok.json()).choices[0].message.content).toBe('OK');

    const badSelf = await api('/ai-forward','POST',{},{
      origin:'http://tauri.localhost',
      'x-ai-target':`${base}/v1/chat/completions`
    });
    expect(badSelf.status).toBe(400);
    const badPath = await api('/ai-forward','POST',{},{
      origin:'http://tauri.localhost',
      'x-ai-target':`http://127.0.0.1:${uPort}/v1/models`
    });
    expect(badPath.status).toBe(400);
  } finally {
    await new Promise(resolve => upstream.close(resolve));
  }
});

it('trusts the explicitly configured Dev desktop origin only while LO_DEV_ORIGIN is set', async () => {
  const devOrigin = 'http://127.0.0.1:5373';
  const previous = process.env.LO_DEV_ORIGIN;
  process.env.LO_DEV_ORIGIN = devOrigin;
  try {
    const preflight = await fetch(base+'/api/v1/counts',{method:'OPTIONS',headers:{origin:devOrigin}});
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(devOrigin);
    const counts = await api('/counts','GET',undefined,{origin:devOrigin});
    expect(counts.status).toBe(200);
    const other = await api('/counts','GET',undefined,{origin:'http://127.0.0.1:5999'});
    expect(other.headers.get('access-control-allow-origin')).toBeNull();

    const upstream = http.createServer((req,res) => {
      expect(req.headers.authorization).toBe('Bearer user-key');
      res.setHeader('Content-Type','application/json');
      res.end(JSON.stringify({ choices:[{ message:{ content:'DEV-OK' } }] }));
    });
    await new Promise(resolve => upstream.listen(0,'127.0.0.1',resolve));
    try {
      const uPort = upstream.address().port;
      const ok = await api('/ai-forward','POST',{ model:'m',messages:[] },{
        origin:devOrigin,
        'x-ai-target':`http://127.0.0.1:${uPort}/v1/chat/completions`,
        'x-ai-authorization':'Bearer user-key'
      });
      expect(ok.status).toBe(200);
      expect((await ok.json()).choices[0].message.content).toBe('DEV-OK');
    } finally {
      await new Promise(resolve => upstream.close(resolve));
    }
  } finally {
    if (previous === undefined) delete process.env.LO_DEV_ORIGIN;
    else process.env.LO_DEV_ORIGIN = previous;
  }
  process.env.LO_DEV_ORIGIN = 'https://evil.example';
  try {
    expect((await fetch(base+'/api/v1/counts',{method:'OPTIONS',headers:{origin:'https://evil.example'}})).status).toBe(403);
  } finally {
    if (previous === undefined) delete process.env.LO_DEV_ORIGIN;
    else process.env.LO_DEV_ORIGIN = previous;
  }
});
