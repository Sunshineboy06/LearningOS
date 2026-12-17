import { afterEach, expect, it, vi } from 'vitest';
import { installLocalModel,listLocalModels,onLocalModelsChanged,setModelDownloadSource } from '../local-ai';
import { embed,release } from './runner';

afterEach(()=>{
  localStorage.clear();
  vi.unstubAllGlobals();
});
it('never downloads in the background, rejects untrusted redirects and cleans failed browser installs',async()=>{
  vi.stubGlobal('Worker',class {});
  const remove=vi.fn();
  vi.stubGlobal('caches',{has:async()=>false,open:async()=>({}),delete:remove});
  vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new TypeError('CORS')));
  const update=vi.fn(),off=onLocalModelsChanged(update);
  expect((await listLocalModels())[0].state).toBe('not-installed');
  expect(fetch).not.toHaveBeenCalled();
  await expect(installLocalModel('embedding')).rejects.toThrow('跨域');
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/hf-mirror\.com\/Xenova\//),expect.objectContaining({redirect:'error'}));
  expect(remove).toHaveBeenCalledTimes(1);
  expect((await listLocalModels())[0].state).toBe('failed');
  setModelDownloadSource('official');
  await expect(installLocalModel('embedding')).rejects.toThrow('网络');
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/huggingface\.co\//),expect.anything());
  expect(update).toHaveBeenCalled();
  off();
});
it('passes E5 prefixes, terminates on abort and never sends text to fetch',async()=>{
  vi.stubGlobal('fetch',vi.fn(()=>{throw Error();}));
  const terminate=vi.fn(),post=vi.fn();
  vi.stubGlobal('Worker',class {
    terminate=terminate;
    onmessage?: (event:unknown)=>void;
    postMessage(data:unknown) {
      post(data);
      if (post.mock.calls.length<3) this.onmessage?.({data:{result:[]}});
    }
  });
  await embed(['原文'],false);
  await embed(['问题'],true);
  expect(post.mock.calls.map(([msg])=>msg.texts)).toEqual([['passage: 原文'],['query: 问题']]);
  const c=new AbortController();
  const pending=embed(['stop'],true,c.signal);
  await vi.waitFor(()=>expect(post).toHaveBeenCalledTimes(3));
  c.abort();
  await expect(pending).rejects.toMatchObject({name:'AbortError'});
  expect(terminate).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
  release('embedding');
});
