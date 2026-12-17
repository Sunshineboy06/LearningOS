import { db } from '../db';
import { api } from '../storage/api';
import { service } from './packs';

type Row = {id:string;value:Float32Array};
type Wire = {id:string;value:string};
const post = <T>(body:unknown) => api<T>('/vectors',{method:'POST',body:JSON.stringify(body)});

export async function readVectors():Promise<Map<string,Float32Array>> {
  const result = new Map<string,Float32Array>();
  if (!service()) {
    await db.semanticVectors.each(({id,value})=>{result.set(id,value);});
  } else {
    let after = '';
    for (;;) {
      const rows = await post<Wire[]>({after});
      for (const {id,value} of rows) {
        const bytes = Uint8Array.from(atob(value), c=>c.charCodeAt(0));
        result.set(id,new Float32Array(bytes.buffer));
        after = id;
      }
      if (rows.length<256) break;
    }
  }
  return result;
}

export async function writeVectors(put:Row[],drop:string[]=[]) {
  if (!service()) {
    await db.transaction('rw', db.semanticVectors, async ()=>{
      if (drop.length) await db.semanticVectors.bulkDelete(drop);
      if (put.length) await db.semanticVectors.bulkPut(put);
    });
  } else {
    const rows = put.map(({id,value})=>({id,value:btoa(String.fromCharCode(...new Uint8Array(value.buffer,value.byteOffset,value.byteLength)))}));
    for (let i=0;i<drop.length || i===0;i+=10000) {
      await post({put:i===0?rows:[],drop:drop.slice(i,i+10000)});
    }
  }
}
