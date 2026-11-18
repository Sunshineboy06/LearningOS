import type { DictEntry, LookupResult } from '../types';

// STUB: a fixture covering a few words of the sample article.
// Codex replaces with lazily-loaded ECDICT shards from public/dict/ (built by
// scripts/build-dict.mjs), using ECDICT exchange data plus suffix rules for inflections.

const e = (word: string, phonetic: string, senses: [string, string][], tags: DictEntry['tags'], forms: string[]): DictEntry => ({
  word,
  phonetic,
  senses: senses.map(([pos, meaning]) => ({ pos, meaning })),
  tags,
  collins: 3,
  oxford: false,
  forms: [word, ...forms]
});

const FIXTURE: DictEntry[] = [
  e('glance', 'ɡlɑːns', [['v.', '瞥一眼；匆匆一看'], ['n.', '一瞥']], ['gk', 'cet4', 'ky'], ['glances', 'glanced', 'glancing']),
  e('detour', 'ˈdiːtʊə', [['n.', '绕行的路；弯路'], ['v.', '绕道']], ['cet6', 'ielts'], ['detours', 'detoured']),
  e('vivid', 'ˈvɪvɪd', [['adj.', '生动的；鲜明的']], ['gk', 'cet4', 'cet6', 'ky'], []),
  e('retrieval', 'rɪˈtriːvl', [['n.', '检索；取回；回想']], ['cet6', 'ky', 'toefl'], ['retrievals']),
  e('effortful', 'ˈefətfl', [['adj.', '费力的；需要努力的']], [], []),
  e('consolidate', 'kənˈsɒlɪdeɪt', [['v.', '巩固；加强；合并']], ['cet6', 'ky', 'toefl', 'ielts'], ['consolidates', 'consolidated', 'consolidating']),
  e('interval', 'ˈɪntəvl', [['n.', '间隔；间歇；（时间）间隙']], ['cet4', 'cet6', 'ky'], ['intervals']),
  e('fade', 'feɪd', [['v.', '逐渐消失；褪色']], ['gk', 'cet4', 'ky'], ['fades', 'faded', 'fading']),
  e('encounter', 'ɪnˈkaʊntə', [['v.', '遭遇；偶然碰到'], ['n.', '相遇；邂逅']], ['gk', 'cet4', 'ky', 'toefl'], ['encounters', 'encountered', 'encountering']),
  e('recognise', 'ˈrekəɡnaɪz', [['v.', '认出；承认']], ['gk', 'cet4'], ['recognises', 'recognised', 'recognising', 'recognize', 'recognized']),
  e('desirable', 'dɪˈzaɪərəbl', [['adj.', '可取的；值得拥有的']], ['cet4', 'ky'], []),
  e('anchor', 'ˈæŋkə', [['n.', '锚；依靠'], ['v.', '使固定；锚定']], ['cet4', 'ky'], ['anchors', 'anchored', 'anchoring'])
];

const byForm = new Map<string, DictEntry>();
for (const entry of FIXTURE) for (const f of entry.forms) byForm.set(f, entry);

export async function lookup(word: string): Promise<LookupResult> {
  const lower = word.toLowerCase();
  const entry = byForm.get(lower) ?? null;
  if (!entry) return { query: word, entry: null };
  return { query: word, entry, via: entry.word === lower ? 'exact' : 'inflection' };
}
