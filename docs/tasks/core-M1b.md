# Task core-M1b — Codex (rework after coordinator review)

core-M1 is accepted and committed (`b2f8b1c`). Your two requests were approved: the test setup now
serves `public/dict/` to `fetch`, and the contract probe uses `Consolidates`. Thank you for the
clear report.

Review found three dictionary **data quality** problems. Users see these on every card, so fix them
in the build pipeline (`scripts/build-dict.mjs`) and regenerate `public/dict/`. Do not change any
exported signature or type.

## 1. Phonetics must be real IPA

`DictEntry.phonetic` is documented as IPA. ECDICT uses substitutes, e.g. `kәn'sɒlideit`,
`'glɑ:ns`, `,hetәrәudʒi'ni:iti`. Normalise at build time:

- `ә` (U+04D9 Cyrillic) → `ə` (U+0259); check ECDICT for other look-alike substitutes
  (e.g. Cyrillic/Latin confusables, `ʒ`/`ʃ` variants) and report what you found and mapped.
- Primary stress `'` → `ˈ` (U+02C8); secondary stress `,` → `ˌ` (U+02CC) — only when they act as
  stress marks, not as separators.
- Length mark `:` → `ː` (U+02D0).
- Do **not** try to rewrite vowel systems (e.g. `i` vs `ɪ`); only character substitutions that are
  unambiguous.
- Strip surrounding slashes/brackets and whitespace; empty → omitted.

## 2. Part-of-speech labels Chinese learners recognise

Map ECDICT labels to the conventional ones: `a.` → `adj.`, `ad.` → `adv.`; keep `n. v. vt. vi.
adj. adv. prep. conj. pron. int. num. art. abbr.` as they are. Report any other labels you see with
their counts and what you did with them.

## 3. Chinese punctuation in meanings

Meanings use ASCII `, ` and `; ` between items (`混合物, 堆肥`). Convert separators between
Chinese items to `，` / `；`, without touching commas inside Latin text (e.g. `[计] RAM, ROM`
style abbreviations or English cross-references). Keep bracketed domain labels like `[计]`, `[经]`.

## Also

- `scripts/.cache/chromium-smoke-*` left over from your smoke test: delete it if your sandbox
  allows; otherwise say so.
- Add tests for all three normalisations on fixture rows (including a row where a comma is inside
  Latin text and must stay).
- Coordinator note: in the coordinator's environment the default Vite config loader works; the
  `--configLoader runner` workaround is only needed inside your sandbox. Report results from
  whichever works for you and say which.

## Done means

All three commands pass, dict rebuilt, sizes still within budget, `docs/reports/core-M1b.md`
written with before/after examples for `consolidate`, `glance`, `heterogeneity`, `stochastic`,
and the label/character inventory.

Same rules as before: only your files; no git state changes; no package.json; the UI engineer is
still working in `src/views`, `src/components`, `src/styles`, `src/App.svelte`.
