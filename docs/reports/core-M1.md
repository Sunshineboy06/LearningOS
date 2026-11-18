# Learning OS Core M1 report

## Status

Core M1 is implemented. Acceptance remains open because the coordinator-owned round-trip
test fails. The default Vite config loader also encounters a Windows sandbox access error.

## Completed

- Built an offline ECDICT dictionary with 26 lazy shards, in-memory caching, concurrent
  fetch coalescing, retry after a failed fetch, cross-shard inflections, and spelling rules.
- Added Dexie v1 storage for articles, article summaries, and saved words. The sample is seeded
  once per database. Scroll progress writes update the summary without emitting a list refresh.
  Word saves deduplicate source sentences, and fuzzed FSRS state persists between sessions.
- Added lazy Readability and pdf.js imports, plain-text article blocks, PDF reading order and
  paragraph reconstruction, and the size-checked bookmarklet handshake.
- Hardened text hit testing and sentence extraction. Added voice discovery, chunked narration
  with block-relative word offsets, and OpenAI-compatible contextual glosses with typed errors.

## Dictionary artifacts

| Measure | Result |
| --- | --- |
| Source | ECDICT `ecdict.csv`, commit `39cfb9672c0906b63569e0453c2e6abfb9ab182a`, MIT |
| Source CSV size | 66,009,548 bytes |
| Rank cutoff | 60,000 for BNC or FRQ |
| Entries | 58,226, including all 14,930 eligible exam-tagged entries |
| Inflection pointers | 39,049, all checked against their target headwords |
| Total uncompressed | 6,456,042 bytes across 26 shards, metadata, and license |
| Largest shard | `s.json`, 728,095 bytes |

Both size budgets held at the full rank cutoff. The builder fetched just the pinned CSV through
GitHub's blob API to respect the restriction on Git writes. The CSV stays in the ignored cache.
`npm run dict` succeeded with the cache populated. A cold run of the same builder in an isolated
cache downloaded the same CSV and produced 28 byte-identical output files. The build preserves
32 nonempty source translations that are English cross-references or expansions. [ECDICT source and MIT license](https://github.com/skywind3000/ECDICT)

## Verification

| Command | Result |
| --- | --- |
| `npm run check` | Exit 0. svelte-check reported 0 errors and 0 warnings after the default Vite config probe printed an esbuild access error. |
| `npm test` | Exit 1 before collection. The default loader could not read `../..` and could not resolve `vite.config.ts`. |
| `npm run build` | Exit 1 at config loading with the same esbuild error. |
| `npm run check -- --config ./svelte.config.js` | Exit 0, 859 files checked, 0 errors, 0 warnings. |
| `npm test -- --configLoader runner` | Exit 1, 100 passed and 1 failed across 9 files. All 60 core tests passed. The remaining failure was the coordinator's sample-article and saved-word round trip. |
| `npm run build -- --configLoader runner` | Exit 0. The production build emitted `dist/index.html`, the app JavaScript, the PDF worker asset, and the static shards. |

An in-memory build using the public core entry verified that Readability and pdf.js load in
separate lazy chunks and that the PDF worker is emitted as a separate asset.

A headless Chromium smoke test used an in-memory production bundle and two loopback origins.
It verified Readability extraction, extraction of a generated PDF with its metadata title
through the real bundled worker, and bookmarklet delivery across origins. The HTML probe made
no requests to its embedded image, iframe, stylesheet, or SVG image URLs.

## Outstanding work and known limitations

- The coordinator's acceptance test fetches shards from `localhost:3000` with no HTTP fixture.
  Re-running it against an ephemeral server serving the real shards exposed a second mismatch.
  `Consolidated` resolves to ECDICT's adjectival headword `consolidated` under the required lookup
  order. The dictionary test verifies that `Consolidates` resolves to `consolidate` and returns
  `consolidating` among its forms. The local test transport and probe update are requested in
  [docs/requests/core.md](../requests/core.md).
- PDF reading order is inferred from text coordinates. Image-only scans need OCR before import.
  Source sites can block bookmarklets through content security, popup, or opener policies.
  AI tests use mocked completions, and the speech tests use mocked browser voices.
- The CLI sandbox blocked removal of one ignored scratch Chrome profile under
  `scripts/.cache/chromium-smoke-9XSWYo` after its launch failed.
- Coordinator and UI files were outside this milestone's ownership. No dependency or Git state
  changes were made.
