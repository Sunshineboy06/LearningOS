# Product brief — Learning OS

> **Positioning (2026-12-18): `docs/design/vision.md` is the source of truth.** Where this brief
> differs from it, the vision wins. This brief was written for v1 (the English reader) and its
> later sections describe that reader in detail; they still apply to the 英语 space.

Learning OS is a desktop-first, local-first personal learning system for Chinese university
students: **reading materials is where it starts, AI is a study partner, and personal cognitive
growth is what accumulates over time.** It stitches together the five or six separate tools a
student uses, and it follows the two real rhythms of university study: focusing to truly
understand one lecture or concept, and catching up before an exam by cashing in every bit of
earlier effort.

Five spaces, with a shared layer underneath (AI companion, learning memory, hybrid search, FSRS
review, local data folder with open Markdown):

- **今天** — pick up where you left off; quiet on normal days, a focused sprint view near exams.
- **课程** — the core workspace: one space per course, a 课堂 (lecture) unit for in-class
  questions and after-class merging of board photos, transcripts and slides; materials,
  chapters, tasks, practice.
- **英语** — two lines sharing one word book and one set of materials: **CET-4/6** (vocabulary,
  writing and Chinese-to-English translation with feedback, past-paper reading) and **long-term
  listening and speaking** (in-context lookup, saved words underlined on every reappearance,
  blind listening → intensive listening → shadowing/retelling, speaking prompts for external
  voice chat). Same article: read today, listen tomorrow, retell the day after, write next week.
- **备考** — exams and the final sprint: scope by lectures, diagnosis, drills, timed mocks,
  night-before checklist, morning cheat sheet, full review handout.
- **足迹** — every question asked, its status (待验证 → 懂了 → 能独立做对了), blind-spot insights
  only when evidence is sufficient, the growth story, and a lightweight knowledge base.

Stickiness comes from "it knows me better over time", not from anxiety.

## Who and why — English reading (the 英语 space, v1)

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
| `#/` | 今天 Today: pick up where you left off (reading, lectures, review, upcoming exams) |
| `#/reading` | 阅读空间: import area + article shelf (also `#/library`) |
| `#/read/<id>` | 阅读 Reader |
| `#/spaces` | 课程: course list with exam countdowns and progress |
| `#/spaces/<id>` | 课程详情: overview, study materials, chapter knowledge, planner, exams, memory (`?tab=`, `?mode=sprint`) |
| `#/words` | 词本 Word book: saved words, search, filter by exam tag, source sentences, remove |
| `#/review` | 复习 Review: due words and course flashcards in one queue |
| `#/sites` | 发现好文章: curated external reading sources (inside the reading space) |
| `#/settings` | 设置: AI provider (presets + base URL/key/model, test connection), voice, bookmarklet install |
| `#/import` | Bookmarklet landing page: receives the article, then goes to the reader |

## Design direction (decided — follow it)

> **M2 update (2026-11-18): the visual direction below is superseded by the approved mockup
> `docs/design/final-home.html` and the spec in `docs/tasks/ui-M2.md`.** The user found the M1
> look "like an unfinished bare house". Typography, highlight mechanics and accessibility rules
> in this section still apply; palette, layout and motion rules are replaced.

- **Subject**: reading and marking up real English text. Lively home, calm reader. No mascots,
  no confetti, no emoji as icons.
- **Memorable things**: the home page's animated aurora + live product demo; in the reader, the
  definition card **grows out of the clicked word** and saved words carry an underline (accent
  colour) everywhere they reappear.
- **Palette**: four user-selectable themes (书房 / 晨雾 / 薄荷 / 晴紫), default 晨雾 — values in
  `docs/design/final-home.html`.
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
