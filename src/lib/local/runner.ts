import runtime from '../../../node_modules/@huggingface/transformers/dist/transformers.min.js?url';
import { desktopServiceOrigin, getDesktopConfig } from '../desktop-env';
import { token } from '../storage/api';
import { cacheName, service } from './packs';
import type { LocalModelPack } from '../types';

let current: { pack: LocalModelPack; worker: Worker; reject?: (reason:Error)=>void } | undefined;
let queue = Promise.resolve();
let speechJobs = 0;
export const speechBusy = () => speechJobs>0;
const aborted = () => new DOMException('已取消','AbortError');

export function release(pack:LocalModelPack) {
  if (current?.pack !== pack) return;
  current.worker.terminate();
  current.reject?.(aborted());
  current = undefined;
}

// Entire jobs (including all segments of one recording) hold the worker exclusively.
export function run<T>(pack:LocalModelPack, payload:object, signal?:AbortSignal,
    onEvent?:(event:MessageEvent,worker:Worker)=>void):Promise<T> {
  return new Promise<T>((resolve,reject)=>{
    const stop = () => reject(aborted());
    if (signal?.aborted) return stop();
    signal?.addEventListener('abort',stop,{once:true});
    if (pack!=='embedding') speechJobs++;
    const job = async () => {
      let cancel:()=>void = stop;
      try {
        if (signal?.aborted) return;
        if (current && current.pack!==pack) release(current.pack);
        if (!current) {
          if (service()) await getDesktopConfig();
          if (signal?.aborted) return;
          current = {pack,worker:new Worker(new URL('./inference.worker.ts',import.meta.url),{type:'module'})};
        }
        const active = current;
        cancel = () => release(pack);
        signal?.addEventListener('abort',cancel,{once:true});
        const value = await new Promise<T>((done,fail)=>{
          active.reject = fail;
          active.worker.onerror = () => fail(new Error('无法启动本地推理，请检查运行时文件'));
          active.worker.onmessage = event => {
            if (event.data.error) fail(new Error(event.data.error));
            else if ('result' in event.data) done(event.data.result);
            else onEvent?.(event,active.worker);
          };
          active.worker.postMessage({pack,runtime:new URL(runtime,location.href).href,
            storage:service()?{origin:desktopServiceOrigin(),token:token()}:{cache:cacheName(pack)},...payload});
        });
        active.reject = undefined;
        active.worker.onmessage = null;
        resolve(value);
      } catch (e) {
        release(pack);
        reject(e);
      } finally {
        if (pack!=='embedding') speechJobs--;
        signal?.removeEventListener('abort',stop);
        signal?.removeEventListener('abort',cancel);
      }
    };
    queue = queue.then(job,job);
  });
}

/** Loads the speech pack into the worker ahead of time so the next dictation is not delayed. */
export function warm(pack:LocalModelPack) {
  return run<boolean>(pack,{warm:true}).catch(()=>false);
}

export function embed(texts:string[],query:boolean,signal?:AbortSignal) {
  return run<Float32Array[]>('embedding',{texts:texts.map(t=>(query?'query: ':'passage: ')+t)},signal);
}
