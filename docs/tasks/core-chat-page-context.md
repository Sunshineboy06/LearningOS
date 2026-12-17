# core-chat-page-context — the reader Q&A answers from the whole current page

Owner: Core (Codex). Coordinator: Claude. Written 2026-12-17.

## What the user saw

- The user had a probability exam PDF open at page 2, in the Q&A panel (「结合当前材料」), and asked roughly 「带我做第一题」.
- The page clearly shows question 1: the joint density `p(x,y) = 6` for `x² < y < x` and `0` elsewhere, then 「求 (1) Cov(X,Y); (2) P(Y ≥ 0.4 | X = 0.5)」.
- The AI did not solve it. It said the retrieved fragments covered only 「第 2 页第 1–4 段」 and the density formula was 「被截断」.
- It then gave a generic how-to-solve framework and guessed sub-questions that are not in the paper (marginals, independence, correlation).
- It also invented a covariance value 「−1/1·2?」 from a fragment.

The user's reaction: 「他输出的什么东西，我让他带我第一题」.

## Why (coordinator's reading of `src/lib/chat-store.ts`)

1. **The question matches nothing.**
   - `sendChatMessageStream` gets its context from `retrieveMaterialCitations(articleId, content, page, 4)` (line ~551).
   - That is BM25 over Chinese bigrams. 「带我做第一题」 yields 「带我 / 我做 / 做第 / 第一 / 一题」.
   - The paper writes 「1.（本题满分17分）」, so no chunk scores above 0.
2. **The fallback is the first four fragments of the current page.**
   - With no match it takes `chunks.filter(c => c.page === currentPage).slice(0, 4)` (line ~340).
   - Those are exactly the citations shown: 第 2 页第 1–4 段, consecutive and starting at ¶1.
   - Those four fragments are only: the page number 「2」, 「1.（本题满分17分）」, 「设随机变量 (X,Y) 的联合概率密度函数为」, and the start of the brace.
   - The density, the condition and the actual sub-questions sit in later fragments that were never sent.
3. **Each fragment is short and cut.**
   - PDF pages with formulas are split into many tiny blocks (one per display line).
   - `buildExcerpt` caps each citation at 220 characters.
   - Even a hit can therefore be cut in the middle of a formula.
4. **The prompt says nothing about exercises.**
   - It only says 「优先依据检索到的原文片段」.
   - It does not tell the model that when the user names a question on the page, it should work that question through.

Material imported before `core-batch-2` also has `x2` instead of `x²` in its text. That needs re-importing, not a migration (no automatic migration of user data).

## What to change (Core, `src/lib/chat-store.ts` and its tests)

1. **Always send the current page.**
   - In `material_assisted` mode, when `page` is known, put the whole text of that page into the system prompt in reading order, under a heading such as 「当前阅读页（第 N 页）全文」.
   - Cap it at about 6000 characters, and cut at a block boundary, never inside a formula.
   - Keep the BM25 citations from *other* pages as `[1]…[n]`.
   - The current page gets its own citation entry (label 「第 N 页」, jump target that page). The UI can then still link to it, and the citation list stays meaningful.
2. **Resolve numbered references.**
   - Recognise 「第一题 / 第1题 / 第 3 题 / 题 2 / 第二小题 / 1.(2)」 and similar in the query, both Chinese and Arabic numerals.
   - Find the block that starts that question (`^\s*(\d+)[.．、]`, 「一、」, 「(1)」 / 「（1）」), on the current page first and then nearby pages.
   - Include it through the start of the next question at the same level, across a page break if needed.
   - This wins over BM25 and over the page cap.
3. **Merge fragment blocks before scoring.**
   - In `loadRetrievalChunks`, join consecutive blocks on the same page while each is short (for example under 80 characters) and the joined chunk stays under about 600 characters.
   - Then a formula and its condition travel together.
   - The citation still points at the first block's index.
4. **Use longer excerpts for the current page.** No 220-character cut there. Other citations may stay short.
5. **Tighten the prompt.**
   - When the page text is present, the model must work from it.
   - When the user asks to go through a question (带我做 / 讲一下 / 怎么做), it should solve that question step by step to the final answer and check the result.
   - It must not invent sub-questions or values that are not in the page text.
   - It may only say something is missing when it is really not in the text it was given.
6. **Leave the public contract unchanged.** `ChatCitation` already has `page`, `blockIndex`, `label` and `excerpt`. If you need a new field, ask in `docs/requests/core.md` first.

## Tests (add to `src/lib/chat.test.ts` or a new test next to `chat-store.ts`)

- **Question 1 is found.**
  - Set-up: a page with blocks 「2」, 「1.（本题满分17分）」, 「设随机变量(X,Y)的联合概率密度函数为」, 「p(x,y) = 6, x² < y < x,」, 「0, 其他.」, 「求: (1)Cov(X,Y); (2)P(Y ≥ 0.4|X = 0.5).」, 「2.（本题满分17分）」, ….
  - Query 「带我做第一题」 with `currentPage = 2`.
  - The context sent to the model contains the density, the condition and both sub-questions, and nothing from question 2 is needed for this.
- **Long page.** A page longer than the cap is cut at a block boundary.
- **Other pages.** A query that matches another page still returns that page's citation, alongside the current page.
- **No page number.** Without `currentPage` (plain text article), behaviour is unchanged.
- **Fragment merging.** Short adjacent blocks are merged; long blocks are not.

Check the prompt by inspecting the `AiMessage[]` passed to a mocked `streamComplete`. Do not use a network call.

## Follow-up after review (2026-12-18)

The coordinator re-ran the page-2 case: the marked range is exactly question 1, and nothing from question 2 is in it. Accepted.

One gap remains.

**The problem: the named-question range has no upper bound.**

- The coordinator checked this with a 42-page PDF:
  - page 1 starts with the section heading `3. Methods`;
  - the next level-1 heading, `4. Results`, is on page 42;
  - the user asks 「第3题怎么做」 on page 1.
- The system prompt came out at **29,672 characters**, because all 40 pages in between were sent.
- In a real textbook, numbered section headings look exactly like question numbers. One request could therefore send a whole chapter: the call fails or burns the user's tokens.

**What to change:**

- Cap the focus range. It may run past the start page by at most one following page, and its total length is capped at about 8000 characters. Stop at a block boundary.
- When the range is cut, add 「（题目较长，已截取到第 N 页）」 to the marker. The model then knows the text is partial.

**Test to add:**

- Set-up: the 42-page PDF above. The query 「第3题怎么做」 on page 1.
- Expected: the system prompt stays under about 15,000 characters, and it contains no text from page 3 or later.

## Done when

- `npm run check` (0 errors, 0 warnings), `npm test` and `npm run build` pass.
- `docs/reports/core-chat-page-context.md` lists what changed, the test names, and the three command results.
