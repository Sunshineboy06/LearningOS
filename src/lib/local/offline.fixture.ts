// Test double for the worker's lazy module. Deliberately probe the network guard at both stages.
export const env = {backends:{onnx:{wasm:{}}}};
export async function pipeline(task:string) {
  await self.fetch('https://forbidden.invalid/model').then(()=>{throw Error();},()=>{});
  const probe = async ()=>self.fetch('https://forbidden.invalid/inference').then(()=>{throw Error();},()=>{});
  if (task==='automatic-speech-recognition') return {
    processor:async()=>({input_features:{}}),
    tokenizer:{
      model:{convert_tokens_to_ids:()=>[110,100,102,101,105,106]},
      encode:(text:string)=>Array.from(text,c=>c.charCodeAt(0)),
      decode:(ids:number[])=>String.fromCharCode(...ids)
    },
    model:{async generate({decoder_input_ids:prefix}:{decoder_input_ids:number[]}) {
      await probe();
      const result=prefix.length===1?[102]:Array.from('語音識別',c=>c.charCodeAt(0));
      return {data:BigInt64Array.from([...prefix,...result],BigInt),dispose(){}};
    }}
  };
  return async ()=>{
    await probe();
    return {data:new Float32Array(384),dispose(){}};
  };
}
