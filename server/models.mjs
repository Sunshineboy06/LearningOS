import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { Readable } from 'node:stream';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import packs from './packs.json' with { type: 'json' };
import { inside, requireValid } from './files.mjs';

// The Windows sidecar does not inherit Chromium's proxy. Only after a connection
// failure, honor an already-enabled loopback HTTPS proxy for this one install.
// Never change global networking, pass a request-supplied proxy or disable TLS verification.
async function windowsAgent() {
  if (process.platform!=='win32' || !process.env.SystemRoot) return;
  const key='HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
  const read=async name=>(await promisify(execFile)(path.join(process.env.SystemRoot,'System32','reg.exe'),
    ['query',key,'/v',name],{windowsHide:true,timeout:2000})).stdout;
  if (!/ProxyEnable\s+REG_DWORD\s+0x1\s*$/i.test(await read('ProxyEnable'))) return;
  const value=(await read('ProxyServer')).match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i)?.[1].trim();
  const port=value?.match(/(?:^|;)https=127\.0\.0\.1:(\d{1,5})(?:;|$)/i)?.[1] ??
    value?.match(/^127\.0\.0\.1:(\d{1,5})$/)?.[1];
  if (!port || Number(port)<1 || Number(port)>65535) return;
  return new https.Agent({keepAlive:false,proxyEnv:{HTTPS_PROXY:'http://127.0.0.1:'+port}});
}

async function get(url,signal,session) {
  if (!session.agent) {
    try { return await fetch(url,{signal,redirect:'manual',credentials:'omit'}); }
    catch (error) {
      if (!['UND_ERR_CONNECT_TIMEOUT','ECONNRESET','ETIMEDOUT','ENETUNREACH','ENOTFOUND'].includes(error.cause?.code)) throw error;
      session.agent=await windowsAgent().catch(()=>undefined);
      if (!session.agent) throw error;
    }
  }
  // https.get never follows redirects. Every next hop goes through download() again.
  return new Promise((resolve,reject)=>{
    https.get(url,{agent:session.agent,signal},res=>{
      resolve({status:res.statusCode,headers:new Headers({location:res.headers.location ?? ''}),
        body:Readable.toWeb(res)});
    }).on('error',reject);
  });
}

export async function download(url, signal, lfs, session={}) {
  let signed = false;
  for (let hop = 0; hop < 6; hop++) {
    requireValid(url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      (signed || ['hf-mirror.com','huggingface.co'].includes(url.hostname)), '模型下载跳转到未获允许的主机');
    const response = await get(url,signal,session);
    if (response.status === 200 && response.body) return response.body;
    await response.body?.cancel();
    const next = response.headers.get('location');
    requireValid(response.status >= 300 && response.status < 400 && next, '下载源暂不可用，请切换来源重试');
    requireValid(!signed,'不允许文件服务器再次跳转');
    const target = new URL(next,url);
    // Explicitly approved exception: a single signed LFS redirect from the official Hub only.
    signed = lfs && url.hostname==='huggingface.co' && target.hostname==='us.aws.cdn.hf.co' &&
      /^\/xet-bridge-us\/[a-f0-9]+\/[a-f0-9]+$/.test(target.pathname) &&
      ['Expires','Policy','Signature','Key-Pair-Id'].every(key=>target.searchParams.get(key)) &&
      Number(target.searchParams.get('Expires'))>Date.now()/1000;
    url = target;
  }
  requireValid(false,'模型下载跳转次数过多');
}

function status(root, pack) {
  const base = 'models/' + pack;
  const marker = inside(root, base + '/installed.json');
  const { revision, files } = packs[pack];
  if (!fs.existsSync(marker)) return;
  const record = JSON.parse(fs.readFileSync(marker,'utf8'));
  if (record.revision !== revision || !files.every(f =>
    fs.statSync(inside(root, base + '/' + f.name), {throwIfNoEntry:false})?.size === f.size)) return;
  return { pack, installedAt:record.installedAt, installedBytes:files.reduce((n,f)=>n+f.size,0) };
}

// Only remove files from our manifest. Never recursively delete a user's models directory.
function remove(root, pack) {
  const dir = 'models/' + pack;
  for (const file of ['installed.json', ...packs[pack].files.map(f=>f.name)]) {
    fs.rmSync(inside(root,dir+'/'+file),{force:true});
  }
  for (const part of [dir+'/onnx',dir]) {
    const path = inside(root,part);
    if (fs.existsSync(path) && !fs.readdirSync(path).length) fs.rmdirSync(path);
  }
}

export function modelRoutes(root) {
  const running = new Set();
  return async (req,res,endpoint,body,json) => {
    if (endpoint === '/models' && req.method === 'GET') {
      return json(Object.keys(packs).map(p=>status(root,p)).filter(Boolean));
    }
    const [,pack,action] = /^\/models\/([a-z-]+)(?:\/(.+))?$/.exec(endpoint) ?? [];
    requireValid(Object.hasOwn(packs,pack),'未知模型');
    const { modelId, revision, files } = packs[pack];
    if (req.method === 'GET') {
      const file = files.find(f=>f.name===action);
      requireValid(file && status(root,pack),'模型文件不存在',404);
      res.setHeader('Content-Type','application/octet-stream');
      res.setHeader('Content-Length',file.size);
      const stream = fs.createReadStream(inside(root,'models/'+pack+'/'+file.name));
      res.on('close',()=>stream.destroy());
      return stream.on('error',()=>res.destroy()).pipe(res);
    }
    requireValid(!running.has(pack),'该模型正在安装');
    if (req.method === 'DELETE' && !action) {
      remove(root,pack);
      return json({ok:true});
    }
    requireValid(req.method==='POST' && action==='install');
    const input = await body(req);
    requireValid(input && Object.keys(input).length===1 && ['mirror','official'].includes(input.source),'下载来源无效');
    requireValid(!running.has(pack),'该模型正在安装');
    const host = input.source==='mirror' ? 'hf-mirror.com' : 'huggingface.co';
    const session = {};
    const controller = new AbortController();
    res.once('close',()=>controller.abort());
    running.add(pack);
    const tmp = 'models/.partial-'+randomUUID();
    const dir = inside(root,tmp);
    const send = msg => res.write(JSON.stringify(msg)+'\n');
    res.setHeader('Content-Type','application/x-ndjson');
    try {
      if (!status(root,pack)) {
        let loadedBytes = 0;
        for (const {name,size,hash} of files) {
          send({file:name,loadedBytes});
          const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(1800000)]);
          const stream = await download(new URL(`https://${host}/${modelId}/resolve/${revision}/${name}`),signal,hash.length===64,session);
          const digest = createHash(hash.length===64?'sha256':'sha1');
          if (hash.length===40) digest.update(`blob ${size}\0`);
          const fd = await fs.promises.open(inside(root,tmp+'/'+name,true),'wx');
          let n=0, last=0;
          try {
            for await (const chunk of stream) {
              signal.throwIfAborted();
              n+=chunk.length;
              requireValid(n<=size,'下载文件超出预期大小');
              digest.update(chunk);
              await fd.writeFile(chunk);
              loadedBytes+=chunk.length;
              if (Date.now()-last>100) { send({file:name,loadedBytes}); last=Date.now(); }
            }
          } finally { await fd.close(); }
          requireValid(n===size && digest.digest('hex')===hash,'文件大小或哈希不匹配，请切换来源重试');
          send({file:name,loadedBytes});
        }
        controller.signal.throwIfAborted();
        fs.writeFileSync(inside(root,tmp+'/installed.json'),JSON.stringify({revision,installedAt:Date.now()}));
        remove(root,pack);
        fs.renameSync(dir,inside(root,'models/'+pack));
      }
      send({installed:status(root,pack)});
    } catch (e) {
      if (!res.destroyed) send({error:e.apiCode ? e.message : '模型下载或保存失败，请检查网络和磁盘空间'});
    } finally {
      session.agent?.destroy();
      running.delete(pack);
      fs.rmSync(dir,{recursive:true,force:true});
      res.end();
    }
  };
}

// Disposable derived data, deliberately outside the main database and snapshot machinery.
export function vectors(root, input) {
  const db = new DatabaseSync(inside(root,'database/vectors.db'));
  try {
    db.exec('CREATE TABLE IF NOT EXISTS vectors (id TEXT PRIMARY KEY, value BLOB NOT NULL)');
    if (input.after !== undefined) {
      requireValid(typeof input.after==='string');
      return db.prepare('SELECT * FROM vectors WHERE id>? ORDER BY id LIMIT 256').all(input.after)
        .map(({id,value})=>({id,value:Buffer.from(value).toString('base64')}));
    }
    const {put=[],drop=[]} = input;
    requireValid(Array.isArray(put) && Array.isArray(drop) && put.length<=256 && drop.length<=10000);
    db.exec('BEGIN');
    const del = db.prepare('DELETE FROM vectors WHERE id=?');
    for (const id of drop) { requireValid(typeof id==='string'); del.run(id); }
    const save = db.prepare('INSERT OR REPLACE INTO vectors VALUES(?,?)');
    for (const {id,value} of put) {
      requireValid(typeof id==='string' && id.length<=1024 && typeof value==='string' && value.length<=2048);
      const bytes = Buffer.from(value,'base64');
      requireValid(bytes.length===384*4);
      save.run(id,bytes);
    }
    db.exec('COMMIT');
    return {ok:true};
  } finally { db.close(); }
}
