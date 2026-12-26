import { recentPracticeArticles } from '../english';
import { lookupWithLearnerDetails } from '../dict/context-sense';
import { db } from '../db';
import { englishCoachChanged as changed } from '../events';
import type {
  EnglishCoachLengthHint,
  EnglishCoachLevel,
  EnglishCoachMaterialLanguage,
  EnglishCoachMaterialSpec,
  EnglishCoachMessageCard,
  EnglishCoachMode,
  EnglishCoachPendingAction,
  EnglishCoachPlaybackCommand,
  EnglishCoachSessionDetail,
  EnglishCoachToolTrace,
  EnglishCoachTurnContext
} from '../types';
import { extractDraftParagraphRange, extractMaterialRangeText } from './context-builder';
import {
  checkExpressionUsage,
  proposeSaveExpression,
  queryExpressions,
  recordExpressionPracticeEvidence
} from './expression-coach';
import { detectExpressionSaveVeto } from './fast-path';
import { generateCoachMaterial } from './material-gen';
import { buildEvidenceProfile } from './personalization';
import { createCoachQuiz, getQuizHint, gradeQuizAnswer, sanitizeQuizForClient } from './quiz-engine';
import { MODE_LABELS, MODE_SET, nextStamp, normalizeLevel } from './shared';
import { analyzePronunciationScore } from './speaking-coach';
import {
  createEnglishCoachMaterial,
  createEnglishCoachMaterialFromArticle,
  getEnglishCoachSession,
  recordEnglishCoachPlaybackRange,
  setEnglishCoachMaterial,
  switchEnglishCoachMode
} from './store';
import { evaluateCoachDraft } from './writing-coach';

export interface ToolCallInput {
  tool: string;
  args: Record<string, unknown>;
}

export interface ToolExecutionState {
  detail: EnglishCoachSessionDetail;
  userText: string;
  turnContext?: EnglishCoachTurnContext;
  refusesRecording: boolean;
  refusesSave: boolean;
  traces: EnglishCoachToolTrace[];
  readOnlyOutputs: Array<{ tool: string; result: unknown }>;
  replyAdditions: string[];
  effect?: 'read' | 'stop-reading' | 'record';
  playbackCommand?: EnglishCoachPlaybackCommand;
  clarify?: string[];
  card?: EnglishCoachMessageCard;
  pendingAction?: EnglishCoachPendingAction;
  terminalActionExecuted: boolean;
  hasRejectedAction: boolean;
}

export const COACH_TOOL_DESCRIPTIONS = [
  'read_material_range(startBlock, endBlock): 读取当前材料指定 0-based 段落区间',
  'read_draft_range(startParagraph?, endParagraph?): 读取当前材料对应的草稿段落与总段数',
  'lookup_word_context(word, sentence?): 查学习词典、搭配、熟词僻义与语境匹配',
  'control_playback(action:"play"|"replay"|"pause"|"stop", startBlock?, endBlock?, sentenceIndex?): 控制朗读/重播/停播（仅当有素材时可播放）',
  'switch_or_resume_task(mode?, taskId?, materialId?, strategy?:"carry"|"resume"): 切换练习模式或精准恢复之前的暂停任务',
  'select_recent_article(articleId?, targetMode?, listOnly?): 查看或载入「英语读」最近阅读过的文章',
  'generate_material(topic, kind?, language?:"en"|"zh"|"bilingual", level?, lengthHint?:"short"|"medium"|"long", mode?, basedOnCurrentMaterial?, speakers?): 生成或基于当前材料改写新练习素材',
  'manage_quiz(operation:"create"|"hint"|"grade", examStyle?:"cet4"|"cet6"|"free", count?, delivery?:"one_by_one"|"all", startBlock?, endBlock?, questionId?, answer?): 围绕当前材料出理解题、只给线索提示、或判题定位原文证据',
  'grade_draft(hintOnly?:boolean, level?, kind?:"cet_writing"|"zh_to_en"|"free_writing"): 对当前草稿给启发提示(hintOnly:true)或正式打分批改(hintOnly:false)',
  'analyze_pronunciation(): 分析最新一次真实跟读评分并生成弱项跟读练习（无真实评分时拒绝编造分数）',
  'manage_expressions(operation:"list"|"propose_save"|"save"|"practice"|"check_usage", query?, text?, meaning?, example?, userSentence?): 查询、收藏确认或练习个人表达库',
  'get_learning_profile(): 读取近期阅读、生词、表达与真实写作/跟读错误画像以提供个性化建议'
];

const READ_ONLY_TOOLS = new Set([
  'read_material_range',
  'read_draft_range',
  'lookup_word_context',
  'get_learning_profile'
]);

function isRec(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asInt(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  return Math.trunc(v);
}

function asStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

// Only the requested target can lift the read limit. A mention elsewhere is not consent.
const requestPrefix = '(?:^|[，。！、,!?？])(?:请|麻烦|帮我|给我|我想|我要|能否|先|再|也|把|请你|一下)*';
const readVerb = '(?:朗读|阅读|读|听|看|播放|重播|复习|解释|分析|讲解|翻译|包括|包含|根据|基于)';
function readRequest(target: string): RegExp {
  return new RegExp(requestPrefix + '(?:' + readVerb + '(?:一下|一遍|这篇|这份材料的)?' + target
    + '|' + target + '(?:请|先|再|帮我|给我)*' + readVerb
    + ')(?:一下|一遍|出题|给我听|吧|好吗|可以吗)*(?:$|[，。！、,!?？])');
}
const fullRequest = readRequest('(?:全文|整篇(?:文章|材料)?|全部段落|全部内容|所有段落)');
const firstRequest = readRequest('(?:第[一1]段|首段|开头那段)');

const NEGATION_TOKEN = /不|别|勿|拒绝|禁止|无需|取消|跳过|排除|算了|没(?:有|要|让)|只(?:听|看|按|根据)|假如|如果/;
const BARE_CANCEL = /^(?:请|那|就|先|嗯|哦)?(?:别|算了|不要|不用|不需要|先不|先别|免了|不必|取消|跳过)(?:了|吧|读|听)?$/;
const QUOTED_SPAN = /[“”「」"‘’]/;

/**
 * A reading request is only cancelled by a negation in ITS OWN clause (or a bare cancellation clause).
 * A negative remark elsewhere ("读全文，不要跳过第三段") must not revoke the request.
 */
export function userExplicitlyRequestsFullMaterial(userText: string, fullOnly = false): boolean {
  const clean = userText.normalize('NFKC').replace(/\s+/g, '');
  if (!clean || QUOTED_SPAN.test(clean)) return false;
  const clauses = clean.split(/[，。；！？、,;!?]+/).filter(Boolean);
  if (clauses.some((clause) => BARE_CANCEL.test(clause))) return false;
  const requestsReading = (clause: string): boolean =>
    fullRequest.test(clause)
    || (!fullOnly && firstRequest.test(clause))
    || /^(?:请|帮我|我想)*从头(?:开始)?(?:听|读|看|播放|出题)(?:一遍|一下|吧)?$/.test(clause);
  return clauses.some((clause) => requestsReading(clause) && !NEGATION_TOKEN.test(clause));
}

function activePlaybackScope(detail: EnglishCoachSessionDetail): { startBlock: number; endBlock: number } | undefined {
  const matId = detail.material?.id;
  const scope = detail.activeTask?.playbackScope;
  if (!scope || !matId || scope.materialId !== matId) return undefined;
  return { startBlock: scope.startBlock, endBlock: scope.endBlock };
}

export async function executeCoachTool(
  call: ToolCallInput,
  state: ToolExecutionState
): Promise<void> {
  const name = call.tool.trim();
  const args = isRec(call.args) ? call.args : {};
  const sessionId = state.detail.session.id;

  const reject = (reason: string) => {
    state.hasRejectedAction = true;
    state.traces.push({ tool: name || 'unknown', ok: false, summary: reason, rejectedReason: reason });
  };

  if (!name) {
    reject('工具名称不能为空');
    return;
  }

  switch (name) {
    case 'read_material_range': {
      const mat = state.detail.material;
      if (!mat || !mat.blocks.length) {
        reject('当前会话没有可用材料');
        return;
      }
      const start = asInt(args.startBlock);
      const end = asInt(args.endBlock);
      if (start === undefined || end === undefined || start < 0 || end < start || start >= mat.blocks.length) {
        reject(`材料区间参数无效（当前共 ${mat.blocks.length} 段）`);
        return;
      }
      let effStart = start;
      let effEnd = Math.min(mat.blocks.length - 1, end);
      // B3: Enforce active playbackScope unless the user explicitly asked for the full text / first paragraph.
      const scope = activePlaybackScope(state.detail);
      const full = scope && userExplicitlyRequestsFullMaterial(state.userText, true);
      if (scope && !full && start === 0 && userExplicitlyRequestsFullMaterial(state.userText)) {
        effEnd = 0;
      } else if (scope && !full) {
        const clampedStart = Math.max(effStart, scope.startBlock);
        const clampedEnd = Math.min(effEnd, scope.endBlock);
        if (clampedStart > clampedEnd) {
          reject(`当前仅授权读取已播放范围（第 ${scope.startBlock + 1}–${scope.endBlock + 1} 段），已拦截越界读取第 ${start + 1}–${end + 1} 段`);
          return;
        }
        effStart = clampedStart;
        effEnd = clampedEnd;
      }
      const blocks = extractMaterialRangeText(mat, effStart, effEnd);
      state.readOnlyOutputs.push({ tool: name, result: { title: mat.title, totalBlocks: mat.blocks.length, blocks } });
      state.traces.push({ tool: name, ok: true, summary: `已读取材料第 ${effStart + 1}–${effEnd + 1} 段` });
      return;
    }

    case 'read_draft_range': {
      const startP = asInt(args.startParagraph) ?? 1;
      const endP = asInt(args.endParagraph);
      const res = extractDraftParagraphRange(state.detail.draft, startP, endP);
      state.readOnlyOutputs.push({ tool: name, result: res });
      state.traces.push({ tool: name, ok: true, summary: `已读取草稿（共 ${res.paragraphCount} 段）` });
      return;
    }

    case 'lookup_word_context': {
      const word = asStr(args.word);
      if (!word) {
        reject('缺少要查询的单词');
        return;
      }
      const sentence = asStr(args.sentence) || undefined;
      const lookup = await lookupWithLearnerDetails(word, { sentence, includeExtension: true });
      state.readOnlyOutputs.push({
        tool: name,
        result: lookup.entry ? lookup : { query: word, found: false, entry: null }
      });
      if (lookup.entry) {
        state.card = { kind: 'lookup', lookup };
      }
      state.traces.push({
        tool: name,
        ok: true,
        summary: lookup.entry ? `已查询「${lookup.entry.word}」` : `词典中未收录「${word}」，将由语境直接说明`
      });
      return;
    }

    case 'control_playback': {
      const action = asStr(args.action) as EnglishCoachPlaybackCommand['action'];
      if (!['play', 'replay', 'pause', 'stop'].includes(action)) {
        reject(`不支持的播放控制动作：${action || '(空)'}`);
        return;
      }
      if ((action === 'play' || action === 'replay') && (!state.detail.material || !state.detail.material.blocks.length)) {
        reject('当前没有可播放的材料，无法开始朗读');
        return;
      }
      const total = state.detail.material?.blocks.length ?? 0;
      const rawStart = asInt(args.startBlock);
      const rawEnd = asInt(args.endBlock);
      const scope = activePlaybackScope(state.detail);
      const sentenceIndex = asInt(args.sentenceIndex);
      let startBlock = rawStart;
      let endBlock = rawEnd;
      if (state.detail.material && (action === 'play' || action === 'replay')) {
        startBlock ??= scope?.startBlock ?? 0;
        endBlock ??= action === 'replay' || sentenceIndex !== undefined ? startBlock : scope?.endBlock ?? total - 1;
        if (startBlock < (scope?.startBlock ?? 0) || endBlock > (scope?.endBlock ?? total - 1) || startBlock > endBlock) {
          reject('播放指令超出当前允许范围，请在播放器中选择新的范围');
          return;
        }
        if (scope && action === 'replay' && sentenceIndex !== undefined) {
          state.detail = await recordEnglishCoachPlaybackRange(sessionId, {
            taskId: state.detail.activeTask?.id,
            materialId: state.detail.material.id,
            startBlock, endBlock, sentenceIndex,
            isSentenceReplay: true,
            source: 'command'
          });
        }
      }
      state.playbackCommand = {
        action,
        ...(startBlock !== undefined ? { startBlock } : {}),
        ...(endBlock !== undefined ? { endBlock } : {}),
        ...(sentenceIndex !== undefined && sentenceIndex >= 0 ? { sentenceIndex } : {})
      };
      if (action === 'stop' || action === 'pause') {
        state.effect = 'stop-reading';
      } else {
        state.effect = 'read';
      }
      state.terminalActionExecuted = true;
      state.traces.push({ tool: name, ok: true, summary: `已执行播放控制：${action}` });
      return;
    }

    case 'switch_or_resume_task': {
      const rawMode = asStr(args.mode);
      const taskId = asStr(args.taskId) || undefined;
      const materialId = asStr(args.materialId) || undefined;
      const strategy = asStr(args.strategy) === 'resume' ? 'resume' : 'carry';

      if (materialId && !state.detail.materials.some((m) => m.id === materialId)) {
        reject('目标材料不属于当前会话，已拒绝切换');
        return;
      }
      if (taskId) {
        const target = state.detail.tasks.find((t) => t.id === taskId && t.status !== 'done');
        if (!target) {
          reject('找不到属于当前会话的可恢复任务');
          return;
        }
        state.detail = await switchEnglishCoachMode(sessionId, target.mode, { taskId: target.id, strategy: 'resume' });
        state.terminalActionExecuted = true;
        state.traces.push({ tool: name, ok: true, summary: `已恢复${MODE_LABELS[target.mode]}任务` });
        return;
      }
      if (!rawMode || !MODE_SET.has(rawMode)) {
        reject(`无效的目标练习模式：${rawMode || '(空)'}`);
        return;
      }
      const mode = rawMode as EnglishCoachMode;
      state.detail = await switchEnglishCoachMode(sessionId, mode, {
        ...(materialId ? { materialId } : {}),
        strategy
      });
      if (mode === 'speaking' && !state.refusesRecording) {
        state.effect = 'record';
      }
      state.terminalActionExecuted = true;
      state.traces.push({ tool: name, ok: true, summary: `已切换到${MODE_LABELS[mode]}模式` });
      return;
    }

    case 'select_recent_article': {
      const recent = await recentPracticeArticles(5);
      const listOnly = args.listOnly === true;
      if (listOnly) {
        state.readOnlyOutputs.push({ tool: name, result: recent.map((a) => ({ id: a.id, title: a.title })) });
        state.traces.push({ tool: name, ok: true, summary: `已读取最近 ${recent.length} 篇阅读文章` });
        return;
      }
      const requestedId = asStr(args.articleId);
      const chosen = requestedId ? recent.find((a) => a.id === requestedId) : recent[0];
      if (!chosen) {
        reject('没有找到最近阅读过的英文文章');
        return;
      }
      const mat = await createEnglishCoachMaterialFromArticle(sessionId, chosen.id);
      const rawTargetMode = asStr(args.targetMode);
      const targetMode: EnglishCoachMode = rawTargetMode && MODE_SET.has(rawTargetMode)
        ? (rawTargetMode as EnglishCoachMode)
        : state.detail.session.mode;
      state.detail = await switchEnglishCoachMode(sessionId, targetMode, { materialId: mat.id });
      if (targetMode === 'speaking' && !state.refusesRecording) {
        state.effect = 'record';
      }
      state.terminalActionExecuted = true;
      state.replyAdditions.push(`已为你载入最近阅读的文章《${chosen.title}》。`);
      state.traces.push({ tool: name, ok: true, summary: `已载入文章《${chosen.title}》` });
      return;
    }

    case 'generate_material': {
      const topic = asStr(args.topic) || (args.basedOnCurrentMaterial ? state.detail.material?.title ?? '' : '');
      if (!topic) {
        reject('缺少生成主题（topic）');
        return;
      }
      const kind = asStr(args.kind) || '短文';
      const rawLang = asStr(args.language);
      const language: EnglishCoachMaterialLanguage | undefined =
        rawLang === 'zh' || rawLang === 'bilingual' || rawLang === 'en' ? rawLang : undefined;
      const level = normalizeLevel(args.level);
      const rawLen = asStr(args.lengthHint);
      const lengthHint: EnglishCoachLengthHint | undefined =
        rawLen === 'short' || rawLen === 'medium' || rawLen === 'long' ? rawLen : undefined;
      const rawMode = asStr(args.mode);
      const requestedMode = rawMode && MODE_SET.has(rawMode) ? (rawMode as EnglishCoachMode) : undefined;
      const base = args.basedOnCurrentMaterial === true ? state.detail.material : null;
      const scope = activePlaybackScope(state.detail);
      const basedOn = base && scope
        ? { ...base, blocks: base.blocks.slice(scope.startBlock, scope.endBlock + 1) }
        : base;
      const speakers = Array.isArray(args.speakers)
        ? args.speakers.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : undefined;

      const spec: EnglishCoachMaterialSpec = {
        topic,
        kind,
        ...(language ? { language } : {}),
        ...(level ? { level } : {}),
        ...(lengthHint ? { lengthHint } : {}),
        ...(requestedMode ? { mode: requestedMode } : {}),
        ...(speakers && speakers.length ? { speakers } : {}),
        ...(basedOn ? { basedOnMaterialId: basedOn.id } : {}),
        raw: state.userText
      };

      // Save generation spec immediately so retry works even if generation fails
      const expectedSeqAtStart = state.detail.session.turnSeq ?? 0;
      const expectedTaskIdAtStart = state.detail.activeTask?.id ?? null;
      await db.englishCoachSessions.update(sessionId, { lastGenerationSpec: spec, updatedAt: Date.now() });

      const generated = await generateCoachMaterial(spec, basedOn);
      const latestBeforeSave = await getEnglishCoachSession(sessionId);
      if (
        state.turnContext?.signal?.aborted ||
        !latestBeforeSave ||
        (latestBeforeSave.session.turnSeq ?? 0) !== expectedSeqAtStart ||
        (expectedTaskIdAtStart && latestBeforeSave.activeTask?.id !== expectedTaskIdAtStart)
      ) {
        reject('生成期间会话或任务已切换/取消，已丢弃过期素材');
        return;
      }
      const material = await createEnglishCoachMaterial(sessionId, {
        title: generated.title,
        blocks: generated.blocks,
        sourceType: 'generated',
        sourceTitle: basedOn ? `基于《${basedOn.title}》改写` : 'Coach 生成',
        language: generated.language,
        genre: generated.genre,
        level: generated.level,
        lengthHint: generated.lengthHint,
        ...(generated.speakers ? { speakers: generated.speakers } : {}),
        ...(generated.truncated ? { truncated: true } : {}),
        ...(basedOn ? { parentMaterialId: basedOn.id, versionLabel: generated.versionLabel } : {})
      });

      const currentMode = state.detail.activeTask?.mode ?? state.detail.session.mode;
      const targetMode: EnglishCoachMode = requestedMode ?? currentMode;
      if (targetMode === currentMode && state.detail.activeTask) {
        state.detail = await setEnglishCoachMaterial(sessionId, material.id);
      } else {
        state.detail = await switchEnglishCoachMode(sessionId, targetMode, { materialId: material.id });
      }

      if (targetMode === 'speaking' && !state.refusesRecording) {
        state.effect = 'record';
      }
      state.terminalActionExecuted = true;
      const truncHint = generated.truncated ? '（提示：内容较长，已按上限安全截断）' : '';
      state.replyAdditions.push(
        `已生成${generated.level.toUpperCase()}难度的${generated.genre}《${material.title}》（共 ${material.blocks.length} 段）${truncHint}。`
      );
      state.traces.push({ tool: name, ok: true, summary: `已生成材料《${material.title}》` });
      return;
    }

    case 'manage_quiz': {
      const op = asStr(args.operation);
      if (op === 'create') {
        if (!state.detail.material || !state.detail.material.blocks.length) {
          reject('当前没有素材，无法出题');
          return;
        }
        const styleRaw = asStr(args.examStyle);
        const examStyle = styleRaw === 'cet6' || styleRaw === 'free' ? styleRaw : 'cet4';
        const count = Math.max(1, Math.min(8, asInt(args.count) ?? 4));
        const delivery = asStr(args.delivery) === 'all' ? 'all' : 'one_by_one';
        const startBlock = asInt(args.startBlock);
        const endBlock = asInt(args.endBlock);
        const blockRange = startBlock !== undefined && endBlock !== undefined
          ? { startBlock: Math.max(0, startBlock), endBlock: Math.max(startBlock, endBlock) }
          : undefined;
        const quiz = await createCoachQuiz(state.detail, { examStyle, count, delivery, blockRange });
        if (quiz.stale) {
          reject(quiz.warning || '任务或材料已切换，本次出题已丢弃');
          return;
        }
        state.detail = (await getEnglishCoachSession(sessionId))!;
        state.card = { kind: 'quiz', quiz };
        state.terminalActionExecuted = true;
        const firstQ = quiz.questions[0];
        const preview = delivery === 'one_by_one' && firstQ
          ? `先看第 1 题（共 ${quiz.questions.length} 题）：\n${firstQ.index}. ${firstQ.stem}${firstQ.options?.length ? `\n${firstQ.options.join('\n')}` : ''}`
          : quiz.questions.map((q) => `${q.index}. ${q.stem}${q.options?.length ? `\n${q.options.join('\n')}` : ''}`).join('\n\n');
        const partialNote = quiz.partial && quiz.warning ? `\n\n（${quiz.warning}）` : '';
        state.replyAdditions.push(
          `已围绕《${state.detail.material!.title}》出了 ${quiz.questions.length} 道${examStyle === 'cet6' ? '六级' : examStyle === 'cet4' ? '四级' : '理解'}题（答案暂不公布）：\n\n${preview}${partialNote}`
        );
        state.traces.push({ tool: name, ok: true, summary: quiz.partial ? `部分成功：已生成 ${quiz.questions.length}/${count} 道题目` : `已生成 ${quiz.questions.length} 道题目` });
        return;
      }

      if (op === 'hint') {
        const quiz = state.detail.activeTask?.quiz;
        if (!quiz || !quiz.questions.length) {
          reject('当前没有正在作答的题目，请先出题');
          return;
        }
        const qid = asStr(args.questionId) || quiz.questions[quiz.currentIndex]?.id || quiz.questions[0].id;
        const res = await getQuizHint(state.detail, qid);
        if (res.stale) {
          reject('题组或播放范围已切换，本次提示已丢弃');
          return;
        }
        state.detail = (await getEnglishCoachSession(sessionId))!;
        state.card = { kind: 'quiz', quiz: res.quiz };
        state.terminalActionExecuted = true;
        state.replyAdditions.push(`提示：${res.hint}`);
        state.traces.push({ tool: name, ok: true, summary: `已提供题目 ${qid} 线索提示` });
        return;
      }

      if (op === 'grade') {
        const quiz = state.detail.activeTask?.quiz;
        if (!quiz || !quiz.questions.length) {
          reject('当前没有对应的题目，先告诉我你要核对哪道题，或让我先出一套题');
          return;
        }
        const qid = asStr(args.questionId) || quiz.questions[quiz.currentIndex]?.id || quiz.questions[0].id;
        const answer = asStr(args.answer);
        if (!answer) {
          reject('缺少你的作答内容');
          return;
        }
        const graded = await gradeQuizAnswer(state.detail, qid, answer);
        if (graded.stale) {
          reject(graded.feedback || '任务或材料已切换，本次判题已丢弃');
          return;
        }
        state.detail = (await getEnglishCoachSession(sessionId))!;
        const isPending = graded.status === 'pending_grade';
        state.card = {
          kind: 'quiz_grade',
          quizId: graded.quiz.id,
          materialId: graded.quiz.materialId,
          questionId: graded.questionId,
          correct: graded.correct,
          feedback: graded.feedback,
          ...(graded.status ? { status: graded.status } : {}),
          ...(graded.countedInScore !== undefined ? { countedInScore: graded.countedInScore } : {}),
          ...(graded.retryable !== undefined ? { retryable: graded.retryable } : {}),
          ...(graded.evidence ? { evidence: graded.evidence } : {})
        };
        state.terminalActionExecuted = true;
        const evText = graded.evidence
          ? `\n原文依据（第 ${graded.evidence.blockIndex + 1} 段）：「${graded.evidence.quote}」`
          : '';
        state.replyAdditions.push(`${graded.feedback}${evText}`);
        state.traces.push({
          tool: name,
          ok: true,
          summary: isPending ? '待判题（未计入成绩）' : `已完成第 ${qid} 题判题`
        });
        return;
      }

      reject(`不支持的题目操作：${op}`);
      return;
    }

    case 'grade_draft': {
      const hintOnly = args.hintOnly === true;
      const level = normalizeLevel(args.level);
      const rawKind = asStr(args.kind);
      const kind = rawKind === 'cet_writing' || rawKind === 'zh_to_en' || rawKind === 'free_writing'
        ? rawKind
        : undefined;
      if (!state.detail.draft || !state.detail.draft.content.trim()) {
        reject('当前草稿为空，请先写内容或直接把你的句子发给我');
        return;
      }
      const res = await evaluateCoachDraft(state.detail, { hintOnly, level, kind }, state.userText);
      state.detail = res.detail;
      state.card = {
        kind: 'writing_feedback',
        ...(res.attempt ? { attempt: res.attempt } : {}),
        hintOnly: res.hintOnly,
        summary: res.summary
      };
      state.terminalActionExecuted = true;
      state.replyAdditions.push(res.summary);
      state.traces.push({ tool: name, ok: true, summary: hintOnly ? '已生成草稿启发提示' : '已完成正式草稿批改' });
      return;
    }

    case 'analyze_pronunciation': {
      const rawPron = state.turnContext?.pronunciation;
      const prev = state.detail.activeTask?.lastPronunciation;
      if (!rawPron && !prev) {
        reject('当前还没有真实的跟读录音评分数据，请先在右侧录制跟读并完成评分（如果尚未安装本地发音评分包，可在「设置 › 本地模型」按需安装，也可先直接听示范与录制回放）。');
        return;
      }
      if (rawPron) {
        const blockIdx = state.turnContext?.focus?.source === 'material'
          ? state.turnContext.focus.blockIndex
          : prev?.blockIndex ?? 0;
        const targetText = state.detail.material?.blocks[blockIdx]?.text ?? prev?.targetText ?? '';
        const analysis = analyzePronunciationScore(rawPron, targetText, blockIdx, prev);
        if (state.detail.activeTask) {
          const now = nextStamp(state.detail.session.updatedAt, state.detail.activeTask.updatedAt);
          await db.transaction('rw', [db.englishCoachTasks, db.englishCoachSessions], async () => {
            await db.englishCoachTasks.put({
              ...state.detail.activeTask!,
              lastPronunciation: analysis.summary,
              practiceTarget: analysis.practiceTarget,
              updatedAt: now
            });
            await db.englishCoachSessions.put({ ...state.detail.session, updatedAt: now });
          });
          changed.emit();
          state.detail = (await getEnglishCoachSession(sessionId))!;
        }
        state.card = { kind: 'pronunciation', analysis };
        state.terminalActionExecuted = true;
        state.replyAdditions.push(analysis.guidance);
        state.traces.push({ tool: name, ok: true, summary: `已分析跟读评分（总分 ${analysis.summary.totalScore}）` });
        return;
      }
      // Only cached summary exists
      const targetText = prev!.targetText;
      const focusWords = [...prev!.omittedWords, ...prev!.weakWords.map((w) => w.word)].slice(0, 5);
      const analysis = {
        summary: prev!,
        guidance: `上次跟读总分 ${prev!.totalScore}，重点强化词：${focusWords.join('、') || '流畅度巩固'}。`,
        practiceTarget: {
          kind: 'pronunciation' as const,
          title: '继续巩固上次薄弱发音',
          targetText,
          focusWords,
          blockIndex: prev!.blockIndex
        }
      };
      state.card = { kind: 'pronunciation', analysis };
      state.readOnlyOutputs.push({ tool: name, result: analysis });
      state.traces.push({ tool: name, ok: true, summary: '已读取最近一次跟读评分诊断' });
      return;
    }

    case 'manage_expressions': {
      const op = asStr(args.operation);
      if (op === 'list') {
        const list = await queryExpressions(asStr(args.query) || undefined);
        state.readOnlyOutputs.push({ tool: name, result: list.slice(0, 12) });
        state.traces.push({ tool: name, ok: true, summary: `已读取 ${list.length} 条个人表达` });
        return;
      }
      if (op === 'save' || op === 'propose_save') {
        if (state.refusesSave) {
          reject('你已说明暂不保存该表达，已取消写入表达库');
          return;
        }
        // Veto-only: a refusal or a meta/grammar question blocks the write. Every other request goes
        // to the confirmation card below, which is the actual authorization layer.
        if (detectExpressionSaveVeto(state.userText)) {
          reject('本轮是提问或已说明不保存，未写入表达库');
          return;
        }
        const exprText = asStr(args.text);
        if (!exprText) {
          reject('缺少要保存的表达内容');
          return;
        }
        const meaning = asStr(args.meaning) || undefined;
        const example = asStr(args.example) || undefined;
        const sourceId = state.detail.material?.sourceId ?? state.detail.material?.id;

        // A1: model-initiated save ALWAYS goes through user confirmation proposal (never writes directly).
        const pending = await proposeSaveExpression(sessionId, {
          text: exprText,
          meaning,
          example,
          source: 'reading',
          sourceId,
          taskId: state.detail.activeTask?.id ?? null,
          materialId: state.detail.material?.id ?? null
        });
        state.detail = (await getEnglishCoachSession(sessionId))!;
        state.pendingAction = pending;
        state.terminalActionExecuted = true;
        state.replyAdditions.push(`已生成表达「${exprText}」的收藏预览，请点击确认后再写入你的表达库。`);
        state.traces.push({ tool: name, ok: true, summary: `已生成收藏表达预览「${exprText}」待确认` });
        return;
      }
      if (op === 'practice') {
        const list = await queryExpressions(asStr(args.query) || undefined);
        if (!list.length) {
          reject('你的表达库暂时为空，先收藏几条表达后再用它们出题练习');
          return;
        }
        const chosen = list.slice(0, 3);
        const promptText = `请试着用下面收藏的表达写 1–2 句英文句子（可结合当前材料话题）：\n${chosen.map((e, i) => `${i + 1}. ${e.text}${e.meaning ? `（${e.meaning}）` : ''}`).join('\n')}`;
        state.card = { kind: 'expression_practice', expressions: chosen, promptText };
        state.terminalActionExecuted = true;
        state.replyAdditions.push(promptText);
        state.traces.push({ tool: name, ok: true, summary: `已用 ${chosen.length} 条个人表达生成输出训练` });
        return;
      }
      if (op === 'check_usage') {
        const sentence = asStr(args.userSentence);
        if (!sentence) {
          reject('请先写一句包含目标表达的英文句子');
          return;
        }
        const list = await queryExpressions();
        const target = list.slice(0, 5);
        const check = checkExpressionUsage(sentence, target);
        await recordExpressionPracticeEvidence(state.detail, check.used);
        state.readOnlyOutputs.push({ tool: name, result: check });
        state.traces.push({ tool: name, ok: true, summary: `命中 ${check.used.length} 条表达` });
        return;
      }
      reject(`不支持的表达库操作：${op}`);
      return;
    }

    case 'get_learning_profile': {
      if (state.detail.session.preferences?.allowPersonalization === false) {
        reject('当前会话已关闭个性化学习画像读取');
        return;
      }
      const profile = await buildEvidenceProfile({ detail: state.detail });
      state.card = { kind: 'profile', profile };
      state.readOnlyOutputs.push({ tool: name, result: profile });
      state.traces.push({ tool: name, ok: true, summary: '已读取真实学习证据画像' });
      return;
    }

    default:
      reject(`未知的工具调用：${name}`);
  }
}

export function isReadOnlyTool(tool: string): boolean {
  return READ_ONLY_TOOLS.has(tool.trim());
}
