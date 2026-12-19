import { beforeAll, describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import fixture from './t2p.fixture.json';
import { createEnglishTargetGenerator, type EnglishTargetGenerator, type PronunciadaTarget } from './t2p';

interface Fixture {
  sentences: string[];
  words: string[];
  lts: string[];
  expectations: Record<string, PronunciadaTarget>;
}

const data = fixture as unknown as Fixture;
let generator: EnglishTargetGenerator;

beforeAll(async () => {
  generator = await createEnglishTargetGenerator({
    wordsGz: gzipSync(Buffer.from(data.words.join('\n'))),
    ltsGz: gzipSync(Buffer.from(data.lts.join('\n')))
  });
});

function phoneText(target: PronunciadaTarget, wordText: string): string {
  const word = target.words.find((item) => item.text === wordText);
  return word
    ? word.syllables.flatMap((syllable) => syllable.phones.map((phone) => phone.ipa)).join('')
    : '';
}

describe('English T2P target generator', () => {
  it('matches the prototype fixture for every recorded sentence', () => {
    for (const sentence of data.sentences) {
      expect(generator.phonesFor(sentence)).toEqual(data.expectations[sentence]);
    }
  });

  it('handles ordinary sentences and preserves target structure', () => {
    const target = generator.phonesFor('It was good for me');
    expect(target).toMatchObject({ format: 'pronunciada-target', version: 1, lang: 'en' });
    expect(target.warnings).toEqual([]);
    expect(target.words.map((word) => word.text)).toEqual(['It', 'was', 'good', 'for', 'me']);
    expect(target.words[0].char_span).toEqual([0, 2]);
    expect(target.words.every((word) => !word.oov && !word.uncertain)).toBe(true);
    expect(phoneText(target, 'It')).toBe('ɪt');
    expect(phoneText(target, 'good')).toBe('gʊd');
    expect(target.words[2].syllables[0].phones.some((phone) => phone.alts.length > 0)).toBe(true);
  });

  it('expands numbers, years, money, ordinals and abbreviations', () => {
    const sentence = 'In 2024, Dr. Smith paid $12.50 for 3.14 kilograms at 9:30 a.m.';
    const target = generator.phonesFor(sentence);
    expect(target.words.map((word) => word.text)).toEqual([
      'In', '2024', 'Dr.', 'Smith', 'paid', '$', '12.50', 'for', '3.14', 'kilograms', 'at', '9', '30', 'a.m.'
    ]);
    expect(phoneText(target, '2024')).toBe('twɛntitwɛntifɔɹ');
    expect(phoneText(target, 'Dr.')).toBe('dɑktɜ˞');
    expect(phoneText(target, '$')).toBe('dɑlɜ˞z');
    expect(phoneText(target, '12.50')).toBe('twɛl̴vpɔɪntfaɪvzɪɹoʊ');
    expect(phoneText(target, '3.14')).toBe('θɹipɔɪntwənfɔɹ');
    expect(phoneText(target, '30')).toBe('θɜ˞di');
    expect(target.warnings).toContain('oov:a.m');
    expect(target.words.find((word) => word.text === '2024')?.uncertain).toBe(true);

    const ordinal = generator.phonesFor('Zyxwvut and Kovalchuk discussed the 3rd annual conference on AI.');
    expect(phoneText(ordinal, '3rd')).toContain('θɜ˞d');
    expect(ordinal.words.find((word) => word.text === 'AI')?.uncertain).toBe(true);
  });

  it('handles hyphens, possessives, degree/currency symbols and OOV fallbacks', () => {
    const hyphen = generator.phonesFor("It's 21°C today; we'll meet at 6:45 p.m. outside the well-known library.");
    expect(phoneText(hyphen, 'well-known')).toBe('wɛl̴noʊn');
    expect(phoneText(hyphen, "It's")).toBe('ɪts');
    expect(phoneText(hyphen, '°')).toBe('dɪgɹiz');
    expect(hyphen.warnings).toContain('oov:p.m');

    const price = generator.phonesFor('The price rose from $19.99 to £25.50, a 27.5% increase.');
    expect(phoneText(price, '£')).toBe('paʊndz');
    expect(phoneText(price, '%')).toBe('pɜ˞sɛnt');
    expect(phoneText(price, '27.5')).toBe('twɛntisɛvənpɔɪntfaɪv');

    const oov = generator.phonesFor('Zyxwvut and Kovalchuk discussed the 3rd annual conference on AI.');
    expect(oov.warnings).toEqual(['oov:zyxwvut', 'oov:kovalchuk']);
    const zyx = oov.words.find((word) => word.text === 'Zyxwvut');
    expect(zyx).toMatchObject({ oov: true, uncertain: true });
    expect(phoneText(oov, 'Zyxwvut')).toBeTruthy();

    const possessive = generator.phonesFor("Could you read pages 110-125 and summarize chapter 3 for Monday's class?");
    expect(phoneText(possessive, "Monday's")).toBe('məndiz');
    expect(phoneText(possessive, '110')).toContain('həndɹəd');
    expect(phoneText(possessive, '125')).toContain('həndɹəd');
  });
});
