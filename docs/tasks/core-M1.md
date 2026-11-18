# Task core-M1 — Codex (core layer)

Read `AGENTS.md` and `docs/BRIEF.md` first. You own `src/lib/**` (except `types.ts`, `index.ts`,
`contract.test.ts`), `scripts/**`, `public/dict/**`.

Every module under `src/lib/` currently holds a **coordinator stub**. Replace the stub insides with
real implementations **without changing any exported name or signature** in `src/lib/index.ts`
or any type in `src/lib/types.ts`. The UI is being built against those signatures right now.

## 1. Dictionary pipeline — `scripts/build-dict.mjs`, `public/dict/`

- Source: ECDICT `ecdict.csv` (MIT, https://github.com/skywind3000/ECDICT). The user approved
  the download. `raw.githubusercontent.com` is **blocked** from this network (connection reset).
  `github.com` works: get only that file with a sparse, blobless clone into `scripts/.cache/`
  (git-ignored), e.g. `git clone --depth 1 --filter=blob:none --no-checkout ...` then
  `git sparse-checkout set --no-cone /ecdict.csv` and `git checkout`. Do not commit the CSV.
- `npm run dict` must regenerate `public/dict/` from the cached CSV (and fetch it if missing).
- Parse the CSV robustly (quoted fields, embedded commas; ECDICT stores newlines inside
  `translation` as the two characters `\n`).
- Keep an entry if its word matches `^[A-Za-z][A-Za-z'-]*$` and it has a non-empty Chinese
  `translation`, AND any of: it has an exam tag; `bnc` or `frq` rank in 1..60000; `collins` > 0;
  `oxford` = 1. Report how many entries this yields and the resulting size; tune the threshold
  so **all of `public/dict` stays ≤ 12 MB uncompressed and no shard exceeds 1.5 MB**. Words
  carrying any exam tag must never be dropped.
- Shard by first letter (`a.json` … `z.json`). Each shard holds the entries whose headword starts
  with that letter, plus an inflection map from surface form → headword for forms starting with
  that letter (built from ECDICT `exchange`: p, d, i, 3, r, t, s). Choose a compact JSON layout.
  Write `public/dict/meta.json` with source, licence, entry count, build date.
- Split `translation` into `Sense[]` by line; split a leading part-of-speech token (`n.`, `v.`,
  `vt.`, `vi.`, `adj.`, `a.`, `adv.`, `prep.`, `conj.`, `pron.`, `int.`, `num.`, `art.`, `abbr.`)
  into `pos`. Drop ECDICT bracket noise like `[网络]` lines only if they duplicate other senses.
- `forms` = headword + every form from `exchange`, lower case, de-duplicated.

## 2. `lookup(word)` — `src/lib/dict/`

- Fetch shards lazily with `fetch(new URL('dict/x.json', document.baseURI))` (the app is
  deployed under a relative base), cache parsed shards in memory, de-duplicate concurrent loads.
- Resolution order: exact case → lower case (`via: 'exact' | 'lowercase'`) → inflection map,
  which may point into another shard, e.g. `went → go` (`via: 'inflection'`) → suffix rules
  (`-s/-es/-ies→y/-ed/-ied→y/-ing/` doubled consonant, `-er/-est`, `'s`, British `-ise`↔`-ize`)
  (`via: 'rule'`). Strip surrounding apostrophes/hyphens. Unknown → `entry: null`.
- A failed shard fetch must not poison the cache (retry next time) and must not throw out of
  `lookup` — return `entry: null`.

## 3. Persistence — `articles.ts`, `words.ts` (+ a `db.ts` if you like)

- Dexie database `learningos`, version 1. Articles (blocks stored with the article; list queries
  must not load blocks — keep a separate summary table or projection). Saved words keyed by
  headword.
- `ensureSampleArticle` seeds `SAMPLE_ARTICLE` once per database, survives reloads, and is not
  re-created after the user deletes it (remember that it was seeded).
- `saveWord` is idempotent per headword, prepends a new context unless the same sentence is
  already stored, and initialises `srs` from ts-fsrs `createEmptyCard`. `onWordsChanged` /
  `onArticlesChanged` fire after every mutation (also `updateProgress` must NOT fire the
  articles signal on every scroll tick — debounce or skip it).

## 4. Review — `review.ts`

ts-fsrs scheduling (`fsrs()` with default parameters, `enable_fuzz` on). `reviewWord` persists the
new state. `previewIntervals` returns human Chinese intervals: `1 分钟`, `10 分钟`, `1 小时`,
`1 天`, `3 天`, `2 周`, `1 个月`, `1.5 年` style. Map `SrsState` ⇄ ts-fsrs `Card` both ways
(dates ⇄ epoch ms).

## 5. Import — `src/lib/import/`

- `importHtml(html, url)`: parse with `DOMParser`, set a `<base href=url>` so relative links
  resolve, run `@mozilla/readability` (lazy `import()`), convert the result to `Block[]` by walking
  the extracted DOM: h1–h3, p, li, blockquote → `quote`, pre → `pre`; collapse whitespace; drop
  images, tables become plain paragraphs of their cell text; skip empty blocks. Title from
  Readability, siteName, byline. Throw `ImportError('parse'|'empty')` with a useful Chinese message.
- `importFile(file)`: `.pdf` → pdf.js (lazy import of `pdfjs-dist`, worker via
  `pdfjs-dist/build/pdf.worker.min.mjs?url`), `.txt/.md` → text, `.html/.htm` → importHtml.
  Reject files over 50 MB (`too-large`). Unknown extension → `unsupported`.
- **PDF paragraph reconstruction** (the hard part, test it): group text items into lines by y,
  detect two-column layouts per page (items clustered left/right of the page middle) and read the
  left column before the right; join lines into paragraphs using vertical gaps and indentation;
  de-hyphenate words split across line ends (`inter-\nnational` → `international`, but keep real
  hyphens like `state-of-the-art` when the hyphen is not at a line end); drop running headers,
  footers and bare page numbers that repeat across pages; stop or mark at a `References` /
  `Bibliography` heading (keep it as an `h2` and keep the references as paragraphs — the user
  may still want them). Use the PDF metadata title, else the first large-font line, else the file
  name.
- **Bookmarklet**: `bookmarkletSource(appUrl)` returns a `javascript:` URL (keep it small, no
  external script loads — many sites' CSP forbids them) that opens `appUrl + '#/import'` in a
  window named `learningos-import`, then repeatedly `postMessage`s
  `{ type: 'learningos:import', v: 1, url, title, html }` (`html` = `document.documentElement.outerHTML`)
  every 300 ms until it receives `{ type: 'learningos:ack' }` or 15 s pass. If the current page is a
  PDF (`document.contentType === 'application/pdf'`) it shows a short Chinese alert asking the
  user to download the PDF and drag it into the app.
  `listenForBookmarklet(onArticle, onError)` listens for that message, validates shape and size
  (≤ 8 MB), acks the sender (`event.source.postMessage({type:'learningos:ack'}, event.origin)`),
  imports once per message id/url (ignore the repeats), and calls back. Returns an unsubscribe.

## 6. `text.ts`, `tts.ts`, `ai.ts`

- `text.ts`: harden `wordAtPoint` (Chrome/Edge `caretRangeFromPoint`, Firefox
  `caretPositionFromPoint`; return null when the click is in whitespace beyond the word's box;
  apostrophes `don't`, curly `’`, hyphenated words — return the whole hyphenated token). Make
  `sentenceAt` handle abbreviations (`e.g.`, `i.e.`, `et al.`, `Fig.`, `Dr.`, decimals `3.5`).
- `tts.ts`: wait for `voiceschanged` before listing voices (with a timeout); default to the first
  natural English voice when none is chosen; chunk long blocks by sentence (Chrome stops long
  utterances around 15 s); `onWord` offsets must be relative to the block.
- `ai.ts`: `POST {baseUrl}/chat/completions` with `Authorization: Bearer`, model, a short system
  prompt asking for **JSON** `{"meaning": "...", "pos": "...", "note": "..."}` in Simplified
  Chinese, temperature 0.2, `max_tokens` ~200. Tolerate code fences around the JSON. Classify
  errors: no key → `no-key`; `fetch` TypeError → `cors` if the browser blocked it (you cannot tell
  CORS from offline perfectly: use `navigator.onLine` to split `network` vs `cors`); non-2xx →
  `http` with status and the provider's message; bad body → `parse`; abort → `aborted`.
  `testAiConnection` sends a minimal request with the given settings. Trim trailing `/` from
  baseUrl. Never log the key.

## 7. Tests (vitest, happy-dom + fake-indexeddb are set up)

Write `*.test.ts` next to the modules. At minimum:
- CSV parser and shard builder on a small fixture CSV checked into `scripts/fixtures/` (not the
  real CSV); inflection map; sense splitting.
- `lookup`: exact, lowercase, inflection across shards, rules, unknown, failed fetch then retry
  (mock `fetch`).
- Dexie stores: persistence across a fresh module instance, sample seeded once and not re-seeded
  after delete, saveWord idempotency and context de-dup, savedForms.
- FSRS: new card → rating → due moves forward; previewIntervals formatting.
- PDF reconstruction as a **pure function over pdf.js-like text items** (export it from your
  module, not from index.ts) with fixtures: single column, two columns, hyphenation, repeated
  header/footer, page numbers.
- importHtml on a fixture article HTML; bookmarklet listener (simulate `message` events,
  including repeats and an oversized payload).
- AI error classification with mocked `fetch`.

## Done means

`npm run check` (0 errors, 0 warnings), `npm test`, `npm run build` all pass; `public/dict/`
generated from the real ECDICT; `docs/reports/core-M1.md` written (include entry count, total
dict size, largest shard size, test count, and anything left undone).
