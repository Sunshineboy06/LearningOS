// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { download, isCnbSource, modelDownloadUrl } from '../server/models.mjs';

const packs = JSON.parse(readFileSync(new URL('../server/packs.json', import.meta.url), 'utf8'));
const BASE = 'https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/pronunciation-en-v1/';

const EXPECTED_FILES = [
  ['pronunciada-model-q4.onnx', 52323977, 'b1daf6225cd93a792c7ea2b7159eb8fed11945a38a0af4deaabea06884228308'],
  ['pronunciada-en.bin', 9588704, '06974b2e2d5bee60c047f6360fe2d5c4368c9d0f8a9111425839dffd695cd283'],
  ['pronunciada-module.wasm', 13202365, '1f1dfe6722468f86c09067c6fe96bc53b147101fb12d3d150b142b39932bdc9a'],
  ['pronunciada-en-words.json.gz', 1134347, '0c629e9065ac0ea352a4170e3755c5a6f1fe005ea54966b540215b9ffc46f874'],
  ['pronunciada-en-lts.tsv.gz', 88142, 'a45806e22f85617cfc6813a10bb8c360a6dd053d9fe1dd2660f8062650171cec'],
  ['pronunciada-LICENSE.txt', 11358, 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'],
  ['pronunciada-NOTICE.txt', 5638, 'fed5b24f2cb0cf394f7021e6461ef03a5c16b5672990cb94b40d163f9ccdcec5'],
  ['pronunciada-lex-LICENSE.txt', 3208, '7b354bbe02686386593a4f5bfe72e9968ac6c17d987011f9cb767d7221649638'],
  ['pronunciada-lex-SOURCES-eu.txt', 1572, 'cac4ab6de21e5993a0326002ace499d5967853cbfdc5f57b8a5948f22aa58dd7'],
  ['manifest.json', 2669, '3c2877760b2c9be962a63baa395d2bf2e612bdb02191856f1c729d5470e63606']
];

describe('pronunciation-en pack manifest and CNB downloads', () => {
  it('keeps the three existing packs and pins all ten pronunciation files', () => {
    expect(Object.keys(packs)).toEqual(['embedding', 'asr-base', 'asr-small', 'pronunciation-en']);
    const pack = packs['pronunciation-en'];
    expect(pack).toMatchObject({
      modelId: 'learningos-release/pronunciation-en-v1',
      revision: 'pronunciation-en-v1',
      source: 'cnb',
      baseUrl: BASE
    });
    expect(pack.files).toHaveLength(10);
    expect(pack.files.reduce((sum, file) => sum + file.size, 0)).toBe(76361980);
    pack.files.forEach((file, index) => {
      const [name, size, hash] = EXPECTED_FILES[index];
      expect(file).toEqual({ name, size, hash });
      expect(file.hash).toMatch(/^[0-9a-f]{64}$/);
    });
  });

  it('builds CNB URLs ignoring source and keeps HF URLs unchanged', () => {
    const name = 'pronunciada-model-q4.onnx';
    expect(modelDownloadUrl('pronunciation-en', name, 'official').href).toBe(BASE + name);
    expect(modelDownloadUrl('pronunciation-en', name, 'mirror').href).toBe(BASE + name);
    expect(modelDownloadUrl('embedding', 'config.json', 'mirror').href)
      .toBe('https://hf-mirror.com/Xenova/multilingual-e5-small/resolve/761b726dd34fb83930e26aab4e9ac3899aa1fa78/config.json');
    expect(modelDownloadUrl('embedding', 'config.json', 'official').href)
      .toBe('https://huggingface.co/Xenova/multilingual-e5-small/resolve/761b726dd34fb83930e26aab4e9ac3899aa1fa78/config.json');
    expect(isCnbSource(new URL(BASE + name))).toBe(true);
    expect(isCnbSource(new URL('https://cnb.cool/sunshineboy06/other/pronunciation-en-v1/' + name))).toBe(false);
    expect(isCnbSource(new URL('https://cnb.cool.evil.test' + BASE.slice(8) + name))).toBe(false);
    expect(isCnbSource(new URL('http://cnb.cool' + new URL(BASE).pathname + name))).toBe(false);
  });

  it('allows exactly one CNB hop to asset.cnb.cool with the release asset path', async () => {
    const initial = new URL(BASE + 'pronunciada-model-q4.onnx');
    const calls = [];
    const mock = vi.fn(async (target, init) => {
      calls.push([target.hostname, target.pathname, init.redirect]);
      if (target.hostname === 'cnb.cool') {
        return Response.redirect('https://asset.cnb.cool/assets/t/Abc123?sign=1', 302);
      }
      if (target.hostname === 'asset.cnb.cool') return new Response('payload');
      throw new Error('unexpected host');
    });
    vi.stubGlobal('fetch', mock);
    try {
      expect(await new Response(await download(initial, undefined, true)).text()).toBe('payload');
      expect(calls).toEqual([
        ['cnb.cool', '/sunshineboy06/learningos-release/-/releases/download/pronunciation-en-v1/pronunciada-model-q4.onnx', 'manual'],
        ['asset.cnb.cool', '/assets/t/Abc123', 'manual']
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('supports Range responses after the CNB asset redirect', async () => {
    const ranges = [];
    const mock = vi.fn(async (target, init) => {
      if (target.hostname === 'cnb.cool') return Response.redirect('https://asset.cnb.cool/assets/t/Abc123', 302);
      ranges.push(new Headers(init.headers).get('range'));
      return new Response('tail', { status: 206, headers: { 'content-range': 'bytes 10-13/14' } });
    });
    vi.stubGlobal('fetch', mock);
    try {
      const body = await download(new URL(BASE + 'pronunciada-en.bin'), undefined, true, {}, 10);
      expect(await new Response(body).text()).toBe('tail');
      expect(ranges).toEqual(['bytes=10-']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects non-whitelisted CNB redirects, bad asset paths and second hops', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.redirect('https://evil.test/assets/t/Abc123', 302)));
    try {
      await expect(download(new URL(BASE + 'manifest.json'), undefined, true)).rejects.toThrow('未获允许');
    } finally {
      vi.unstubAllGlobals();
    }

    vi.stubGlobal('fetch', vi.fn(async () => Response.redirect('https://asset.cnb.cool/assets/t/wrong-path', 302)));
    try {
      await expect(download(new URL(BASE + 'manifest.json'), undefined, true)).rejects.toThrow('未获允许');
    } finally {
      vi.unstubAllGlobals();
    }

    let hops = 0;
    vi.stubGlobal('fetch', vi.fn(async (target) => {
      hops++;
      if (target.hostname === 'cnb.cool') return Response.redirect('https://asset.cnb.cool/assets/t/Abc123', 302);
      return Response.redirect('https://asset.cnb.cool/assets/t/Other456', 302);
    }));
    try {
      await expect(download(new URL(BASE + 'manifest.json'), undefined, true)).rejects.toThrow('再次跳转');
      expect(hops).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }

    vi.stubGlobal('fetch', vi.fn(async (target) => {
      if (target.hostname === 'huggingface.co') return Response.redirect('https://asset.cnb.cool/assets/t/Abc123', 302);
      return new Response('unexpected');
    }));
    try {
      await expect(download(new URL('https://huggingface.co/file'), undefined, false)).rejects.toThrow('未获允许');
    } finally {
      vi.unstubAllGlobals();
    }

    vi.stubGlobal('fetch', vi.fn(async () => Response.redirect(BASE + 'other', 302)));
    try {
      await expect(download(new URL(BASE + 'manifest.json'), undefined, true)).rejects.toThrow('未获允许');
    } finally {
      vi.unstubAllGlobals();
    }

    vi.stubGlobal('fetch', vi.fn(async () => Response.redirect('https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/pronunciation-en-v1/other', 302)));
    try {
      await expect(download(new URL('https://huggingface.co/file'), undefined, false)).rejects.toThrow('未获允许');
    } finally {
      vi.unstubAllGlobals();
    }

    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
      await expect(download(new URL('https://cnb.cool/sunshineboy06/other/file'), undefined, true)).rejects.toThrow('未获允许');
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
