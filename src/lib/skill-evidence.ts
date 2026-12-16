import { db } from './db';
import { englishChanged } from './events';
import { localDate } from './study-utils';
import type { Exercise, ExerciseAnswer, SkillDimension, WordSkills } from './types';
import { normalizeText } from './exercises/text';

export function emptySkills(): WordSkills {
  const s = () => ({ level: 'none' as const, evidence: 0, correct: 0 });
  return { read: s(), listen: s(), write: s(), speak: s() };
}

export async function record(term: string, dimension: SkillDimension, correct: boolean, now = Date.now()) {
  const key = term.trim().toLowerCase();
  if (!key) return;
  await db.transaction('rw', db.skillEvidence, async () => {
    const existing = await db.skillEvidence.get(key);
    const skills = existing ?? { ...emptySkills(), term: key, updatedAt: now, firstCorrectDay: {} as Partial<Record<SkillDimension,string>> };
    const state = skills[dimension];
    state.evidence++;
    state.lastAt = skills.updatedAt = now;
    const day = localDate(new Date(now));
    if (correct) {
      state.correct++;
      const first = skills.firstCorrectDay[dimension];
      skills.firstCorrectDay[dimension] = first && first !== day ? 'multiple' : day;
    }
    if (state.level !== 'solid') state.level = state.correct >= 3 && skills.firstCorrectDay[dimension] === 'multiple'
      ? 'solid' : state.correct ? 'working' : 'seen';
    await db.skillEvidence.put(skills);
  });
  englishChanged.emit();
}

// Keep exact headwords ahead of ambiguous inflections.
async function wordForms() {
  const forms = new Map<string, string>();
  for (const row of await db.words.toArray()) {
    forms.set(row.word, row.word);
    for (const surface of row.entry.forms ?? []) {
      const key = surface.toLowerCase();
      if (!forms.has(key)) forms.set(key, row.word);
    }
  }
  return forms;
}

function tokens(text: string) {
  return text.toLowerCase().match(/[a-z]+(?:['-][a-z]+)*/g) ?? [];
}

export async function usedWords(text: string) {
  const forms = await wordForms();
  const used = new Set(tokens(text).flatMap(word => forms.get(word) ?? []));
  const normalized = text.toLowerCase().replace(/\s+/g, ' ');
  for (const {textLower, deletedAt} of await db.expressions.toArray()) {
    if (deletedAt !== undefined) continue;
    const literal = textLower.replace(/\s+/g, ' ').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp('(?:^|[^a-z0-9])' + literal + '(?=$|[^a-z0-9])').test(normalized)) used.add(textLower);
  }
  return [...used];
}

export async function exerciseEvidence(ex: Exercise, answer: ExerciseAnswer, correct?: boolean) {
  if (correct === undefined || !['gapfill', 'matching', 'choice', 'dictation'].includes(ex.kind)) return;
  const forms = await wordForms();
  const parts = Array.isArray(answer) ? answer : [];
  const targets: [string, boolean][] = [];
  if (ex.kind === 'gapfill') ex.blanks.forEach((b,i) => targets.push([b.answer,
    normalizeText(String(parts[i] ?? '')) === normalizeText(b.answer)]));
  if (ex.kind === 'matching') ex.left.forEach((word,i) => targets.push([word, parts[i] === ex.answer[i]]));
  if (ex.kind === 'choice') targets.push([ex.options[ex.answer], correct]);
  if (ex.kind === 'dictation') {
    const actual = new Set(tokens(String(answer)));
    for (const word of new Set(tokens(ex.answer))) targets.push([word, actual.has(word)]);
  }
  for (const [term, ok] of targets) {
    const key = forms.get(term?.trim().toLowerCase());
    if (key) await record(key, 'read', ok);
  }
}
