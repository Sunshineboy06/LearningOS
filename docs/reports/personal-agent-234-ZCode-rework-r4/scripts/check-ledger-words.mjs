// Print review ledger status for given words by importing the dict-learner source maps.
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const root = process.cwd();
const mod = await import(pathToFileURL(path.join(root, 'scripts/dict-learner/content-review.mjs')).href);
const words = process.argv.slice(2);
const reviewedLower = new Map(Object.keys(mod.reviewedWords).map((k) => [k.toLowerCase(), k]));
const out = {};
for (const w of words) {
  const key = mod.reviewedWords[w] ? w : reviewedLower.get(w.toLowerCase());
  out[w] = {
    reviewed: Boolean(key),
    key: key ?? null,
    status: key ? mod.reviewedWords[key] : null,
    inContentDefs: Object.hasOwn(mod.contentReviewDefinitions, w),
    inContentEn: Object.hasOwn(mod.contentReviewEnSenses, w),
    inContentPhon: Object.hasOwn(mod.contentReviewPhonetics, w)
  };
}
console.log(JSON.stringify({ totalReviewed: Object.keys(mod.reviewedWords).length, words: out }, null, 2));
