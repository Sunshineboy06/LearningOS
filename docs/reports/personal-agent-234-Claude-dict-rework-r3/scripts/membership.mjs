import fs from 'node:fs';
import path from 'node:path';
const { reviewedWords } = await import('../../../../scripts/dict-learner/content-review.mjs');
const booksDir = path.join(process.cwd(), 'src/lib/wordbooks/data');
const membership = new Map();
for (const f of fs.readdirSync(booksDir).filter((x) => x.endsWith('.json'))) {
  const data = JSON.parse(fs.readFileSync(path.join(booksDir, f), 'utf8'));
  for (const item of data.words ?? []) {
    const w = typeof item === 'string' ? item : item.word;
    if (!membership.has(w)) membership.set(w, []);
    membership.get(w).push(f.replace(/\.json$/, ''));
  }
}
const words = process.argv.slice(2);
for (const w of words) {
  console.log(w, JSON.stringify({ reviewed: Boolean(reviewedWords[w]), books: membership.get(w) ?? [] }));
}