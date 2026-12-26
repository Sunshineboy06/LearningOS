import { recentPracticeArticles } from '../english';
import { listExpressions } from '../english-store';
import type {
  EnglishCoachMode,
  EnglishCoachPlaybackCommand,
  EnglishCoachSessionDetail
} from '../types';
import { CLARIFY_OPTIONS, FALLBACK_REPLY, MODE_LABELS } from './shared';
import { createEnglishCoachMaterialFromArticle, setEnglishCoachMaterial, switchEnglishCoachMode } from './store';

// Cover all natural ways a learner declines microphone / recording / reading aloud themselves.
const RECORDING_REFUSAL_RE =
  /(?:我\s*)?(?:不想|不要|不用|不打算|不准备|不会|不愿|不希望|不|别让我|别|无需|先不|暂不|跳过|免了)\s*(?:再|去)?\s*(?:录音|跟读|录|朗读|读出声|开口)|(?:只听|只看|只讲解|只做题|不录音|先不录)/;

const EXPLICIT_RECORDING_REQUEST_RE =
  /^(?:现在|我要|我想|开始|切到口语|打开跟读|开始跟读|来跟读|我要录音|开始录音)(?:.*(?:跟读|录音|复述))?$/;

const SAVE_REFUSAL_RE = /(?:先别|不要|不想|不用|别|暂不|千万别|勿)\s*(?:保存|收藏|存进|写入|记录|加入)(?:.*(?:表达|词库|生词|搭配|短语))?/;

const EXPLICIT_SAVE_EXPRESSION_RE =
  /(?:收藏|保存|存进|存下来|存起来|记下来|加入|加进|添加到|录入|收进|收录|收下).{0,16}(?:表达|搭配|短语|词组|习语|句型|这个说法|这句|这条|它)|(?:把|将).{1,64}(?:收藏|保存|存进|存下来|存起来|记下来|加入表达库|加进表达库|存到表达库|放到表达库)|(?:帮我|请|替我|给我)(?:收藏|保存|存一下)(?:一下)?(?:\s|[A-Za-z「“'"]|$)/i;

const EXPRESSION_META_NON_SAVE_RE =
  /(?:翻译这句话|译成|语法分析|如果我让你收藏|假设我收藏|会自动收藏吗|怎么收藏|时态有问题吗)/;

const EXPRESSION_DISCUSSION_RE =
  /(?:表达|搭配|短语|词组|习语|句型|地道|collocation|phrase|idiom|expression)/i;

const PURE_STOP_RE = /^(?:停|停下|停一下|停止|停止朗读|停止播放|别读了|别读|别播了|别放了|暂停|暂停朗读|暂停播放|stop(?:\s+reading|\s+playing)?)[。！!,.，\s]*$/i;

const MIXED_STOP_RE = /^(?:先)?(?:停一下|停一停|停下|停止朗读|停止播放|别读了|别播了|先别读了)[，,、\s]+(.+)$/;

const PURE_READ_RE = /^(?:读一下|读一下这段|念一下|朗读|朗读一下|听一下|读给我听|放一遍|重播(?:一遍)?)[。！!,.，\s]*$/;

const PURE_RESUME_RE = /^(?:继续|恢复|回到刚才|继续刚才(?:的(?:练习|翻译|写作|听力|跟读|表达))?|回到上次(?:的?(?:练习|翻译|写作|听力|跟读|表达))?)[。！!,.，\s]*$/;

const PURE_RETRY_GEN_RE = /^(?:重试生成|重新生成|再生成一次)[。！!,.，\s]*$/;

export function detectRecordingRefusal(text: string): boolean {
  return RECORDING_REFUSAL_RE.test(text);
}

export function detectExplicitSpeakingRecordingIntent(text: string): boolean {
  if (detectRecordingRefusal(text)) return false;
  return EXPLICIT_RECORDING_REQUEST_RE.test(text.trim());
}

export function detectSaveRefusal(text: string): boolean {
  return SAVE_REFUSAL_RE.test(text);
}

/**
 * Checks whether the learner explicitly asked to save/collect an expression in this turn (A1).
 * Grammar/tense questions, translations, hypotheticals, and explicit refusals always return false.
 */
export function detectExplicitSaveExpressionIntent(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (detectSaveRefusal(clean)) return false;
  if (EXPRESSION_META_NON_SAVE_RE.test(clean)) return false;
  return EXPLICIT_SAVE_EXPRESSION_RE.test(clean);
}

export function detectExpressionDiscussionIntent(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (detectSaveRefusal(clean)) return false;
  return EXPRESSION_DISCUSSION_RE.test(clean) && !/(?:时态|语法|主谓|倒装|从句).{0,8}(?:对吗|有问题|怎么改)/.test(clean);
}

/**
 * Veto-only gate for saving an expression: an explicit refusal or a meta/grammar question blocks the
 * write. Anything else reaches the user confirmation card, which is the real authorization layer —
 * the host does not require the learner's wording to match a canned "save" phrase.
 */
export function detectExpressionSaveVeto(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  return detectSaveRefusal(clean) || EXPRESSION_META_NON_SAVE_RE.test(clean);
}

export interface FastPathDecision {
  handled: boolean;
  /** Immediate playback stop detected even when the rest of the message still needs AI. */
  preEffect?: 'stop-reading';
  prePlaybackCommand?: EnglishCoachPlaybackCommand;
  /** Residual teaching query when a mixed stop command was stripped, or original text. */
  forwardText: string;
  reply?: string;
  effect?: 'read' | 'stop-reading' | 'record';
  playbackCommand?: EnglishCoachPlaybackCommand;
  clarify?: string[];
  switchMode?: EnglishCoachMode;
  retryLastGeneration?: boolean;
  detailAfter?: EnglishCoachSessionDetail;
}

/**
 * Narrow fast-path when AI IS available:
 * Only exact playback stop commands, mixed stop+question preprocessing, or explicit retry.
 * Never preempts natural questions, negations ("先别翻译"), or ambiguous phrases ("哪里停顿").
 */
export function evaluateOnlineFastPath(
  text: string,
  detail: EnglishCoachSessionDetail
): FastPathDecision {
  const trimmed = text.trim();
  if (PURE_STOP_RE.test(trimmed)) {
    return {
      handled: true,
      forwardText: trimmed,
      reply: '已停止朗读。',
      effect: 'stop-reading',
      playbackCommand: { action: 'stop' }
    };
  }
  const mixed = trimmed.match(MIXED_STOP_RE);
  if (mixed && mixed[1]?.trim()) {
    return {
      handled: false,
      preEffect: 'stop-reading',
      prePlaybackCommand: { action: 'stop' },
      forwardText: mixed[1].trim()
    };
  }
  if (PURE_RETRY_GEN_RE.test(trimmed) && detail.session.lastGenerationSpec) {
    return {
      handled: true,
      forwardText: trimmed,
      retryLastGeneration: true
    };
  }
  return { handled: false, forwardText: trimmed };
}

function hasNegativeOrQuestionTone(text: string): boolean {
  if (/[？?]$/.test(text)) return true;
  if (/(?:别|不要|先别|先不|不想|不用|为什么|怎么|哪里|哪句|什么意思|为何)/.test(text)) return true;
  return false;
}

function parseExplicitModeCommand(text: string): EnglishCoachMode | undefined {
  if (hasNegativeOrQuestionTone(text)) return undefined;
  const clean = text.trim();
  if (/^(?:切换?到?|进入|去|打开|开始)?\s*(?:听力|盲听|精听)(?:模式|练习)?[。！!]*$/.test(clean)) return 'listening';
  if (/^(?:切换?到?|进入|去|打开|开始)?\s*(?:口语|跟读|口语跟读)(?:模式|练习)?[。！!]*$/.test(clean)) return 'speaking';
  if (/^(?:切换?到?|进入|去|打开|开始)?\s*(?:写作|写作文|作文)(?:模式|练习)?[。！!]*$/.test(clean)) return 'writing';
  if (/^(?:切换?到?|进入|去|打开|开始)?\s*(?:翻译|译文|汉译英|英译汉)(?:模式|练习)?[。！!]*$/.test(clean)) return 'translation';
  if (/^(?:切换?到?|进入|去|打开|开始)?\s*(?:表达|复习表达|表达搭配)(?:模式|练习)?[。！!]*$/.test(clean)) return 'expressions';
  return undefined;
}

/**
 * Local-only graceful degradation when no AI model is configured or reachable (C09, C10).
 */
export async function handleOfflineFallback(
  text: string,
  detail: EnglishCoachSessionDetail,
  reason: 'no-ai' | 'ai-error'
): Promise<FastPathDecision> {
  const trimmed = text.trim();
  const onlineFast = evaluateOnlineFastPath(trimmed, detail);
  if (onlineFast.handled) return onlineFast;

  const refusesRecording = detectRecordingRefusal(trimmed);
  const preEffect = onlineFast.preEffect;
  const preCmd = onlineFast.prePlaybackCommand;
  const body = onlineFast.forwardText;

  if (PURE_READ_RE.test(body)) {
    if (!detail.material || detail.material.blocks.length === 0) {
      return {
        handled: true,
        forwardText: trimmed,
        reply: '当前还没有可朗读的材料：请先在左侧选一篇文章或粘贴一段文本，再让我朗读。',
        clarify: ['从英语读选一篇', '粘贴一段文本']
      };
    }
    return {
      handled: true,
      forwardText: trimmed,
      reply: `正在为你朗读《${detail.material.title}》。`,
      effect: 'read',
      playbackCommand: { action: 'play', startBlock: 0 }
    };
  }

  // Resume paused task locally while strictly preserving its original materialId (C05)
  if (PURE_RESUME_RE.test(body) || /^回到刚才的?(翻译|写作|听力|口语|跟读|表达)$/.test(body)) {
    const modeMatch = body.match(/(翻译|写作|听力|口语|跟读|表达)/)?.[1];
    const requestedMode: EnglishCoachMode | undefined = modeMatch === '翻译'
      ? 'translation'
      : modeMatch === '写作'
        ? 'writing'
        : modeMatch === '听力'
          ? 'listening'
          : modeMatch === '口语' || modeMatch === '跟读'
            ? 'speaking'
            : modeMatch === '表达'
              ? 'expressions'
              : undefined;
    const paused = detail.tasks
      .filter((task) => task.status === 'paused' && (!requestedMode || task.mode === requestedMode))
      .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id));
    if (paused.length > 0) {
      const target = paused[0];
      const next = await switchEnglishCoachMode(detail.session.id, target.mode, {
        taskId: target.id,
        strategy: 'resume'
      });
      const matTitle = next.material ? `《${next.material.title}》` : '';
      return {
        handled: true,
        forwardText: trimmed,
        detailAfter: next,
        reply: `已恢复刚才的${MODE_LABELS[target.mode]}练习${matTitle ? `（${matTitle}）` : ''}。`,
        ...(preEffect ? { effect: preEffect, playbackCommand: preCmd } : {})
      };
    }
    return {
      handled: true,
      forwardText: trimmed,
      reply: `当前在${MODE_LABELS[detail.session.mode]}模式，没有暂停的${requestedMode ? MODE_LABELS[requestedMode] : ''}练习可以恢复。`
    };
  }

  // Recent article handoff for home sample "用刚读的文章跟读" (C10)
  if (/用刚读的文章|最近读的?文章|刚读的文章/.test(body)) {
    const recent = await recentPracticeArticles(3).catch(() => []);
    if (recent.length > 0) {
      const latest = recent[0];
      const mat = await createEnglishCoachMaterialFromArticle(detail.session.id, latest.id);
      const targetMode: EnglishCoachMode = /跟读|口语/.test(body) && !refusesRecording
        ? 'speaking'
        : /听力|精听/.test(body)
          ? 'listening'
          : /翻译/.test(body)
            ? 'translation'
            : /写作/.test(body)
              ? 'writing'
              : detail.session.mode;
      const next = await switchEnglishCoachMode(detail.session.id, targetMode, { materialId: mat.id });
      const canRecord = targetMode === 'speaking' && !refusesRecording;
      return {
        handled: true,
        forwardText: trimmed,
        detailAfter: next,
        reply: `已从「英语读」载入你最近阅读的《${latest.title}》到${MODE_LABELS[targetMode]}工作台。${canRecord ? '先听示范，准备好再点「开始录音」跟读。' : ''}`,
        ...(canRecord ? { effect: 'record' as const } : preEffect ? { effect: preEffect, playbackCommand: preCmd } : {})
      };
    }
    return {
      handled: true,
      forwardText: trimmed,
      reply: '还没有找到你最近阅读过的英文文章。可以先去「英语读」读一篇文章，或直接点击左侧「换素材」选文/粘贴文本。',
      clarify: ['从英语读选一篇', '粘贴一段文本']
    };
  }

  // Explicit expression review locally available without AI
  if (/复习表达|我的表达|表达库/.test(body)) {
    const exprs = await listExpressions().catch(() => []);
    const next = await switchEnglishCoachMode(detail.session.id, 'expressions');
    if (exprs.length === 0) {
      return {
        handled: true,
        forwardText: trimmed,
        detailAfter: next,
        reply: '已切到表达模式，目前你的表达库还没有收藏记录；在阅读或练习中遇到地道搭配时可以让我帮你收藏。'
      };
    }
    const preview = exprs.slice(0, 5).map((e, i) => `${i + 1}. ${e.text}${e.meaning ? `（${e.meaning}）` : ''}`).join('\n');
    return {
      handled: true,
      forwardText: trimmed,
      detailAfter: next,
      reply: `已切到表达模式。这是你最近收藏的 ${Math.min(5, exprs.length)} 条表达（共 ${exprs.length} 条），可以选一条试着造句：\n\n${preview}`
    };
  }

  // Explicit unambiguous mode switch without negation or question tone
  const explicitMode = parseExplicitModeCommand(body);
  if (explicitMode) {
    const next = await switchEnglishCoachMode(detail.session.id, explicitMode);
    const shouldGuideRecord = explicitMode === 'speaking' && !refusesRecording;
    return {
      handled: true,
      forwardText: trimmed,
      detailAfter: next,
      reply: shouldGuideRecord
        ? (next.material
            ? `已切换到口语跟读模式，当前素材《${next.material.title}》已就绪；先听示范，再点「开始录音」跟读。`
            : '已切换到口语跟读模式，请先在左侧选择或粘贴材料。')
        : `已切换到${MODE_LABELS[explicitMode]}模式。`,
      ...(shouldGuideRecord ? { effect: 'record' as const } : preEffect ? { effect: preEffect, playbackCommand: preCmd } : {})
    };
  }

  if (refusesRecording) {
    return {
      handled: true,
      forwardText: trimmed,
      reply: detail.material
        ? `好，不录音。在没有配置 AI 时，你可以直接听《${detail.material.title}》的示范朗读、切换盲听或使用本地词典查词；配置 AI 模型后还能为你出理解题和讲解句子。`
        : '好，不录音。你可以先选一篇文章朗读或精听，也可以在「设置 › AI 与服务」配置模型解锁讲解与出题。',
      ...(preEffect ? { effect: preEffect, playbackCommand: preCmd } : {})
    };
  }

  const aiHint = reason === 'no-ai'
    ? '当前尚未在「设置 › AI 与服务」中配置可用的 AI 模型，因此无法进行自由对话讲解、智能出题、写作批改或生成新素材。'
    : '当前 AI 服务暂不可用，你可以稍后重试。';
  return {
    handled: true,
    forwardText: trimmed,
    reply: `${aiHint}\n\n本地仍可直接使用：朗读控制（如「读一下」「停」）、切换练习模式、恢复暂停练习、查看表达库与离线词典查词。`,
    clarify: detail.material ? ['读一下这段', '复习表达'] : [...CLARIFY_OPTIONS],
    ...(preEffect ? { effect: preEffect, playbackCommand: preCmd } : {})
  };
}

export async function ensureActiveMaterialForSession(
  sessionId: string,
  materialId: string
): Promise<EnglishCoachSessionDetail> {
  return setEnglishCoachMaterial(sessionId, materialId);
}
