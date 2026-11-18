# Product brief — Learning OS v1 (English reader)

## Who and why

A Chinese university student or researcher reading real English: news and magazine articles,
and academic papers (often two-column PDFs from arXiv or journals). They stop at unfamiliar
words. Today they copy the word into a dictionary app, lose their place, and forget the word a
week later. Learning OS keeps them in the text: click a word, see the meaning, save it, and meet
it again — in review and, underlined, in every later article where it appears.

Mainly used on a **desktop browser** (Edge/Chrome). Must still work well on a phone.

## Core loop

1. **Import** — paste text; drag in a PDF/TXT/MD/HTML file; or, on any web article, click the
   "导入 Learning OS" bookmarklet in the bookmarks bar (sends the page to the app; no server).
2. **Read** — a calm, typographically excellent reading column. Progress is remembered.
3. **Look up** — click any word: a definition card opens right at the word.
   Card: headword, IPA, 🔊 pronounce, part of speech + Chinese meanings, exam tags
   (四级/六级/考研/雅思/托福/GRE), the sentence it came from, **收藏** (save) toggle, and — if
   the user configured an AI key — "看语境释义" (meaning in this sentence).
   Inflections resolve to the headword (`studied` → `study`, "由 studied 变形而来").
4. **Remember** — saved words are underlined (thin blue-pencil line) wherever they appear in any
   article. The word book lists them with their source sentences. Daily review uses FSRS.
5. **Listen** — read the article aloud with the browser's own voices; the current paragraph is
   marked; click a paragraph to start there.

## Screens

| Route (hash) | Screen |
|---|---|
| `#/` | 书架 Library: import area + article list (title, site/file, word count, progress, date) |
| `#/read/<id>` | 阅读 Reader |
| `#/words` | 词本 Word book: saved words, search, filter by exam tag, source sentences, remove |
| `#/review` | 复习 Review: due cards, reveal, rate 重来/困难/良好/简单 with next interval shown |
| `#/settings` | 设置: AI provider (presets + base URL/key/model, test connection), voice, bookmarklet install |
| `#/import` | Bookmarklet landing page: receives the article, then goes to the reader |

## Design direction (decided — follow it)

- **Subject**: reading and marking up real English text. Calm, precise, a little bookish — not
  a gamified language app. No mascots, no confetti, no gradients, no emoji as icons.
- **The one memorable thing**: the definition card **grows out of the clicked word** (transform
  origin at the word, short spring, ~180 ms) and saved words carry a **thin blue-pencil
  underline** everywhere they reappear. Spend the boldness there; keep everything else quiet.
- **Palette** (light / dark, tune exact values but keep the roles):
  - paper `#f5f6f3` (porcelain with a faint cool-green cast) / `#14161a`
  - surface `#ffffff` / `#1b1e23`
  - ink `#1d2026` / `#e7e9ee`; ink-2 secondary `#4b505c` / `#a9aebb`; ink-3 tertiary `#7a7f8c` / `#7d8290`
  - rule `#e1e3de` / `#2a2e35`
  - **blue pencil** `#2c46d9` / `#8fa0ff` — the only accent: looked-up word, saved underline, primary action
  - blue wash `#e9edff` / `#1e2440` for the active word highlight
  - Exam tags are neutral chips, not a rainbow.
- **Type**: reading text in **Literata Variable** (designed for long screen reading), ~19–20px,
  line-height ~1.7, measure ~66ch. UI in **Instrument Sans Variable**. Chinese falls back to the
  system UI font (PingFang SC / Microsoft YaHei). Headword in the card: Literata, large, slightly
  italic or optical-size display. Use `@fontsource-variable/*` imports; no external fonts.
- **Layout**: desktop — narrow left rail (书架 / 词本 / 复习 with due badge / 设置); reader column
  centred. Phone (< 720px) — bottom tab bar; the definition card becomes a bottom sheet.
  Library is a **list**, not a card grid.
- **Motion**: only in response to the user — card open/close, save toggle, route change (View
  Transitions API if available), review card flip/next. No scroll-triggered section fade-ins.
  Respect `prefers-reduced-motion`.
- Avoid the generated-page tells: ALL-CAPS eyebrow labels, `·`-joined meta strings everywhere,
  `→` on every link, identical rounded cards with soft shadows on everything.
- **Highlights**: use the CSS Custom Highlight API (`CSS.highlights`) for the active word, saved
  words and the paragraph being read aloud — no DOM wrapping of words. Degrade silently where
  unsupported.
- Accessibility: visible focus, keyboard: `Esc` closes the card, `S` toggles save when the card
  is open, `Space` pauses read-aloud; the card is a labelled dialog.

## Out of scope for v1

Accounts, sync, CET mock exams, listening exercises, user-made decks, browser extension.
