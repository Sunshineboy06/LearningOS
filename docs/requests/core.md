# Core M1 acceptance test request

The coordinator-owned contract test needs a local test transport for the generated dictionary.
Happy-dom defaults to `http://localhost:3000/`, and Vitest starts no server serving `public/dict/`
at that URL. Please configure a test-only base URL and handle its `dict/[a-z].json` fetches by
reading the matching generated files. The production `lookup(word)` continues to load shards
through `fetch(new URL('dict/x.json', document.baseURI))`.

Please also change the probe from `lookup('Consolidated')` to `lookup('Consolidates')` in the
round-trip test and keep its existing assertions. ECDICT has a distinct adjectival
`consolidated` entry (BNC rank 10,612). M1 gives case-insensitive headwords priority over
inflection maps. `Consolidates` exercises inflection to `consolidate` and the existing assertion
still verifies that `consolidating` is a saved form.

Public signatures and types stay the same.
