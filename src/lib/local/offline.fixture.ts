// Test double for the embedding worker's lazy module. Deliberately probe the network guard at both stages.
export const env = {backends:{onnx:{wasm:{}}}};
export async function pipeline() {
  await self.fetch('https://forbidden.invalid/model').then(()=>{throw Error();},()=>{});
  const probe = async ()=>self.fetch('https://forbidden.invalid/inference').then(()=>{throw Error();},()=>{});
  return async ()=>{
    await probe();
    return {data:new Float32Array(384),dispose(){}};
  };
}
