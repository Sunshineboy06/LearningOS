# Task ui-M1 — Antigravity (UI)

Read `AGENTS.md` and `docs/BRIEF.md` first — the brief's **design direction is decided; follow
it**. You own `src/App.svelte`, `src/main.ts`, `src/views/**`, `src/components/**`,
`src/styles/**`, `index.html`, `public/**` except `public/dict/**`.

Svelte 5 with runes (`$state`, `$derived`, `$effect`, `$props`), TypeScript (`<script lang="ts">`).
No UI library, no CSS framework, no icon font — inline SVG icons in a small `Icon.svelte`.

## The core layer is a stub right now — build against the contract anyway

Import everything from `src/lib/index.ts` (`import { lookup, saveWord } from '../lib'`). The stubs
work: there is a sample article, a fixture dictionary that knows ~12 words of the sample
(`glance, detour, vivid, retrieval, effortful, consolidate, interval, fade, encounter, recognise,
desirable, anchor` and their inflections), an in-memory word book, review, browser TTS, and AI
settings storage. HTML/PDF import, the bookmarklet and AI calls throw "尚未实现" errors from the
stub — your UI must show those errors gracefully (they are exactly what users will see when
something genuinely fails). Codex is replacing the stubs in parallel; **do not edit `src/lib/`**
and do not work around the contract — if you need something, write `docs/requests/ui.md`.

## Build

1. **App shell + router**: tiny hash router (`#/`, `#/read/:id`, `#/words`, `#/review`,
   `#/settings`, `#/import`), left rail on desktop, bottom tab bar under 720px, due-count badge on
   复习 (refresh via `onWordsChanged` and after reviews). Route changes use
   `document.startViewTransition` when available. Call `ensureSampleArticle()` on start.
2. **Design tokens** in `src/styles/` as CSS custom properties for light and dark
   (`prefers-color-scheme`), from the brief's palette and type. Self-hosted fonts via
   `@fontsource-variable/literata` and `@fontsource-variable/instrument-sans`.
3. **Library `#/`**: import area at the top — a paste box (textarea, "导入" button, optional title),
   drag-and-drop anywhere on the page with a visible drop state, a file picker
   (`.pdf,.txt,.md,.html,.htm`), and a short pointer to install the bookmarklet (links to
   settings). Import shows progress (PDF parsing can take seconds) and errors in plain Chinese.
   Article list: title, site or file name, word count, reading progress, relative date, delete
   with an inline confirm. Empty state invites the first import. The sample article is there on
   first run.
4. **Reader `#/read/:id`**: header with back, title, site/byline, read-aloud controls (play/pause,
   rate 0.8/1/1.2), font-size −/+ (persist in localStorage). Render blocks as semantic elements
   with **plain text** (no `{@html}`). Restore and save reading progress (throttled scroll ->
   `updateProgress`).
   - **Click a word** → `wordAtPoint(e.clientX, e.clientY, articleEl)`; ignore clicks that are
     text selections or on whitespace. Mark the word with a `CSS.highlights` highlight named
     `lo-active`; call `lookup(word)`; open the card.
   - **Saved-word underlines**: `findFormRanges(articleEl, await savedForms())` into a
     `lo-saved` highlight; recompute when `onWordsChanged` fires.
   - **Read aloud**: `readAloud(blocks, startIndex, callbacks)`; mark the current block
     (`lo-reading` highlight or a class) and the current word when `onWord` fires; clicking a
     paragraph while playing restarts from it; stop on route change. Hide the controls when
     `ttsSupported()` is false.
5. **Definition card** (`WordCard.svelte`) — the signature moment, take care:
   - Desktop: a popover anchored to the word's rect (`range.getBoundingClientRect()`), below it,
     flipping above when there is no room, kept inside the viewport, follows the word on scroll or
     closes. It **grows from the word** (transform-origin at the word, ~180 ms spring/ease-out).
   - Phone (< 720px): bottom sheet, drag/swipe down or tap the backdrop to close.
   - Content: headword (Literata, large), IPA `/…/`, 🔊 `speakWord`, "由 studied 变形而来" when
     `via` is `inflection` or `rule` and the query differs from the headword, senses grouped by
     part of speech, exam tags as neutral chips with Chinese labels (中考 高考 四级 六级 考研 托福
     雅思 GRE), the source sentence (`sentenceAt`) with the word marked, a **收藏 / 已收藏** toggle
     with a small, satisfying state change, and "看语境释义" when `aiConfigured()` (shows a loading
     state, the result, or the AiError message; abortable when the card closes). If not
     configured, a quiet link "设置 AI 后可以看这个词在句中的意思".
   - Not found (`entry: null`): say so plainly, keep 🔊 and the AI option.
   - Keyboard: `Esc` closes, `S` toggles save, focus moves into the card and returns to the
     article on close. `role="dialog"`, labelled by the headword.
   - Saving calls `saveWord(entry, { articleId, articleTitle, sentence })`; un-saving calls
     `unsaveWord`. The underline appears in the text immediately.
6. **Word book `#/words`**: list newest first; search box; filter chips by exam tag; each row:
   headword, IPA, first sense, tags, number of contexts; expand to see all source sentences
   (word marked) with a link back to the article; 🔊; remove (with undo toast). Empty state
   explains how to save words.
7. **Review `#/review`**: shows due count; one card at a time: headword + one source sentence
   with the word blanked or marked → "显示释义" (Space) → senses → four buttons 重来/困难/良好/简单
   with `previewIntervals` under each (keys 1–4). Smooth transition to the next card. Done state
   shows how many were reviewed and when the next is due.
8. **Settings `#/settings`**: AI — preset buttons from `AI_PRESETS`, editable base URL / key
   (password field with show/hide) / model, 保存, 测试连接 (`testAiConnection`, show result or
   AiError message), 清除. A one-line note that the key stays in this browser and requests go
   directly to the provider. Voice — select from `listVoices()` (natural first), test button.
   Bookmarklet — a draggable link `<a href={bookmarkletSource(location.href.split('#')[0])}>导入
   Learning OS</a>` with 2-step instructions; plus a "copy" fallback.
9. **`#/import`**: calls `listenForBookmarklet`; shows "正在接收文章…"; on success navigates to the
   reader; on error shows it; after 20 s without a message explains how to use the bookmarklet.
10. Polish: `prefers-reduced-motion` disables the grow/slide animations; focus-visible styles;
    no layout shift when the card opens; works at 375px wide; no horizontal scroll anywhere.

## Done means

`npm run check` (0 errors, 0 warnings), `npm test`, `npm run build` all pass; first-load JS
≤ 120 kB gzip (excluding lazy chunks and fonts); every route works with the stubs in
`npm run dev`; `docs/reports/ui-M1.md` written with what you built, what you skipped, the command
results, and screenshots or notes of desktop and 375px layouts if you can take them.
