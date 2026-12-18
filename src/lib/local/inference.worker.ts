import { recognizeWindow } from './whisper';
import packs from '../../../server/packs.json';
import { wavSource,nativeDecode,decodedSource,transcribe } from './audio';
import type { LocalModelPack,TranscribeOptions } from '../types';
import type { FeatureExtractionPipeline,AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

interface Job {
  pack: LocalModelPack;
  runtime: string;
  storage: {cache:string} | {origin:string;token:string};
  texts: string[];
  audio: Blob;
  terms?: string[];
  language?: TranscribeOptions['language'];
  warm?: boolean;
}
let asr: AutomaticSpeechRecognitionPipeline;
let extractor: FeatureExtractionPipeline;
const send = (data:unknown) => self.postMessage(data);
const offline = async ():Promise<Response> => { throw new Error('推理期间禁止联网'); };

async function load({pack,runtime,storage}:Job) {
  const {env,pipeline}:typeof import('@huggingface/transformers') = await import(/* @vite-ignore */ runtime);
  const {modelId,files} = packs[pack];
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useBrowserCache = false;
  env.useFS = false;
  env.localModelPath = '/models/';
  const wasm = env.backends.onnx.wasm!;
  wasm.wasmPaths = new URL('/ort/',location.origin).href;
  wasm.numThreads = 1;
  wasm.proxy = false;
  const native = self.fetch.bind(self);
  // During initialization only, translate local model reads to the authenticated loopback
  // service or Cache Storage. No fall-through to the Hub, including for optional files.
  self.fetch = async (input,init) => {
    const url = new URL(input instanceof Request ? input.url : input,location.origin);
    if (url.origin!==location.origin) return offline();
    if (url.pathname==='/ort/ort-wasm-simd-threaded.jsep.wasm') {
      return native(url,{...init,redirect:'error',credentials:'omit'});
    }
    const file = files.find(f=>url.pathname==='/models/'+modelId+'/'+f.name);
    if (!file) return new Response(null,{status:404});
    if ('cache' in storage) {
      return (await (await caches.open(storage.cache)).match('/'+file.name)) ?? new Response(null,{status:404});
    }
    return native(storage.origin+'/api/v1/models/'+pack+'/'+file.name,{
      headers:{Authorization:'Bearer '+storage.token},credentials:'omit',redirect:'error'
    });
  };
  try {
    const options = {device:'wasm',dtype:'q8',local_files_only:true} as const;
    if (pack!=='embedding') {
      asr = await pipeline<'automatic-speech-recognition'>('automatic-speech-recognition',modelId,options);
    } else extractor = await pipeline<'feature-extraction'>('feature-extraction',modelId,options);
  } finally { self.fetch = offline; }
}

async function decode(blob:Blob) {
  if (typeof OfflineAudioContext!=='undefined') return nativeDecode(blob);
  // Chrome and WebView2 expose Web Audio on Window only. Transfer decoded planes back.
  return new Promise<Float32Array[]>((resolve,reject)=>{
    const channel=new MessageChannel();
    channel.port1.onmessage=({data})=>{
      channel.port1.close();
      if (data.error) reject(new Error(data.error));
      else resolve(data.channels);
    };
    (self as unknown as {postMessage:(msg:object,ports:Transferable[])=>void}).postMessage({decode:true},[channel.port2]);
  });
}

self.onmessage = async ({data}:MessageEvent<Job>) => {
  try {
    if (data.warm) {
      if (data.pack!=='embedding' && !asr) await load(data);
      send({result:true});
      return;
    }
    if (data.pack!=='embedding') {
      const wav=await wavSource(data.audio);
      if (!asr) await load(data);
      send({stage:'decoding',done:0,total:wav?.seconds ?? 0});
      const source=wav ?? decodedSource(await decode(data.audio));
      const result=await transcribe(source,data.language,
        (pcm,options,previous)=>recognizeWindow(asr,pcm,options.language,data.terms ?? [],previous),
        (done,total)=>send({stage:'transcribing',done,total}));
      send({result});
      return;
    }
    if (!extractor) await load(data);
    const output = await extractor(data.texts,{pooling:'mean',normalize:true});
    const values = output.data as Float32Array;
    if (values.length!==384*data.texts.length) throw new Error();
    send({result:data.texts.map((_,i)=>values.slice(i*384,(i+1)*384))});
    output.dispose();
  } catch (e) {
    send({error:e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) ? e.message :
      '本地模型加载或推理失败，请检查运行时和功能包是否完整。'});
  }
};
