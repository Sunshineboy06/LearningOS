import { expect,it,vi } from 'vitest';
import { env } from './offline.fixture';

it('locks worker fetch during inference and blocks external requests even while initializing',async()=>{
  const postMessage=vi.fn(), fetch=vi.fn();
  const worker={postMessage,fetch,onmessage:async (_event:unknown)=>{}};
  vi.stubGlobal('self',worker);
  try {
    await import('./inference.worker');
    await worker.onmessage({data:{pack:'embedding',texts:['query: 本地问题'],storage:{cache:'test'},runtime:'./offline.fixture.ts'}});
    expect(postMessage).toHaveBeenCalledWith({result:[expect.any(Float32Array)]});
    expect(env).toMatchObject({allowRemoteModels:false,backends:{onnx:{wasm:{wasmPaths:location.origin+'/ort/'}}}});
    expect(fetch).not.toHaveBeenCalled();
    await expect(worker.fetch('/anywhere')).rejects.toThrow('禁止联网');

    const wav=new Uint8Array(44+32000);
    const view=new DataView(wav.buffer);
    for (const [i,text] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']] as const) wav.set(new TextEncoder().encode(text),i);
    view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
    view.setUint32(24,16000,true); view.setUint16(34,16,true); view.setUint32(40,32000,true);
    wav.fill(32,44);
    worker.fetch=fetch;
    await worker.onmessage({data:{pack:'asr-base',audio:new Blob([wav]),storage:{cache:'test'},runtime:'./offline.fixture.ts'}});
    expect(postMessage).toHaveBeenLastCalledWith({result:'[00:00] 语音识别'});
    await worker.onmessage({data:{pack:'asr-base',warm:true,storage:{cache:'test'},runtime:'./offline.fixture.ts'}});
    expect(postMessage).toHaveBeenLastCalledWith({result:true});
    expect(fetch).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});
