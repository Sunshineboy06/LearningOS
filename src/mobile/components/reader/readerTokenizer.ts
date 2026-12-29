export interface ReaderParagraphToken {
  text: string;
  isWord: boolean;
  before?: boolean;
  after?: boolean;
}

export function tokenizeReaderParagraph(paragraph: string): ReaderParagraphToken[] {
  const tokens: ReaderParagraphToken[] = [];
  const re = /[A-Za-z][A-Za-z'’-]*|\d+(?:\.\d+)?/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(paragraph)) !== null) {
    if (match.index > cursor) {
      tokens.push({ text: paragraph.slice(cursor, match.index), isWord: false });
    }
    tokens.push({
      text: match[0],
      isWord: true,
      before: /\p{Script=Han}/u.test(paragraph[match.index - 1] ?? ''),
      after: /\p{Script=Han}/u.test(paragraph[re.lastIndex] ?? '')
    });
    cursor = match.index + match[0].length;
  }
  if (cursor < paragraph.length) {
    tokens.push({ text: paragraph.slice(cursor), isWord: false });
  }
  return tokens;
}
