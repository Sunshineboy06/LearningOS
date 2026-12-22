import type {
  EnglishCoachLevel,
  EnglishErrorProfile,
  Expression,
  ListeningProgress,
  ListeningStage,
  SkillDimension,
  SpeakingFocus,
  SpeakingPromptOptions,
  SpeakingReview,
  WordSkills,
  WritingAttempt,
  WritingTaskKind
} from './types';
import { englishChanged as changed } from './events';

export const onEnglishChanged = changed.subscribe;
export const LISTENING_STAGES: readonly ListeningStage[] = ['blind', 'en_sub', 'bilingual', 'intensive', 'shadow'];

export interface GradeWritingInput {
  kind: WritingTaskKind;
  level: 'cet4' | 'cet6';
  /** Extended practice level (e.g. ielts / toefl / general). Falls back to `level`. */
  band?: EnglishCoachLevel;
  /** Extended style (e.g. free_writing for emails/general essays instead of CET templates). */
  taskStyle?: 'cet_writing' | 'zh_to_en' | 'free_writing';
  prompt: string;
  source?: string;
  text: string;
  /** zh_to_en from an article: the original English sentence(s), used as a loose reference. */
  reference?: string;
}

export interface SaveExpressionInput {
  text: string;
  meaning?: string;
  example?: string;
  source: Expression['source'];
  sourceId?: string;
}

export interface SaveSpeakingReviewInput {
  articleId?: string;
  focus: SpeakingFocus;
  prompt: string;
  transcript: string;
}

export async function getListeningProgress(articleId: string): Promise<ListeningProgress> {
  return (await import('./english-store')).getListeningProgress(articleId);
}

export async function setListeningStage(articleId: string, stage: ListeningStage): Promise<ListeningProgress> {
  return (await import('./english-store')).setListeningStage(articleId, stage);
}

export async function toggleHardSentence(articleId: string, blockIndex: number): Promise<ListeningProgress> {
  return (await import('./english-store')).toggleHardSentence(articleId, blockIndex);
}

export async function gradeWriting(input: GradeWritingInput, signal?: AbortSignal): Promise<WritingAttempt> {
  return (await import('./english-store')).gradeWriting(input, signal);
}

export async function listWritingAttempts(kind?: WritingTaskKind): Promise<WritingAttempt[]> {
  return (await import('./english-store')).listWritingAttempts(kind);
}

export async function deleteWritingAttempt(id: string): Promise<void> {
  return (await import('./english-store')).deleteWritingAttempt(id);
}

export async function getEnglishErrorProfile(): Promise<EnglishErrorProfile> {
  return (await import('./english-store')).getEnglishErrorProfile();
}

export async function listExpressions(query?: string): Promise<Expression[]> {
  return (await import('./english-store')).listExpressions(query);
}

export async function saveExpression(input: SaveExpressionInput): Promise<Expression> {
  return (await import('./english-store')).saveExpression(input);
}

export async function deleteExpression(id: string): Promise<void> {
  return (await import('./english-store')).deleteExpression(id);
}

export async function recordSkillEvidence(term: string, dimension: SkillDimension, correct: boolean): Promise<void> {
  return (await import('./english-store')).recordSkillEvidence(term, dimension, correct);
}

export async function getWordSkills(term: string): Promise<WordSkills> {
  return (await import('./english-store')).getWordSkills(term);
}

export async function buildSpeakingPrompt(opts: SpeakingPromptOptions): Promise<string> {
  return (await import('./english-store')).buildSpeakingPrompt(opts);
}

export async function saveSpeakingReview(input: SaveSpeakingReviewInput): Promise<SpeakingReview> {
  return (await import('./english-store')).saveSpeakingReview(input);
}

export async function reviewSpeaking(id: string, signal?: AbortSignal): Promise<SpeakingReview> {
  return (await import('./english-store')).reviewSpeaking(id, signal);
}

export async function listSpeakingReviews(): Promise<SpeakingReview[]> {
  return (await import('./english-store')).listSpeakingReviews();
}

type Prompt = import('./types').PracticePrompt;
export async function nextPracticePrompt(opts: { kind: Prompt['kind']; level: Prompt['level']; excludeIds?: string[] }): Promise<Prompt> {
  return (await import('./practice-prompts')).next(opts);
}
export async function generatePracticePrompt(opts: {
  kind: Prompt['kind']; level: Prompt['level']; focus?: string; signal?: AbortSignal
}): Promise<Prompt> {
  return (await import('./practice-prompts')).generate(opts);
}
export async function savePassageToShelf(prompt: Prompt): Promise<import('./types').Article> {
  return (await import('./practice-prompts')).save(prompt);
}

export async function recentPracticeArticles(limit = 5): Promise<import('./types').ArticleSummary[]> {
  return (await import('./article-practice')).recent(limit);
}

export async function articlePracticePrompt(opts: {
  kind: 'cet_writing' | 'zh_to_en'; level: 'cet4' | 'cet6'; articleId?: string; signal?: AbortSignal
}): Promise<Prompt> {
  return (await import('./article-practice')).prompt(opts);
}
