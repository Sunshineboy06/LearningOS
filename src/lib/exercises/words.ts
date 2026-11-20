import { lookup } from '../dict';
import type { Article, Block, Exercise, ExerciseKind, SavedWord } from '../types';
import { listSavedWords } from '../words';
import { isPracticeSentence, normalizeText, sentencesIn } from './text';

const SURFACE = /[A-Za-z]+(?:['‘’‐‑-][A-Za-z]+)*/g;
const MAX_QUESTIONS = 12;

type Hit = { sentence: string; surface: string; start: number };
type SavedMatch = { word: SavedWord; first: Hit; inSentences: Hit[] };

export function isProse(block: Block): boolean {
  return block.type === 'p' || block.type === 'li' || block.type === 'quote';
}

export async function savedMatches(article: Article): Promise<SavedMatch[]> {
  const byForm = new Map<string, SavedWord[]>();
  for (const word of await listSavedWords()) {
    for (const form of new Set([word.word, ...word.entry.forms].map(normalizeText))) {
      const entries = byForm.get(form) ?? [];
      entries.push(word);
      byForm.set(form, entries);
    }
  }
  if (!byForm.size) return [];

  const matches = new Map<string, SavedMatch>();
  for (const block of article.blocks) {
    for (const sentence of sentencesIn(block.text)) {
      const complete = isProse(block) && isPracticeSentence(sentence);
      for (const token of sentence.matchAll(SURFACE)) {
        for (const word of byForm.get(normalizeText(token[0])) ?? []) {
          const hit = { sentence, surface: token[0], start: token.index };
          let match = matches.get(word.word);
          if (!match) {
            match = { word, first: hit, inSentences: [] };
            matches.set(word.word, match);
          }
          if (complete && match.inSentences.length < MAX_QUESTIONS &&
              !match.inSentences.some((previous) => previous.sentence === sentence)) {
            match.inSentences.push(hit);
          }
        }
      }
    }
  }
  return [...matches.values()];
}

async function dictionaryGloss(word: SavedWord): Promise<string | undefined> {
  const { entry } = await lookup(word.entry.word);
  const firstMeaning = (source: SavedWord['entry']) => source.senses.find(({ meaning }) => meaning.trim())?.meaning.trim();
  return (entry && firstMeaning(entry)) || firstMeaning(word.entry);
}

type VocabItem = Extract<Exercise, { kind: 'vocab' }>['items'][number];
type WordQuestion = { [K in ExerciseKind]: Omit<Extract<Exercise, { kind: K }>, 'id'> }[ExerciseKind];

export async function wordExercises(matches: SavedMatch[], kinds: ExerciseKind[], count: number): Promise<Exercise[]> {
  const questions = new Map<ExerciseKind, WordQuestion[]>();
  const hitGroups = matches.map((match) => match.inSentences);
  const hits = [];
  // Interleave words before returning to a second context for any one word.
  for (let index = 0; index < MAX_QUESTIONS; index++) {
    for (const group of hitGroups) {
      if (group[index]) hits.push(group[index]);
    }
  }
  if (kinds.includes('gapfill') && hits.length) {
    const masks = new Map<string, Hit>();
    for (const hit of hits) {
      const masked = hit.sentence.slice(0, hit.start) + '{{1}}' + hit.sentence.slice(hit.start + hit.surface.length);
      masks.set(masked, hit);
      if (masks.size === MAX_QUESTIONS) break;
    }
    questions.set('gapfill', Array.from(masks, ([text, hit]) => ({
      kind: 'gapfill', prompt: '根据原句填入收藏词。', text, blanks: [{ answer: hit.surface }]
    })));
  }
  if (kinds.includes('dictation') && hits.length) {
    const sentences = [...new Set(hits.map((hit) => hit.sentence))].slice(0, MAX_QUESTIONS);
    questions.set('dictation', sentences.map((answer) => ({ kind: 'dictation', prompt: '听写包含收藏词的原句。', answer })));
  }

  let vocab: VocabItem[] = [];
  if (kinds.includes('matching') || kinds.includes('vocab')) {
    const entries = await Promise.all(matches.slice(0, MAX_QUESTIONS).map(async (match): Promise<VocabItem | undefined> => {
      const gloss = await dictionaryGloss(match.word);
      if (gloss) return { word: match.word.entry.word, gloss, sentence: (match.inSentences[0] ?? match.first).sentence };
    }));
    vocab = entries.filter((entry) => entry !== undefined);
  }
  if (kinds.includes('matching')) {
    const entries = [...new Map(vocab.map((item) => [normalizeText(item.gloss), item])).values()];
    if (entries.length >= 2) {
      questions.set('matching', entries.map((_, start) => {
        const group = Array.from({ length: Math.min(4, entries.length) }, (_, offset) => entries[(start + offset) % entries.length]);
        const left = group.map((entry) => entry.word);
        const right = group.map((entry) => entry.gloss).reverse();
        return {
          kind: 'matching', prompt: '为收藏词配对中文释义。', left, right,
          answer: group.map((entry) => right.indexOf(entry.gloss))
        };
      }));
    }
  }

  const gradedKinds = kinds.filter((kind) => questions.has(kind));
  const exercises: WordQuestion[] = [];
  for (const repeat of [false, true]) {
    for (let index = 0; gradedKinds.length && exercises.length < count && index < count; index++) {
      for (const kind of gradedKinds) {
        const pool = questions.get(kind)!;
        const question = pool[repeat ? index % pool.length : index];
        if (question) exercises.push(question);
        if (exercises.length === count) break;
      }
    }
  }
  if (kinds.includes('vocab') && vocab.length) {
    exercises.push({ kind: 'vocab', prompt: '复习本文中的收藏词。', items: vocab });
  }
  return exercises.map((exercise, index) => ({ ...exercise, id: String(index + 1) }));
}
