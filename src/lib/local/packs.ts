import packs from '../../../server/packs.json';
import { api, request, token } from '../storage/api';
import { isDesktopShell } from '../desktop-env';
import type { LocalModelPack, LocalModelStatus, ModelDownloadSource, ModelInstallProgress } from '../types';
import { modelsChanged } from './signals';

export const service = () => isDesktopShell() || !!token();
const keys = Object.keys(packs) as LocalModelPack[];
const downloading = new Set<LocalModelPack>();
const errors = new Map<LocalModelPack,string>();
type Installed = Required<Pick<LocalModelStatus,'pack'|'installedBytes'|'installedAt'>>;
type Options = {signal?:AbortSignal; onProgress?:(p:ModelInstallProgress)=>void};
export const cacheName = (pack:LocalModelPack) => 'lo-model-'+pack+'-'+packs[pack].revision;
const size = (pack:LocalModelPack) => packs[pack].files.reduce((n,f)=>n+f.size,0);
const packSource = (pack:LocalModelPack): string | undefined => (packs[pack] as { source?: string }).source;
const browserUnsupported = (pack:LocalModelPack, desktop: boolean) => !desktop && packSource(pack) === 'cnb';
const BROWSER_PACK_ERRORS: Partial<Record<LocalModelPack, string>> = {
  'pronunciation-en': '请在桌面版安装英语发音评分包',
  'tts-std-female': '请在桌面版安装标准女声语音包',
  'tts-std-male': '请在桌面版安装标准男声语音包',
  'tts-std-gb-female': '请在桌面版安装标准英音女声语音包'
};
const browserPackError = (pack: LocalModelPack) => BROWSER_PACK_ERRORS[pack] ?? '请在桌面版安装该功能包';

async function cached(pack:LocalModelPack):Promise<Installed|undefined> {
  const name = cacheName(pack);
  if (!await caches.has(name)) return;
  const cache = await caches.open(name);
  const marker = await cache.match('/installed');
  if (marker && (await cache.keys()).length===packs[pack].files.length+1) return marker.json();
}

export async function list():Promise<LocalModelStatus[]> {
  const desktop = service();
  let installed:(Installed|undefined)[] = [];
  let problem:string|undefined;
  if (typeof Worker==='undefined' || typeof WebAssembly==='undefined' || (!desktop && !globalThis.caches)) {
    problem='当前环境不支持本地模型，请使用桌面版或新版浏览器。';
  } else {
    try {
      const queryKeys = keys.filter(pack=>!browserUnsupported(pack, desktop));
      installed = desktop ? await api<Installed[]>('/models') : await Promise.all(queryKeys.map(cached));
    } catch { problem='无法读取本地模型，请检查本地服务或浏览器存储权限。'; }
  }
  return keys.map(pack=>{
    const found = installed.find(i=>i?.pack===pack);
    const blocked = browserUnsupported(pack, desktop);
    const error = blocked ? browserPackError(pack) : problem ?? errors.get(pack);
    return { pack, modelId:packs[pack].modelId, sizeBytes:size(pack), error,
      ...(found && {...found,location:desktop?'data-service' as const:'browser' as const}),
      state:blocked?'unsupported':downloading.has(pack)?'downloading':problem?'unsupported':found?'installed':error?'failed':'not-installed' };
  });
}

async function viaServer(pack:LocalModelPack,source:ModelDownloadSource,opts:Options) {
  const response = await request('/models/'+pack+'/install',{method:'POST',body:JSON.stringify({source}),
    signal:opts.signal ?? AbortSignal.timeout(7200000)});
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '', complete = false;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      const lines = (buffer+value).split('\n');
      buffer = lines.pop()!;
      for (const line of lines) {
        const msg = JSON.parse(line);
        if (msg.error) throw new Error(msg.error);
        if (msg.installed) complete=true;
        else opts.onProgress?.({pack,file:msg.file,loadedBytes:msg.loadedBytes,totalBytes:size(pack)});
      }
    }
  } finally { await reader.cancel().catch(()=>{}); }
  if (!complete) throw new Error('本地服务下载中断');
}

async function browserInstall(pack:LocalModelPack,source:ModelDownloadSource,opts:Options) {
  if (await cached(pack)) return;
  const {modelId,revision,files} = packs[pack];
  const host = source==='official'?'huggingface.co':'hf-mirror.com';
  const cache = await caches.open(cacheName(pack));
  let loadedBytes = 0;
  try {
    for (const {name,size:expected,hash} of files) {
      // Opaque cross-origin redirects cannot be validated by a browser.
      const mode = hash.length===64?'resolve':'raw';
      const response = await fetch(`https://${host}/${modelId}/${mode}/${revision}/${name}`,{
        redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
        signal:opts.signal ? AbortSignal.any([opts.signal,AbortSignal.timeout(1800000)]) : AbortSignal.timeout(1800000)
      });
      if (!response.ok || !response.body) throw new Error('模型文件下载失败，请切换来源重试');
      const reader = response.body.getReader();
      const bytes = new Uint8Array(expected);
      let n = 0;
      try {
        while (true) {
          const {done,value} = await reader.read();
          if (done) break;
          bytes.set(value,n);
          n+=value.length;
          loadedBytes+=value.length;
          opts.onProgress?.({pack,loadedBytes,totalBytes:size(pack),file:name});
        }
      } finally { await reader.cancel().catch(()=>{}); }
      const lfs = hash.length===64;
      const digest = await crypto.subtle.digest(lfs?'SHA-256':'SHA-1',
        lfs ? bytes : await new Blob([`blob ${expected}\0`,bytes]).arrayBuffer());
      const hex = Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
      if (n!==expected || hex!==hash) throw new Error('模型文件大小或哈希不匹配');
      opts.signal?.throwIfAborted();
      await cache.put('/'+name,new Response(bytes));
    }
    opts.signal?.throwIfAborted();
    await cache.put('/installed',Response.json({pack,installedBytes:loadedBytes,installedAt:Date.now()}));
    opts.signal?.throwIfAborted();
  } catch (e) {
    await caches.delete(cacheName(pack));
    throw e;
  }
}

// local-ai resets the two bundled US voices. Cori is always a downloaded pack.
async function resetCori(removed: boolean) {
  const { resetPiper } = await import('../piper');
  const { clearWordAudioCache, getVoiceId, setVoiceId, PIPER_GB_FEMALE_VOICE_ID } = await import('../tts');
  if (removed) {
    try {
      if (getVoiceId() === PIPER_GB_FEMALE_VOICE_ID) return setVoiceId(null);
    } catch {
      // Storage may be blocked even though pack deletion succeeded.
    }
  }
  resetPiper();
  clearWordAudioCache();
}

export async function install(pack:LocalModelPack,source:ModelDownloadSource,opts:Options={}) {
  if (!keys.includes(pack) || downloading.has(pack)) throw new Error('功能包无效或正在安装');
  if (browserUnsupported(pack, service())) {
    const message = browserPackError(pack);
    errors.set(pack, message);
    throw new Error(message);
  }
  opts.signal?.throwIfAborted();
  downloading.add(pack);
  errors.delete(pack);
  modelsChanged.emit();
  try {
    if (service()) await viaServer(pack,source,opts);
    else if (navigator.locks) await navigator.locks.request(cacheName(pack),()=>browserInstall(pack,source,opts));
    else await browserInstall(pack,source,opts);
  } catch (e) {
    if (opts.signal?.aborted) throw new DOMException('已取消安装','AbortError');
    const message = e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) ? e.message :
      '安装失败，请检查网络、跨域限制和存储空间，或切换下载来源。';
    errors.set(pack,message);
    throw new Error(message);
  } finally {
    downloading.delete(pack);
    modelsChanged.emit();
  }
  const result = (await list()).find(p=>p.pack===pack)!;
  if (result.state!=='installed') throw new Error(result.error ?? '安装未完成');
  if (pack === 'tts-std-gb-female') await resetCori(false);
  return result;
}

export async function remove(pack:LocalModelPack) {
  if (!keys.includes(pack) || downloading.has(pack)) throw new Error('请先取消下载');
  (await import('./runner')).release(pack);
  if (service()) await request('/models/'+pack,{method:'DELETE'});
  else await caches.delete(cacheName(pack));
  if (pack === 'tts-std-gb-female') await resetCori(true);
  errors.delete(pack);
  modelsChanged.emit();
}
