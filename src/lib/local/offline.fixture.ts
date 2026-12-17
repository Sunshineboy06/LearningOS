// Test double for the worker's lazy module. Deliberately probe the network guard at both stages.
export const env = {backends:{onnx:{wasm:{}}}};
export async function pipeline(task:string) {
  await self.fetch('https://forbidden.invalid/model').then(()=>{throw Error();},()=>{});
  return async ()=>{
    await self.fetch('https://forbidden.invalid/inference').then(()=>{throw Error();},()=>{});
    if (task==='automatic-speech-recognition') return {text:'语音识别'};
    return {data:new Float32Array(384),dispose(){}};
  };
}
