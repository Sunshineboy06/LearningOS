// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { runInNewContext } from 'node:vm';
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
  it('keeps embedding, replaces legacy Whisper packs with SenseVoiceSmall, and pins pronunciation plus voice packs', () => {
    expect(Object.keys(packs)).toEqual([
      'embedding', 'asr-sensevoice', 'pronunciation-en', 'tts-std-female', 'tts-std-male', 'tts-natural'
    ]);
    expect(packs['asr-base']).toBeUndefined();
    expect(packs['asr-small']).toBeUndefined();
    expect(packs['asr-sensevoice']).toMatchObject({
      modelId: 'csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17',
      revision: '2365baeacb507f821a0c8120fcee3d484dba7a07'
    });
    expect(packs['asr-sensevoice'].files).toHaveLength(2);
    expect(packs['asr-sensevoice'].files.reduce((sum, file) => sum + file.size, 0)).toBe(239549735);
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
    expect(packs['tts-high-en']).toBeUndefined();
    const FEMALE_BASE = 'https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/tts-en-ljspeech-medium-v1/';
    expect(packs['tts-std-female']).toMatchObject({
      modelId: 'learningos-release/tts-en-ljspeech-medium-v1',
      revision: 'tts-en-ljspeech-medium-v1',
      source: 'cnb',
      baseUrl: FEMALE_BASE
    });
    expect(packs['tts-std-female'].files).toEqual([
      { name: 'en_US-ljspeech-medium.onnx', size: 63531379, hash: '6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22' },
      { name: 'en_US-ljspeech-medium.onnx.json', size: 4972, hash: '141d612cc0a95ed7efc1ca936b845c2364967f2e9217c5dbfcf69fc4d6c65860' },
      { name: 'MODEL_CARD', size: 517, hash: 'fbee1529c89d36b3fe76d7e9f3f832dce17f44900a52d76a9bda735654766b4d' },
      { name: 'manifest.json', size: 1119, hash: '17734bbf4973bc45660ebab2e2dfe0b0fdf0b7dd166cea42753a15e0507514a1' }
    ]);
    expect(packs['tts-std-female'].files.reduce((sum, file) => sum + file.size, 0)).toBe(63537987);
    const MALE_BASE = 'https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/tts-en-joe-medium-v1/';
    expect(packs['tts-std-male']).toMatchObject({
      modelId: 'learningos-release/tts-en-joe-medium-v1',
      revision: 'tts-en-joe-medium-v1',
      source: 'cnb',
      baseUrl: MALE_BASE
    });
    expect(packs['tts-std-male'].files).toEqual([
      { name: 'en_US-joe-medium.onnx', size: 63221984, hash: 'abf4b998e34045cbd00eaf050de2de620f81ded6eb8b85a24b022a1c2b3f08d2' },
      { name: 'en_US-joe-medium.onnx.json', size: 6284, hash: '9b91a652090ffa8a49e36569afa9acc8ead2b3a22a950e8e6ca11914f3e85d56' },
      { name: 'MODEL_CARD', size: 423, hash: '4b319248135916e8f5433ce7a9fe5271026b05cb598bab05807b22cb17fd129b' },
      { name: 'manifest.json', size: 1058, hash: 'e16e7a991183be0cc8b6aa695f38d92f5bf4c528271893985cdc8cffd0fb3040' }
    ]);
    expect(packs['tts-std-male'].files.reduce((sum, file) => sum + file.size, 0)).toBe(63229749);
    expect(packs['tts-std-gb-female']).toBeUndefined();
    expect(packs['tts-natural']).toEqual({
      modelId: 'learningos-release/tts-kokoro-natural-v1',
      revision: 'tts-kokoro-natural-v1',
      source: 'cnb',
      baseUrl: 'https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/tts-kokoro-natural-v1/',
      files: [
        { name: 'config.json', size: 44, hash: 'df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f' },
        { name: 'tokenizer.json', size: 3497, hash: '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34' },
        { name: 'tokenizer_config.json', size: 113, hash: 'be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20' },
        { name: 'onnx/model_quantized.onnx', remote: 'model_quantized.onnx', size: 92361116, hash: 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478' },
        { name: 'voices/af_heart.bin', remote: 'af_heart.bin', size: 522240, hash: 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b' },
        { name: 'voices/bf_emma.bin', remote: 'bf_emma.bin', size: 522240, hash: '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73' },
        { name: 'voices/bm_fable.bin', remote: 'bm_fable.bin', size: 522240, hash: 'f889083196807b4adb15e9204252165f503b8d33d3982e681c52443c49d798f1' }
      ]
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
    const FEMALE_BASE = 'https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/tts-en-ljspeech-medium-v1/';
    expect(modelDownloadUrl('tts-std-female', 'en_US-ljspeech-medium.onnx', 'official').href).toBe(FEMALE_BASE + 'en_US-ljspeech-medium.onnx');
    expect(isCnbSource(new URL(FEMALE_BASE + 'en_US-ljspeech-medium.onnx'))).toBe(true);
    expect(isCnbSource(new URL('https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/tts-en-lessac-high-v1/en_US-lessac-high.onnx'))).toBe(false);
    expect(isCnbSource(new URL('https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/tts-en-lessac-medium-v1/en_US-lessac-medium.onnx'))).toBe(false);
    const MALE_BASE = 'https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/tts-en-joe-medium-v1/';
    expect(modelDownloadUrl('tts-std-male', 'en_US-joe-medium.onnx', 'mirror').href).toBe(MALE_BASE + 'en_US-joe-medium.onnx');
    expect(isCnbSource(new URL(MALE_BASE + 'en_US-joe-medium.onnx'))).toBe(true);
    expect(modelDownloadUrl('tts-natural', 'onnx/model_quantized.onnx', 'official').href).toBe(
      'https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/tts-kokoro-natural-v1/model_quantized.onnx'
    );
    expect(modelDownloadUrl('tts-natural', 'voices/af_heart.bin', 'mirror').href).toBe(
      'https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/tts-kokoro-natural-v1/af_heart.bin'
    );
    expect(isCnbSource(modelDownloadUrl('tts-natural', 'onnx/model_quantized.onnx', 'mirror'))).toBe(true);
    expect(isCnbSource(new URL('https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/tts-en-cori-medium-v1/en_GB-cori-medium.onnx'))).toBe(false);
    expect(isCnbSource(new URL('https://cnb.cool/sunshineboy06/other/pronunciation-en-v1/' + name))).toBe(false);
    expect(isCnbSource(new URL('https://cnb.cool.evil.test' + BASE.slice(8) + name))).toBe(false);
    expect(isCnbSource(new URL('http://cnb.cool' + new URL(BASE).pathname + name))).toBe(false);
  });

  it.each([
    ['pronunciation-en-v1', 'pronunciada-model-q4.onnx'],
    ['tts-en-joe-medium-v1', 'en_US-joe-medium.onnx'],
    ['tts-kokoro-natural-v1', 'model_quantized.onnx']
  ])('allows exactly one CNB hop to asset.cnb.cool for %s', async (tag, name) => {
    const initial = new URL(`https://cnb.cool/sunshineboy06/learningos-release/-/releases/download/${tag}/${name}`);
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
        ['cnb.cool', initial.pathname, 'manual'],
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

describe('Piper worker model input', () => {
  const read = name => readFileSync(new URL('../public/tts/' + name, import.meta.url), 'utf8');
  const worker = runInNewContext(read('piper-worker.js') + '\n({ synthesize, modelPhonemeIds })', {
    URL, self: { location: { href: 'http://localhost/tts/piper-worker.js' } }, importScripts() {}
  });

  it('encodes all diphthongs for en_US-joe-medium before inference', async () => {
    const name = 'en_US-joe-medium';
    const config = JSON.parse(read(name + '.onnx.json'));
    const data = { phonemes: [...'aɪaʊɔɪeɪoʊ'], phoneme_ids: [1, 0, 14, 0, 74, 0, 2] };
    const run = vi.fn(async () => ({ output: { data: [0] } }));
    const engine = {
      config, session: { run },
      ort: { Tensor: class { constructor(type, data, dims) { Object.assign(this, { type, data, dims }); } } }
    };
    const synth = runInNewContext(read('piper-worker.js') + `
      resolveEngine = async () => engine;
      phonemize = async () => data;
      synthesize
    `, { URL, self: { location: { href: 'http://localhost/tts/piper-worker.js' } }, importScripts() {}, engine, data });
    await synth('test', 1, name);
    const { input, input_lengths } = run.mock.calls[0][0];
    expect(Array.from(input.data, Number)).toEqual([1, 0, 161, 0, 162, 0, 163, 0, 164, 0, 165, 0, 2]);
    expect(input.dims).toEqual([1, 13]);
    expect(input_lengths.data[0]).toBe(13n);
    expect(worker.modelPhonemeIds({ phonemes: [...'əʊ'] }, config)).toEqual([1, 0, 59, 0, 100, 0, 2]);
    expect(() => worker.modelPhonemeIds({ phoneme_ids: [14] }, config)).toThrow();
  });

  it('uses the longest contiguous match, remaps symbols and pads each mapped phoneme', () => {
    const config = {
      vowel_clusters: [['a', 'b'], ['a', 'b', 'c']],
      phoneme_map: { abc: ['x', 'y'] },
      phoneme_id_map: { '^': [9], _: [8], '$': [7], ab: [6], x: [5, 4], y: [3], a: [2], ' ': [1], b: [0] }
    };
    expect(worker.modelPhonemeIds({ phonemes: [...'abcaba b'] }, config))
      .toEqual([9, 8, 5, 4, 8, 3, 8, 6, 8, 2, 8, 1, 8, 0, 8, 7]);
  });

  it('keeps the original WASM ids for LJSpeech', () => {
    const config = JSON.parse(read('en_US-ljspeech-medium.onnx.json'));
    const ids = [1, 0, 14, 0, 74, 0, 2];
    expect(worker.modelPhonemeIds({ phoneme_ids: ids }, config)).toBe(ids);
  });
});
