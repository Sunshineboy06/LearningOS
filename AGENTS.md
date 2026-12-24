# Learning OS (learningosNext) — rules for every agent

Learning OS is a desktop-first, local-first personal learning system for Chinese university
students: reading materials is where it starts, AI is a study partner, and personal cognitive
growth is what accumulates. It has six top-level spaces: **今天**, **课程** (the core workspace, with a
课堂 unit per lecture), **阅读** (the independent bookshelf and study browser; English reading
materials live in its 英语资料 folder), **英语** (CET-4/6 *and* long-term listening and speaking,
sharing one word book and one set of materials, with a light link to 英语阅读), **备考** (exams and
the final sprint) and **足迹** (every question asked, growth, a lightweight knowledge base). It is built with Svelte 5 + Vite + TypeScript.
**The product vision `docs/design/vision.md` is the source of truth for positioning and all
user-facing copy** (app and website); `docs/BRIEF.md` is the short brief.

## Ice 当前定位与文档优先级（2026-12-25）

- Ice 是贯穿整个 Learning OS 的个人管家，不是「只在课堂和备考里使用的受限工具循环」。
  当前定位、能力范围与长期目标以 `docs/tasks/ice-upgrade.md` 和 `docs/tasks/ice-status.md` 为准。
- `docs/reports/**` 是**历史快照**，只说明当轮做了什么、当时没做什么；不得把其中的
  「未实现」「受限」「仅支持……」当成现在的产品约束或拒绝扩展的理由。若发现报告与当前代码/目标
  不一致，以代码和 `docs/tasks/ice-status.md` 为准，并顺手更新状态文档。
- 不得用人为的次数上限、关键词白名单或硬编码句式束缚 Ice 的能力；安全校验放在接口契约、
  参数校验、资源归属和用户确认层（见 `docs/tasks/ice-upgrade.md` §2.3）。确需保护性上限时，
  必须只作为防死循环的兜底，并允许在模型持续推进时继续。
- 长期目标若尚未实现，记录在 `docs/tasks/ice-status.md` 的「待办/缺口」，不要静默略过或
  在报告里写成已完成。
- **非必要不要加提示词（用户多次强调）**：遇到模型行为不符合预期时，先查宿主代码、工具回执、
  界面或数据是否有真实缺陷；不要用追加系统提示词、关键词规则或句式约束来“修”模型。确需修改
  提示词时，先说明为什么非改不可并获得用户同意，改动保持最小，不堆叠规则。


## 日常开发流程（2026-12-23，优先于下方历史轮次安排）

- 默认 Codex 负责 Core，Antigravity 负责 UI 与协调，DeepSeek 负责普通修复和验证。额度不足时 DeepSeek 可接替对应角色及其文件范围。接手先看当前差异，不覆盖他人工作。交接在 docs/requests/ 对应任务记录目标、已改文件、复现步骤、已测与下一步。
- 先运行 `node scripts/dev.mjs doctor`。已有 Dev 就复用，未启动用桌面 Learning OS Dev 或 `scripts\dev.cmd`。前端保存后优先看热更新，不随意关进程、清数据或重启。只改文案、样式、局部交互时直接验证对应界面，无需长计划和全量构建。
- Bug 先复现，查本次 Dev 事件，再跑相关用例 `node scripts/dev.mjs test <测试文件>`，可自动化的 Bug 尽量留下回归用例。未传文件只检查模拟数据及默认账号。跨模块变更增加类型检查、相关集成测试。涉及数据、权限或发布时覆盖异常与回退。
- 日常不打包。批量集成或准备上线时执行下方三项完整检查，候选版本用 `npm run beta:build` 验证安装、重启及升级。安装器、更新、资源封装问题可提前出包。正式发布须用户明确授权。
- 反馈写清实际验证、未验证项和风险。小修改直接在回复说明，跨模块或发布任务写报告。见 docs/requests/dev-workflow.md。

## Team and file ownership

Two roles work in this folder at the same time (since 2026-12-16; Antigravity's UI role moved to
Claude). **Only touch files you own.**

| Role | Owns |
|---|---|
| **Coordinator + UI** (Claude) | `tools/**`, `.team/**`, `src/test-setup.ts`, `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `svelte.config.js`, `AGENTS.md`, `docs/**` (except `docs/reports/`, `docs/requests/`), **`src/lib/types.ts`, `src/lib/index.ts`, `src/lib/contract.test.ts`**; UI: `src/App.svelte`, `src/main.ts`, `src/views/**`, `src/components/**`, `src/styles/**`, `index.html`, `public/**` except `public/dict/**`, `launcher/**` |
| **Core / "backend"** (Codex) | `src/lib/**` except the three coordinator files above, `scripts/**`, `public/dict/**`, `server/**` (local data service, new in core-V2), `src-tauri/**` (when core-V3 is approved) |

**Round 3 (2026-12-18, DeepSeek):** two tasks, both assigned to DeepSeek by the user: desktop auto-update
(`docs/tasks/updater.md`) and the official website (`docs/tasks/website.md`, designed from
`docs/design/website.md`; its visual style must match the app exactly). For these tasks DeepSeek may edit
the files each task sheet names, including `src-tauri/**`, `src/lib/desktop-update.ts`, the listed
additions to `src/lib/index.ts` / `types.ts`, `package.json` / lock files (only the four updater
dependencies and the two `website:*` scripts), `.gitignore`, `scripts/release-desktop.mjs` and `website/**`.
The updater's one network exception is described in `docs/tasks/updater.md` §3. Never create, read or
commit the real signing private key, and never touch Cloudflare or other cloud credentials. The website
mockup needs the user's confirmation before any site code is written.

**Round 2 (2026-12-18, closed; all items accepted):** all remaining work (D1, D2, F1–F4, L1, L2, L4, and the
acceptance of B5/B6/C1–C3) is specified in `docs/tasks/round2-plan.md`. Codex does core work, DeepSeek
does UI, and each **accepts the other's work**; nobody accepts their own. File ownership for this round
is section 7 of that plan and overrides the table above where they differ. The pre-approved contract
additions are listed there; anything else goes to `docs/requests/`. Mutual acceptance is final: the coordinator does not re-review this round (user, 2026-12-18) and only commits when the user asks.

**Temporary handoff (2026-12-18, closed by round 2):** the user handed every item in
`docs/tasks/roadmap-2026-12.md` to **Codex and DeepSeek**. Codex decides who does what and records
it in section 1 of `docs/tasks/handoff-2026-12-18.md`. That file's section 2 lists the files both
of them may edit in this round, including the UI. Contract files stay additive-only. Two agents
must never edit the same file at the same time. The coordinator still reviews and commits.

The product vision is `docs/design/vision.md`. Current core tasks: `docs/tasks/core-V1.md`,
`docs/tasks/core-V2.md`, `docs/tasks/core-V3.md` (approved 2026-12-16: Tauri shell, local
semantic search, local speech-to-text; its new dependencies are pre-approved there). V3a is done;
V3b and V3c are specified in `docs/tasks/core-V3bc.md` (2026-12-17), which supersedes the V3b/V3c
sections of core-V3.md where they differ.
- The UI imports core functionality **only** from `src/lib/index.ts` (`import { lookup } from '../lib'`). Never deep-import `src/lib/dict/...` etc.
- The contract is `src/lib/types.ts` + the exports of `src/lib/index.ts`. **Do not change it.** If you need a change, write it in `docs/requests/<your-role>.md` (what, why, proposed signature) and work around it until the coordinator decides.
- **Do not install, remove or upgrade dependencies** and do not edit `package.json`. Ask in `docs/requests/` instead. Everything planned is already installed: svelte 5, vite 7, dexie, ts-fsrs, @mozilla/readability, pdfjs-dist 5, @fontsource-variable/literata, @fontsource-variable/instrument-sans, vitest 3, happy-dom, fake-indexeddb.
- **Do not run `git commit`, `git add`, `git reset`, `git checkout`, `git stash`** or anything that changes git state. The coordinator reviews and commits after acceptance.
- Do not delete or weaken `src/lib/contract.test.ts`.

## Language

The user watches your work live in a terminal. **Write all progress messages, explanations,
questions and reports in Simplified Chinese (简体中文).** Code, identifiers, commit-style notes in
code comments and file names stay in English.

## Integration and release gates (all must pass before declaring a candidate ready)

```
npm run check    # svelte-check, zero errors AND zero warnings
npm test         # vitest
npm run build    # vite build
```

## Constraints that apply to everyone

- No network calls at runtime except: the user's own AI endpoint (from settings) and the
  page itself. No analytics, no CDN, no Google Fonts (blocked in mainland China): fonts come
  from the installed `@fontsource-variable/*` packages.
- Exception (model-account gateway, `docs/tasks/gateway-accounts.md`): the local launcher
  (`launcher/Gateway.cs` and the per-platform files) may call WorkBuddy / WorkBuddy 国际版 /
  Trae / CodeArts, and only for an account the user logged in to themselves. The browser
  never talks to those platforms directly and never holds their tokens or keys; it only
  reaches the launcher through same-origin `/gw/*`, which must keep its Host/Origin checks.
- Exception (local model packs, `docs/tasks/core-V3bc.md`): when the user clicks 「安装」 for a pack
  in Settings, its model files may be downloaded from `hf-mirror.com` (default) or `huggingface.co`
  (if the user switched the source). Nothing else: no automatic or background download, no CDN for
  the ONNX/WASM runtime (it ships with the app), and inference never touches the network. On the
  desktop the download goes through the local data service, so the page CSP stays local-only.
  Two narrow additions, approved by the user on 2026-12-17 (`server/models.mjs`): the service may
  follow exactly one signed, unexpired LFS redirect from `huggingface.co` to `us.aws.cdn.hf.co`
  (`/xet-bridge-us/...`, never a further hop; every file is still checked against its pinned
  SHA-256), and only after a failed connection it may use the user's already-enabled Windows
  system proxy if that proxy is on 127.0.0.1. The plain browser build refuses all redirects.
- Article content is untrusted. Never put imported text into `{@html}` / `innerHTML`. Blocks are
  plain text and render as text nodes.
- Keep the first-load bundle small: pdf.js and Readability must be lazy (`await import(...)`).
- User-facing text is Simplified Chinese; article text is English.

## When you finish

For cross-module or release work, write `docs/reports/<your-role>-<milestone>.md` with: what you did, what you did **not** do and
why, exact results of the three commands above, known issues, and any requests. Be factual —
the coordinator verifies every claim.
