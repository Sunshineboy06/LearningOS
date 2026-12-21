# Learning OS 英语板块共享核心接口说明（Coach 智能化 + 学习词典精修）

> 维护人：Antigravity（核心与数据层）
> 消费方：DeepSeek（前端工作台与学习界面） / Codex（技术评审与独立验收）
> 原则：所有核心功能均通过 `src/lib/index.ts` 导出，UI 严禁深层导入 `src/lib/*/*`。所有新增与扩展均保持对既有签名和旧版数据的完全向后兼容。

---

## 一、项目一：英语 Coach 智能化与工作台联动接口

### 1.1 会话与工作台消息入口（扩展既有签名）

```ts
export interface EnglishCoachTurnContext {
  taskId: string;
  materialId: string | null;
  focus?:
    | { source: 'material'; blockIndex: number; start?: number; end?: number }
    | { source: 'draft'; start: number; end: number; updatedAt?: number; version?: number };
  playback?: {
    blockIndex: number;
    playing: boolean;
    /** 正在播放或刚停播时的句内位置（可选） */
    sentenceIndex?: number;
    /** 仅播放指定范围时（如“长文末两段”） */
    range?: { startBlock: number; endBlock: number };
  };
  /** 当轮若刚完成真实发音评分，可直接随消息传入（禁止传音频 Blob） */
  pronunciation?: PronunciationResult;
  /** 最近一次草稿批改记录 ID（可选） */
  latestGradeAttemptId?: string;
  /** 取消控制与流式文本回调（均可选，仅浏览器内存使用） */
  signal?: AbortSignal;
  onDelta?: (delta: string, full: string) => void;
  /** 入口标识：首页或工作台 */
  entry?: 'home' | 'workspace';
}

export function sendEnglishCoachMessage(
  sessionId: string,
  text: string,
  context?: EnglishCoachTurnContext
): Promise<EnglishCoachTurnResult>;
```

- **坐标约定**：`blockIndex` 从 `0` 起对应 `material.blocks` 原索引；文本偏移按 JavaScript UTF-16 索引，左闭右开 `[start, end)`；起止相同表示光标。
- **向后兼容**：继续支持 2 参数 `sendEnglishCoachMessage(sessionId, text)`。
- **返回值增量字段（`EnglishCoachTurnResult`）**：
  - `detail`: 最新会话详情（含隔离后的 `draft`、`drafts`、`unassignedDrafts`、`activeTask` 等）
  - `reply`: Coach 回复正文（已取消 1000 字符截断）
  - `effect?: 'read' | 'stop-reading' | 'record'`（用户拒绝录音时绝不会返回 `'record'`）
  - `playbackCommand?: { action: 'play' | 'replay' | 'pause' | 'stop'; startBlock?: number; endBlock?: number; sentenceIndex?: number }`（支持“重播末句”“用最后两段播放”）
  - `clarify?: string[]`
  - `toolCalls?: EnglishCoachToolTrace[]`（本轮实际执行并校验通过的工具记录）
  - `card?: EnglishCoachMessageCard`（结构化学习卡片：题目、提示、判题证据、跟读弱项、表达复习、批改反馈、个性化证据等）
  - `pendingAction?: EnglishCoachPendingAction`（需用户确认的写操作，如收藏表达或替换草稿）
  - `stale?: boolean`（迟到/并发过期响应标记，UI 收到 `stale: true` 时不应覆盖新状态）
  - `degradedReason?: 'no-ai' | 'ai-error' | 'timeout' | 'invalid-action' | 'prompt-injection'`

**调用示例（工作台带选区与播放位置）：**

```ts
const res = await sendEnglishCoachMessage(sessionId, '停一下，解释刚才那句为什么转折', {
  taskId: detail.activeTask!.id,
  materialId: detail.material?.id ?? null,
  playback: { blockIndex: 4, playing: true },
  entry: 'workspace'
});
// res.effect === 'stop-reading'
// res.playbackCommand?.action === 'stop'
// res.reply 给出第 5 段转折的完整中文解释
```

---

### 1.2 草稿隔离、多版本与旧版草稿认领

```ts
export interface EnglishCoachDraftOptions {
  /** 指定草稿所属材料 ID；null 表示无材料自由草稿 */
  materialId?: string | null;
  taskId?: string;
  level?: EnglishCoachLevel;
  selectionEnd?: number;
  /** 乐观并发保护：若服务器/库中已有更新版本，拒绝覆盖 */
  expectedVersion?: number;
}

export interface EnglishCoachDraftQuery {
  materialId?: string | null;
  taskId?: string;
}

export function saveEnglishCoachDraft(
  sessionId: string,
  mode: EnglishCoachMode,
  draft: { content: string; cursor?: number; scrollTop?: number; selectionEnd?: number },
  opts?: EnglishCoachDraftOptions
): Promise<EnglishCoachDraft>;

export function getEnglishCoachDraft(
  sessionId: string,
  mode: EnglishCoachMode,
  opts?: EnglishCoachDraftQuery
): Promise<EnglishCoachDraft | null>;

export function listEnglishCoachDrafts(
  sessionId: string,
  opts?: { mode?: EnglishCoachMode; includeUnassigned?: boolean }
): Promise<EnglishCoachDraft[]>;

export function assignEnglishCoachLegacyDraft(
  sessionId: string,
  draftId: string,
  materialId: string | null
): Promise<EnglishCoachDraft>;
```

- **存储规则**：同会话同模式下不同材料（A vs B）分别存储在隔离主键 `${sessionId}:${mode}:m:${materialId}`，无材料为 `${sessionId}:${mode}:none`。
- **旧版与备份兼容**：旧单键 `${sessionId}:${mode}` 永不静默覆写或串用；若会话仅有一份目标材料，自动按回退可读出；若会话已存在多个材料导致归属不明，旧稿进入 `detail.unassignedDrafts`（`legacy: true`），由前端提示用户调用 `assignEnglishCoachLegacyDraft` 确认归属。

---

### 1.3 任务切换、精准恢复与练习配置

```ts
export interface SwitchEnglishCoachModeOptions {
  materialId?: string;
  taskId?: string;
  /** 'carry' = 携带当前材料新练或恢复同材料任务（默认）；'resume' = 精准恢复该模式最近的暂停任务及其原材料 */
  strategy?: 'carry' | 'resume';
}

export function switchEnglishCoachMode(
  sessionId: string,
  mode: EnglishCoachMode,
  opts?: SwitchEnglishCoachModeOptions
): Promise<EnglishCoachSessionDetail>;

export function resumeEnglishCoachTask(
  sessionId: string,
  taskId: string
): Promise<EnglishCoachSessionDetail>;

export function updateEnglishCoachTaskConfig(
  sessionId: string,
  patch: EnglishCoachTaskConfigPatch
): Promise<EnglishCoachSessionDetail>;

export function updateEnglishCoachSessionPreferences(
  sessionId: string,
  patch: Partial<EnglishCoachPreferences>
): Promise<EnglishCoachSessionDetail>;
```

- **关键语义**：
  - 「用 B 练翻译」→ `switchEnglishCoachMode(sid, 'translation', { materialId: b.id })`（保留材料 A 的暂停任务与 A 的译稿）。
  - 「回到刚才的翻译」→ `resumeEnglishCoachTask(sid, taskId)` 或 `switchEnglishCoachMode(sid, 'translation', { strategy: 'resume' })`（完整恢复原任务 A 的材料、草稿、光标和滚动位置）。

---

### 1.4 听力/阅读结构化出题、提示、判题与证据定位

```ts
export interface EnglishCoachQuizOptions {
  examStyle?: 'cet4' | 'cet6' | 'free';
  count?: number; // 1..8
  delivery?: 'one_by_one' | 'all';
  blockRange?: { startBlock: number; endBlock: number };
}

export function generateEnglishCoachQuiz(
  sessionId: string,
  opts?: EnglishCoachQuizOptions
): Promise<EnglishCoachQuizState>;

export function requestEnglishCoachQuizHint(
  sessionId: string,
  questionId: string
): Promise<EnglishCoachQuizHintResult>;

export function submitEnglishCoachQuizAnswer(
  sessionId: string,
  questionId: string,
  answer: string
): Promise<EnglishCoachQuizGradeResult>;
```

- **JSON 示例（`EnglishCoachQuizState`）**：

```json
{
  "id": "quiz-1",
  "materialId": "mat-1",
  "examStyle": "cet6",
  "delivery": "one_by_one",
  "currentIndex": 0,
  "questions": [
    {
      "id": "q-1",
      "index": 1,
      "kind": "choice",
      "stem": "Why did the speaker decide to postpone the launch?",
      "options": ["A. Lack of funding", "B. Safety review", "C. Market shift", "D. Staff shortage"],
      "status": "unanswered",
      "attempts": []
    }
  ]
}
```

- **安全与隐藏答案**：未答对或未揭示前，`EnglishCoachQuizQuestion` 对前端暴露的视图中可带 `revealed?: boolean`，提示调用 `requestEnglishCoachQuizHint` 只返回线索（如指向转折句而不透露选项）。判题后返回 `correct`、`explanation` 以及校验过不越界的 `evidence: { blockIndex, quote }` 方便 UI 跳转定位原文。

---

### 1.5 跟读评分分析、作文批改、表达确认与个性化画像

```ts
export function recordEnglishCoachPronunciation(
  sessionId: string,
  input: {
    blockIndex: number;
    targetText: string;
    result: PronunciationResult;
  }
): Promise<EnglishCoachPronunciationAnalysis>;

export function gradeEnglishCoachDraft(
  sessionId: string,
  opts?: {
    level?: EnglishCoachLevel;
    kind?: 'cet_writing' | 'zh_to_en' | 'free_writing';
    hintOnly?: boolean;
  }
): Promise<EnglishCoachDraftGradeResult>;

export function getEnglishCoachEvidenceProfile(opts?: {
  sessionId?: string;
}): Promise<EnglishCoachEvidenceProfile>;

export function confirmEnglishCoachAction(
  sessionId: string,
  proposalId: string,
  approved: boolean
): Promise<EnglishCoachActionResult>;
```

- **错误处理与降级**：
  - 无 AI 配置时：`gradeEnglishCoachDraft`（正式批改）和 AI 生成/开放判题抛出或返回明确降级说明；`recordEnglishCoachPronunciation`、`switchEnglishCoachMode`、本地停播/朗读、客观选择题判题、表达库查询与本地词典完全可用，**不编造评分**。
  - 拒绝保存/拒绝录音：`confirmEnglishCoachAction(sid, id, false)` 不写入数据库并清除待确认操作；会话内 `preferences.declineRecording === true` 时不发送 `'record'` 动作。

---

## 二、项目二：学习词典精修与扩展能力接口

> 既有 `lookup`、`exactEntry`、`listDictionaryWords`、`getCachedEnSenses`、`saveCachedEnSenses`、`explainInContext` 签名与行为完全保留。

### 2.1 类型定义

```ts
export interface DictPronunciationVariant {
  pos: string;
  ipa: string;
  note?: string;
}

export interface DictCollocation {
  phrase: string;
  meaning: string;
  pos?: string;
  note?: string;
}

export interface DictExample {
  en: string;
  zh: string;
  source: 'original' | 'exam';
  sensePos?: string;
}

export interface DictSecondarySense {
  pos: string;
  meaning: string;
  cue?: string;
  example?: { en: string; zh: string };
}

export interface DictConfusableItem {
  word: string;
  diff: string;
}

export interface DictDerivation {
  word: string;
  pos?: string;
  relation: string;
  meaning?: string;
}

export interface DictAnomalyInfo {
  kind: 'fragment' | 'abbreviation' | 'prefix' | 'misspelling' | 'case-collision';
  note: string;
  suggestedHeadword?: string;
}

export interface DictLearnerExtension {
  word: string;
  pronunciations?: DictPronunciationVariant[];
  collocations?: DictCollocation[];
  examples?: DictExample[];
  secondarySenses?: DictSecondarySense[];
  confusables?: DictConfusableItem[];
  derivations?: DictDerivation[];
  anomaly?: DictAnomalyInfo;
}

export interface DictContextMatch {
  senseIndex: number;
  sense: Sense;
  matchedCollocation?: DictCollocation;
  matchedPronunciation?: DictPronunciationVariant;
  reason: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface RichLookupOptions {
  sentence?: string;
  includeExtension?: boolean;
  includeAiContext?: boolean;
  signal?: AbortSignal;
}

export interface RichLookupResult extends LookupResult {
  extension: DictLearnerExtension | null;
  contextMatch: DictContextMatch | null;
  aiContext?: ContextMeaning;
}

export interface DictLearnerExtMeta {
  version: string;
  buildDate: string;
  entryCount: number;
  totalBytes: number;
  largestShardBytes: number;
  shardHashes: Record<string, string>;
  coverage?: Record<string, number>;
}
```

### 2.2 导出函数

```ts
/** 按需懒加载 public/dict/ext/<letter>.json，带内存与 Cache API 离线缓存；缺失时返回 null */
export function lookupLearnerExtension(word: string): Promise<DictLearnerExtension | null>;

/** 纯本地、零网络语境匹配（匹配搭配、大小写区分如 Polish/polish、熟词僻义与分词性读音；经 src/lib/index.ts 懒加载暴露为异步接口） */
export function matchContextSense(
  entry: DictEntry,
  sentence: string,
  ext?: DictLearnerExtension | null
): Promise<DictContextMatch | null>;

/** 组合基础查词 + 扩展信息 + 本地语境匹配 + 可选 AI 语境释义 */
export function lookupWithLearnerDetails(
  word: string,
  opts?: RichLookupOptions
): Promise<RichLookupResult>;

/** 读取扩展词典元数据（版本号与分片覆盖信息） */
export function getDictLearnerMeta(): Promise<DictLearnerExtMeta | null>;
```

**调用示例（阅读器/查词卡/Coach 共用）：**

```ts
const detail = await lookupWithLearnerDetails('address', {
  sentence: 'We need to address this urgent issue immediately.',
  includeExtension: true
});
// detail.entry?.senses[0] -> { pos: 'n.', meaning: '地址；演说' }
// detail.contextMatch?.sense -> { pos: 'v.', meaning: '处理，应对；向……讲话；写地址' }
// detail.extension?.collocations -> [{ phrase: 'address an issue', meaning: '处理/解决一个问题' }, ...]
```

**离线与降级约定：**
- 扩展分片独立放在 `public/dict/ext/[a-z].json` 与 `public/dict/ext/meta.json`，基础包 `public/dict/[a-z].json` 保持 ≤ 12,000,000 B 与按需首字母懒加载。
- 若在断网且未曾缓存扩展分片的情况下查词，`lookupLearnerExtension` 静默返回 `null`，基础 `lookup` / `exactEntry` 照常可用。

---

## 三、生词复习与知识闪卡通知分流约定（`notifications.ts`）

- 遵循 [英语生词与知识闪卡分流](english-review-split.md)，`refreshNotifications(now)` 复用 `dueCount(now)`（`review.ts`）与 `dueFlashcardCount(now)`（`flashcards.ts`），各自生成独立提醒与独立跳转目标：
  - 英语生词到期（`wordsDue > 0`）：`dedupeKey = "review_due_words:<YYYY-MM-DD>"`，`actionRoute = "#/review?tab=words"`。
  - 知识闪卡到期（`flashcardsDue > 0`）：`dedupeKey = "review_due_cards:<YYYY-MM-DD>"`，`actionRoute = "#/review?tab=cards"`。
- `DERIVED_DEDUPE_PREFIXES` 保留历史前缀 `review_due:`，旧版混合通知 `review_due:<YYYY-MM-DD>` 在下次刷新时自动软关闭（`dismissed: true`），不删除历史、不重复提醒、不误跳路由。

---

## 四、当前实现状态

| 模块/能力 | 状态 | 备注 |
|---|---|---|
| 共享类型与入口契约（`types.ts` / `index.ts`） | 已完成 · 已验 | 保持既有签名与 v10 备份向后兼容，`contract.test.ts` 通过 |
| Coach 数据层隔离与恢复修复 | 已完成 · 已验 | 分材料草稿键 + 遗留草稿认领 + 精准任务恢复 |
| Coach 轻量化 Agent Harness & 12 工具 | 已完成 · 已验 | 去除关键词抢先拦截，支持流式与无模型降级 |
| 学习词典扫描、889+10180 精修与扩展包 | 已完成 · 已验 | 保留 Codex 207+123 修订；扩展包 `ext/[a-z].json` 确定性构建 |
| 按需扩展加载与本地语境释义 | 已完成 · 已验 | `dict/ext/*.json` 懒加载与 Cache API 离线缓存 + `lookup_word_context` 联动 |
| 生词与知识闪卡通知分流 | 已完成 · 已验 | `review_due_words:` / `review_due_cards:` 独立去重与 `#/review?tab=*` 跳转 |
