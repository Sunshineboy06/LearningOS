import type { GapKind, Inquiry, InquirySource, InquiryStatus, ThinkingMode } from './types';
import { inquiriesChanged as changed } from './events';

export const onInquiriesChanged = changed.subscribe;
export interface CreateInquiryInput {
  text: string;
  /** Excerpt of the selection or page the question refers to. */
  excerpt?: string;
  source: InquirySource;
  spaceId?: string;
  lessonId?: string;
  articleId?: string;
  page?: number;
  examPlanId?: string;
  sessionId?: string;
  messageId?: string;
  thinkingMode?: ThinkingMode;
  tags?: string[];
}

export interface ListInquiriesFilter {
  spaceId?: string;
  lessonId?: string;
  articleId?: string;
  status?: InquiryStatus | InquiryStatus[];
  gapKind?: GapKind;
  /** Inclusive epoch-ms range on createdAt. */
  from?: number;
  to?: number;
  /** Plain substring match on text. */
  query?: string;
  limit?: number;
}

export type UpdateInquiryPatch = Partial<Pick<Inquiry, 'text' | 'status' | 'gapKind' | 'tags' | 'kind'>>;

export async function createInquiry(input: CreateInquiryInput): Promise<Inquiry> {
  return (await import('./inquiries-store')).createInquiry(input);
}

export async function listInquiries(filter: ListInquiriesFilter = {}): Promise<Inquiry[]> {
  return (await import('./inquiries-store')).listInquiries(filter);
}

export async function getInquiry(id: string): Promise<Inquiry | undefined> {
  return (await import('./inquiries-store')).getInquiry(id);
}

export async function updateInquiry(id: string, patch: UpdateInquiryPatch): Promise<Inquiry | undefined> {
  return (await import('./inquiries-store')).updateInquiry(id, patch);
}

export async function deleteInquiry(id: string): Promise<void> {
  return (await import('./inquiries-store')).deleteInquiry(id);
}

export async function classifyInquiryGap(id: string, signal?: AbortSignal): Promise<Inquiry> {
  return (await import('./inquiries-store')).classifyInquiryGap(id, signal);
}

export async function getRevisitInquiries(limit = 3, now = Date.now()): Promise<Inquiry[]> {
  return (await import('./inquiries-store')).getRevisitInquiries(limit, now);
}
