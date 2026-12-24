export interface MaterialSelectionQuote {
  /** Unique id for this selection so dismissing one does not hide a new selection of the same text. */
  id: string;
  text: string;
  page?: number;
  blockIndex?: number;
  /** Paragraph or block context captured by the reader, trimmed again in chat context. */
  context?: string;
}

export function materialSelectionKey(selection: MaterialSelectionQuote | null | undefined): string {
  if (!selection) return '';
  return selection.id || `${selection.page ?? ''}:${selection.blockIndex ?? ''}:${selection.text}`;
}