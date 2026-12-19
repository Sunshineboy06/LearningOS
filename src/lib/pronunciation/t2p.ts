// English text -> Pronunciada v1 target generator.
// TypeScript port of the PoC's t2p-js-lazy.mjs: lazy dictionary index over gzipped lines,
// LTS fallback for OOV words, and JS ports of Pronunciada's number/abbreviation/connected rules.
import { ZIPA_TOKENS } from './zipa-tokens';

export interface PronunciadaTargetPhone {
  ipa: string;
  nucleus: boolean;
  alts: [string, number][];
  tense: null;
  length: null;
}

export interface PronunciadaTargetSyllable {
  text: string;
  stress: number | null;
  tone: null;
  tone_lexical: null;
  tone_alts: never[];
  phones: PronunciadaTargetPhone[];
}

export interface PronunciadaTargetWord {
  text: string;
  char_span: [number, number];
  syllables: PronunciadaTargetSyllable[];
  alternatives: PronunciadaTargetSyllable[][];
  uncertain: boolean;
  oov: boolean;
}

export interface PronunciadaTarget {
  format: 'pronunciada-target';
  version: 1;
  lang: 'en';
  text: string;
  warnings: string[];
  words: PronunciadaTargetWord[];
}

export interface EnglishTargetGenerator {
  phonesFor(text: string): PronunciadaTarget;
}

export interface EnglishTargetGeneratorInput {
  /** Contents of pronunciada-en-words.json.gz. */
  wordsGz: Uint8Array | ArrayBuffer;
  /** Contents of pronunciada-en-lts.tsv.gz. */
  ltsGz: Uint8Array | ArrayBuffer;
  /** Override the embedded ZIPA token table (mainly for tests). */
  tokens?: readonly string[] | string;
}

type Phone = { ipa: string; nucleus: boolean; alts: [string, number][] };
type Syl = { start: number; end: number; stress: number | null };
type WordEntry = {
  phones: Phone[];
  syls: Syl[];
  alternatives: { phones: Phone[]; syls: Syl[] }[];
  uncertain: boolean;
  oov: boolean;
};
type Word = WordEntry & { text: string; span: [number, number]; items: string[] };
type TokenKind = 'num' | 'word' | 'sym';
type Token = { text: string; span: [number, number]; kind: TokenKind; ordinal: string; num: string };

async function inflateGzip(input: Uint8Array | ArrayBuffer): Promise<Uint8Array> {
  const source = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([source as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  // Node fallback for environments without Web Streams gzip support (e.g. older test runners).
  const specifier = 'node:zlib';
  const zlib = await import(/* @vite-ignore */ specifier) as {
    gunzipSync(data: Uint8Array): Uint8Array;
  };
  return new Uint8Array(zlib.gunzipSync(source));
}

export async function createEnglishTargetGenerator(
  input: EnglishTargetGeneratorInput
): Promise<EnglishTargetGenerator> {
  const [wordsBytes, ltsBytes] = await Promise.all([inflateGzip(input.wordsGz), inflateGzip(input.ltsGz)]);
  const decoder = new TextDecoder();
  const rawLines = decoder.decode(wordsBytes);
  const LINE_START = new Map<string, number>();
  for (let pos = 0; pos < rawLines.length;) {
    const tab = rawLines.indexOf('\t', pos);
    if (tab < 0) break;
    const nl = rawLines.indexOf('\n', tab);
    LINE_START.set(rawLines.slice(pos, tab), tab + 1);
    pos = nl < 0 ? rawLines.length : nl + 1;
  }

  function rawEntry(w: string): unknown[] | null {
    const start = LINE_START.get(w);
    if (start === undefined) return null;
    const end = rawLines.indexOf('\n', start);
    return JSON.parse(rawLines.slice(start, end < 0 ? rawLines.length : end)) as unknown[];
  }

  function hasLex(w: string): boolean {
    return LINE_START.has(w);
  }

  const ltsText = decoder.decode(ltsBytes);
  const LTS = new Map<string, string>();
  for (const line of ltsText.split('\n')) {
    if (!line) continue;
    const tab = line.indexOf('\t');
    if (tab < 0) continue;
    LTS.set(line.slice(0, tab), line.slice(tab + 1));
  }

  const LADDER: [number, number][] = [[0, 0], [0, 1], [1, 1], [1, 2], [2, 2], [2, 3], [3, 3]];
  const VOWELS = new Set('aeiouyæøœɐɑɒɔɘəɛɜɞɤɨɪɯɵɶʉʊʌʏ');
  const P_COMMON = Math.log(0.5), P_MED = Math.log(0.25), P_LOW = Math.log(0.1);
  const tokenList = typeof input.tokens === 'string'
    ? input.tokens.split(/\s+/).filter(Boolean)
    : input.tokens ?? ZIPA_TOKENS;
  const VALID = new Set<string>();
  for (const raw of tokenList) {
    const token = raw.trim().split(/\s+/)[0];
    if (token) VALID.add(token);
  }
  const SPECIAL = new Set(['<blk>', '<sos/eos>', '<unk>', '▁']);
  const SYMS = new Set([...VALID].filter((t) => !SPECIAL.has(t)));

  const LETTERS: Record<string, string> = { a: 'a', b: 'b', c: 'c', d: 'd', e: 'e', f: 'f', g: 'g', h: 'h', i: 'i', j: 'j', k: 'k', l: 'l', m: 'm', n: 'n', o: 'o', p: 'p', q: 'q', r: 'r', s: 's', t: 't', u: 'u', v: 'v', w: 'w', x: 'x', y: 'y', z: 'z' };
  const SYMBOLS: Record<string, string> = { '%': 'percent', '&': 'and', '$': 'dollars', '€': 'euros', '£': 'pounds', '+': 'plus', '=': 'equals', '@': 'at', '°': 'degrees', '§': 'section' };
  const ABBREV: Record<string, string> = { mr: 'mister', mrs: 'missus', ms: 'miz', dr: 'doctor', st: 'saint', vs: 'versus', etc: 'et cetera', jr: 'junior', sr: 'senior', prof: 'professor', mt: 'mount', no: 'number', approx: 'approximately', 'e.g': 'for example', 'i.e': 'that is', km: 'kilometers', kg: 'kilograms', cm: 'centimeters', mm: 'millimeters' };
  const H_WEAK = new Set(['he', 'him', 'his', 'her', 'have', 'has', 'had', 'hers', 'himself', 'herself']);
  const ELIDED: Record<string, string> = { "o'er": 'ɔ1 ɹ', "e'er": 'ɛ1 ɹ', "e'en": 'i1 n', "ta'en": 't eɪ1 n', "th'": 'ð ə', "o'": 'ə', "i'": 'ɪ' };

  function isNucleus(ipa: string): boolean {
    return !!ipa && (VOWELS.has(ipa[0]) || ipa.includes('\u0329'));
  }
  function parsePhone(tok: string): [string, number | null] {
    const last = tok[tok.length - 1];
    if (last === '0' || last === '1' || last === '2') return [tok.slice(0, -1), Number(last)];
    return [tok, null];
  }
  function isValid(ipa: string): boolean {
    return !!ipa && [...ipa].every((c) => SYMS.has(c)) && !'ʰʲʷʼː˞ˠˤ̴̥̩̪̺̃̚'.includes(ipa[0]);
  }
  function foldApos(s: string): string {
    return s.replace(/[’ʼ`´]/g, "'").replace(/[‐‑]/g, '-');
  }
  function normalizeWord(w: string): string {
    w = w.normalize('NFC');
    w = foldApos(w).toLowerCase();
    w = w.replace(/æ/g, 'ae').replace(/œ/g, 'oe');
    return w;
  }
  function isAcronym(s: string): boolean {
    const t = s.replace(/\./g, '');
    return t.length >= 2 && t.length <= 6 && /^[A-Z]+$/.test(t);
  }

  // ---------- numbers (port of Pronunciada numbers.py English subset) ----------
  const EN_ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
  const EN_TENS = '_ _ twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
  const EN_SCALES = '_ thousand million billion trillion quadrillion quintillion sextillion septillion octillion nonillion decillion'.split(' ');
  const EN_ORD: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
  function enBelow1000(n: number): string {
    const h = Math.floor(n / 100), r = n % 100;
    const low = r < 20 ? EN_ONES[r] : EN_TENS[Math.floor(r / 10)] + (r % 10 ? '-' + EN_ONES[r % 10] : '');
    if (!h) return low;
    return EN_ONES[h] + ' hundred' + (r ? ' and ' + low : '');
  }
  function enCardinal(n: number): string {
    if (n < 1000) return enBelow1000(n);
    const k = Math.floor((String(n).length - 1) / 3);
    const c = Math.floor(n / 1000 ** k), r = n % 1000 ** k;
    let s = enBelow1000(c) + ' ' + EN_SCALES[k];
    if (r) s += (r < 100 ? ' and ' : ', ') + enCardinal(r);
    return s;
  }
  function enOrdinal(n: number): string {
    const s = enCardinal(n);
    const cut = Math.max(s.lastIndexOf(' '), s.lastIndexOf('-')) + 1;
    const head = s.slice(0, cut);
    let last = s.slice(cut);
    if (EN_ORD[last]) last = EN_ORD[last];
    else if (last.endsWith('y')) last = last.slice(0, -1) + 'ieth';
    else last += 'th';
    return head + last;
  }
  function enYear(n: number): string {
    if (n >= 10000) return enCardinal(n);
    const high = Math.floor(n / 100), low = n % 100;
    if (!high || (high % 10 === 0 && low < 10)) return enCardinal(n);
    if (!low) return enCardinal(high) + ' hundred';
    return enCardinal(high) + ' ' + (low < 10 ? 'oh-' + EN_ONES[low] : enCardinal(low));
  }
  function numberWords(tok: Token, warnings: string[]): string[] | null {
    let s = String(tok.num || tok.text).replace(/[\u00a0\u202f ]/g, '');
    if (/^\d{1,3}(?:,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
    else if (s.includes('.') && s.includes(',')) s = s.replace(/,/g, '');
    else if (s.includes(',')) s = s.replace(/,/g, '.');
    let out: string;
    try {
      if (s.includes('.')) {
        const [ip, fp] = s.split('.', 2);
        const frac = [...fp].map((d) => enCardinal(Number(d))).join(' ');
        out = `${enCardinal(Number(ip))} point ${frac}`;
      } else {
        const val = Number(s);
        if (tok.ordinal === 's') {
          const base = s.length === 4 ? enYear(val) : enCardinal(val);
          out = base.endsWith('y') ? base.replace(/y$/, 'ies') : base + 's';
        } else if (tok.ordinal) out = enOrdinal(val);
        else if (s.length === 4 && ((val >= 1100 && val <= 1999) || (val >= 2010 && val <= 2099))) out = enYear(val);
        else out = enCardinal(val);
      }
    } catch {
      warnings.push(`number_failed:${tok.text}`);
      return null;
    }
    return out.replace(/,/g, ' ').split(/\s+/).filter(Boolean);
  }

  // ---------- tokenizer (port of _eu_common) ----------
  const APOS = "'’ʼ`´";
  const LETTER = '[^\\W\\d_]';
  const MARK = '\\u0300-\\u036f';
  const WORD = `${LETTER}[${MARK}]*(?:(?:[${APOS}]|[-‐‑]|\\.(?=${LETTER}\\.))?${LETTER}[${MARK}]*)*[${APOS}]?\\.?`;
  const NUM = '\\d+(?:[,.]\\d{3})+(?:[.,]\\d+)?(?![\\d])|\\d+(?:[.,]\\d+)?';
  const ORDS = '(?:st|nd|rd|th|s|\'s)(?![^\\W\\d_])';
  const TOKEN_RE = new RegExp(`(?<num>(?:${NUM}))(?<ord>${ORDS})?|(?<word>${WORD})|(?<sym>[%&$€£+=@§°])`, 'gu');

  function tokenize(text: string): Token[] {
    const toks: Token[] = [];
    for (const m of text.matchAll(TOKEN_RE)) {
      const groups = m.groups!;
      if (groups.num !== undefined) {
        toks.push({ text: m[0], span: [m.index, m.index + m[0].length], kind: 'num', ordinal: groups.ord || '', num: groups.num });
      } else if (groups.word !== undefined) {
        let s = m.index, e = s + m[0].length, w = m[0];
        if (w.endsWith('.')) {
          const core = w.slice(0, -1);
          if (!(core.includes('.') || core.length === 1 || ABBREV[core.toLowerCase()])) { w = core; e -= 1; }
        }
        while (w && (APOS + '-‐‑').includes(w[0])) { w = w.slice(1); s += 1; }
        if (!w) continue;
        toks.push({ text: w, span: [s, e], kind: 'word', ordinal: '', num: '' });
      } else {
        toks.push({ text: m[0], span: [m.index, m.index + m[0].length], kind: 'sym', ordinal: '', num: '' });
      }
    }
    return toks;
  }

  // ---------- LTS for OOV ----------
  function ltsPredict(word: string): string[] {
    const padded = '^' + word + '$';
    const out: string[] = [];
    for (let i = 1; i < padded.length - 1; i++) {
      let res: string | undefined;
      for (let li = LADDER.length - 1; li >= 0; li--) {
        const [k, m] = LADDER[li];
        const key = `${padded.slice(Math.max(0, i - k), i)}|${padded[i]}|${padded.slice(i + 1, i + 1 + m)}`;
        const v = LTS.get(key);
        if (v !== undefined) { res = v; break; }
      }
      if (res) out.push(...res.split('_'));
    }
    return out;
  }

  // ---------- compact dictionary -> internal word objects ----------
  function fromCompact(compactWord: any): WordEntry {
    // compactWord = [syls, alt, uncertain, oov]
    const [sylsRaw, altRaw, uncertain, oov] = compactWord;
    const phones: Phone[] = [];
    const syls: Syl[] = [];
    for (const [stress, phRaw] of sylsRaw) {
      const start = phones.length;
      for (const ph of phRaw) {
        const ipa = ph[0];
        const nucleus = !!ph[1];
        const alts = (ph[2] || []).map(([a, p]: [string, number]) => [a, p] as [string, number]);
        phones.push({ ipa, nucleus, alts: alts.map((x: [string, number]) => [x[0], x[1]] as [string, number]) });
      }
      syls.push({ start, end: phones.length, stress: stress === null ? null : stress });
    }
    const alternatives = (altRaw || []).map((reading: any) => {
      const rPhones: Phone[] = [];
      const rSyls: Syl[] = [];
      for (const [stress, phRaw] of reading) {
        const start = rPhones.length;
        for (const ph of phRaw) {
          const alts = (ph[2] || []).map(([a, p]: [string, number]) => [a, p] as [string, number]);
          rPhones.push({ ipa: ph[0], nucleus: !!ph[1], alts });
        }
        rSyls.push({ start, end: rPhones.length, stress });
      }
      return { phones: rPhones, syls: rSyls };
    });
    return { phones, syls, alternatives, uncertain: !!uncertain, oov: !!oov };
  }

  function lookupLex(w: string): WordEntry | null {
    const raw = rawEntry(w);
    if (raw && raw.length) return raw[0] ? fromCompact(raw[0]) : null;
    return null;
  }

  function addAlt(phone: Phone, ipa: string, prior: number): void {
    ipa = ipa.normalize('NFD');
    if (ipa === phone.ipa || (ipa && !isValid(ipa))) return;
    const i = phone.alts.findIndex((a) => a[0] === ipa);
    if (i >= 0) { if (prior > phone.alts[i][1]) phone.alts[i] = [ipa, prior]; return; }
    phone.alts.push([ipa, Math.min(0, prior)]);
  }
  function rewriteEn(phonesTok: string[]): string[] {
    const out: string[] = [];
    for (let i = 0; i < phonesTok.length; i++) {
      let [ipa, st] = parsePhone(phonesTok[i]);
      if (ipa === 'ʌ') ipa = 'ə';
      else if (ipa === 'ə˞') ipa = 'ɜ˞';
      else if (ipa === 'l' && (i === phonesTok.length - 1 || !isNucleus(parsePhone(phonesTok[i + 1])[0]))) ipa = 'l̴';
      out.push(ipa + (st === null ? '' : String(st)));
    }
    return out;
  }
  function fixStress(phones: string[]): string[] {
    const nuc = phones.map((p, i) => (isNucleus(parsePhone(p)[0]) ? i : -1)).filter((i) => i >= 0);
    if (!nuc.length) return phones;
    const out = [...phones];
    const prim = nuc.filter((i) => parsePhone(out[i])[1] === 1);
    if (!prim.length) out[nuc[0]] = parsePhone(out[nuc[0]])[0] + '1';
    for (const i of prim.slice(1)) out[i] = parsePhone(out[i])[0] + '2';
    return out;
  }
  function oovPron(w: string): string[] | null {
    const raw = ltsPredict(w).filter((p) => p && isValid(parsePhone(p)[0]));
    if (!raw.length) return null;
    return rewriteEn(fixStress(raw));
  }

  function wordFromTokens(
    text: string, span: [number, number], phoneToks: string[], oov: boolean, uncertain: boolean
  ): WordEntry {
    const phones: Phone[] = [];
    const syls: Syl[] = [];
    const parsed = phoneToks.map((t) => {
      const [ipa, st] = parsePhone(t);
      return { ipa, stress: st, nucleus: isNucleus(ipa) };
    });
    let curStart = 0;
    let curStress: number | null = null;
    let started = false;
    for (let i = 0; i < parsed.length; i++) {
      const p = parsed[i];
      if (p.nucleus) {
        if (started) syls.push({ start: curStart, end: i, stress: curStress });
        curStart = started ? i : 0;
        curStress = p.stress === null ? 0 : p.stress;
        started = true;
      }
      phones.push({ ipa: p.ipa, nucleus: p.nucleus, alts: [] });
    }
    if (started) syls.push({ start: curStart, end: phones.length, stress: curStress });
    else if (phones.length) {
      const son: Record<string, number> = { p: 1, t: 1, k: 1, b: 1, d: 1, g: 1, q: 1, c: 1, 'ɟ': 1, 'ʔ': 1, f: 2, v: 2, s: 2, z: 2, 'ʃ': 2, 'ʒ': 2, 'θ': 2, 'ð': 2, x: 2, 'ɣ': 2, 'ç': 2, 'χ': 2, 'ʁ': 2, h: 2, 'ɸ': 2, 'β': 2, 'ɕ': 2, 'ʑ': 2, 'ʂ': 2, 'ʐ': 2, m: 3, n: 3, 'ɲ': 3, 'ŋ': 3, 'ɱ': 3, l: 4, r: 4, 'ɾ': 4, 'ɹ': 4, 'ʎ': 4, 'ɫ': 4, 'ɭ': 4, 'ɻ': 4, 'ʀ': 4, j: 5, w: 5, 'ɥ': 5 };
      let best = 0;
      for (let i = 1; i < phones.length; i++) if ((son[phones[i].ipa[0]] || 2) > (son[phones[best].ipa[0]] || 2)) best = i;
      phones[best].nucleus = true;
      syls.push({ start: 0, end: phones.length, stress: 0 });
    }
    return { phones, syls, alternatives: [], uncertain: !!uncertain, oov: !!oov };
  }

  function finalizeWord(
    word: WordEntry, text: string, span: [number, number], items: string[]
  ): Word {
    if (word.phones.length) {
      const ph = word.phones;
      const stressOf = new Map<number, number | null>();
      for (const sy of word.syls) {
        for (let k = sy.start; k < sy.end; k++) stressOf.set(k, sy.stress);
      }
      for (let k = 0; k < ph.length; k++) {
        const p = ph[k], st = stressOf.get(k);
        if (p.ipa === 'l̴') addAlt(p, 'l', P_COMMON);
        else if (p.ipa === 'l') addAlt(p, 'l̴', P_COMMON);
        else if (p.ipa === 'ɜ˞') addAlt(p, 'ə˞', P_COMMON);
        else if (p.ipa === 'ə' && st) addAlt(p, 'ʌ', P_MED);
        else if (p.ipa === 'ɔ') addAlt(p, 'ɑ', P_MED);
      }
      if (ph.length >= 3 && ph[ph.length - 2].ipa === 'ə' && ['n', 'l̴', 'l', 'm'].includes(ph[ph.length - 1].ipa)
        && !ph[ph.length - 3].nucleus && word.syls[word.syls.length - 1].stress === 0) {
        addAlt(ph[ph.length - 2], '', P_COMMON);
      }
      if (items.length === 1 && items[0].endsWith('ing') && ph.length >= 3 && ph[ph.length - 1].ipa === 'ŋ' && ph[ph.length - 2].ipa === 'ɪ') {
        addAlt(ph[ph.length - 1], 'n', P_LOW);
      }
      for (let k = 1; k < ph.length - 1; k++) {
        if ((ph[k].ipa === 't' || ph[k].ipa === 'd') && (ph[k - 1].nucleus || ['ɹ', 'n'].includes(ph[k - 1].ipa)) && ph[k + 1].nucleus && !stressOf.get(k + 1)) {
          addAlt(ph[k], 'ɾ', P_MED);
          if (ph[k].ipa === 't') addAlt(ph[k], 'd', P_MED);
        }
      }
    }
    return { text, span, phones: word.phones, syls: word.syls, alternatives: word.alternatives, uncertain: word.uncertain, oov: word.oov, items };
  }

  function lookupWord(norm: string, warnings: string[]): WordEntry | null {
    const direct = lookupLex(norm);
    if (direct) return direct;
    if (ELIDED[norm]) {
      const toks = ELIDED[norm].split(' ').map((p) => p);
      return wordFromTokens(norm, [0, norm.length], rewriteEn(toks), false, false);
    }
    if (norm.endsWith("'s") && norm.length > 2) {
      const stem = lookupLex(norm.slice(0, -2));
      if (stem) {
        const lastIpa = parsePhone(stem.phones[stem.phones.length - 1].ipa)[0];
        const suf = ['s', 'z', 'ʃ', 'ʒ', 'tʃ', 'dʒ'].includes(lastIpa) ? ['ɪ', 'z'] : ['p', 't', 'k', 'f', 'θ'].includes(lastIpa) ? ['s'] : ['z'];
        const out: WordEntry = { ...stem, phones: stem.phones.map((p) => ({ ...p, alts: p.alts.map((a) => [...a]) })), syls: stem.syls.map((s) => ({ ...s })), alternatives: [] };
        for (const s of suf) out.phones.push({ ipa: s, nucleus: s === 'ɪ', alts: [] });
        out.syls[out.syls.length - 1].end = out.phones.length;
        return out;
      }
    }
    for (const sep of ['-', "'"]) {
      if (norm.includes(sep)) {
        const parts = norm.split(sep).filter(Boolean);
        if (parts.length > 1 && parts.every((p) => lookupLex(p))) {
          const phones: Phone[] = [], syls: Syl[] = [];
          for (const part of parts) {
            const p = lookupLex(part)!;
            const off = phones.length;
            for (const ph of p.phones) phones.push({ ...ph, alts: ph.alts.map((a) => [...a]) });
            for (const sy of p.syls) syls.push({ start: sy.start + off, end: sy.end + off, stress: sy.stress });
          }
          return { phones, syls, alternatives: [], uncertain: false, oov: false };
        }
      }
    }
    const oov = oovPron(norm);
    if (!oov) return null;
    warnings.push(`oov:${norm}`);
    return wordFromTokens(norm, [0, norm.length], oov, true, true);
  }

  function expandToken(tok: Token, warnings: string[]): string[] | null {
    if (tok.kind === 'num') {
      const ws = numberWords(tok, warnings);
      return ws ? ws.map(normalizeWord) : null;
    }
    if (tok.kind === 'sym') {
      const s = SYMBOLS[tok.text];
      return s ? s.split(' ') : null;
    }
    const t = tok.text;
    const low = normalizeWord(t.replace(/\.$/, ''));
    if (ABBREV[low] && (t.endsWith('.') || !hasLex(low))) return ABBREV[low].split(' ');
    if (isAcronym(t) && (t.includes('.') || !hasLex(low))) {
      return [...t.replace(/\./g, '')].map((ch) => LETTERS[ch.toLowerCase()] || ch.toLowerCase());
    }
    return [low.replace(/\.$/, '')];
  }

  function buildWord(tok: Token, items: string[], warnings: string[]): Word | null {
    if (items.length === 1) {
      const norm = items[0];
      const w = lookupWord(norm, warnings);
      if (!w) { warnings.push(`no_pron:${norm}`); return null; }
      return finalizeWord(w, tok.text, tok.span, items);
    }
    const phones: Phone[] = [], syls: Syl[] = [];
    let oovAny = false;
    for (const item of items) {
      for (const sub of item.split(' ')) {
        const w = lookupWord(sub, warnings);
        if (!w) { warnings.push(`no_pron:${sub}`); continue; }
        if (w.oov) oovAny = true;
        const off = phones.length;
        for (const ph of w.phones) phones.push({ ...ph, alts: [] });
        for (const sy of w.syls) syls.push({ start: sy.start + off, end: sy.end + off, stress: sy.stress });
      }
    }
    if (!phones.length) return null;
    return finalizeWord({ phones, syls, alternatives: [], uncertain: oovAny, oov: oovAny }, tok.text, tok.span, items);
  }

  function connected(words: Word[]): void {
    for (let i = 0; i < words.length; i++) {
      const w = words[i], nxt = words[i + 1];
      const last = w.phones[w.phones.length - 1];
      const beforeV = nxt && nxt.phones[0].nucleus;
      const beforeC = nxt && !nxt.phones[0].nucleus;
      if (['t', 'd'].includes(last.ipa) && w.phones.length > 1 && beforeV && (w.phones[w.phones.length - 2].nucleus || ['ɹ', 'n'].includes(w.phones[w.phones.length - 2].ipa))) {
        addAlt(last, 'ɾ', P_MED);
        if (last.ipa === 't') addAlt(last, 'd', P_MED);
      }
      if (['t', 'd'].includes(last.ipa) && w.phones.length > 1 && !w.phones[w.phones.length - 2].nucleus && w.phones[w.phones.length - 2].ipa !== 'ɹ') {
        addAlt(last, '', beforeC ? P_MED : P_LOW);
      }
      if (last.ipa === 't' && beforeC) addAlt(last, 'ʔ', P_LOW);
      if (i > 0 && w.items.length === 1 && H_WEAK.has(w.items[0]) && w.phones[0].ipa === 'h') addAlt(w.phones[0], '', P_COMMON);
      if (w.items.length === 1 && w.items[0] === 'the' && beforeV) addAlt(w.phones[w.phones.length - 1], 'i', P_COMMON);
    }
  }

  function toTargetJson(text: string, words: Word[], warnings: string[]): PronunciadaTarget {
    return {
      format: 'pronunciada-target', version: 1, lang: 'en', text, warnings,
      words: words.map((w) => ({
        text: w.text, char_span: [w.span[0], w.span[1]],
        syllables: w.syls.map((sy) => ({
          text: '', stress: sy.stress === undefined ? null : sy.stress, tone: null, tone_lexical: null, tone_alts: [],
          phones: w.phones.slice(sy.start, sy.end).map((p) => ({
            ipa: p.ipa, nucleus: !!p.nucleus, alts: p.alts.map(([a, pr]) => [a, +Number(pr).toFixed(6)] as [string, number]), tense: null, length: null
          }))
        })),
        alternatives: w.alternatives.map((reading) => reading.syls.map((sy) => ({
          text: '', stress: sy.stress === undefined ? null : sy.stress, tone: null, tone_lexical: null, tone_alts: [],
          phones: reading.phones.slice(sy.start, sy.end).map((p) => ({
            ipa: p.ipa, nucleus: !!p.nucleus, alts: (p.alts || []).map(([a, pr]) => [a, pr] as [string, number]), tense: null, length: null
          }))
        }))),
        uncertain: !!w.uncertain, oov: !!w.oov
      }))
    };
  }

  function phonesFor(text: string): PronunciadaTarget {
    const warnings: string[] = [];
    const toks = tokenize(text);
    const seen = new Uint8Array(text.length);
    const words: Word[] = [];
    for (const tok of toks) {
      for (let i = tok.span[0]; i < tok.span[1]; i++) seen[i] = 1;
      const items = expandToken(tok, warnings);
      if (!items) { if (tok.kind !== 'sym') warnings.push(`skipped:${tok.text}`); continue; }
      const w = buildWord(tok, items, warnings);
      if (w && w.phones.length) words.push(w);
      else if (tok.kind !== 'sym') warnings.push(`skipped:${tok.text}`);
    }
    for (let i = 0; i < text.length;) {
      if (!seen[i] && /\p{L}/u.test(text[i])) {
        let j = i;
        while (j < text.length && !seen[j] && /\p{L}/u.test(text[j])) j++;
        warnings.push(`skipped:${text.slice(i, j)}`);
        i = j;
      } else i++;
    }
    connected(words);
    const oovSet = new Set(warnings.filter((x) => x.startsWith('oov:')).map((x) => x.slice(4)));
    const mixed = words.some((w) => /\p{Ll}/u.test(w.text));
    for (const w of words) {
      const lower = w.text.toLowerCase();
      const cleaned = lower.replace(/[^\p{L}\p{N}_\s-]/gu, '');
      const oovFlag = oovSet.has(cleaned) || oovSet.has(lower);
      const hasDigit = /\d/.test(w.text);
      const letters = w.text.replace(/[^\p{L}]/gu, '');
      const acronym = mixed && w.text.length > 1 && letters.length > 0 && [...letters].every((c) => /\p{Lu}/u.test(c));
      w.oov = oovFlag;
      w.uncertain = oovFlag || hasDigit || acronym;
    }
    return toTargetJson(text, words, warnings);
  }

  return { phonesFor };
}
