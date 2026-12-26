import { db } from '../db';
import { internalPrefix } from '../storage/api';
import type { AgentStudyTool, StudySpace, StudyTool } from '../types';
import type { HostClarificationKind, PendingClarificationDraft } from './policy';

const CLARIFY_KEY_PREFIX = `${internalPrefix}agent-clarify:`;
const ACTIVE_CLARIFY_KEY = `${internalPrefix}agent-clarify-active`;
const AUTH_NOTES_KEY_PREFIX = `${internalPrefix}agent-auth-notes:`;
const AUTH_NOTES_TTL_MS = 30 * 60 * 1000;
const AUTH_NOTES_MAX = 20;

interface AuthorizedNotesLedger {
  sessionId: string;
  spaceId?: string;
  examScope?: string;
  noteIds: string[];
  updatedAt: number;
}

export function authorizedNotesMetaKey(sessionId: string): string {
  return `${AUTH_NOTES_KEY_PREFIX}${sessionId}`;
}

export async function recordAuthorizedNotes(
  sessionId: string,
  scope: { spaceId?: string; examScope?: string },
  noteIds: readonly string[]
): Promise<void> {
  if (!sessionId || noteIds.length === 0) return;
  const key = authorizedNotesMetaKey(sessionId);
  const existingRow = await db.metadata.get(key);
  let merged: string[] = [];
  const now = Date.now();
  if (existingRow?.value) {
    try {
      const parsed = JSON.parse(existingRow.value) as AuthorizedNotesLedger;
      if (
        parsed &&
        parsed.sessionId === sessionId &&
        (parsed.spaceId ?? '') === (scope.spaceId ?? '') &&
        (parsed.examScope ?? '') === (scope.examScope ?? '') &&
        now - parsed.updatedAt <= AUTH_NOTES_TTL_MS &&
        Array.isArray(parsed.noteIds)
      ) {
        merged = parsed.noteIds.filter((id): id is string => typeof id === 'string' && id.length > 0);
      }
    } catch {
      // Reset malformed ledger.
    }
  }
  for (const id of noteIds) {
    if (!id) continue;
    merged = merged.filter((x) => x !== id);
    merged.push(id);
  }
  const next: AuthorizedNotesLedger = {
    sessionId,
    ...(scope.spaceId ? { spaceId: scope.spaceId } : {}),
    ...(scope.examScope ? { examScope: scope.examScope } : {}),
    noteIds: merged.slice(-AUTH_NOTES_MAX),
    updatedAt: now
  };
  await db.metadata.put({ key, value: JSON.stringify(next) });
}

export async function readAuthorizedNotes(
  sessionId: string,
  scope: { spaceId?: string; examScope?: string }
): Promise<Set<string>> {
  const key = authorizedNotesMetaKey(sessionId);
  const row = await db.metadata.get(key);
  if (!row?.value) return new Set();
  try {
    const parsed = JSON.parse(row.value) as AuthorizedNotesLedger;
    const valid =
      parsed &&
      parsed.sessionId === sessionId &&
      (parsed.spaceId ?? '') === (scope.spaceId ?? '') &&
      (parsed.examScope ?? '') === (scope.examScope ?? '') &&
      Date.now() - parsed.updatedAt <= AUTH_NOTES_TTL_MS &&
      Array.isArray(parsed.noteIds);
    if (!valid) {
      await db.metadata.delete(key);
      return new Set();
    }
    return new Set(parsed.noteIds.filter((id): id is string => typeof id === 'string' && id.length > 0));
  } catch {
    await db.metadata.delete(key);
    return new Set();
  }
}

export async function clearAuthorizedNotesInTx(sessionId: string): Promise<void> {
  await db.metadata.delete(authorizedNotesMetaKey(sessionId));
}

export interface HostPendingClarification {
  sessionId?: string;
  assistantMessageId: string;
  examScope?: string;
  tool: AgentStudyTool;
  kind: HostClarificationKind;
  allowedCourseIds?: string[];
  allowedCourseNames?: string[];
  targetLabel?: string;
  createdAt: number;
}

export interface AuthzDecision {
  allowed: boolean;
  kind?: 'denied' | 'clarify';
  reason?: string;
  clarification?: PendingClarificationDraft;
}

export interface WriteAuthzInput {
  rawUserContent: string;
  activeClarification?: HostPendingClarification;
  hasExistingOutline?: boolean;
  outlineId?: string;
  courseMap: Map<string, StudySpace>;
  /**
   * Set by callers whose payload copies third-party material into the user's library (web excerpts).
   * Those keep requiring an explicit user request; the additive fall-through never applies to them.
   */
  requireExplicitIntent?: boolean;
}

export type PendingClarificationOutcome =
  | { status: 'cancelled'; reason: string }
  | { status: 'selected'; targetCourseId?: string; targetCourseName?: string }
  | { status: 'unresolved'; reason: string }
  | { status: 'topic_shifted'; reason: string };

export function clarificationMetaKey(sessionId: string): string {
  return `${CLARIFY_KEY_PREFIX}${sessionId}`;
}

export async function readActiveClarification(
  sessionId: string,
  prevAssistantId: string,
  examScope?: string
): Promise<HostPendingClarification | undefined> {
  if (!prevAssistantId || prevAssistantId === 'root') return undefined;
  const row = await db.metadata.get(ACTIVE_CLARIFY_KEY);
  if (!row?.value) return undefined;
  try {
    const parsed = JSON.parse(row.value) as HostPendingClarification;
    if (!parsed || typeof parsed !== 'object') return undefined;
    if (parsed.sessionId && parsed.sessionId !== sessionId) return undefined;
    if (parsed.assistantMessageId !== prevAssistantId) return undefined;
    if ((parsed.examScope ?? '') !== (examScope ?? '')) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

export async function writeClarificationInTx(
  sessionId: string,
  record: HostPendingClarification
): Promise<void> {
  await db.metadata.put({
    key: ACTIVE_CLARIFY_KEY,
    value: JSON.stringify({ ...record, sessionId })
  });
}

export async function clearClarificationInTx(sessionId?: string): Promise<void> {
  await db.metadata.delete(ACTIVE_CLARIFY_KEY);
  if (sessionId) {
    await db.metadata.delete(clarificationMetaKey(sessionId));
  }
}

/** Safely clears any active host clarification outside an outer transaction (e.g. on abort or session switch). */
export async function clearClarification(sessionId?: string): Promise<void> {
  try {
    await clearClarificationInTx(sessionId);
  } catch {
    // Best-effort cleanup so abort/cancel error propagation is never masked.
  }
}

/** Clears an active clarification left by another session when the user switches sessions and sends a turn. */
export async function clearForeignClarification(currentSessionId: string): Promise<void> {
  try {
    const row = await db.metadata.get(ACTIVE_CLARIFY_KEY);
    if (!row?.value) return;
    const parsed = JSON.parse(row.value) as HostPendingClarification;
    if (!parsed?.sessionId || parsed.sessionId !== currentSessionId) {
      await db.metadata.delete(ACTIVE_CLARIFY_KEY);
    }
  } catch {
    // Ignore malformed metadata during best-effort cleanup.
  }
}

// ============================================================================
// Layer 1: Utterance Analyzer (Use vs. Mention, Modality & Agency/Delegation)
// ============================================================================

type WriteTool =
  | 'save_note'
  | 'make_card'
  | 'outline'
  | 'questions'
  | 'handoff_english_coach'
  | 'create_study_plan'
  | 'update_study_plan'
  | 'cancel_study_plan';

type ClauseModality =
  | 'realis'
  | 'irrealis_condition'
  | 'irrealis_hypothetical'
  | 'meta_inquiry'
  | 'meta_language'
  | 'background'
  | 'reported_task'
  | 'self_action';

interface AnalyzedClause {
  text: string;
  stripped: string;
  sentenceIndex: number;
  modality: ClauseModality;
  hasExplicitDelegation: boolean;
  candidateWriteTools: WriteTool[];
}

interface AnalyzedUtterance {
  raw: string;
  masked: string;
  sentences: string[];
  clauses: AnalyzedClause[];
  realisClauses: AnalyzedClause[];
  hasNonExecutionFrame: boolean;
}

const QUOTE_PLACEHOLDER = ' ⟦Q⟧ ';

const QUOTED_ACTION_CUE_RE =
  /(?:做|制|建|存|保存|记|入库|加进|加入|塞进|放进|生成|梳理|改|修改|重写|同步|查|找|翻|对照|对比|翻译|译|发送|删|删除|帮我|请|给|如果|假如|要是)/;

const META_LEAD_COLON_RE =
  /((?:请|帮我|给我)?(?:翻译|译成|翻成|润色|语法分析|分析这句话|分析下面|解释这句话|解释下面|拆解这句话|总结这句话|举个例子|比如|例如|譬如|假设有人说|如果别人说)[^。！？!?\n:：]{0,14}[:：])([^。！？!?\n]+)/g;

const NEG_OP_SRC =
  '(?:(?:绝对|千万|一定|暂时|先|还是|最好|就|也|都|请)?(?:(?<!要)不要|别|勿|切勿|严禁|禁止|(?<!能)不能|(?<!可)不可|不准|无需|(?<!用)不用|(?<!必)不必|免得|没必要|先不|先别|暂不|暂别|甭)|不(?=(?:保存|存|记|入库|加进|加入|塞进|放进|做|制|建|生成|修改|改|动|写|查|找|看|用|发|发送|传|给|同步|留)))';
const NEG_POST_CANCEL_SRC = '(?:就?(?:算了|免了|不用了|不要了|先不了|先停))';
const NEG_ANY_RE = new RegExp(`(?:${NEG_OP_SRC}|${NEG_POST_CANCEL_SRC})`);

const CLARIFICATION_CANCEL_RE =
  /(?:^(?:(?:先|还是|那就|就)?(?:取消(?:吧|掉|了|刚才那个|刚才那张|这步|这个)?|算了|免了|不用了|不要了|放弃(?:吧|了)?|作废|撤回|先不了|先停|先跳过|跳过这个|先不管|停下|不存了|不做了|不建了|不改了|不加了|不查了|不用存了|不用做了|不要存了|不要做了))$|(?:(?:先|暂时|还是|先别|先不|不用|不要|别)(?:取消|算了|存了|做了|建了|改了|加了|查了|发了)))/;

const AFFIRMATIVE_REPLY_RE =
  /^(?:好(?:的|吧|呀)?|行|可以|嗯|是(?:的|啊)?|对|确认|同意|行吧|就(?:这么|这样|按这个|这门|它)|存吧|做吧|建吧|查吧|对照吧|生成吧|改吧|入库吧|加进去?吧)/;
const PURE_AFFIRMATIVE_RE =
  /^(?:好(?:的|吧|呀)?|行|行吧|可以|嗯|是(?:的|啊)?|对|确认|同意|就(?:这么办|这样|按这个|这门|它)|存吧|做吧|建吧|查吧|对照吧|生成吧|改吧|入库吧|加进去?吧)$/;

const DISCUSS_ONLY_RE =
  /(?:(?:只|仅|先|只是|纯粹)(?:讨论|聊聊|聊|说说|解释|讲讲?|看看?|分析|问问)|为什么(?:这么|这样)?(?:改|写|做)|怎么看|怎么安排|怎么组织|合不合理|有什么区别|是什么意思|讲一下|解释一下)/;

const META_INQUIRY_RE =
  /(?:你会怎么(?:设计|写|做|排|组织|挑|处理)|怎么设计|如何设计|应该怎么(?:写|做|设计|起标题|安排|梳理)|怎么安排|怎么组织|合不合理|更合理|有没有必要|值不值得|合适吗|算不算|为什么(?:这么|这样)?(?:改|写|做)|怎么看|有什么区别|是什么意思|工作原理|会自动.{0,6}吗|会覆盖.{0,6}吗|会同步.{0,6}吗|我先想想|再考虑)/;

const META_LANGUAGE_RE =
  /(?:翻译|译成|翻成|润色|语法分析|改写这句话|分析这句话|解释这句话|造句|仿写)/;

/**
 * A clause that only asks for an explanation is a discussion frame, not a write request. It stays
 * realis when the same clause also names a write artifact ("帮我讲讲并做成闪卡").
 */
const EXPLAIN_ONLY_RE = /(?:解释|讲解|讲讲|讲一下|讲一遍|讲思路|说明一下|分析一下|说说|聊聊|回顾一下)/;

const HYPOTHESIS_CONSEQUENT_CUE_RE =
  /(?:你会怎么|会怎么|怎么设计|怎么写|怎么排|怎么挑|怎么处理|会怎样|会覆盖|会自动|会同步|行不行|好不好|可以吗|吗\??$|[?？]$)/;

const CONDITION_PREFIX_RE = /^(?:那|那么|比方说|比如)?(?:如果|假如|要是|倘若|假使|假设|设想|万一|一旦)/;
const POLITE_CONDITION_RE = /^(?:如果|要是|假如)(?:你)?(?:方便|可以|有空|行|没问题|不麻烦)(?:的话)?$/;

const EXPLICIT_ASSISTANT_DELEGATION_RE =
  /(?:请你?|帮我|给我|替我|麻烦(?:你)?|劳驾|你(?:帮我?|给我?|替我?|来|现在|先帮|直接帮|顺便帮))/;

const THIRD_PARTY_SUBJECT_SRC =
  '(?:(?:我|他|她|我们|他们)(?:哥|姐|弟|妹|爸|妈|父|母|舅|叔|姨|姑|爷|奶|室友|舍友|同学|朋友|老师|导师|学长|学姐|学弟|学妹|对象|同桌|搭档|队友|同事|家人|闺蜜|哥们|兄弟)|老师|教授|导师|讲师|助教|班主任|同学|室友|舍友|同桌|搭档|队友|学长|学姐|学弟|学妹|班长|学委|课代表|朋友|闺蜜|哥们|兄弟|同事|家长|父母|爸妈|爸爸|妈妈|哥哥|姐姐|弟弟|妹妹|家人|对象|男友|女友|群友|网友|学校|学院|教务|课上|课堂上|作业|题目|题干|教材|课本|书上|大纲|通知|群里|他们|她们|他|她|别人|人家|有人|对方|大家|那个人|那个同学|小[\\u4e00-\\u9fff]|老[\\u4e00-\\u9fff]|阿[\\u4e00-\\u9fff]|[A-Z][a-z]{1,12})';

const REPORTED_ACTION_VERBS_SRC =
  '(?:转交|交给|送到|发到|发给|传到|传给|丢给|放进|拿到|导入到?|保存|存成|存到|存进|存好|存入|写入|写进|同步到?|做成|制成|做好|建好|创建|加进|加入|安排|改到|挪到|取消|删掉?|删除)';

const MATERIAL_TOPIC_PREFIX_RE =
  /^(?:(?:这|那)(?:段|份|篇|条|个|张|道|版|题)?|上面的?|刚才(?:查到|预览|摘录|解释)?的?|该)?(?:高数|高等数学|数分|数学分析|线代|线性代数|高代|高等代数|大物|大学物理|英文|英语|课程|学习|网页)?(?:笔记|讲义|段落|内容|文本|材料|摘录|总结|定义|定理|证明|公式|结论|题目|题|任务|计划|提醒)(?:里(?:的)?|中(?:的)?)?$/i;

const ASSISTANT_AGENT_DELEGATION_RE =
  /^(?:英语\s*coach|coach|助手|学习助手|ai)\s*(?:帮我|给我|替我)/i;

const USER_DIRECT_ASSISTANT_REQUEST_RE =
  /^(?:我|我们)(?:现在|先|也|就)?(?:想|想要|要|需要|希望|请求)?(?:请|麻烦|让|叫)你/;

const COMMAND_LEAD_TOKENS: readonly RegExp[] = [
  /^[\s，,、…·]+/,
  /^(?:嗯+|哦|啊|好(?:的|吧|呀)?|行(?:吧)?|对|是(?:的|啊)?|那(?:就|么)?|就|先|再|还|也|另(?:外)?|顺便|顺手|直接|马上|立刻|立即|赶紧|尽快|现在|今天|今日|明天|明日|后天|今晚|今天晚上|明天(?:早上|上午|下午|晚上)|这?周[一二三四五六日天]|下周[一二三四五六日天]|这?星期[一二三四五六日天]|下星期[一二三四五六日天]|这边|这里|然后|接着|倒是|干脆|还是|最好|尽量|一起|一并|并|统一|单独|重新|只|仅|仅限|改为|改成|换成|改一下|不如|要不|能否|能不能|可不可以|可以|能|算了|别忘了|记得|麻烦(?:你)?|劳驾(?:你)?|请你?|帮我|给我|替我|为我|帮(?=[把将])|给(?=[把将])|你(?:帮我|给我|替我|为我|来|先|再|现在|直接|顺便|马上|立刻|就)?)/i,
  /^(?:我|我们)(?:现在|先|也|就|还是)?(?:想|想要|要|需要|希望|请求|打算让你|准备让你)(?:你|请你?|麻烦(?:你)?|让你?|叫你?|帮我|给我|替我)?/,
  /^(?:在|从|用|拿|按(?:照)?|根据|结合|基于|针对|关于|对于|给|为)(?:本讲|这讲|这节课|这门课|当前|上面|刚才|这段|这个|这版|这一版|高数|高等数学|数分|数学分析|线代|线性代数|高代|高等代数|大物|大学物理|四栏|三栏|两栏|定义)[^，。；！？]{0,10}/i
];

function isValidUserCommandLead(prefix: string): boolean {
  let rest = prefix.replace(/^[，,、：:；;。！？!?\s…·]+|[，,、：:；;。！？!?\s…·]+$/g, '');
  if (!rest) return true;
  while (rest.length > 0) {
    let matched = false;
    for (const tokenRe of COMMAND_LEAD_TOKENS) {
      const m = rest.match(tokenRe);
      if (m && m[0].length > 0) {
        rest = rest.slice(m[0].length);
        matched = true;
        break;
      }
    }
    if (!matched) return false;
  }
  return true;
}

function hasReportedLeadDelegation(stripped: string): boolean {
  if (ASSISTANT_AGENT_DELEGATION_RE.test(stripped) || USER_DIRECT_ASSISTANT_REQUEST_RE.test(stripped)) {
    return false;
  }
  // A determiner or 把/将 introduces the OBJECT of the sentence, never the speaker who reported a
  // task. Without this, "这个说法做成一张卡" reads as "这个 + 说(述)" and "把这些要点…" as "把这些 + 要(求)".
  const isObjectLead = (lead: string): boolean => /^(?:把|将|这|那|该|本|此|上面|刚才)/.test(lead.trim());
  // A noun in the object of 把/将 is not a reporting verb. Preserve
  // the rest of the clause so a later reporting verb is still checked.
  const leadText = stripped.replace(
    /([把将][^，。；！？]{0,10}?)(?:要点|要素|要求|需要)(?=(?:都|也|一起|分别)?[做制转整变写存归])/g,
    '$1对象'
  );
  const quoteLead = leadText.match(
    /^([^，。；！？]{1,14}?)(?:说|提到|告诉我|问我|让|叫|(?<!不)要|要求|拜托|嘱咐|吩咐|交代|催|希望)/
  );
  if (quoteLead && quoteLead[1].trim() && !isObjectLead(quoteLead[1]) && !isValidUserCommandLead(quoteLead[1])) {
    return true;
  }
  const proxyLead = stripped.match(/^([^，。；！？]{1,14}?)(?:帮我|替我|给我)/);
  if (proxyLead) {
    const subj = proxyLead[1].trim();
    if (
      subj &&
      !isObjectLead(subj) &&
      !isValidUserCommandLead(subj) &&
      !MATERIAL_TOPIC_PREFIX_RE.test(subj) &&
      (/(?:把|将)/.test(stripped) ||
        /(?:昨天|前天|昨晚|上周|刚才|刚刚|已经|曾经|刚)/.test(stripped) ||
        /[了过]$/.test(stripped))
    ) {
      return true;
    }
  }
  return false;
}

function hasExplicitAssistantDelegation(stripped: string): boolean {
  if (!EXPLICIT_ASSISTANT_DELEGATION_RE.test(stripped)) return false;
  if (hasReportedLeadDelegation(stripped)) return false;
  return true;
}

const THIRD_PARTY_DISPOSAL_RE = new RegExp(
  `(?:把|将)[^，。；！？]{1,28}${REPORTED_ACTION_VERBS_SRC}`
);
const HANDOFF_COMPLETED_STATE_RE =
  /(?:转交|交给|送到|发到|发给|传到|传给|丢给|导入到?|同步到?)(?:了|过)|(?:英语\s*coach|coach|精读)(?:里|中)?(?:了|过)$/i;
const HANDOFF_VERB_DEST_RE =
  /(?:交给|转交|送到|发到|发给|传到|传给|丢给|导入到?|放进|拿到|同步到?)[^，。；！？]{0,16}(?:英语\s*coach|英语精读|英语练|英语听力|英语跟读|英语翻译|英语写作|coach)/i;
const COACH_ACTION_RE =
  /(?:英语\s*coach|coach)[^，。；！？]{0,8}(?:帮我|帮他|帮她|帮他们|帮她们|给我|来)?(?:精读|练|听|跟读|翻译|写作)/i;
const THIRD_PARTY_DIRECTIVE_RE =
  /^([^，。；！？]{1,14}?)(?:说(?:他|她|他们|她们|自己)?|提到|告诉我|问我|让|叫|要|要求|布置|安排|建议|提醒|交代|嘱咐|吩咐|督促|催|拜托|希望)[^，。；！？]{0,6}(?:我|我们|大家|同学们|学生|全班|每人|自己|他|她)/;

function isThirdPartyReportedAction(stripped: string): boolean {
  // A. Disposal (把/将) structure: any non-command prefix before 把/将 is treated as third-party / non-delegated actor.
  const disposalMatch = stripped.match(THIRD_PARTY_DISPOSAL_RE);
  if (disposalMatch) {
    const prefix = stripped.slice(0, disposalMatch.index ?? 0).trim();
    if (!isValidUserCommandLead(prefix)) return true;
    if (
      TARGET_MENTION_COACH_RE.test(stripped) &&
      HANDOFF_COMPLETED_STATE_RE.test(stripped) &&
      !hasExplicitAssistantDelegation(stripped)
    ) {
      return true;
    }
  }

  // B. Non-disposal handoff_english_coach actions (subject-first or completed/passive).
  const hm = stripped.match(HANDOFF_VERB_DEST_RE);
  if (hm) {
    if (HANDOFF_COMPLETED_STATE_RE.test(stripped) && !hasExplicitAssistantDelegation(stripped)) {
      return true;
    }
    const pre = stripped.slice(0, hm.index ?? 0).trim();
    if (
      !/[把将]/.test(pre) &&
      !isValidUserCommandLead(pre) &&
      !MATERIAL_TOPIC_PREFIX_RE.test(pre)
    ) {
      return true;
    }
  }

  const cm = stripped.match(COACH_ACTION_RE);
  if (cm) {
    if (/帮(?:他|她|他们|她们|人家|对方)/.test(stripped)) return true;
    const pre = stripped.slice(0, cm.index ?? 0).trim();
    if (!/[把将]/.test(pre)) {
      const preBase = pre.replace(/(?:用|在|让|叫|请)$/, '').trim();
      if (preBase && !isValidUserCommandLead(preBase)) return true;
    }
  }

  // C. Generic third-party quote/directive without relying on closed noun enumeration.
  const dm = stripped.match(THIRD_PARTY_DIRECTIVE_RE);
  if (dm && !isValidUserCommandLead(dm[1].trim())) {
    return true;
  }

  return false;
}

const REPORTED_TASK_RE = new RegExp(
  [
    // 1. Reported directives / requests ("老师让我们...", "他说让我帮他把...转交...")
    `${THIRD_PARTY_SUBJECT_SRC}[^，。；！？]{0,12}(?:让|叫|要|要求|布置|安排|建议|提醒|交代|嘱咐|吩咐|督促|催|希望|说要|说让|说叫|告诉我说?要)[^，。；！？]{0,8}(?:我|我们|大家|同学们|学生|全班|每人|自己|他|她)`,
    // 2. Assigned tasks / homework
    '(?:老师|教授|导师|助教|课上|课堂上|学校|学院|昨天|今天|上周|本周)[^，。；！？]{0,8}(?:布置|留|安排|发)(?:了|过|的)[^，。；！？]{0,14}(?:任务|作业|要求|闪卡|卡片|笔记|考点|提纲|题|练习)',
    // 3. Third-person past/perfect action verbs
    `${THIRD_PARTY_SUBJECT_SRC}(?:说(?:他|她|他们|她们|自己)?|提到|告诉我)?(?:昨天|前天|昨晚|上周|上个月|刚才|刚刚|之前|以前|课上|已经|也|还|刚|曾经|早上|下午|晚上)?(?:做了|做过|制了|建了|存了|存过|保存了|保存过|记了|记过|写了|写过|整理了|整理过|梳理了|梳理过|改了|改过|改到了|改到过|挪到了|挪到过|出了|出过|加了|加过|找了|找过|查了|查过|转交了|转交过|交给了|交给过|送到了|送到过|发到了|发到过|发给了|发给过|传到了|传到过|导入了|导入过|安排了|安排过|创建了|创建过|取消了|取消过|删了|删过|删掉了)`,
    // 4. Third-person disposal (把/将) WITHOUT requiring trailing 了/过
    `${THIRD_PARTY_SUBJECT_SRC}(?:说(?:他|她|他们|她们|自己)?|提到|告诉我)?[^，。；！？]{0,14}(?:把|将)[^，。；！？]{1,28}${REPORTED_ACTION_VERBS_SRC}`,
    // 5. Generic short name/subject + past time marker + 把/将 or completed verb ("张三昨天把高数笔记转交英语 Coach")
    `^(?!(?:请|帮|给|替|麻烦|劳驾|你|我|把|将|这|那|如果|假如|要是|先|再|顺便|现在|立刻|直接|数学|高数|数分|线代|大物|英语))[\\u4e00-\\u9fffA-Za-z]{1,6}(?:昨天|前天|昨晚|上周|上个月|刚才|刚刚|之前|以前|前几天|早上|下午|晚上|已经)[^，。；！？]{0,10}(?:(?:把|将)[^，。；！？]{1,28}${REPORTED_ACTION_VERBS_SRC}|${REPORTED_ACTION_VERBS_SRC}(?:了|过))`,
    // 6. Passive / fronted-object completed statement ("高数笔记已经转交英语 Coach 了", "这段笔记已经被转交英语 Coach 了")
    `^(?!(?:请|帮我?|给我?|替我?|麻烦|把|将|你))[^，。；！？]{0,20}(?:已经|早已|已被|已经被|昨天已经|刚才已经|刚才被|昨天被|被[^，。；！？]{0,6})[^，。；！？]{0,6}${REPORTED_ACTION_VERBS_SRC}(?!的)[^，。；！？]{0,18}(?:了|过|好|完|完毕|完成)?$`
  ].join('|')
);

const SELF_ACTION_RE =
  /(?:我(?:自己|亲自|先自己|想自己|要自己|得自己|打算自己|准备自己|回头自己|待会自己|等会自己|一会儿自己|明天自己|周末自己|课后自己)[^，。；！？]{0,4}(?:来|去|先)?(?:做|制|建|试|试试|写|存|保存|记|整理|梳理|改|修改|出|加|查|找|翻|转交|交给|导入|取消|删)|我(?:打算|准备|计划)(?:回头|等会|待会|一会儿|明天|后天|周末|晚上|课后|下周|以后|之后|自己)[^，。；！？]{0,8}(?:做|制|建|写|存|保存|记|整理|梳理|改|修改|出|加|查|找|翻|转交|交给|导入|取消|删)|我(?:正在|正|在|刚在|要去|正要去|刚去)(?:找|寻|查|翻|看|写|做|存|整理|改|出|转交|导入)|(?:我|我们)(?:昨天|前天|上周|上个月|之前|以前|上次|已经|曾经|刚|刚刚|刚才)[^，。；！？]{0,8}(?:做了|做过|制了|制过|建了|建过|存了|存过|保存了|保存过|记了|记过|写了|写过|整理了|整理过|梳理了|梳理过|改了|改过|改到了|挪到了|出了|出过|加了|加过|入库了|查了|查过|找了|找过|转交了|转交过|交给了|发给了|导入了|取消了|删了))/;

const BACKGROUND_STATE_RE =
  /(?:我|我们|这学期|本学期|目前)?(?:下学期|下周|以后|之后|还没|还没有|尚未|还没来得及|还没开始|上学期|以前|曾经|已经|刚才|听说|记得).{0,14}(?:才学|学过|上过|选过|选修|修过|开课|才开|接触|听过|存过|做过|写过|生成过|讲过|提过)/;

const ACTIVE_REQUEST_CUES_RE =
  /(?:帮我|请|麻烦|顺便|现在|立刻|直接)?(?:查一下|翻一下|检索|对照|对比|保存|存成|存到|存进|存为|存起来|记下来|放到|放进|做.{0,4}卡|制卡|做卡|建卡|生成.{0,6}考点|改写|修改|补充|展开|同步|写入|写进|加入.{0,4}题库|入库)/;

const REPORTED_CONTINUATION_RE =
  /^(?:还|还要|还得|也|也要|也得|以及|再|并|并且|同时|另|另外|然后还要|并且要)/;

const TARGET_MENTION_NOTE_RE = /(?:笔记|note)/i;
const TARGET_MENTION_CARD_RE = /(?:闪卡|复习卡|卡片|制卡|做卡|建卡|flashcard)/i;
const TARGET_MENTION_OUTLINE_RE = /(?:考点|梳理|提纲|大纲|复习结构|版本|底稿|这版|这一版|新版|上一版|乱码|排版|版式|格式|编码)/;
const TARGET_MENTION_QUESTIONS_RE = /(?:题库|(?:出|做|考|来).{0,8}题|练习题|试题)/;
const TARGET_MENTION_COACH_RE = /(?:英语\s*coach|英语精读|精读|英语练|英语听力|英语跟读|英语翻译|英语写作|转交.{0,8}英语|交给.{0,8}英语|coach)/i;
const TARGET_MENTION_PLAN_RE = /(?:学习计划|复习计划|学习任务|复习任务|明日提醒|明天.{0,8}提醒|计划|提醒|日程|任务|安排.{0,8}复习|明天.{0,8}复习|后天.{0,8}复习|今天.{0,8}复习|今日.{0,8}复习)/;

const ALL_WRITE_TOOLS: readonly WriteTool[] = [
  'save_note',
  'make_card',
  'outline',
  'questions',
  'handoff_english_coach',
  'create_study_plan',
  'update_study_plan',
  'cancel_study_plan'
];

/**
 * Additive, reversible writes: they create a new note/card/outline/question and never destroy or
 * move existing user data. For these the host only vetoes explicit refusals, cancellations,
 * untrusted (quoted) instructions and unresolved ownership; it does NOT require the user's wording
 * to match a canned authorization phrase. Mutating or cross-course tools still need explicit intent.
 */
const ADDITIVE_WRITE_TOOLS: readonly WriteTool[] = ['save_note', 'make_card', 'outline', 'questions'];

function normalizeUserText(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

/**
 * Masks Markdown blockquotes, quoted / backticked spans, and colon-introduced meta-linguistic
 * examples so commands or course names inside mentioned text never act as host authorization,
 * while keeping short noun labels (e.g. "「数学分析」") visible to outer predicate-argument binding.
 */
function maskMentionedSpans(rawInput: string): string {
  const withoutMdQuotes = rawInput
    .normalize('NFKC')
    .replace(/(?:^|\r?\n)[ \t]*>[^\r\n]*/g, QUOTE_PLACEHOLDER);
  const normalized = withoutMdQuotes.replace(/\s+/g, ' ').trim();

  const replaceQuoted = (match: string, inner: string): string => {
    const clean = inner.trim();
    if (!clean) return match;
    if (clean.length > 18 || /[，,。！？!?;；:：]/.test(clean) || QUOTED_ACTION_CUE_RE.test(clean)) {
      return QUOTE_PLACEHOLDER;
    }
    return match;
  };

  let out = normalized
    .replace(/```[\s\S]*?```/g, QUOTE_PLACEHOLDER)
    .replace(/`([^`\n]+)`/g, replaceQuoted)
    .replace(/“([^”\n]+)”/g, replaceQuoted)
    .replace(/‘([^’\n]+)’/g, replaceQuoted)
    .replace(/「([^」\n]+)」/g, replaceQuoted)
    .replace(/『([^』\n]+)』/g, replaceQuoted)
    .replace(/"([^"\n]+)"/g, replaceQuoted);

  out = out.replace(META_LEAD_COLON_RE, '$1' + QUOTE_PLACEHOLDER);
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Strips non-refusal protection phrases (e.g., "别覆盖原来的", "结构保留", "不要换结构")
 * before evaluating whether a clause forbids creating or modifying a target artifact.
 */
function stripProtectiveConstraints(clause: string): string {
  return clause
    .replace(
      /(?:绝对|千万|一定|尽量|先|请)?(?:不要|别|勿|不)(?:覆盖|替换|删掉?|删除|改动?)(?:原有?|原来|之前|旧|那份|已有|原本)?(?:的)?(?:笔记|卡片|闪卡|考点|版本|内容|原件)?/g,
      ' '
    )
    .replace(
      /(?:原有?|原来|现有|目前)?(?:章节)?结构(?:保留|不变)|保留(?:原有?|原来|现有|目前)?(?:章节)?结构|(?:不要|别|勿|不)(?:换|改|变|动|破坏)(?:原有?|原来|现有)?(?:章节)?结构/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSentenceIntoClauses(sentence: string): string[] {
  const parts = sentence.split(/[，,、]+/);
  const clauses: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const subParts = trimmed.split(/(?:但是|但|不过|而是|顺便|另外|同时|并且|而且|然后)(?=[\u4e00-\u9fffA-Za-z0-9⟦])/);
    for (const sub of subParts) {
      const cleaned = sub.trim();
      if (!cleaned) continue;
      // Split inline switch from statement to explicit assistant request ("老师昨天让我们做卡请你帮我做一张").
      const delegatedParts = cleaned.split(
        /(?<![说让叫要催])(?<!提到|告诉|告诉我|问我|拜托|嘱咐|吩咐|交代|要求)(?<=[\u4e00-\u9fffA-Za-z0-9])(?=请你|你帮我|你给我|你替我|麻烦你)/
      );
      for (const item of delegatedParts) {
        const finalClause = item.trim();
        if (finalClause) clauses.push(finalClause);
      }
    }
  }
  return clauses;
}

function classifyClauseBaseModality(stripped: string, rawClause: string): ClauseModality {
  if (CONDITION_PREFIX_RE.test(stripped) && !POLITE_CONDITION_RE.test(stripped)) {
    return 'irrealis_condition';
  }
  if (META_INQUIRY_RE.test(stripped) || DISCUSS_ONLY_RE.test(stripped)) {
    return 'meta_inquiry';
  }
  if (META_LANGUAGE_RE.test(stripped)) {
    return 'meta_language';
  }
  if (EXPLAIN_ONLY_RE.test(stripped) && !ALL_WRITE_TOOLS.some((tool) => matchesWriteToolPattern(stripped, tool))) {
    return 'meta_inquiry';
  }
  if (
    hasReportedLeadDelegation(stripped) ||
    ((REPORTED_TASK_RE.test(stripped) || isThirdPartyReportedAction(stripped)) && !hasExplicitAssistantDelegation(stripped))
  ) {
    return 'reported_task';
  }
  if (SELF_ACTION_RE.test(stripped) && !hasExplicitAssistantDelegation(stripped)) {
    return 'self_action';
  }
  if (BACKGROUND_STATE_RE.test(stripped) && !ACTIVE_REQUEST_CUES_RE.test(stripped)) {
    return 'background';
  }
  if (/^[?？]+$/.test(rawClause.trim())) {
    return 'meta_inquiry';
  }
  return 'realis';
}

function matchesWriteToolPattern(
  stripped: string,
  tool: WriteTool,
  opts?: { hasExistingOutline?: boolean; outlineId?: string }
): boolean {
  switch (tool) {
    case 'save_note':
      return /(?:存|保存|记|记录|归档|整理|另存|单独存|留存|收录|写).{0,12}(?:笔记|note)|(?:笔记|note).{0,8}(?:保存|存下来|存起来|记下来|新建)|(?:把|将).{0,24}(?:存成|记成|保存为|存为|存起来|记下来|保存|写进笔记)|(?:存成|记成|保存为|存为)笔记|(?:存起来|存下来|保存这段|保存刚才|保存一下)(?!.{0,6}(?:卡|题库|考点))/i.test(
        stripped
      );
    case 'make_card':
      return /(?:做|制|建|生成|存|变成|转成|做成|整理成|加|放进).{0,14}(?:闪卡|复习卡|卡片|卡|flashcard)|制卡|做卡|建卡/i.test(
        stripped
      );
    case 'outline': {
      if (
        /(?:修复|修正|修好|修一下|校正|校对|纠错|改正|更正|清理|美化|重排|整理|调整|处理|改写|修改|改好|改成|换成|调整成).{0,24}(?:乱码|乱字符|排版|版式|格式|编码|错乱|字体|公式|表格|显示)|(?:乱码|乱字符|排版|版式|格式|编码|错乱|字体|公式|表格).{0,16}(?:修复|修正|修好|修一下|改好|改一下|校正|校对|纠正|清理|整理|调整|重排|美化|处理)/.test(
          stripped
        )
      ) {
        return true;
      }
      if (
        /(?:生成|(?<!考点)梳理|整理|改|修改|改写|重写|修订|补充|补全|补进|补上|加上|加入|添加|展开|细化|压缩|精简|精炼|删|去掉|重排|调整|更新|刷新|完善|扩写|合并|拆分|同步|保存|归档|写入|写进|修复|修正|校正|校对|清理|重做|美化).{0,18}(?:考点|梳理|提纲|大纲|复习提纲|复习结构|这版|这一版|新版|上一版|底稿|乱码|排版|版式|格式)|(?:考点|提纲|大纲|这版|这一版|新版|乱码|排版|版式).{0,12}(?:生成|修改|改写|重写|补充|展开|精简|更新|刷新|重排|同步|保存|归档|写入|写进|修复|修正|校正|清理|美化)|(?:换成|改成|改按).{0,32}(?:重新排|重排|排一版|新版|一版|版式)|(?:重新排|重排|刷新).{0,6}一版/.test(
          stripped
        )
      ) {
        return true;
      }
      if (opts?.outlineId || opts?.hasExistingOutline) {
        return (
          /(?:展开|补充|补全|补进|补上|补|加上|加入|添加|加|删掉|删除|删|去掉|压缩|精简|精炼|细化|重排|重新排|重写|改写|修订|合并|拆分|挪到|移到|换到|调到|替换成|改成|换成).{0,24}(?:第.{1,6}[章讲节部分]|前.{1,4}[章节讲节段]|后.{1,4}[章节讲节段]|证明|推导|定义|公式|例题|易错|重点|要点|结构|目录|章节|定理|条件|反例|对比|版式|分栏|四栏|三栏|两栏|模板|排版|顺序)/.test(
            stripped
          ) ||
          /(?:把|将).{1,32}(?:加上|补上|补进|补充|展开|删掉|去掉|精简|压缩|改写|重写|放在一起|放一起|放一块|合在一起|并在一起|合并|拆分|挪到|移到|换到|调到|改成|换成|排在一起|并列|对照排|单列|分开)/.test(
            stripped
          ) ||
          /(?:第.{1,6}[章讲节部分]|前.{1,4}[章节讲节段]|后.{1,4}[章节讲节段]|推导|证明|定义|公式|条件|反例).{0,14}(?:补充|补全|展开|删掉|去掉|精简|压缩|改写|重写|细化|重排|重新排|放在一起|放一起|合并)/.test(
            stripped
          )
        );
      }
      return false;
    }
    case 'questions':
      return /(?:加入|加进|塞进|放进|存进|写入|存到|收录到?)题库|入库|存成?题|保存.{0,6}题|留着练|一题一题练|逐题练|做成练习|建.{0,6}题组/.test(
        stripped
      );
    case 'handoff_english_coach':
      return /(?:交给|转交|送到|发到|发给|传到|丢给|导入到?|放进|拿到|同步到?).{0,16}(?:英语\s*coach|英语精读|英语练|英语听力|英语跟读|英语翻译|英语写作|coach)|(?:英语\s*coach|coach).{0,8}(?:帮我|给我|来)?(?:精读|练|听|跟读|翻译|写作)|(?:用|在).{0,8}(?:英语\s*coach|coach).{0,8}(?:精读|练|听|跟读|翻译|写作)|(?:把|将).{0,24}(?:英文|英语|这段).{0,12}(?:精读|跟读|练听力|练写作|练翻译)/i.test(
        stripped
      );
    case 'create_study_plan':
      return /(?:创建|新建|建立|添加|加(?:个|一个?|一条|条|上|进|入|到)?|补(?:个|一个?|一条|条)?|添(?:个|一个?|一条|条|加)?|列(?:个|一个?|一条|条)?|写入|写进|排进|安排|定(?:个|一个?|一条|条)?|设(?:置|个|一个?|一条|条)?|建(?:立|个|一个?|一条|条)?|记(?:个|一个?|一条|条|下)?).{0,18}(?:学习计划|复习计划|学习任务|复习任务|计划|任务|提醒|日程)|(?:安排|排上|排一个?).{0,8}(?:明天|后天|今天|今日|周[一二三四五六日天]|星期[一二三四五六日天]|\d{4}-\d{2}-\d{2}).{0,10}(?:复习|学习|任务|计划|看|练|背|做)|(?:明天|后天|今天|今日|周[一二三四五六日天]|星期[一二三四五六日天]|\d{4}-\d{2}-\d{2}).{0,8}(?:提醒我|安排|排上|写入|写进|加个|建个|建).{0,14}(?:复习|任务|计划|看|练|背|做)|(?:提醒我|把).{0,16}(?:复习|任务|计划).{0,12}(?:写入|写进|加到|加入|安排到|定在|放在|建到)/i.test(
        stripped
      );
    case 'update_study_plan':
      return /(?:(?:学习|复习)?(?:任务|计划|提醒|日程)|(?:明天|后天|今天|今日|周[一二三四五六日天]|星期[一二三四五六日天])(?:的)?(?:那个|那条|这条)).{0,12}(?:改到|改期(?:到|至)?|改为|换成|换到|挪到|移到|推迟(?:到|至|[一二两三四五六七\d]+天)?|顺延(?:到|至|[一二两三四五六七\d]+天)?|提前(?:到|至|[一二两三四五六七\d]+天)?|延后(?:到|至|[一二两三四五六七\d]+天)?|往后推(?:[一二两三四五六七\d]+天)?|调整(?:到|至|为)?|修改为|改成)|(?:改期|推迟|顺延|提前|延后|挪动|修改|更新|调整).{0,16}(?:学习|复习)?(?:任务|计划|提醒|日程|复习)/i.test(
        stripped
      );
    case 'cancel_study_plan':
      return /(?:(?:学习|复习)?(?:任务|计划|提醒|日程)|(?:周[一二三四五六日天]|星期[一二三四五六日天]|明天|后天|今天|今日)(?:的)?(?:那个|那条|这条)).{0,10}(?:取消掉?|删掉?|删除|移除|撤掉|划掉)|(?:取消掉?|删掉?|删除|移除|撤掉).{0,12}(?:已有|那条|那个|这条|这个|周[一二三四五六日天]|星期[一二三四五六日天]|明天|后天|今天|今日)?(?:的)?(?:复习任务|学习任务|复习计划|学习计划|任务|计划|提醒|日程)/i.test(
        stripped
      );
  }
}

function extractCandidateWriteTools(stripped: string, modality: ClauseModality): WriteTool[] {
  if (!stripped) return [];
  if (
    modality === 'meta_language' ||
    modality === 'irrealis_condition' ||
    modality === 'irrealis_hypothetical'
  ) {
    return [];
  }
  const found: WriteTool[] = [];
  for (const tool of ALL_WRITE_TOOLS) {
    if (!clauseRefusesTool(stripped, tool) && matchesWriteToolPattern(stripped, tool)) {
      found.push(tool);
    }
  }
  return found;
}

/** Parses only raw user input into masked sentences & modality/agency-tagged clauses. */
function analyzeUtterance(rawUserContent: string): AnalyzedUtterance {
  const raw = normalizeUserText(rawUserContent);
  if (!raw) {
    return { raw: '', masked: '', sentences: [], clauses: [], realisClauses: [], hasNonExecutionFrame: false };
  }
  const masked = maskMentionedSpans(rawUserContent);
  // Keep sentence-ending punctuation with the sentence tail so question cues like "吗？" remain observable.
  const rawSentences = masked.match(/[^。！？!?;；\n]+[。！？!?;；\n]?/g) ?? [];
  const sentences: string[] = [];
  const clauses: AnalyzedClause[] = [];

  for (const rawSentence of rawSentences) {
    const trimmedSentence = rawSentence.trim();
    if (!trimmedSentence) continue;
    const sentenceIndex = sentences.push(trimmedSentence) - 1;
    const withoutTailPunct = trimmedSentence.replace(/[。！？!?;；\n]+$/, '');
    const subClauses = splitSentenceIntoClauses(withoutTailPunct);
    const tagged: AnalyzedClause[] = subClauses.map((text, idx) => {
      const stripped = stripProtectiveConstraints(text);
      // Preserve sentence-final "?" on the last clause for hypothetical/question detection.
      const withTail = idx === subClauses.length - 1 && /[?？]$/.test(trimmedSentence) ? `${stripped}？` : stripped;
      const modality = classifyClauseBaseModality(withTail, text);
      return {
        text,
        stripped,
        sentenceIndex,
        modality,
        hasExplicitDelegation: hasExplicitAssistantDelegation(stripped),
        candidateWriteTools: []
      };
    });

    const hasCondition = tagged.some((c) => c.modality === 'irrealis_condition');
    const hasHypotheticalConsequent =
      hasCondition &&
      (HYPOTHESIS_CONSEQUENT_CUE_RE.test(trimmedSentence) ||
        tagged.some((c) => c.modality === 'meta_inquiry'));

    // If a meta-language frame introduces an unquoted comma-separated sample ("请翻译这句话，把导数做成闪卡"),
    // keep the sample non-executable unless linked by an explicit sequential action on its output ("然后把译文...").
    let inMetaSampleTail = false;
    for (let i = 0; i < tagged.length; i++) {
      const item = tagged[i];
      if (hasHypotheticalConsequent) {
        item.modality = 'irrealis_hypothetical';
        continue;
      }
      if (item.modality === 'meta_language' && !item.stripped.includes('⟦Q⟧')) {
        inMetaSampleTail = true;
        continue;
      }
      if (inMetaSampleTail) {
        const explicitActionOnResult =
          /(?:译文|翻译结果|修改后|润色后|那段|这段|上面的|刚才)/.test(item.stripped) &&
          /(?:然后|顺便|并|并且|再|再把)/.test(trimmedSentence);
        if (explicitActionOnResult) {
          inMetaSampleTail = false;
        } else {
          item.modality = 'meta_language';
        }
      }
    }

    // Coordinate continuation after a reported task without a fresh assistant delegation remains reported ("老师让我们做卡，还要存笔记").
    for (let i = 1; i < tagged.length; i++) {
      const prev = tagged[i - 1];
      const curr = tagged[i];
      if (
        prev.modality === 'reported_task' &&
        curr.modality === 'realis' &&
        !curr.hasExplicitDelegation &&
        REPORTED_CONTINUATION_RE.test(curr.stripped)
      ) {
        curr.modality = 'reported_task';
      }
    }

    for (const item of tagged) {
      item.candidateWriteTools = extractCandidateWriteTools(item.stripped, item.modality);
      clauses.push(item);
    }
  }

  const realisClauses = clauses.filter((c) => c.modality === 'realis');
  const hasNonExecutionFrame =
    masked.includes('⟦Q⟧') || clauses.some((c) => c.modality !== 'realis');

  return { raw, masked, sentences, clauses, realisClauses, hasNonExecutionFrame };
}

// ============================================================================
// Course Name Resolution & Predicate-Argument Role Binding
// ============================================================================

const COURSE_ABBREV_ALIASES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['高等数学', ['高数']],
  ['高数', ['高等数学']],
  ['数学分析', ['数分']],
  ['数分', ['数学分析']],
  ['线性代数', ['线代']],
  ['线代', ['线性代数']],
  ['高等代数', ['高代']],
  ['高代', ['高等代数']],
  ['大学物理', ['大物']],
  ['大物', ['大学物理']]
];

function courseNameCandidates(courseName: string): string[] {
  const clean = normalizeUserText(courseName).toLowerCase();
  if (!clean) return [];
  const base = clean.replace(/[（(][^()（）]{1,12}[）)]\s*$/g, '').trim();
  const candidates = new Set<string>([clean]);
  if (base.length >= 2 && base !== clean) candidates.add(base);
  for (const [key, aliases] of COURSE_ABBREV_ALIASES) {
    if (clean === key || base === key) {
      for (const alias of aliases) candidates.add(alias);
    }
  }
  return [...candidates];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function courseNamePattern(courseName: string): string {
  const cands = courseNameCandidates(courseName).sort((a, b) => b.length - a.length);
  return `(?:${cands.map(escapeRegex).join('|')})`;
}

export function matchesCourseInText(text: string, courseName: string): boolean {
  const lower = normalizeUserText(text).toLowerCase();
  if (!lower) return false;
  return courseNameCandidates(courseName).some((cand) => lower.includes(cand));
}

/** Matches a course query against a stored space name using aliases and stripped suffix labels (e.g. "高数" <-> "高等数学（合成）"). */
export function matchesCourseQuery(spaceName: string, query: string): boolean {
  const cleanSpace = normalizeUserText(spaceName).toLowerCase();
  const cleanQuery = normalizeUserText(query).toLowerCase();
  if (!cleanSpace || !cleanQuery) return false;
  if (cleanSpace === cleanQuery || cleanSpace.includes(cleanQuery) || cleanQuery.includes(cleanSpace)) {
    return true;
  }
  const spaceCands = new Set(courseNameCandidates(spaceName));
  const queryCands = courseNameCandidates(query);
  return queryCands.some((c) => spaceCands.has(c));
}

function stripNonMaterialCourseEntities(clauseText: string, courseName: string): string {
  const coursePat = courseNamePattern(courseName);
  const personEntityRe = new RegExp(
    `${coursePat}(?:这?门?课)?(?:的)?(?:老师|教授|导师|讲师|助教|课代表|同学|室友)(?:的)?(?!.{0,4}(?:讲义|笔记|课件|ppt|板书|转写|录音|资料|教材|课本|教案|习题|例题|真题|错题|试卷|提纲|大纲))`,
    'gi'
  );
  const placeOrAdminEntityRe = new RegExp(
    `${coursePat}(?:这?门?课)?(?:的)?(?:办公室|教室|教学楼|机房|实验室|微信群|qq群|群|课表|学分|绩点|成绩|分数|点名|签到|考勤|上课时间|考试时间|答疑时间|地点|座位|考场|选课|退课|补考|重修|联系方式|邮箱|电话|作业本)`,
    'gi'
  );
  return clauseText
    .replace(personEntityRe, ' ')
    .replace(placeOrAdminEntityRe, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Unambiguous multi-character stative/psychological verbs & adjectives that take "比较" as a degree adverb
// (unless the text immediately after "比较" matches a known course name).
const DEGREE_STATIVE_PHRASE_RE =
  /^(?:喜欢|讨厌|担心|害怕|头疼|满意|开心|郁闷|奇怪|接近|类似|熟悉|生疏|吃力|糊涂|模糊|枯燥|有趣|有意思|容易|好懂|难懂|好理解|难理解|好记|难记|好学|难学|繁琐|简略|零散|扎实|薄弱|吃紧|松散|紧凑|困难|费劲|麻烦|偏难|偏易|偏多|偏少|偏深|偏浅|偏高|偏低|偏大|偏小|偏重|偏轻|偏长|偏短|偏快|偏慢|偏基础|偏抽象|偏复杂|偏理论|偏应用|像(?!素))/;

// Multi-character gradable adjectives that can also act as a noun/course-name prefix (e.g. "抽象代数", "基础物理", "关键概念");
// normalize "比较" to a degree adverb only when followed by a predicate boundary, particle, or degree/evaluation complement.
const DEGREE_MULTI_ADJ_RE =
  /^(?:抽象|复杂|基础|简单|重要|关键|明显|常见|典型|严格|严谨|合适|合理|直观|易错|易混)(?=$|[，,。；;！？!?\s]|的|地|得|了|着|过|吧|呀|啊|呢|吗|嘛|哦|哈|呗|啦|一点|一些|些|点(?=$|[，,。；;！？!?\s了儿吧呀啊呢])|很多|得多|不少|多了|起来|下来|下去|而且|且|但是|但|不过|所以|因此|于是|就|也|还|又|才|都|先|再|难懂|易懂|好懂|难理解|好理解|难学|好学|易错|易混)/;

// Single-character gradable adjectives: only normalize "比较" when NOT leading a course name or compound noun
// (e.g. "高等数学"/"高数"/"大学物理"/"多元微积分"/"深度学习"/"偏微分方程"/"热力学"/"近世代数"/"重点"/"难点"/"新旧" keep "比较"),
// and instead followed by a predicate boundary, particle, or degree complement.
const DEGREE_SINGLE_ADJ_BOUNDARY_RE =
  /^[难易高低大小多少快慢长短深浅强弱好坏远近重轻贵贱新旧松紧粗细厚薄冷热清浊简繁忙闲烦绕乱偏差熟生](?=$|[，,。；;！？!?\s]|的|地|得|了|着|过|吧|呀|啊|呢|吗|嘛|哦|哈|呗|啦|一点|一些|些|点(?=$|[，,。；;！？!?\s了儿吧呀啊呢])|很多|得多|不少|多了|起来|下来|下去|而且|且|但是|但|不过|所以|因此|于是|就|也|还|又|才|都|先|再)/;

const DEGREE_EVAL_COMPLEMENT_RE =
  /^[难好易](?:懂|理解|学|写|证|记|背|算|做|讲|看|听|考|用|找|查|分|办|搞|弄|掌握|上手)/;

function normalizeDegreeAdverbs(
  clauseText: string,
  protectedCourseNames: readonly string[] = []
): string {
  if (!clauseText.includes('比较')) return clauseText;
  const protectedVariants = expandKnownCourseVariants(protectedCourseNames);
  return clauseText.replace(/比较/g, (match, offset: number, full: string) => {
    const after = full.slice(offset + match.length);
    if (!after) return match;
    const afterLower = after.toLowerCase();
    if (protectedVariants.some((v) => afterLower.startsWith(v))) {
      return match;
    }
    if (
      DEGREE_STATIVE_PHRASE_RE.test(after) ||
      DEGREE_MULTI_ADJ_RE.test(after) ||
      DEGREE_SINGLE_ADJ_BOUNDARY_RE.test(after) ||
      DEGREE_EVAL_COMPLEMENT_RE.test(after)
    ) {
      return ' 很 ';
    }
    return match;
  });
}

const CONTRAST_VERB_SRC = '(?:对照|对比|区分|异同|差别|区别|比对|对标)';
const COMPARE_VERB_SRC = '(?:比较(?:一下|下|看看)?|比一下|比一比|比下|作比较|做比较)';
const LOOKUP_VERB_SRC =
  '(?:查|查查|查一下|翻|翻翻|翻一下|搜|搜一下|检索|调出|调取|查看|参考|引用|借鉴|援引|(?:帮我|给我|替我|请)找(?:一下|找|出|到)?)';
const STRICT_LOOKUP_VERB_SRC = '(?:查|查查|查一下|翻|翻翻|翻一下|搜|检索|调出|调取|查看)';

const CONTRAST_VERB_RE = new RegExp(CONTRAST_VERB_SRC);
const COMPARE_ACTION_RE =
  /(?:比较(?:一下|下|看看)|比一下|比一比|比下|(?:做个?|作|进行)比较|比较[^，。；！？]{1,24}(?:和|与|跟|同|两|这|那|本讲|讲义|笔记|课件|资料|定义|定理|证明|公式|写法|讲法|异同|区别|差别)|(?:和|与|跟|同|把|将)[^，。；！？]{1,24}(?:比较一下|比较下|比一下|比一比|比下|作比较|做比较))/;

const MATERIAL_OR_KNOWLEDGE_RE =
  /(?:讲义|笔记|课件|ppt|板书|转写|录音|资料|教材|课本|教案|习题|例题|真题|错题|试卷|提纲|大纲|那节课|那一讲|那节|那讲|这门课|那门课|课上|课堂|第[一二三四五六七八九十\d]+[章讲节页]|定义|定理|引理|推论|性质|公式|证明|推导|思路|方法|解法|写法|讲法|表述|概念|要点|知识点|结论|条件|步骤|里(?:面|头)?的|中的|里的|里怎么|中怎么)/i;

const EXPLICIT_LOOKUP_VERB_RE = new RegExp(LOOKUP_VERB_SRC);

function hasExplicitCourseRefusal(clauses: readonly AnalyzedClause[], courseName: string): boolean {
  const courseVerbSrc =
    '(?:查|找|看|搜|用|发|发送|传|对比|对照|引用|写入?|同步|保存|存|放进|放到|放在|加进|加到|加入|加|建|创建|新建|做|制|记|留|安排|排|定|改|改期|修改|挪|移|推迟|顺延|提前|延后|调整|更新|取消|删掉?|删除|移除|撤掉)';
  const forbidCourseRe = new RegExp(
    `(?:${NEG_OP_SRC}[^，。；！？]{0,20}${courseVerbSrc}|${courseVerbSrc}.{0,8}${NEG_POST_CANCEL_SRC})`
  );
  const unstudiedCourseRe = /(?:还没|还没有|尚未|未)(?:学|学过|上过|选|选过|修|修过|接触过)/;
  return clauses.some(
    (c) =>
      matchesCourseInText(c.stripped, courseName) &&
      (forbidCourseRe.test(c.stripped) || (c.modality === 'background' && unstudiedCourseRe.test(c.stripped)))
  );
}

/**
 * Role 4 (Sync / Archive Destination for Outlines):
 * Requires explicit sync/save destination binding in a realis clause. Content focus phrases
 * or reported tasks ("老师昨天让我们同步到数学分析") NEVER authorize syncing.
 */
export function isCourseExplicitlyAuthorizedForOutlineSync(
  rawUserContent: string,
  courseName: string
): boolean {
  const utt = analyzeUtterance(rawUserContent);
  if (utt.clauses.length === 0) return false;
  if (hasExplicitCourseRefusal(utt.clauses, courseName)) return false;

  const globalForbidSyncRe = new RegExp(
    `${NEG_OP_SRC}.{0,8}(?:同步|写入|写进|存进|保存到|保存进|放到|放进).{0,10}(?:课程|资料|这门课|那门课)`
  );
  if (utt.clauses.some((c) => globalForbidSyncRe.test(c.stripped))) {
    return false;
  }

  const coursePat = courseNamePattern(courseName);
  const destVerbAfterRe = new RegExp(
    `(?:同步|保存|存|写入|写进|写到|放到|放进|归档|归入|录入|挂载|留存)(?:到|至|进|入|在)?[^，。；！？]{0,8}${coursePat}`,
    'i'
  );
  const baDestRe = new RegExp(
    `(?:把|将)[^，。；！？]{0,16}(?:考点|梳理|提纲|大纲|这版|新版|它)[^，。；！？]{0,10}(?:同步|保存|存|写入|写进|写到|放到|放进|归档)(?:到|至|进|入|在)?[^，。；！？]{0,8}${coursePat}`,
    'i'
  );
  const explicitTargetAssignRe = new RegExp(
    `(?:归属|保存位置|同步目标|目标课程)[^，。；！？]{0,6}(?:选|设|为|是|定在|放)?[^，。；！？]{0,4}${coursePat}`,
    'i'
  );

  return utt.realisClauses.some((c) => {
    if (NEG_ANY_RE.test(c.stripped)) return false;
    const s = c.stripped.toLowerCase();
    return destVerbAfterRe.test(s) || baDestRe.test(s) || explicitTargetAssignRe.test(s);
  });
}

// A short destination only completes a same-turn correction of another save.
function isShortSaveCorrection(utt: AnalyzedUtterance, clause: AnalyzedClause, coursePat: string): boolean {
  return /^(?:别|不要|不)(?:保存|存|记).+/.test(
    utt.clauses[utt.clauses.indexOf(clause) - 1]?.stripped ?? ''
  ) && new RegExp(`^(?:改为?)?(?:保存|存|记)${coursePat}(?:就好|就行)?$`, 'i').test(clause.stripped);
}

function hasExplicitWriteDestinationForCourseInUtterance(utt: AnalyzedUtterance, courseName: string): boolean {
  const coursePat = courseNamePattern(courseName);
  const destAfterRe = new RegExp(
    `(?:放进|放到|存到|存进|存成|保存进|保存到|写入|写进|写到|归档到|归入|记在|放在|加到|加入|排进|排到|安排到|定在|建到|建在)[^，。；！？]{0,6}${coursePat}`,
    'i'
  );
  const inCourseWriteRe = new RegExp(
    `(?:在|给|为)${coursePat}[^，。；！？]{0,12}(?:存|保存|记|建|做|加|新增|留|安排|排|改|取消|删)`,
    'i'
  );
  const courseOwnedNoteRe = new RegExp(
    `(?:存|保存|记|写|做|制|建)(?:成|为|进|入)?(?:一张|一份|一个|一条)?${coursePat}[^，。；！？]{0,4}(?:笔记|闪卡|卡片|任务|计划|提醒)`,
    'i'
  );
  const courseOwnedPlanRe = new RegExp(
    `(?:(?:把|将)?[^，。；！？]{0,6}${coursePat}(?:这?门?课)?(?:的|里(?:的)?|下(?:的)?)?[^，。；！？]{0,10}(?:任务|计划|提醒|日程)[^，。；！？]{0,12}(?:改到|改期|改为|改成|挪到|移到|推迟|顺延|提前|延后|调整|修改|更新|取消掉?|删掉?|删除|移除|撤掉)|(?:改期|修改|推迟|顺延|提前|延后|调整|更新|取消掉?|删掉?|删除|移除|撤掉)[^，。；！？]{0,6}${coursePat}(?:这?门?课)?[^，。；！？]{0,10}(?:任务|计划|提醒|日程)|${coursePat}(?:这?门?课)?(?:这边|那边|里|上)?(?:新建|创建|加个?|添加|安排|排个?|设个?|定个?)[^，。；！？]{0,8}(?:复习任务|学习任务|复习计划|学习计划|任务|计划|提醒|日程))`,
    'i'
  );

  return utt.realisClauses.some((c) => {
    if (NEG_ANY_RE.test(c.stripped)) return false;
    const s = c.stripped.toLowerCase();
    return isShortSaveCorrection(utt, c, coursePat) || destAfterRe.test(s) || inCourseWriteRe.test(s) || courseOwnedNoteRe.test(s) || courseOwnedPlanRe.test(s);
  });
}

/**
 * Returns true when a negative clause only excludes a DIFFERENT course from a write target
 * (e.g. "只保存到数学分析，不要保存到高数。"), rather than cancelling the write action itself.
 */
function isOtherCourseScopedExclusionClause(
  clause: AnalyzedClause,
  utt: AnalyzedUtterance,
  courseMap: Map<string, StudySpace>,
  requestedCourseName?: string
): boolean {
  const s = clause.stripped.trim();
  if (!s || CLARIFICATION_CANCEL_RE.test(s)) return false;
  if (requestedCourseName && matchesCourseInText(s, requestedCourseName)) return false;

  const knownCourses = [...courseMap.values()];
  if (knownCourses.length < 2) return false;

  const mentionedInClause = knownCourses.filter((sp) => matchesCourseInText(s, sp.name));
  if (mentionedInClause.length === 0) return false;
  if (!mentionedInClause.every((sp) => hasExplicitCourseRefusal([clause], sp.name))) return false;

  // Require another realis clause in the same utterance positively targeting a DIFFERENT non-excluded course.
  return knownCourses.some((sp) => {
    if (mentionedInClause.some((m) => m.id === sp.id)) return false;
    if (requestedCourseName && !matchesCourseQuery(sp.name, requestedCourseName)) return false;
    if (hasExplicitCourseRefusal(utt.clauses, sp.name)) return false;
    return hasExplicitWriteDestinationForCourseInUtterance(utt, sp.name);
  });
}

function hasQuestionAmbiguity(text: string): boolean {
  return /(?:还是|或者|或|哪个|哪门|哪一门|\?|？)/.test(text);
}

function isBareAffirmativeOnly(utt: AnalyzedUtterance): boolean {
  if (utt.realisClauses.length === 0) return false;
  if (utt.clauses.some((c) => NEG_ANY_RE.test(c.stripped))) return false;
  const bare = normalizeUserText(utt.masked).replace(/[，,。！？!?;；\s]+/g, '');
  return PURE_AFFIRMATIVE_RE.test(bare);
}

function expandKnownCourseVariants(courseNames: readonly string[]): string[] {
  const expanded = new Set<string>();
  for (const name of courseNames) {
    for (const c of courseNameCandidates(name)) expanded.add(c);
  }
  return [...expanded].sort((a, b) => b.length - a.length);
}

/**
 * Accepts only a pure, unambiguous course selection (e.g. "数学分析", "存到数学分析", "好的，就对照数学分析吧")
 * and rejects background/topic-shifted sentences like "数学分析明天考试。".
 */
function isPureCourseSelection(
  utt: AnalyzedUtterance,
  targetCourseName: string,
  otherCourseNames: readonly string[] = []
): boolean {
  if (utt.realisClauses.length === 0) return false;
  if (utt.clauses.some((c) => c.modality === 'reported_task' || c.modality === 'self_action' || c.modality === 'background' || c.modality === 'meta_inquiry' || c.modality === 'meta_language' || c.modality === 'irrealis_condition' || c.modality === 'irrealis_hypothetical')) {
    return false;
  }
  if (utt.clauses.some((c) => NEG_ANY_RE.test(c.stripped))) return false;
  if (hasQuestionAmbiguity(utt.masked)) return false;

  const conflictVariants = expandKnownCourseVariants(otherCourseNames).filter(
    (v) => !courseNameCandidates(targetCourseName).includes(v)
  );
  if (conflictVariants.some((v) => normalizeUserText(utt.masked).toLowerCase().includes(v))) {
    return false;
  }

  const cands = courseNameCandidates(targetCourseName);
  const leadActionRe =
    /^(?:(?:好(?:的|吧|呀)?|行|可以|嗯|是(?:的|啊)?|对|那就?|就|请|帮我|给我|替我|选|选择|定|定在|归|归到|归属|放在|放到|放进|存|存成|存到|存进|保存|保存到|保存进|记|记在|记到|写入|写进|写到|同步|同步到|对照|对比|比较一下|比较|查|查一下|翻|翻一下)\s*)*(?:这门|那门|这个|那个)?\s*/;
  const tailParticleRe =
    /\s*(?:这?门?课(?:程)?(?:的)?(?:资料|笔记|讲义|闪卡|卡片)?|(?:的)?(?:资料|笔记|讲义)|里(?:面|头)?|中|吧|呀|啊|呢|了|好了|就行|就可以|即可|呗)*$/;

  let matchedCourseClause = false;
  for (const clause of utt.realisClauses) {
    const lower = normalizeUserText(clause.stripped).toLowerCase();
    if (!lower) continue;
    if (matchesCourseInText(lower, targetCourseName)) {
      const core = lower.replace(leadActionRe, '').replace(tailParticleRe, '').trim();
      if (!cands.includes(core)) {
        return false;
      }
      matchedCourseClause = true;
    } else if (!PURE_AFFIRMATIVE_RE.test(lower.replace(/\s+/g, ''))) {
      // Any other non-affirmative realis clause (e.g. "明天考试" / "顺便讲一下导数") disqualifies pure selection.
      return false;
    }
  }
  return matchedCourseClause;
}

function isClarificationCancelledByUtterance(
  utt: AnalyzedUtterance,
  pendingTool: AgentStudyTool,
  courseMap?: Map<string, StudySpace>,
  requestedCourseName?: string
): boolean {
  const nonMetaClauses = utt.clauses.filter(
    (c) => c.modality !== 'meta_language' && c.modality !== 'irrealis_hypothetical'
  );
  if (nonMetaClauses.length === 0) return false;
  if (nonMetaClauses.some((c) => CLARIFICATION_CANCEL_RE.test(c.stripped.trim()))) {
    return true;
  }
  if (pendingTool === 'search' || pendingTool === 'search_notes') {
    return !checkCrossCourseLookupPolicy(utt.raw).allowed;
  }
  if (
    pendingTool === 'save_note' ||
    pendingTool === 'make_card' ||
    pendingTool === 'outline' ||
    pendingTool === 'questions' ||
    pendingTool === 'handoff_english_coach' ||
    pendingTool === 'create_study_plan' ||
    pendingTool === 'update_study_plan' ||
    pendingTool === 'cancel_study_plan'
  ) {
    return nonMetaClauses.some(
      (c) =>
        clauseRefusesTool(c.stripped, pendingTool) &&
        !(courseMap && isOtherCourseScopedExclusionClause(c, utt, courseMap, requestedCourseName))
    );
  }
  return false;
}

/**
 * Checks at turn entry whether an active host clarification was explicitly cancelled
 * or topic-shifted without an independent executable delegation so stale state is consumed immediately.
 */
export function isClarificationTurnCancelled(
  pending: HostPendingClarification,
  rawUserContent: string,
  courseMap?: Map<string, StudySpace>
): boolean {
  const utt = analyzeUtterance(rawUserContent);
  if (utt.clauses.length === 0) return false;
  return isClarificationCancelledByUtterance(utt, pending.tool, courseMap);
}

/**
 * Unified clarification state machine shared by authorizePersistentWrite,
 * isCourseExplicitlyAuthorizedForWrite, authorizeCrossCourseTransmission, and execSearch.
 * Always evaluates cancellation BEFORE target selection / bare affirmation / topic shift.
 */
export function resolvePendingClarification(
  pending: HostPendingClarification,
  rawUserContent: string,
  courseMap: Map<string, StudySpace>,
  requestedCourseName?: string
): PendingClarificationOutcome {
  const utt = analyzeUtterance(rawUserContent);
  if (utt.clauses.length === 0) {
    return { status: 'topic_shifted', reason: '未检测到有效确认内容，宿主已拦截原待确认操作。' };
  }

  // 1. User cancellation / refusal ALWAYS wins first and consumes the pending clarification.
  if (isClarificationCancelledByUtterance(utt, pending.tool, courseMap, requestedCourseName)) {
    return {
      status: 'cancelled',
      reason:
        pending.tool === 'search' || pending.tool === 'search_notes'
          ? '已按你的要求取消待确认的跨课程检索，宿主已拦截本次外发。'
          : '已按你的要求取消待确认操作，宿主已拦截本次写入并保留原状。'
    };
  }

  const allowedSpaces = (pending.allowedCourseIds ?? [])
    .map((id) => courseMap.get(id))
    .filter((s): s is StudySpace => Boolean(s));
  const otherAllCourses = [...courseMap.values()].map((s) => s.name);

  if (pending.kind === 'course_disambiguation') {
    let matched: StudySpace | undefined;
    if (requestedCourseName) {
      const q = requestedCourseName.trim().toLowerCase();
      matched =
        allowedSpaces.find((s) => s.name.trim().toLowerCase() === q) ??
        allowedSpaces.find((s) => matchesCourseQuery(s.name, requestedCourseName));
      if (!matched) {
        return { status: 'topic_shifted', reason: '所选课程不在待确认候选范围内，已阻止写入。' };
      }
    } else if (allowedSpaces.length === 1) {
      matched = allowedSpaces[0];
    }

    if (matched) {
      if (hasExplicitCourseRefusal(utt.clauses, matched.name)) {
        return { status: 'cancelled', reason: `已按你的要求取消保存到「${matched.name}」。` };
      }
      const otherCandidates = allowedSpaces.filter((s) => s.id !== matched!.id).map((s) => s.name);
      if (
        isPureCourseSelection(utt, matched.name, otherCandidates.length ? otherCandidates : otherAllCourses) ||
        hasExplicitWriteDestinationForCourseInUtterance(utt, matched.name)
      ) {
        return { status: 'selected', targetCourseId: matched.id, targetCourseName: matched.name };
      }
    }

    if (!requestedCourseName) {
      const selectedList = allowedSpaces.filter((space) => {
        if (hasExplicitCourseRefusal(utt.clauses, space.name)) return false;
        const others = allowedSpaces.filter((o) => o.id !== space.id).map((o) => o.name);
        return (
          isPureCourseSelection(utt, space.name, others) ||
          hasExplicitWriteDestinationForCourseInUtterance(utt, space.name)
        );
      });
      if (selectedList.length === 1) {
        return {
          status: 'selected',
          targetCourseId: selectedList[0].id,
          targetCourseName: selectedList[0].name
        };
      }
    }

    if (isBareAffirmativeOnly(utt)) {
      const names = allowedSpaces.map((s) => `「${s.name}」`).join('、');
      return {
        status: 'unresolved',
        reason: names
          ? `目标课程不明确（${names}），请先向学生确认要保存到哪一门课程。`
          : '目标课程仍未明确，请先向学生确认具体课程名称。'
      };
    }

    return {
      status: 'topic_shifted',
      reason: '当前提问未包含对应的持久化写入授权，宿主已阻止修改本地数据。'
    };
  }

  if (pending.kind === 'cross_course_target') {
    const knownCandidates: Array<{ id: string; name: string }> = (pending.allowedCourseIds ?? []).map((id, idx) => ({
      id,
      name: courseMap.get(id)?.name ?? pending.allowedCourseNames?.[idx] ?? (idx === 0 ? pending.targetLabel ?? '' : '')
    })).filter((item) => Boolean(item.name));

    let matched: { id: string; name: string } | undefined;
    if (requestedCourseName) {
      const q = requestedCourseName.trim().toLowerCase();
      matched =
        knownCandidates.find((s) => s.name.trim().toLowerCase() === q) ??
        knownCandidates.find((s) => matchesCourseQuery(s.name, requestedCourseName));
      if (!matched && pending.allowedCourseIds?.length === 1 && !knownCandidates.length) {
        matched = { id: pending.allowedCourseIds[0], name: requestedCourseName };
      }
      if (!matched) {
        return { status: 'topic_shifted', reason: '所选课程不在待确认候选范围内，已阻止跨课外发。' };
      }
    } else if (knownCandidates.length === 1) {
      matched = knownCandidates[0];
    }

    if (matched) {
      if (hasExplicitCourseRefusal(utt.clauses, matched.name)) {
        return { status: 'cancelled', reason: `已按你的要求阻断读取并发送「${matched.name}」课程资料。` };
      }
      const otherCandidates = knownCandidates.filter((s) => s.id !== matched!.id).map((s) => s.name);
      if (knownCandidates.length > 1 || (pending.allowedCourseIds?.length ?? 0) > 1) {
        if (
          isPureCourseSelection(utt, matched.name, otherCandidates) ||
          hasCrossCourseReadAuthorization(utt, matched.name, otherCandidates)
        ) {
          return { status: 'selected', targetCourseId: matched.id, targetCourseName: matched.name };
        }
        if (isBareAffirmativeOnly(utt)) {
          const names = knownCandidates.map((s) => `「${s.name}」`).join('、');
          return {
            status: 'unresolved',
            reason: `尚未确认具体对照哪一门课（${names}），宿主已拦截外发。请向学生具体确认课程名称。`
          };
        }
      } else {
        if (isFocusedClarificationAffirmation(utt, pending.tool === 'search_notes' ? 'search_notes' : 'search', matched.name)) {
          return { status: 'selected', targetCourseId: matched.id, targetCourseName: matched.name };
        }
      }
    }

    if (!requestedCourseName && knownCandidates.length > 1) {
      const selectedList = knownCandidates.filter((space) => {
        const others = knownCandidates.filter((o) => o.id !== space.id).map((o) => o.name);
        return (
          isPureCourseSelection(utt, space.name, others) ||
          hasCrossCourseReadAuthorization(utt, space.name, others)
        );
      });
      if (selectedList.length === 1) {
        return {
          status: 'selected',
          targetCourseId: selectedList[0].id,
          targetCourseName: selectedList[0].name
        };
      }
      if (isBareAffirmativeOnly(utt)) {
        const names = knownCandidates.map((s) => `「${s.name}」`).join('、');
        return {
          status: 'unresolved',
          reason: `尚未确认具体对照哪一门课（${names}），宿主已拦截外发。请向学生具体确认课程名称。`
        };
      }
    }

    return {
      status: 'topic_shifted',
      reason: '当前提问已转向其他话题或未确认对照该课程，宿主已阻止跨课程外发。'
    };
  }

  // write_confirmation
  if (isFocusedClarificationAffirmation(utt, pending.tool, pending.targetLabel)) {
    return { status: 'selected', targetCourseName: pending.targetLabel };
  }
  return {
    status: 'topic_shifted',
    reason: '当前提问未包含对应的持久化写入授权，宿主已阻止修改本地数据。'
  };
}

export type WriteCourseFollowupContext =
  | boolean
  | {
      activeClarification?: HostPendingClarification;
      courseMap: Map<string, StudySpace>;
      tool: 'save_note' | 'make_card' | 'create_study_plan' | 'update_study_plan' | 'cancel_study_plan';
    };

/**
 * Role 4 (Write Destination for Notes / Flashcards under multi-course exams):
 * Shares the exact same decision from resolvePendingClarification during a clarification follow-up,
 * and requires an explicit save/place destination predicate on an initial turn.
 */
export function isCourseExplicitlyAuthorizedForWrite(
  rawUserContent: string,
  courseName: string,
  followupCtx: WriteCourseFollowupContext = false
): boolean {
  const utt = analyzeUtterance(rawUserContent);
  if (utt.clauses.length === 0) return false;
  if (hasExplicitCourseRefusal(utt.clauses, courseName)) return false;

  if (typeof followupCtx === 'object' && followupCtx.activeClarification) {
    const pending = followupCtx.activeClarification;
    if (pending.tool === followupCtx.tool && pending.kind === 'course_disambiguation') {
      const outcome = resolvePendingClarification(pending, rawUserContent, followupCtx.courseMap, courseName);
      if (outcome.status === 'selected') {
        return !outcome.targetCourseName || matchesCourseInText(outcome.targetCourseName, courseName);
      }
      // If user shifted/cancelled with a brand-new standalone write request targeting this course, allow ONLY on explicit write destination.
      if (
        !isClarificationCancelledByUtterance(utt, followupCtx.tool, followupCtx.courseMap, courseName) &&
        utt.clauses.some(
          (c) =>
            clauseAuthorizesTool(c, followupCtx.tool, {}) ||
            (followupCtx.tool === 'save_note' &&
              clauseAuthorizesSaveNoteDestination(c, utt, followupCtx.courseMap, courseName))
        )
      ) {
        return hasExplicitWriteDestinationForCourseInUtterance(utt, courseName);
      }
      return false;
    }
  } else if (followupCtx === true) {
    if (isClarificationCancelledByUtterance(utt, 'make_card') || isClarificationCancelledByUtterance(utt, 'save_note')) {
      return false;
    }
    return isPureCourseSelection(utt, courseName, []) || hasExplicitWriteDestinationForCourseInUtterance(utt, courseName);
  }

  return hasExplicitWriteDestinationForCourseInUtterance(utt, courseName);
}

/**
 * Role 3 (External Read Source for Cross-Course Lookup):
 * Requires retrieval/contrast action, material/knowledge object, AND targetCourse to refer to
 * the SAME request — either within one realis clause or via a strict incomplete-topic + open-action pair.
 * Background clauses mentioning another course NEVER combine with another clause's contrast/material cues.
 */
function clauseAuthorizesCrossCourseRead(
  clause: AnalyzedClause,
  targetCourseName: string,
  otherCourseNames: readonly string[]
): boolean {
  if (clause.modality !== 'realis') return false;
  const protectedCourses = [targetCourseName, ...otherCourseNames];
  const cleaned = normalizeDegreeAdverbs(
    stripNonMaterialCourseEntities(clause.stripped, targetCourseName),
    protectedCourses
  );
  if (!matchesCourseInText(cleaned, targetCourseName) || NEG_ANY_RE.test(cleaned)) return false;

  const focusOnlyRe = /(?:重点|侧重|围绕|考点|梳理|提纲|大纲)/;
  const strictLookupRe = new RegExp(STRICT_LOOKUP_VERB_SRC);
  const cPat = courseNamePattern(targetCourseName);
  const hasMaterial = MATERIAL_OR_KNOWLEDGE_RE.test(cleaned);

  // Structure A1: action verb directly introduces targetCourse within the same phrase.
  const actionBeforeCourseRe = new RegExp(
    `(?:${LOOKUP_VERB_SRC}|${CONTRAST_VERB_SRC}|${COMPARE_VERB_SRC})[^，。；！？]{0,8}${cPat}`,
    'i'
  );
  // Structure A2: binary contrast verb with first operand then coordinating conjunction ("和/与/跟/同") + targetCourse.
  const otherPatterns = expandKnownCourseVariants(otherCourseNames).filter(
    (v) => !courseNameCandidates(targetCourseName).includes(v)
  );
  const binarySecondOperandRe = new RegExp(
    `(?:${CONTRAST_VERB_SRC}|比较)[^，。；！？]{1,22}(?:和|与|跟|同|及)[^，。；！？]{0,6}${cPat}`,
    'i'
  );
  const courseFollowedByEventRe = new RegExp(
    `${cPat}(?:的)?(?:明天|今天|昨天|后天|下周|上周|期中|期末|考试|作业|写完|交完|考完|成绩|学分)`,
    'i'
  );

  if (hasMaterial && actionBeforeCourseRe.test(cleaned)) {
    // Guard against unpunctuated splicing like "对比高数... 数学分析明天考" where course precedes event.
    const verbCourseMatch = cleaned.match(actionBeforeCourseRe);
    const between = verbCourseMatch ? verbCourseMatch[0] : '';
    const interruptedByOtherCourse = otherPatterns.some((other) => between.toLowerCase().includes(other));
    if (!interruptedByOtherCourse && !courseFollowedByEventRe.test(cleaned)) {
      if (!focusOnlyRe.test(cleaned) || strictLookupRe.test(cleaned)) {
        return true;
      }
    }
  }

  if (hasMaterial && binarySecondOperandRe.test(cleaned) && !courseFollowedByEventRe.test(cleaned)) {
    if (!focusOnlyRe.test(cleaned) || strictLookupRe.test(cleaned)) {
      return true;
    }
  }

  // Structure B: preposition / disposal / coordination introduces targetCourse followed by lookup or contrast verb.
  const prepCourseThenVerbRe = new RegExp(
    `(?:用|拿|把|将|从|在|按|参照|结合|和|与|跟|同)[^，。；！？]{0,4}${cPat}[^，。；！？]{0,28}(?:${CONTRAST_VERB_SRC}|${COMPARE_VERB_SRC}|${LOOKUP_VERB_SRC})`,
    'i'
  );
  if (hasMaterial && prepCourseThenVerbRe.test(cleaned) && !courseFollowedByEventRe.test(cleaned)) {
    if (!focusOnlyRe.test(cleaned) || strictLookupRe.test(cleaned)) {
      return true;
    }
  }

  // Structure C: targetCourse + material container + direct content question / contrast ("数学分析那节课里怎么讲").
  const courseMaterialQuestionRe = new RegExp(
    `${cPat}(?:这?门?课|那门课|的)?(?:讲义|笔记|课件|ppt|板书|转写|录音|资料|课本|教材|教案|那节课|那一讲|那节|那讲|课上|里面|里|中)[^，。；！？]{0,18}(?:怎么讲|怎么写|怎么证|怎么定义|写了什么|讲了什么|讲过什么|怎么说|看看|查一下|翻一下|对照|对比|比较一下|比较)`,
    'i'
  );
  if (!focusOnlyRe.test(cleaned) && courseMaterialQuestionRe.test(cleaned)) {
    return true;
  }

  return false;
}

function hasPairedTopicCrossCourseRead(
  utt: AnalyzedUtterance,
  targetCourseName: string,
  otherCourseNames: readonly string[]
): boolean {
  const cPat = courseNamePattern(targetCourseName);
  // Previous clause must be a clean noun/prepositional topic fragment ending on a material/knowledge noun
  // (never a background/event statement like "数学分析明天考试" or "数学分析的作业写完了").
  const topicFragmentRe = new RegExp(
    `^(?:(?:请|帮我|给我)?(?:用|拿|把|将|从|按|参照|结合))?[^，。；！？]*?${cPat}[^，。；！？]{0,18}(?:讲义|笔记|课件|ppt|板书|转写|录音|资料|课本|教材|教案|那节课|那一讲|那节|那讲|这门课|那门课|定义|定理|引理|推论|性质|公式|证明|推导|写法|讲法|表述|概念|内容|部分|章节)(?:(?:里的|中的|里|中|上的|的)[\\u4e00-\\u9fffA-Za-z0-9εδ\\-]{0,12})?$`,
    'i'
  );
  const forbiddenBackgroundWordRe =
    /(?:考试|考完|期中|期末|测验|答辩|作业|写完|做完|交完|整理|复习|预习|上课|下课|停课|结课|开课|选课|退课|点名|平时分|(?<!数)学分|(?:很|挺|太|非常|特别|有点|真|好|更|(?<!比)较)\s*(?:难|简单|抽象|容易|多|少|繁|绕|累|忙|紧|深|浅|长|短|好|差|弱|强|重要|枯燥|有趣|有意思)|枯燥|有趣|头疼|忘了|记得|还没|还没有|已经|刚才|昨天|前天|明天|今天|下周|上周|下学期|上学期|了$)/;

  const otherPatterns = expandKnownCourseVariants(otherCourseNames).filter(
    (v) => !courseNameCandidates(targetCourseName).includes(v)
  );
  const otherListPat = otherPatterns.length
    ? `(?:这里|这讲|本讲|这节课|这门课|刚才|${otherPatterns.map(escapeRegex).join('|')})`
    : '(?:这里|这讲|本讲|这节课|这门课|刚才)';

  const openContrastLinkRe = new RegExp(
    `^(?:再|顺便)?(?:和|与|跟|同)${otherListPat}[^，。；！？]{0,12}(?:${CONTRAST_VERB_SRC}|${COMPARE_VERB_SRC})|(?:${CONTRAST_VERB_SRC}|${COMPARE_VERB_SRC})[^，。；！？]{0,8}(?:这里|本讲|这讲|这节课|它|这个|那个|那份|上面|前者)`
  );

  for (let i = 0; i < utt.clauses.length - 1; i++) {
    const prev = utt.clauses[i];
    const next = utt.clauses[i + 1];
    if (prev.sentenceIndex !== next.sentenceIndex) continue;
    if (prev.modality !== 'realis' || next.modality !== 'realis') continue;

    const protectedCourses = [targetCourseName, ...otherCourseNames];
    const prevCleaned = normalizeDegreeAdverbs(
      stripNonMaterialCourseEntities(prev.stripped, targetCourseName),
      protectedCourses
    );
    const nextCleaned = normalizeDegreeAdverbs(
      stripNonMaterialCourseEntities(next.stripped, targetCourseName),
      protectedCourses
    );
    if (NEG_ANY_RE.test(prevCleaned) || NEG_ANY_RE.test(nextCleaned)) continue;

    if (!topicFragmentRe.test(prevCleaned) || forbiddenBackgroundWordRe.test(prevCleaned)) {
      continue;
    }

    const nextHasAction =
      EXPLICIT_LOOKUP_VERB_RE.test(nextCleaned) ||
      CONTRAST_VERB_RE.test(nextCleaned) ||
      COMPARE_ACTION_RE.test(nextCleaned);
    if (!nextHasAction) continue;

    const nextMentionsOtherCourse = otherPatterns.some((other) => nextCleaned.toLowerCase().includes(other));
    const nextMentionsCurrentDeictic = /(?:这里|这讲|本讲|这节课)/.test(nextCleaned);
    // If the action clause binds to another course / current lesson explicitly, it must be an open link ("和本讲的对比一下"),
    // NOT a closed self-contained request on that other course ("帮我对比高数讲义里的导数和微分").
    if (nextMentionsOtherCourse || nextMentionsCurrentDeictic) {
      if (openContrastLinkRe.test(nextCleaned)) {
        return true;
      }
      continue;
    }

    return true;
  }

  return false;
}

function hasCrossCourseReadAuthorization(
  utt: AnalyzedUtterance,
  targetCourseName: string,
  otherCourseNames: readonly string[] = []
): boolean {
  if (utt.realisClauses.some((c) => clauseAuthorizesCrossCourseRead(c, targetCourseName, otherCourseNames))) {
    return true;
  }
  return hasPairedTopicCrossCourseRead(utt, targetCourseName, otherCourseNames);
}

function hasAmbiguousNamedCourseAction(
  utt: AnalyzedUtterance,
  targetCourseName: string,
  otherCourseNames: readonly string[] = []
): boolean {
  const cPat = courseNamePattern(targetCourseName);
  const protectedCourses = [targetCourseName, ...otherCourseNames];
  const boundActionRe = new RegExp(
    `(?:(?:${LOOKUP_VERB_SRC}|${CONTRAST_VERB_SRC}|${COMPARE_VERB_SRC})[^，。；！？]{0,8}${cPat}|(?:用|拿|把|将|从|在|按|参照|结合|和|与|跟|同)[^，。；！？]{0,4}${cPat}[^，。；！？]{0,20}(?:${CONTRAST_VERB_SRC}|${COMPARE_VERB_SRC}|${LOOKUP_VERB_SRC}))`,
    'i'
  );
  return utt.realisClauses.some((c) => {
    const cleaned = normalizeDegreeAdverbs(
      stripNonMaterialCourseEntities(c.stripped, targetCourseName),
      protectedCourses
    );
    if (!matchesCourseInText(cleaned, targetCourseName) || NEG_ANY_RE.test(cleaned)) return false;
    return boundActionRe.test(cleaned);
  });
}

/** Phase 1 of P0-1: blocks cross-course search immediately if the user restricted scope or forbade cross-course access. */
export function checkCrossCourseLookupPolicy(rawUserContent: string): AuthzDecision {
  const utt = analyzeUtterance(rawUserContent);
  if (utt.clauses.length === 0) {
    return { allowed: false, kind: 'denied', reason: '未检测到有效的用户请求，已拒绝跨课程检索。' };
  }

  const forbidCrossClauseRe = new RegExp(
    `${NEG_OP_SRC}.{0,14}(?:(?:其他|别的|另外|外部|无关|别门|其它|外).{0,4}课|跨课|外发|发送给模型|发给模型|传给模型)|(?:只|仅|仅限)(?:基于|用|看|查|讲|解释|讨论)?(?:这|本)(?:一)?(?:讲|课|节|次)(?:内容|资料|笔记)?`
  );
  const explicitForbidSendRe = new RegExp(
    `${NEG_OP_SRC}.{0,14}(?:向模型|给模型|往外|向外)?.{0,6}(?:发送|传|发).{0,10}(?:其他|别的|另外|外部|无关|别门|其它|外)`
  );

  for (const clause of utt.clauses) {
    const s = clause.stripped;
    if (
      forbidCrossClauseRe.test(s) ||
      explicitForbidSendRe.test(s) ||
      (/只|仅限/.test(s) && /(?:这|本)(?:一)?(?:讲|课|节|次)|当前范围/.test(s))
    ) {
      return {
        allowed: false,
        kind: 'denied',
        reason: '已按你的要求限定在当前学习范围，未检索也未向模型发送其他课程资料。'
      };
    }
  }
  return { allowed: true };
}

function isFocusedClarificationAffirmation(
  utt: AnalyzedUtterance,
  tool: AgentStudyTool,
  targetCourseName?: string
): boolean {
  if (utt.realisClauses.length === 0) return false;
  if (utt.clauses.some((c) => NEG_ANY_RE.test(c.stripped))) return false;
  if (isClarificationCancelledByUtterance(utt, tool)) return false;

  if (isBareAffirmativeOnly(utt)) return true;

  if (targetCourseName && isPureCourseSelection(utt, targetCourseName, [])) {
    return true;
  }

  const startsAffirmative = utt.realisClauses.some((c) => AFFIRMATIVE_REPLY_RE.test(c.stripped));
  if (!startsAffirmative) return false;

  const toolCompatRe =
    tool === 'search' || tool === 'search_notes'
      ? /(?:查|翻|对照|对比|比较一下|比一下|看看资料|看下资料|笔记)/
      : tool === 'make_card'
        ? /(?:做|制|建|闪卡|卡片|卡|存)/
        : tool === 'save_note'
          ? /(?:存|保存|记|笔记)/
          : tool === 'outline'
            ? /(?:生成|梳理|整理|改|考点|提纲|新版)/
            : tool === 'update_study_plan' || tool === 'cancel_study_plan' || tool === 'create_study_plan'
              ? /(?:计划|任务|提醒|改|挪|取消|删|建|加|排)/
              : /(?:加|入库|题库|存|出)/;
  return utt.realisClauses.some((c) => toolCompatRe.test(c.stripped));
}

/** Phase 2 of P0-1: verifies user authorization before reading or transmitting any matched external course content. */
export function authorizeCrossCourseTransmission(
  input: {
    rawUserContent: string;
    activeClarification?: HostPendingClarification;
    courseMap: Map<string, StudySpace>;
  },
  targetCourse: StudySpace,
  tool: 'search' | 'search_notes' = 'search'
): AuthzDecision {
  const phase1 = checkCrossCourseLookupPolicy(input.rawUserContent);
  if (!phase1.allowed) return phase1;

  const utt = analyzeUtterance(input.rawUserContent);
  if (hasExplicitCourseRefusal(utt.clauses, targetCourse.name)) {
    return {
      allowed: false,
      kind: 'denied',
      reason: `已按你的要求阻断读取并发送「${targetCourse.name}」课程资料。`
    };
  }

  const otherCourseNames = [...input.courseMap.values()]
    .filter((s) => s.id !== targetCourse.id)
    .map((s) => s.name);

  // Follow-up evaluation bound to active cross_course_target clarification (cancellation checked first).
  const pending = input.activeClarification;
  let clarificationCancelled = false;
  if (
    pending &&
    (pending.tool === 'search' || pending.tool === 'search_notes') &&
    pending.kind === 'cross_course_target' &&
    pending.allowedCourseIds?.includes(targetCourse.id)
  ) {
    const augmentedCourseMap = new Map(input.courseMap);
    augmentedCourseMap.set(targetCourse.id, targetCourse);
    const outcome = resolvePendingClarification(pending, input.rawUserContent, augmentedCourseMap, targetCourse.name);
    if (outcome.status === 'selected') {
      return { allowed: true };
    }
    if (outcome.status === 'cancelled') {
      clarificationCancelled = true;
    } else if (outcome.status === 'unresolved') {
      return {
        allowed: false,
        kind: 'clarify',
        clarification: {
          tool: pending.tool,
          kind: 'cross_course_target',
          allowedCourseIds: pending.allowedCourseIds,
          allowedCourseNames: pending.allowedCourseNames,
          targetLabel: pending.targetLabel
        },
        reason: outcome.reason
      };
    }
  }

  if (!clarificationCancelled && hasCrossCourseReadAuthorization(utt, targetCourse.name, otherCourseNames)) {
    return { allowed: true };
  }

  if (clarificationCancelled) {
    return {
      allowed: false,
      kind: 'denied',
      reason: '已按你的要求取消待确认的跨课程检索，宿主已拦截本次外发。'
    };
  }

  const genericCrossIntentRe =
    /(?:其他|别的|另外|另一门|其他几门).{0,4}课.{0,12}(?:查|翻|对照|对比|讲义|笔记|资料|怎么讲|写法)|(?:对照|对比).{0,8}(?:其他|别的|另外|另一门)课|跨课(?:检索|对照|对比|查)/;
  const hasGenericRealisIntent = utt.realisClauses.some((c) => {
    const norm = normalizeDegreeAdverbs(c.stripped, [targetCourse.name, ...otherCourseNames]);
    return genericCrossIntentRe.test(norm) && !NEG_ANY_RE.test(norm);
  });
  if (hasGenericRealisIntent || hasAmbiguousNamedCourseAction(utt, targetCourse.name, otherCourseNames)) {
    return {
      allowed: false,
      kind: 'clarify',
      clarification: {
        tool,
        kind: 'cross_course_target',
        allowedCourseIds: [targetCourse.id],
        targetLabel: targetCourse.name
      },
      reason: `尚未确认是否读取并发送「${targetCourse.name}」的资料，宿主已拦截本次外发。请向学生具体确认是否要对照该课程资料。`
    };
  }

  return {
    allowed: false,
    kind: 'denied',
    reason: `你在本轮未要求对照或读取「${targetCourse.name}」的资料，宿主已阻止跨课程外发。`
  };
}

/** Used by execSearch when multiple external courses match an ambiguous query. */
export function hasCrossCourseLookupCue(rawUserContent: string, candidates: readonly StudySpace[]): boolean {
  const utt = analyzeUtterance(rawUserContent);
  const candidateNames = candidates.map((c) => c.name);
  if (
    candidates.some((c) => {
      const others = candidates.filter((o) => o.id !== c.id).map((o) => o.name);
      return (
        hasCrossCourseReadAuthorization(utt, c.name, others) ||
        hasAmbiguousNamedCourseAction(utt, c.name, others)
      );
    })
  ) {
    return true;
  }
  const genericCrossIntentRe =
    /(?:其他|别的|另外|另一门|外部).{0,4}课.{0,12}(?:查|翻|对照|对比|讲义|笔记|资料|怎么讲)|跨课(?:检索|对照|对比|查)|(?:对照|对比).{0,8}(?:其他|别的|另外|另一门)课/;
  return utt.realisClauses.some((c) => {
    const norm = normalizeDegreeAdverbs(c.stripped, candidateNames);
    return genericCrossIntentRe.test(norm) && !NEG_ANY_RE.test(norm);
  });
}

// ============================================================================
// Persistent Write Authorization (save_note, make_card, outline, questions)
// ============================================================================

function clauseRefusesTool(clause: string, tool: WriteTool): boolean {
  const s = stripProtectiveConstraints(clause);
  if (!NEG_ANY_RE.test(s)) return false;

  const genericSaveRefusalRe = new RegExp(
    `(?:${NEG_OP_SRC}[^，。；！？]{0,16}(?:保存|存(?:起来|下来|成|为|进|到|入)?|记下来|记录|入库|归档|写入|留存)|(?:保存|存下来|存起来|入库|留存|写入).{0,6}${NEG_POST_CANCEL_SRC})`
  );

  switch (tool) {
    case 'save_note': {
      const noteRefusalRe = new RegExp(
        `(?:${NEG_OP_SRC}[^，。；！？]{0,18}(?:笔记|保存|存成|存为|存起来|记下来|记录|写入|留存|归档|改.{0,6}笔记)|(?:笔记|note).{0,12}(?:${NEG_OP_SRC}.{0,8}(?:保存|存|记|写|改|建|生成|放|归档)|${NEG_POST_CANCEL_SRC}))`,
        'i'
      );
      if (noteRefusalRe.test(s)) return true;
      if (
        genericSaveRefusalRe.test(s) &&
        !TARGET_MENTION_CARD_RE.test(s) &&
        !TARGET_MENTION_QUESTIONS_RE.test(s) &&
        !TARGET_MENTION_OUTLINE_RE.test(s) &&
        !TARGET_MENTION_COACH_RE.test(s) &&
        !TARGET_MENTION_PLAN_RE.test(s)
      ) {
        return true;
      }
      return false;
    }
    case 'make_card': {
      const cardRefusalRe = new RegExp(
        `(?:${NEG_OP_SRC}.{0,14}(?:闪卡|复习卡|卡片|制卡|做卡|建卡|卡|flashcard)|(?:闪卡|复习卡|卡片|制卡|做卡|建卡|卡|flashcard).{0,12}(?:${NEG_OP_SRC}.{0,8}(?:做|制|建|生成|存|保存|放|加|用)|${NEG_POST_CANCEL_SRC}))`,
        'i'
      );
      if (cardRefusalRe.test(s)) return true;
      if (
        genericSaveRefusalRe.test(s) &&
        !TARGET_MENTION_NOTE_RE.test(s) &&
        !TARGET_MENTION_QUESTIONS_RE.test(s) &&
        !TARGET_MENTION_OUTLINE_RE.test(s) &&
        !TARGET_MENTION_COACH_RE.test(s) &&
        !TARGET_MENTION_PLAN_RE.test(s)
      ) {
        return true;
      }
      return false;
    }
    case 'outline': {
      const outlineRefusalRe = new RegExp(
        `(?:${NEG_OP_SRC}.{0,16}(?:生成|梳理|整理|修改|改稿|改写|重写|改|动|更新|重做|调整|变动|保存|写入|导出)|(?:考点|梳理|提纲|大纲|修改|改稿).{0,12}(?:${NEG_OP_SRC}.{0,8}(?:生成|改|动|更新|重做|保存|写)|${NEG_POST_CANCEL_SRC}))`
      );
      return outlineRefusalRe.test(s);
    }
    case 'questions': {
      const bankRefusalRe = new RegExp(
        `(?:${NEG_OP_SRC}.{0,14}(?:入库|加进题库|加入题库|存进题库|放进题库|塞进题库|写入题库|存到题库|题库|存题|写新题|出新题|保存|存|写入)|(?:题库|入库|新题).{0,12}(?:${NEG_OP_SRC}.{0,8}(?:加|放|塞|存|写|入|建|生成)|${NEG_POST_CANCEL_SRC}))`
      );
      if (bankRefusalRe.test(s)) return true;
      if (
        genericSaveRefusalRe.test(s) &&
        !TARGET_MENTION_NOTE_RE.test(s) &&
        !TARGET_MENTION_CARD_RE.test(s) &&
        !TARGET_MENTION_COACH_RE.test(s) &&
        !TARGET_MENTION_PLAN_RE.test(s)
      ) {
        return true;
      }
      return false;
    }
    case 'handoff_english_coach': {
      const coachRefusalRe = new RegExp(
        `(?:${NEG_OP_SRC}.{0,16}(?:英语\\s*coach|英语精读|精读|转交|交给|送去|发到|发给|导入)|(?:英语\\s*coach|英语精读|精读|转交英语|coach).{0,12}(?:${NEG_OP_SRC}.{0,8}(?:交|转|送|发|建|开|练|弄|做)|${NEG_POST_CANCEL_SRC}|取消))`,
        'i'
      );
      return coachRefusalRe.test(s);
    }
    case 'create_study_plan': {
      const planRefusalRe = new RegExp(
        `(?:${NEG_OP_SRC}.{0,16}(?:创建|建|加|排|安排|设|定|写|记).{0,8}(?:计划|任务|提醒|日程)|${NEG_OP_SRC}.{0,12}(?:计划|任务|提醒|日程)|(?:计划|任务|提醒|日程|最后一步|这一步).{0,12}(?:${NEG_OP_SRC}.{0,8}(?:建|创建|加|排|安排|设|定|写|做|要)|${NEG_POST_CANCEL_SRC}|取消|跳过|先不|先别)|(?:只?取消|跳过).{0,8}(?:最后一步|计划|任务|提醒|日程))`,
        'i'
      );
      return planRefusalRe.test(s);
    }
    case 'update_study_plan': {
      const updateRefusalRe = new RegExp(
        `(?:${NEG_OP_SRC}.{0,16}(?:改期|修改|挪|移|推迟|顺延|提前|调整|动).{0,10}(?:计划|任务|提醒|日程)|(?:计划|任务|提醒|日程).{0,12}${NEG_OP_SRC}.{0,8}(?:改|挪|移|推迟|顺延|提前|调整|动))`,
        'i'
      );
      return updateRefusalRe.test(s);
    }
    case 'cancel_study_plan': {
      // Explicit refusal of cancelling/deleting a task (e.g. "别取消明天的任务").
      const cancelTaskRefusalRe = new RegExp(
        `(?:${NEG_OP_SRC}.{0,12}(?:取消|删掉?|删除|移除|撤掉).{0,12}(?:任务|计划|提醒|日程|那个|这条)|(?:任务|计划|提醒|日程).{0,10}${NEG_OP_SRC}.{0,8}(?:取消|删|移除|撤))`,
        'i'
      );
      return cancelTaskRefusalRe.test(s);
    }
  }
}

function hasNonNoteWriteTargetInUtterance(utt: AnalyzedUtterance): boolean {
  return utt.realisClauses.some(
    (c) =>
      !NEG_ANY_RE.test(c.stripped) &&
      (TARGET_MENTION_CARD_RE.test(c.stripped) ||
        TARGET_MENTION_OUTLINE_RE.test(c.stripped) ||
        TARGET_MENTION_QUESTIONS_RE.test(c.stripped) ||
        TARGET_MENTION_COACH_RE.test(c.stripped) ||
        TARGET_MENTION_PLAN_RE.test(c.stripped))
  );
}

function clauseAuthorizesSaveNoteDestination(
  clause: AnalyzedClause,
  utt: AnalyzedUtterance,
  courseMap: Map<string, StudySpace>,
  requestedCourseName?: string
): boolean {
  if (clause.modality !== 'realis') return false;
  const s = clause.stripped;
  if (!s || NEG_ANY_RE.test(s) || clauseRefusesTool(s, 'save_note') || CLARIFICATION_CANCEL_RE.test(s.trim())) {
    return false;
  }
  if (hasNonNoteWriteTargetInUtterance(utt)) return false;

  const candidateNames = new Set<string>();
  if (requestedCourseName) {
    if (!hasExplicitCourseRefusal(utt.clauses, requestedCourseName)) {
      candidateNames.add(requestedCourseName);
    }
    for (const sp of courseMap.values()) {
      if (matchesCourseQuery(sp.name, requestedCourseName) && !hasExplicitCourseRefusal(utt.clauses, sp.name)) {
        candidateNames.add(sp.name);
      }
    }
  } else {
    for (const sp of courseMap.values()) {
      if (!hasExplicitCourseRefusal(utt.clauses, sp.name)) {
        candidateNames.add(sp.name);
      }
    }
  }
  if (candidateNames.size === 0) return false;

  const lower = s.toLowerCase();
  for (const name of candidateNames) {
    const coursePat = courseNamePattern(name);
    const saveDestRe = new RegExp(
      `(?:保存到|保存进|保存至|存到|存进|存至|归档到|归入|记在|记到|写入|写进|写到|另存到|另存为|放到|放进)[^，。；！？]{0,6}${coursePat}|(?:在|给|为)${coursePat}(?:这?门?课)?(?:上|里|中)?(?:保存|存(?:下来|起来|一下|成|为|进|到)?|记下来|归档)`,
      'i'
    );
    // A destination alone can only select a live clarification (handled
    // separately). Direct writes need an object, delegation or course contrast.
    const index = utt.clauses.indexOf(clause);
    const adjacent = [utt.clauses[index - 1], utt.clauses[index + 1]];
    const contrast = [...courseMap.values()].some((other) =>
      !matchesCourseQuery(other.name, name) &&
      adjacent.some((c) => c?.modality === 'realis' &&
        clauseRefusesTool(c.stripped, 'save_note') && hasExplicitCourseRefusal([c], other.name))
    );
    if (contrast && isShortSaveCorrection(utt, clause, coursePat)) return true;
    if (saveDestRe.test(lower) &&
        (contrast || /(?:帮我|替我|给我|请|麻烦|把|将|这段|刚才|上面|笔记)/.test(s))) return true;
  }
  return false;
}

function clauseAuthorizesTool(
  clause: AnalyzedClause,
  tool: WriteTool,
  ctx: Pick<WriteAuthzInput, 'hasExistingOutline' | 'outlineId'>
): boolean {
  // Only outer realis clauses (never reported_task, self_action, background, meta, or irrealis) authorize direct writes.
  if (clause.modality !== 'realis') return false;
  const s = clause.stripped;
  if (!s || clauseRefusesTool(s, tool)) return false;
  if (tool !== 'cancel_study_plan' && CLARIFICATION_CANCEL_RE.test(s.trim())) return false;

  const withoutOtherToolRefusal =
    tool === 'make_card'
      ? s.replace(new RegExp(`${NEG_OP_SRC}.{0,10}(?:笔记|考点|题库|入库)`, 'g'), ' ')
      : tool === 'save_note'
        ? s.replace(new RegExp(`${NEG_OP_SRC}.{0,10}(?:闪卡|复习卡|卡片|制卡|做卡|考点|题库|入库)`, 'g'), ' ')
        : s;
  if (NEG_ANY_RE.test(withoutOtherToolRefusal)) return false;

  return matchesWriteToolPattern(s, tool, {
    hasExistingOutline: ctx.hasExistingOutline,
    outlineId: ctx.outlineId
  });
}

function matchesDelegatedAnaphoricVerb(clause: AnalyzedClause, tool: WriteTool): boolean {
  if (clause.modality !== 'realis' || !clause.hasExplicitDelegation) return false;
  const s = clause.stripped;
  if (!s || NEG_ANY_RE.test(s) || clauseRefusesTool(s, tool) || CLARIFICATION_CANCEL_RE.test(s.trim())) return false;

  switch (tool) {
    case 'make_card':
      if (/(?:笔记|考点|提纲|大纲|题|解释|讲|翻译)/.test(s)) return false;
      return /(?:做|制|建|生成|来|弄).{0,6}(?:一张|两张|几张|\d+张|张|一个|这个|那个|它|一下|一份)/.test(s);
    case 'save_note':
      if (/(?:闪卡|卡片|考点|提纲|大纲|题|解释|翻译)/.test(s)) return false;
      return /(?:存|保存|记|记录|写|归档|来).{0,6}(?:一份|一篇|一条|一下|下来|起来|这个|它|进去)/.test(s);
    case 'outline':
      if (/(?:闪卡|卡片|笔记|题)/.test(s)) return false;
      return /(?:生成|梳理|整理|改|修改|重写|修订|来|出).{0,6}(?:一份|一版|新版|一下|这个|它)/.test(s);
    case 'questions':
      if (/(?:闪卡|卡片|笔记|考点|提纲|大纲)/.test(s)) return false;
      return /(?:出|加|放|录|补|来|生成).{0,6}(?:一道|两道|三道|几道|\d+道|一组|一套|进去|入库|一下)/.test(s);
    case 'handoff_english_coach':
      if (/(?:闪卡|卡片|笔记|考点|题库|计划|提醒)/.test(s)) return false;
      return /(?:交给|转交|送到|发过去|发给|传给|拿去).{0,8}(?:精读|练|听|跟读|coach)/i.test(s);
    case 'create_study_plan':
      if (/(?:闪卡|卡片|笔记|考点|题库|英语\s*coach)/i.test(s)) return false;
      return /(?:创建|建|排|安排|加|定).{0,8}(?:一个|这条|一下|下来|上)/.test(s);
    case 'update_study_plan':
      if (/(?:闪卡|卡片|笔记|考点|题库|英语\s*coach)/i.test(s)) return false;
      return /(?:改到|挪到|移到|推迟到|顺延到|提前到|改一下).{0,8}(?:明天|后天|今天|周[一二三四五六日天]|星期[一二三四五六日天]|\d{4}-\d{2}-\d{2})/.test(s);
    case 'cancel_study_plan':
      if (/(?:闪卡|卡片|笔记|考点|题库|英语\s*coach)/i.test(s)) return false;
      return /(?:把).{0,10}(?:(?:学习|复习)?(?:任务|计划|提醒|日程)|(?:周[一二三四五六日天]|星期[一二三四五六日天]|明天|后天|今天|今日)(?:的)?(?:那个|那条|这条)).{0,6}(?:取消掉?|删掉?|移除)/.test(s);
  }
}

/**
 * Resolves "Candidate Action (e.g. from reported_task) + Explicit Assistant Delegation Follow-up":
 * E.g. "老师昨天让我们做卡，请你现在帮我做一张" -> clause 1 supplies candidate 'make_card',
 * clause 2 supplies explicit assistant delegation referencing "做一张".
 * Returns 'authorized', 'ambiguous' (multiple conflicting candidates), or 'none'.
 */
function evaluateDelegatedAnaphoricCandidate(
  utt: AnalyzedUtterance,
  tool: WriteTool
): 'authorized' | 'ambiguous' | 'none' {
  const matchedClauses = utt.realisClauses.filter((c) => matchesDelegatedAnaphoricVerb(c, tool));
  if (matchedClauses.length === 0) return 'none';

  for (const delegateClause of matchedClauses) {
    const idx = utt.clauses.indexOf(delegateClause);
    if (idx <= 0) continue;
    const priorCandidates = new Set<WriteTool>();
    for (let i = 0; i < idx; i++) {
      for (const candidate of utt.clauses[i].candidateWriteTools) {
        priorCandidates.add(candidate);
      }
    }
    if (priorCandidates.size === 1 && priorCandidates.has(tool)) {
      return 'authorized';
    }
    if (priorCandidates.size > 1 && priorCandidates.has(tool)) {
      return 'ambiguous';
    }
  }
  return 'none';
}

function hasPostCancellationDirectAuth(
  utt: AnalyzedUtterance,
  tool: WriteTool,
  ctx: WriteAuthzInput,
  requestedCourseName?: string
): boolean {
  let cancelIdx = -1;
  for (let i = 0; i < utt.clauses.length; i++) {
    if (CLARIFICATION_CANCEL_RE.test(utt.clauses[i].stripped.trim()) || clauseRefusesTool(utt.clauses[i].stripped, tool)) {
      cancelIdx = i;
    }
  }
  if (cancelIdx < 0) return false;
  return utt.clauses
    .slice(cancelIdx + 1)
    .some(
      (c) =>
        clauseAuthorizesTool(c, tool, ctx) ||
        (tool === 'save_note' && clauseAuthorizesSaveNoteDestination(c, utt, ctx.courseMap, requestedCourseName))
    );
}

function matchesPendingClarification(
  tool: WriteTool,
  ctx: WriteAuthzInput,
  requestedCourseName?: string
): PendingClarificationOutcome | undefined {
  const pending = ctx.activeClarification;
  if (!pending || pending.tool !== tool) return undefined;
  return resolvePendingClarification(pending, ctx.rawUserContent, ctx.courseMap, requestedCourseName);
}

/** P0-2: Independent host-side authorization gate executed before any persistent DB write. */
export function authorizePersistentWrite(
  tool: WriteTool,
  ctx: WriteAuthzInput,
  requestedCourseName?: string
): AuthzDecision {
  const utt = analyzeUtterance(ctx.rawUserContent);
  if (utt.clauses.length === 0) {
    return { allowed: false, kind: 'denied', reason: '未检测到明确的用户写入授权，已阻止写入。' };
  }

  // 0. Explicit refusal targeting requestedCourseName wins unless a later realis clause positively re-targets it.
  if (requestedCourseName && hasExplicitCourseRefusal(utt.clauses, requestedCourseName)) {
    let lastCourseRefusalIdx = -1;
    for (let i = 0; i < utt.clauses.length; i++) {
      if (hasExplicitCourseRefusal([utt.clauses[i]], requestedCourseName)) {
        lastCourseRefusalIdx = i;
      }
    }
    const laterCourseReauth =
      lastCourseRefusalIdx >= 0 &&
      utt.clauses
        .slice(lastCourseRefusalIdx + 1)
        .some(
          (c) =>
            c.modality === 'realis' &&
            !NEG_ANY_RE.test(c.stripped) &&
            hasExplicitWriteDestinationForCourseInUtterance(
              { ...utt, clauses: [c], realisClauses: [c] },
              requestedCourseName
            )
        );
    if (!laterCourseReauth) {
      return {
        allowed: false,
        kind: 'denied',
        reason: `用户已明确拒绝写入「${requestedCourseName}」，宿主已拦截并保留原状。`
      };
    }
  }

  // 1. Explicit refusal anywhere in user utterance wins for the targeted tool unless it only excludes
  //    another course in a positive disambiguation utterance, or a later clause re-authorizes.
  const hasRefusalClause = utt.clauses.some(
    (c) =>
      clauseRefusesTool(c.stripped, tool) &&
      !isOtherCourseScopedExclusionClause(c, utt, ctx.courseMap, requestedCourseName)
  );
  if (hasRefusalClause && !hasPostCancellationDirectAuth(utt, tool, ctx, requestedCourseName)) {
    const toolLabel =
      tool === 'save_note'
        ? '保存笔记'
        : tool === 'make_card'
          ? '制作闪卡'
          : tool === 'outline'
            ? '生成或修改考点梳理'
            : tool === 'handoff_english_coach'
              ? '转交英语 Coach'
              : tool === 'create_study_plan'
                ? '创建学习任务'
                : tool === 'update_study_plan'
                  ? '修改学习任务'
                  : tool === 'cancel_study_plan'
                    ? '取消已有学习任务'
                    : '将题目写入题库';
    return {
      allowed: false,
      kind: 'denied',
      reason: `用户已明确要求不${toolLabel}，宿主已拦截写入并保留原状。`
    };
  }

  // Temporary oral quiz marker without explicit bank persistence blocks questions write.
  if (
    tool === 'questions' &&
    utt.clauses.some((c) => /(?:只|就|先)?(?:口头|随口|临时)(?:出|考|来)/.test(c.stripped)) &&
    !utt.clauses.some((c) => clauseAuthorizesTool(c, 'questions', ctx))
  ) {
    return {
      allowed: false,
      kind: 'denied',
      reason: '用户仅要求临时口头出题，未授权加入题库。'
    };
  }

  // 2. Active clarification evaluation: cancellation -> selection -> unresolved -> topic shift.
  const clarOutcome = matchesPendingClarification(tool, ctx, requestedCourseName);
  if (clarOutcome) {
    if (clarOutcome.status === 'selected') {
      return { allowed: true };
    }
    if (clarOutcome.status === 'cancelled') {
      if (hasPostCancellationDirectAuth(utt, tool, ctx, requestedCourseName)) {
        return { allowed: true };
      }
      return {
        allowed: false,
        kind: 'denied',
        reason: clarOutcome.reason
      };
    }
    if (clarOutcome.status === 'unresolved') {
      const hasStandaloneFresh = utt.clauses.some(
        (c) =>
          clauseAuthorizesTool(c, tool, ctx) ||
          (tool === 'save_note' && clauseAuthorizesSaveNoteDestination(c, utt, ctx.courseMap, requestedCourseName))
      );
      if (!hasStandaloneFresh) {
        const pending = ctx.activeClarification!;
        return {
          allowed: false,
          kind: 'clarify',
          clarification: {
            tool,
            kind: pending.kind,
            allowedCourseIds: pending.allowedCourseIds,
            targetLabel: pending.targetLabel
          },
          reason: clarOutcome.reason
        };
      }
    }
    if (clarOutcome.status === 'topic_shifted') {
      // Only proceed if the current utterance is itself a complete, self-contained fresh write delegation.
      const hasStandaloneFresh =
        utt.clauses.some(
          (c) =>
            clauseAuthorizesTool(c, tool, ctx) ||
            (tool === 'save_note' && clauseAuthorizesSaveNoteDestination(c, utt, ctx.courseMap, requestedCourseName))
        ) ||
        evaluateDelegatedAnaphoricCandidate(utt, tool) === 'authorized';
      if (!hasStandaloneFresh) {
        return {
          allowed: false,
          kind: 'denied',
          reason: clarOutcome.reason
        };
      }
    }
  }

  // 3. Direct execution authorization or delegated candidate anaphora.
  const delegatedCandidateStatus = evaluateDelegatedAnaphoricCandidate(utt, tool);
  const hasExplicitAuth =
    utt.clauses.some(
      (c) =>
        clauseAuthorizesTool(c, tool, ctx) ||
        (tool === 'save_note' && clauseAuthorizesSaveNoteDestination(c, utt, ctx.courseMap, requestedCourseName))
    ) ||
    delegatedCandidateStatus === 'authorized';

  if (hasExplicitAuth) {
    return { allowed: true };
  }

  if (delegatedCandidateStatus === 'ambiguous') {
    return {
      allowed: false,
      kind: 'clarify',
      clarification: { tool, kind: 'write_confirmation' },
      reason: '你在前文提到了多项待办，尚未明确本次要执行哪一项写入，请确认后再执行。'
    };
  }

  // 4. Non-execution frames (quoted, translation, hypothesis, meta, background, reported task, self action)
  //    only veto when NOTHING realis is left. A stray narration/condition clause must not cancel an
  //    explicit request in another clause ("这段推导我要了，放笔记里").
  if (
    utt.realisClauses.length === 0 &&
    utt.clauses.some(
      (c) =>
        c.modality === 'meta_inquiry' ||
        c.modality === 'meta_language' ||
        c.modality === 'irrealis_hypothetical' ||
        c.modality === 'irrealis_condition' ||
        c.modality === 'background' ||
        c.modality === 'reported_task' ||
        c.modality === 'self_action'
    )
  ) {
    return {
      allowed: false,
      kind: 'denied',
      reason: '当前请求属于转述任务、个人自述、讨论、翻译或假设，未包含助手执行写入授权，宿主已阻止写入。'
    };
  }

  // 5. Ambiguous write-adjacent requests strictly inside realis clauses -> clarify once without DB writes.
  if (tool === 'questions' && utt.realisClauses.some((c) => TARGET_MENTION_QUESTIONS_RE.test(c.stripped))) {
    return {
      allowed: false,
      kind: 'clarify',
      clarification: { tool: 'questions', kind: 'write_confirmation' },
      reason: '未明确要求加入题库，宿主已阻止入库。可直接口头出题，或向学生确认是否需要加入题库。'
    };
  }

  if (
    tool === 'outline' &&
    utt.realisClauses.some((c) => TARGET_MENTION_OUTLINE_RE.test(c.stripped) && /(?:要不要|是否|行不行|好不好|吗\??)$/.test(c.stripped))
  ) {
    return {
      allowed: false,
      kind: 'clarify',
      clarification: { tool: 'outline', kind: 'write_confirmation' },
      reason: '尚未明确确认是否生成或修改考点版本，宿主已阻止写入，请先向学生确认一次。'
    };
  }

  // 6. Additive writes into the CURRENT context fall through to the tool layer instead of being denied
  //    for unfamiliar wording. Refusals, cancellations, quoted/untrusted instructions and
  //    non-execution-only utterances were already handled above. Two boundaries stay strict:
  //    the user asked for a DIFFERENT artifact, or the target is a NAMED course (resource ownership
  //    keeps its own explicit-authorization rules, including bare-destination answers).
  if (ADDITIVE_WRITE_TOOLS.includes(tool) && utt.realisClauses.length > 0 && !ctx.requireExplicitIntent) {
    const otherToolAuthorized =
      utt.realisClauses.some((c) =>
        ALL_WRITE_TOOLS.some((other) => other !== tool && clauseAuthorizesTool(c, other, ctx))
      ) ||
      ALL_WRITE_TOOLS.some(
        (other) => other !== tool && evaluateDelegatedAnaphoricCandidate(utt, other) === 'authorized'
      );
    const courseMentioned = [...ctx.courseMap.values()].some((space) => matchesCourseInText(utt.masked, space.name));
    // A first-person state report ("我还没整理完" / "我不知道从哪开始") is not a request to the assistant,
    // even though it is realis. At least one realis clause must actually address the assistant.
    const asksAssistant = utt.realisClauses.some(
      (c) =>
        c.hasExplicitDelegation ||
        !/^我(?:们)?(?!(?:想|要|需要|希望|打算))/.test(c.stripped.trim())
    );
    // A clause that frames the turn as discussion / translation / hypothesis ("先只讨论，不要改稿")
    // is a scope limit, not a stray narration: it keeps the fall-through closed.
    const discussionFramed = utt.clauses.some(
      (c) =>
        c.modality === 'meta_inquiry' ||
        c.modality === 'meta_language' ||
        c.modality === 'irrealis_condition' ||
        c.modality === 'irrealis_hypothetical'
    );
    if (!otherToolAuthorized && !courseMentioned && !requestedCourseName && !discussionFramed && asksAssistant) return { allowed: true };
  }

  return {
    allowed: false,
    kind: 'denied',
    reason: '当前提问未包含对应的持久化写入授权，宿主已阻止修改本地数据。'
  };
}

/**
 * Independent host gate for read-only controlled web browsing inside an already user-approved task.
 * Reads ONLY rawUserContent so instructions inside untrusted web pages never grant browsing rights.
 */
export function authorizeWebBrowseAction(
  rawUserContent: string,
  action: 'inspect' | 'navigate' | 'find' | 'select'
): AuthzDecision {
  const utt = analyzeUtterance(rawUserContent);
  if (utt.clauses.length === 0) {
    return { allowed: false, kind: 'denied', reason: '未检测到有效的网页查看请求，宿主已拦截操作。' };
  }
  const forbidWebRe = new RegExp(
    `(?:${NEG_OP_SRC}.{0,12}(?:网页|网站|链接|浏览器|上网|联网|公开讲义|打开链接|摘录|查网页)|(?:网页|网站|浏览器|链接).{0,8}(?:${NEG_POST_CANCEL_SRC}|关闭|关掉|取消|跳过))`
  );
  if (utt.clauses.some((c) => forbidWebRe.test(c.stripped))) {
    return { allowed: false, kind: 'denied', reason: '已按你的要求取消网页操作，宿主已拦截本次访问。' };
  }
  const webCueRe = /(?:网页|网站|链接|公开讲义|资料页|浏览器|当前页|站内|页面|讲义|文章|摘录|定义|查找|找一下|打开|返回|前进|上一页|下一页|看看|读一下|查一下|对照|预览)/;
  if (utt.realisClauses.some((c) => !NEG_ANY_RE.test(c.stripped) && webCueRe.test(c.stripped))) {
    return { allowed: true };
  }
  const label = action === 'navigate' ? '网页跳转' : action === 'select' ? '网页摘录' : '网页查找';
  return {
    allowed: false,
    kind: 'denied',
    reason: `本轮未请求执行${label}，宿主已拦截该网页操作。`
  };
}
