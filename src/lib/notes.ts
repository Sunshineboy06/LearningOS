import type {
  KnowledgeNote,
  MarkdownExportFile,
  NoteLayer,
  NoteLinkSuggestion,
  NoteProposal,
  NoteSource
} from './types';
import { notesChanged as changed } from './events';

export const onNotesChanged = changed.subscribe;
export interface ListNotesFilter {
  layer?: NoteLayer | NoteLayer[];
  spaceId?: string;
  lessonId?: string;
  query?: string;
}

export interface CreateNoteInput {
  layer: NoteLayer;
  title: string;
  markdown: string;
  spaceId?: string;
  lessonId?: string;
  sources?: NoteSource[];
  /** Default derived from layer, course name and title. */
  path?: string;
}

export type SaveNotePatch = Partial<Pick<KnowledgeNote, 'title' | 'markdown' | 'layer'>>;

export interface GenerateDigestOptions {
  spaceId?: string;
  /** Inclusive epoch-ms range of raw material to summarise. Default: today. */
  from?: number;
  to?: number;
  useAi?: boolean;
  signal?: AbortSignal;
}

export async function listNotes(filter: ListNotesFilter = {}): Promise<KnowledgeNote[]> {
  return (await import('./notes-store')).listNotes(filter);
}

export async function getNote(id: string): Promise<KnowledgeNote | undefined> {
  return (await import('./notes-store')).getNote(id);
}

export async function createNote(input: CreateNoteInput): Promise<KnowledgeNote> {
  return (await import('./notes-store')).createNote(input);
}

export async function saveNote(id: string, patch: SaveNotePatch): Promise<KnowledgeNote | undefined> {
  return (await import('./notes-store')).saveNote(id, patch);
}

export async function deleteNote(id: string): Promise<void> {
  return (await import('./notes-store')).deleteNote(id);
}

export async function generateDigest(opts: GenerateDigestOptions = {}): Promise<KnowledgeNote> {
  return (await import('./notes-store')).generateDigest(opts);
}

export async function proposeFromDigest(digestId: string, signal?: AbortSignal): Promise<NoteProposal[]> {
  return (await import('./notes-store')).proposeFromDigest(digestId, signal);
}

export async function listNoteProposals(status: NoteProposal['status'] = 'pending'): Promise<NoteProposal[]> {
  return (await import('./notes-store')).listNoteProposals(status);
}

export async function applyNoteProposal(id: string): Promise<KnowledgeNote> {
  return (await import('./notes-store')).applyNoteProposal(id);
}

export async function dismissNoteProposal(id: string): Promise<void> {
  return (await import('./notes-store')).dismissNoteProposal(id);
}

export async function suggestNoteLinks(noteId: string, limit = 5): Promise<NoteLinkSuggestion[]> {
  return (await import('./notes-store')).suggestNoteLinks(noteId, limit);
}

export async function linkNotes(a: string, b: string): Promise<void> {
  return (await import('./notes-store')).linkNotes(a, b);
}

export async function unlinkNotes(a: string, b: string): Promise<void> {
  return (await import('./notes-store')).unlinkNotes(a, b);
}

export async function exportKnowledgeMarkdown(): Promise<MarkdownExportFile[]> {
  return (await import('./notes-store')).exportKnowledgeMarkdown();
}
