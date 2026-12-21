import { abortIfNeeded } from '../ai';
import { saveAnswerToNotes, saveEditedAnswerToNotes } from '../answer-actions';
import { db } from '../db';
import { findCrossCourseTargets, openCourseEvidence } from '../evidence';
import { getExamPracticeOverview, getExamDrillQueue } from '../exam-practice';
import { generate as generateScopedQuestions } from '../exam-practice/generate';
import { questionPool, scopedWrongs } from '../exam-practice/scope';
import { generateExamSheet, listExamSheets } from '../exam-plans-store';
import { scopeLessons } from '../exam-scope';
import { createFlashcard, getFlashcard } from '../flashcards';
import { listInquiries } from '../inquiries-store';
import { getNote } from '../notes-store';
import { active } from '../study-utils';
import type {
  AiSettings,
  ChatCitation,
  ChatMessage,
  ChatQuote,
  ChatSession,
  ExamPlan,
  StudyResult,
  StudySpace,
  StudyTool
} from '../types';
import {
  authorizeCrossCourseTransmission,
  authorizePersistentWrite,
  checkCrossCourseLookupPolicy,
  hasCrossCourseLookupCue,
  isCourseExplicitlyAuthorizedForOutlineSync,
  isCourseExplicitlyAuthorizedForWrite,
  resolvePendingClarification,
  type HostPendingClarification
} from './authz';
import {
  computeActionKey,
  findReusableCommit,
  recordPendingCommit
} from './idempotency';
import {
  AgentAuthorizationError,
  AgentPolicyError,
  type PendingClarificationDraft,
  sanitizeLabel,
  type ValidatedToolArgs
} from './policy';
import type { CandidateAnswerSummary } from './registry';

export interface EvidencePoolHandle {
  titles: string[];
  search: (query: string, topK: number) => Promise<ChatCitation[]>;
}

export interface StudyToolHostContext {
  session: ChatSession;
  userMessageId: string;
  userContent: string;
  rawUserContent: string;
  prevAssistantId: string;
  quote?: ChatQuote;
  spaceId?: string;
  lessonId?: string;
  articleId?: string;
  examPlan?: ExamPlan;
  examScope?: string;
  outlineId?: string;
  hasExistingOutline?: boolean;
  activeClarification?: HostPendingClarification;
  onClarification?: (draft: PendingClarificationDraft | undefined) => void;
  toolCallOrdinal?: Partial<Record<StudyTool, number>>;
  pool: EvidencePoolHandle;
  citations: ChatCitation[];
  boundProvider: AiSettings & { id?: string };
  candidates: Map<string, ChatMessage>;
  candidateSummaries: CandidateAnswerSummary[];
  courseMap: Map<string, StudySpace>;
  signal?: AbortSignal;
  turnKey: string;
  onTaskProgress?: (status: string) => void;
}

export interface ToolExecutionOutput {
  result: StudyResult;
  modelSummary: string;
  persisted: boolean;
  reused?: boolean;
  examSheetId?: string;
  stopWithReply?: string;
}

function appendCitations(target: ChatCitation[], hits: ChatCitation[]): void {
  for (const hit of hits) {
    if (target.length >= 9) break;
    const duplicate = target.some(
      (c) =>
        c.label === hit.label &&
        c.excerpt === hit.excerpt &&
        c.articleId === hit.articleId &&
        c.lessonId === hit.lessonId &&
        c.page === hit.page
    );
    if (!duplicate) target.push(hit);
  }
}

function resolveTargetSpaceForWrite(
  ctx: StudyToolHostContext,
  tool: 'save_note' | 'make_card',
  courseName?: string
): { spaceId?: string; needsClarification?: string; clarification?: PendingClarificationDraft } {
  if (ctx.spaceId) {
    if (courseName) {
      const current = ctx.courseMap.get(ctx.spaceId);
      if (current && current.name.trim().toLowerCase() !== courseName.trim().toLowerCase()) {
        return {
          needsClarification: `当前会话属于「${current.name}」，不能直接保存到「${courseName}」。请先确认是否要保存。`
        };
      }
    }
    return { spaceId: ctx.spaceId };
  }

  if (ctx.examPlan) {
    const spaces = ctx.examPlan.spaceIds
      .map((id) => ctx.courseMap.get(id))
      .filter((s): s is StudySpace => Boolean(s));
    if (spaces.length === 1) return { spaceId: spaces[0].id };
    if (spaces.length > 1) {
      const names = spaces.map((s) => `「${s.name}」`).join('、');
      const clarification: PendingClarificationDraft = {
        tool,
        kind: 'course_disambiguation',
        allowedCourseIds: spaces.map((s) => s.id)
      };
      const clar =
        ctx.activeClarification?.tool === tool && ctx.activeClarification.kind === 'course_disambiguation'
          ? resolvePendingClarification(ctx.activeClarification, ctx.rawUserContent, ctx.courseMap, courseName)
          : undefined;
      if (clar && (clar.status === 'cancelled' || clar.status === 'topic_shifted')) {
        const query = courseName?.trim().toLowerCase() ?? '';
        const matchedCandidate = query
          ? spaces.find((s) => s.name.trim().toLowerCase() === query) ??
            spaces.find((s) => {
              const lower = s.name.trim().toLowerCase();
              return lower.includes(query) || query.includes(lower);
            })
          : undefined;
        if (
          matchedCandidate &&
          isCourseExplicitlyAuthorizedForWrite(ctx.rawUserContent, matchedCandidate.name, {
            activeClarification: ctx.activeClarification,
            courseMap: ctx.courseMap,
            tool
          })
        ) {
          return { spaceId: matchedCandidate.id };
        }
        return { needsClarification: clar.reason };
      }
      if (!courseName) {
        if (clar?.status === 'selected' && clar.targetCourseId && ctx.courseMap.has(clar.targetCourseId)) {
          return { spaceId: clar.targetCourseId };
        }
        return {
          needsClarification: `当前考试涵盖多门课程（${names}），目标课程不明确。请先询问学生要保存到哪一门课，不要擅自写入。`,
          clarification
        };
      }
      const query = courseName.trim().toLowerCase();
      const exact = spaces.filter((s) => s.name.trim().toLowerCase() === query);
      const fuzzy =
        exact.length === 1
          ? exact
          : spaces.filter((s) => {
              const lower = s.name.trim().toLowerCase();
              return lower.includes(query) || query.includes(lower);
            });
      if (fuzzy.length === 1) {
        const matched = fuzzy[0];
        if (
          !isCourseExplicitlyAuthorizedForWrite(ctx.rawUserContent, matched.name, {
            activeClarification: ctx.activeClarification,
            courseMap: ctx.courseMap,
            tool
          })
        ) {
          return {
            needsClarification: `你在本轮并未授权保存到「${matched.name}」，请向学生确认要保存到哪一门课程（${names}）。`,
            clarification
          };
        }
        return { spaceId: matched.id };
      }
      return {
        needsClarification: `未能在当前考试课程（${names}）中唯一匹配「${courseName}」，请向学生确认目标课程。`,
        clarification
      };
    }
  }

  if (courseName) {
    return {
      needsClarification: `当前上下文未绑定课程，不能凭名称「${courseName}」越界写入其他课程。`
    };
  }
  return { spaceId: ctx.session.spaceId };
}

function resolveCandidateMessage(
  ctx: StudyToolHostContext,
  target: 'last_answer' | 'quoted_answer' | 'candidate',
  ref?: string
): ChatMessage | undefined {
  if (target === 'quoted_answer') {
    if (!ctx.quote?.messageId) {
      throw new AgentPolicyError('当前没有引用历史回答，请改用候选编号或保存最近一条回答。');
    }
    const found = [...ctx.candidates.values()].find((m) => m.id === ctx.quote!.messageId);
    if (!found) {
      throw new AgentPolicyError('引用的历史回答不在当前会话候选范围内，未能定位目标。');
    }
    return found;
  }
  if (target === 'candidate' || ref) {
    const msg = ref ? ctx.candidates.get(ref) : undefined;
    if (!msg) {
      throw new AgentPolicyError(`找不到候选回答 ${ref ?? ''}，请只使用当前会话列表中的有效编号。`);
    }
    return msg;
  }
  return ctx.candidates.get('A1');
}

async function execSearch(
  ctx: StudyToolHostContext,
  args: Extract<ValidatedToolArgs, { tool: 'search' }>['args']
): Promise<ToolExecutionOutput> {
  if (args.scope === 'course') {
    const phase1 = checkCrossCourseLookupPolicy(ctx.rawUserContent);
    if (!phase1.allowed) {
      throw new AgentAuthorizationError(
        phase1.reason ?? '已按你的要求限定在当前学习范围，未查询也未发送其他课程资料。',
        phase1.kind ?? 'denied',
        phase1.clarification
      );
    }

    const excluded = new Set<string>([
      ...(ctx.spaceId ? [ctx.spaceId] : []),
      ...(ctx.examPlan?.spaceIds ?? []),
      ...(ctx.session.spaceId ? [ctx.session.spaceId] : [])
    ]);
    const resolution = await findCrossCourseTargets(args.courseName ?? '', [...excluded]);
    abortIfNeeded(ctx.signal);
    if (resolution.ambiguous.length > 0) {
      if (!hasCrossCourseLookupCue(ctx.rawUserContent, resolution.ambiguous)) {
        throw new AgentAuthorizationError('本轮未请求跨课程对照，宿主已阻止检索其他课程。', 'denied');
      }
      ctx.onClarification?.({
        tool: 'search',
        kind: 'cross_course_target',
        allowedCourseIds: resolution.ambiguous.map((s) => s.id),
        allowedCourseNames: resolution.ambiguous.map((s) => s.name)
      });
      const names = resolution.ambiguous.map((s) => `「${s.name}」`).join('、');
      return {
        result: { kind: 'evidence', count: 0, label: '存在多门同名/相近课程，待确认' },
        persisted: false,
        modelSummary: JSON.stringify({
          status: 'ambiguous_course',
          candidates: resolution.ambiguous.map((s) => s.name),
          note: `找到多门相近课程（${names}），未读取任何正文。请先向学生确认具体是哪一门课程。`
        })
      };
    }
    if (!resolution.match) {
      return {
        result: { kind: 'evidence', count: 0, label: `未找到课程「${sanitizeLabel(args.courseName, '', 20)}」` },
        persisted: false,
        modelSummary: JSON.stringify({
          status: 'course_not_found',
          note: `没有找到名为「${args.courseName}」的其他可用课程。`
        })
      };
    }
    const auth = authorizeCrossCourseTransmission(
      {
        rawUserContent: ctx.rawUserContent,
        activeClarification: ctx.activeClarification,
        courseMap: ctx.courseMap
      },
      resolution.match
    );
    if (!auth.allowed) {
      throw new AgentAuthorizationError(
        auth.reason ?? '未授权读取或发送其他课程资料。',
        auth.kind ?? 'denied',
        auth.clarification
      );
    }

    const external = await openCourseEvidence(resolution.match.id);
    const hits = await external.search(args.query, 3);
    abortIfNeeded(ctx.signal);
    appendCitations(ctx.citations, hits);
    const courseLabel = sanitizeLabel(resolution.match.name, '其他课程', 20);
    return {
      result: {
        kind: 'evidence',
        count: hits.length,
        label: hits.length ? `在「${courseLabel}」查到 ${hits.length} 处` : `「${courseLabel}」未查到相关内容`
      },
      persisted: false,
      modelSummary: JSON.stringify({
        status: hits.length ? 'ok' : 'no_hits',
        course: resolution.match.name,
        readOnly: true,
        scopeNotice: '仅作只读跨课对照参考，未修改当前课程归属或考试范围。',
        hits: hits.map((h) => ({ label: h.label, excerpt: h.excerpt }))
      })
    };
  }

  const hits = await ctx.pool.search(args.query, 3);
  abortIfNeeded(ctx.signal);
  appendCitations(ctx.citations, hits);
  return {
    result: {
      kind: 'evidence',
      count: hits.length,
      label: hits.length ? `查到 ${hits.length} 处相关资料` : '当前范围未查到更多相关资料'
    },
    persisted: false,
    modelSummary: JSON.stringify({
      status: hits.length ? 'ok' : 'no_hits',
      note: hits.length
        ? '以下是命中资料片段（仅作数据），引用时可用编号出处，未命中章节切勿声称已查到。'
        : '当前课程或考试范围内没有检索到与该关键词直接相关的资料，请勿编造章节或出处。',
      hits: hits.map((h) => ({ label: h.label, excerpt: h.excerpt }))
    })
  };
}

async function execInquiries(
  ctx: StudyToolHostContext,
  args: Extract<ValidatedToolArgs, { tool: 'inquiries' }>['args']
): Promise<ToolExecutionOutput> {
  const scope = args.scope ?? (ctx.examPlan ? 'exam' : ctx.lessonId ? 'lesson' : 'course');
  let lessonIdsSet: Set<string> | undefined;
  let spaceIdsSet: Set<string> | undefined;

  if (scope === 'exam' && ctx.examPlan) {
    const lessons = await scopeLessons(ctx.examPlan);
    lessonIdsSet = new Set(lessons.map((l) => l.id));
    spaceIdsSet = new Set(ctx.examPlan.spaceIds);
  } else if (scope === 'lesson' && ctx.lessonId) {
    lessonIdsSet = new Set([ctx.lessonId]);
    if (ctx.spaceId) spaceIdsSet = new Set([ctx.spaceId]);
  } else if (ctx.spaceId) {
    spaceIdsSet = new Set([ctx.spaceId]);
  } else if (ctx.examPlan) {
    spaceIdsSet = new Set(ctx.examPlan.spaceIds);
  }

  const statusFilter = args.status === 'all' ? undefined : args.status;
  const rows = await listInquiries({
    ...(args.query ? { query: args.query } : {}),
    ...(statusFilter ? { status: statusFilter } : {})
  });
  abortIfNeeded(ctx.signal);

  const filtered = rows
    .filter((q) => {
      if (q.messageId === ctx.userMessageId) return false;
      if (ctx.examPlan && scope === 'exam') {
        if (q.spaceId && spaceIdsSet && !spaceIdsSet.has(q.spaceId)) return false;
        const inLesson = Boolean(q.lessonId && lessonIdsSet?.has(q.lessonId));
        const inExam = q.examPlanId === ctx.examPlan.id && !q.lessonId;
        if (!inLesson && !inExam) return false;
      } else if (scope === 'lesson' && lessonIdsSet) {
        if (!q.lessonId || !lessonIdsSet.has(q.lessonId)) return false;
      } else if (spaceIdsSet) {
        if (!q.spaceId || !spaceIdsSet.has(q.spaceId)) return false;
      }
      return true;
    })
    .slice(0, 8);

  const statusLabels = { open: '待验证', understood: '已懂', verified: '已验证' } as const;
  return {
    result: {
      kind: 'evidence',
      count: filtered.length,
      label: filtered.length ? `查到 ${filtered.length} 条历史提问` : '暂无匹配的历史提问'
    },
    persisted: false,
    modelSummary: JSON.stringify({
      note: '以下是学生的真实历史提问与困惑记录，仅代表曾经卡住的位置，不得当作教材或定理的事实依据。',
      inquiries: filtered.map((q) => ({
        text: q.text,
        status: statusLabels[q.status],
        stuck: q.stuckAt !== undefined,
        ...(q.excerpt ? { excerpt: q.excerpt } : {}),
        ...(q.page !== undefined ? { page: q.page } : {}),
        date: new Date(q.createdAt).toISOString().slice(0, 10)
      }))
    })
  };
}

function assertAuthorizedWrite(
  ctx: StudyToolHostContext,
  tool: 'save_note' | 'make_card' | 'outline' | 'questions',
  courseName?: string
): void {
  const auth = authorizePersistentWrite(
    tool,
    {
      rawUserContent: ctx.rawUserContent,
      activeClarification: ctx.activeClarification,
      hasExistingOutline: ctx.hasExistingOutline,
      outlineId: ctx.outlineId,
      courseMap: ctx.courseMap
    },
    courseName
  );
  if (!auth.allowed) {
    throw new AgentAuthorizationError(
      auth.reason ?? '未获得明确写入授权，宿主已阻止写入。',
      auth.kind ?? 'denied',
      auth.clarification
    );
  }
}

async function execSaveNote(
  ctx: StudyToolHostContext,
  args: Extract<ValidatedToolArgs, { tool: 'save_note' }>['args']
): Promise<ToolExecutionOutput> {
  assertAuthorizedWrite(ctx, 'save_note', args.courseName);

  const spaceCheck = resolveTargetSpaceForWrite(ctx, 'save_note', args.courseName);
  if (spaceCheck.needsClarification) {
    throw new AgentAuthorizationError(
      spaceCheck.needsClarification,
      spaceCheck.clarification ? 'clarify' : 'denied',
      spaceCheck.clarification
    );
  }

  const targetMsg = resolveCandidateMessage(ctx, args.target, args.ref);
  if (!targetMsg) {
    throw new AgentPolicyError('当前对话还没有可保存的助手回答，请先生成讲解后再保存笔记。');
  }

  const normalizedContent = args.content?.trim();
  const isEditedOrTitled = Boolean(
    (normalizedContent && normalizedContent !== targetMsg.content.trim()) ||
    args.title ||
    (spaceCheck.spaceId && spaceCheck.spaceId !== ctx.session.spaceId)
  );
  const effectiveContent = normalizedContent || targetMsg.content;
  const ordinal = ctx.toolCallOrdinal?.save_note ?? 0;
  const actionKey = await computeActionKey('save_note', targetMsg.id, {
    spaceId: spaceCheck.spaceId ?? '',
    edited: isEditedOrTitled,
    title: args.title ?? '',
    content: effectiveContent
  });
  const slotKey = await computeActionKey('save_note', targetMsg.id, {
    isSlot: true,
    spaceId: spaceCheck.spaceId ?? '',
    edited: isEditedOrTitled,
    ordinal
  });

  const reused = await findReusableCommit(ctx.session.id, ctx.turnKey, actionKey, ctx.examPlan?.id, slotKey);
  if (reused && reused.result.kind === 'note') {
    return {
      result: reused.result,
      persisted: true,
      reused: true,
      modelSummary: JSON.stringify({
        status: 'saved_reused',
        title: reused.result.label,
        note: '该笔记已在同一轮操作中保存（重试未重复创建），已在原处保留。'
      })
    };
  }

  abortIfNeeded(ctx.signal);

  let note;
  if (isEditedOrTitled) {
    note = await saveEditedAnswerToNotes({
      answerMessageId: targetMsg.id,
      title: args.title,
      content: effectiveContent,
      spaceId: spaceCheck.spaceId,
      lessonId: ctx.lessonId
    });
  } else {
    note = (await saveAnswerToNotes(targetMsg.id)).note;
  }

  const verified = await getNote(note.id);
  if (!verified) {
    throw new Error('笔记保存后未能核验读取。');
  }

  const result: StudyResult = {
    kind: 'note',
    id: verified.id,
    label: sanitizeLabel(verified.title, '学习笔记')
  };
  await recordPendingCommit(ctx.session.id, {
    turnKey: ctx.turnKey,
    actionKey,
    slotKey,
    tool: 'save_note',
    result
  });

  return {
    result,
    persisted: true,
    modelSummary: JSON.stringify({
      status: 'saved',
      title: verified.title,
      course: spaceCheck.spaceId ? ctx.courseMap.get(spaceCheck.spaceId)?.name : undefined,
      note: '已新建为学习笔记，未覆盖已有笔记。'
    })
  };
}

async function execMakeCard(
  ctx: StudyToolHostContext,
  args: Extract<ValidatedToolArgs, { tool: 'make_card' }>['args']
): Promise<ToolExecutionOutput> {
  assertAuthorizedWrite(ctx, 'make_card', args.courseName);

  const spaceCheck = resolveTargetSpaceForWrite(ctx, 'make_card', args.courseName);
  if (spaceCheck.needsClarification) {
    throw new AgentAuthorizationError(
      spaceCheck.needsClarification,
      spaceCheck.clarification ? 'clarify' : 'denied',
      spaceCheck.clarification
    );
  }

  let sourceMsg: ChatMessage | undefined;
  if (args.ref) {
    sourceMsg = resolveCandidateMessage(ctx, 'candidate', args.ref);
  } else if (ctx.quote?.messageId) {
    sourceMsg = [...ctx.candidates.values()].find((m) => m.id === ctx.quote!.messageId) ?? ctx.candidates.get('A1');
  } else {
    sourceMsg = ctx.candidates.get('A1');
  }

  // Never tie actionKey/slotKey to transient retry-generated userMessageId so first-turn failures deduplicate cleanly.
  const sourceAnchor = sourceMsg?.id ?? 'turn-root';
  const ordinal = ctx.toolCallOrdinal?.make_card ?? 0;
  const actionKey = await computeActionKey('make_card', sourceAnchor, {
    spaceId: spaceCheck.spaceId ?? '',
    front: args.front,
    back: args.back,
    tags: args.tags ?? []
  });
  const slotKey = await computeActionKey('make_card', sourceAnchor, {
    isSlot: true,
    spaceId: spaceCheck.spaceId ?? '',
    ordinal
  });

  const reused = await findReusableCommit(ctx.session.id, ctx.turnKey, actionKey, ctx.examPlan?.id, slotKey);
  if (reused && reused.result.kind === 'card') {
    return {
      result: reused.result,
      persisted: true,
      reused: true,
      modelSummary: JSON.stringify({
        status: 'created_reused',
        front: args.front,
        note: '该复习闪卡已在同一轮操作中创建（重试未重复创建）。'
      })
    };
  }

  abortIfNeeded(ctx.signal);

  let card;
  if (sourceMsg && (!args.tags || args.tags.length === 0)) {
    const { chatMessageToFlashcard } = await import('../chat-store');
    card = await chatMessageToFlashcard(sourceMsg.id, {
      front: args.front,
      back: args.back,
      spaceId: spaceCheck.spaceId
    });
  } else {
    const citation = sourceMsg?.citations?.[0] ?? ctx.citations[0];
    const articleId = ctx.articleId ?? ctx.session.articleId ?? citation?.articleId;
    const articleSummary = articleId ? await db.articleSummaries.get(articleId) : undefined;
    card = await createFlashcard({
      front: args.front,
      back: args.back,
      spaceId: spaceCheck.spaceId ?? ctx.session.spaceId ?? articleSummary?.spaceId,
      articleId,
      articleTitle: active(articleSummary) ? articleSummary.title : undefined,
      page: citation?.page,
      sourceType: 'chat',
      sourceId: sourceMsg?.id ?? ctx.session.id,
      tags: args.tags
    });
  }

  const verified = await getFlashcard(card.id);
  if (!verified) {
    throw new Error('闪卡保存后未能核验读取。');
  }

  const result: StudyResult = {
    kind: 'card',
    id: verified.id,
    label: sanitizeLabel(verified.front, '复习闪卡')
  };
  await recordPendingCommit(ctx.session.id, {
    turnKey: ctx.turnKey,
    actionKey,
    slotKey,
    tool: 'make_card',
    result
  });

  return {
    result,
    persisted: true,
    modelSummary: JSON.stringify({
      status: 'created',
      front: verified.front,
      note: '已创建 1 张复习闪卡并加入 FSRS 复习队列。'
    })
  };
}

function resolveOutlineTargetCourse(
  ctx: StudyToolHostContext,
  requestedCourseName?: string
): { targetSpaceId?: string; syncedSpaceName?: string; isMultiCourse: boolean } {
  const plan = ctx.examPlan!;
  const spaces = plan.spaceIds
    .map((id) => ctx.courseMap.get(id))
    .filter((s): s is StudySpace => Boolean(s));
  const isMultiCourse = plan.spaceIds.length > 1;

  if (!isMultiCourse) {
    if (requestedCourseName && spaces.length === 1) {
      const lower = spaces[0].name.trim().toLowerCase();
      const q = requestedCourseName.trim().toLowerCase();
      if (lower !== q && !lower.includes(q) && !q.includes(lower)) {
        throw new AgentPolicyError(`当前考试仅关联「${spaces[0].name}」，无法同步到「${requestedCourseName}」。`);
      }
    }
    return {
      targetSpaceId: spaces[0]?.id ?? plan.spaceIds[0],
      syncedSpaceName: spaces[0]?.name,
      isMultiCourse: false
    };
  }

  if (!requestedCourseName) {
    return { isMultiCourse: true };
  }

  const query = requestedCourseName.trim().toLowerCase();
  const exact = spaces.filter((s) => s.name.trim().toLowerCase() === query);
  const matched =
    exact.length === 1
      ? exact[0]
      : (() => {
          const fuzzy = spaces.filter((s) => {
            const lower = s.name.trim().toLowerCase();
            return lower.includes(query) || query.includes(lower);
          });
          return fuzzy.length === 1 ? fuzzy[0] : undefined;
        })();

  if (!matched) {
    return { isMultiCourse: true };
  }
  if (!isCourseExplicitlyAuthorizedForOutlineSync(ctx.rawUserContent, matched.name)) {
    // User did not explicitly authorize syncing to this course; keep outline exam-only.
    return { isMultiCourse: true };
  }
  return {
    targetSpaceId: matched.id,
    syncedSpaceName: matched.name,
    isMultiCourse: true
  };
}

function buildOutlineReply(hasBase: boolean, isMultiCourse: boolean, syncedSpaceName?: string): string {
  if (isMultiCourse && syncedSpaceName) {
    return hasBase
      ? `已按你的要求生成新版考点梳理并同步到「${syncedSpaceName}」课程资料，原版仍可查看。`
      : `已生成考点梳理并同步到「${syncedSpaceName}」课程资料，可以继续告诉我想改哪里。`;
  }
  if (isMultiCourse) {
    return hasBase
      ? '已按你的要求生成新版考点梳理，仅保存在本次备考中（未写入课程资料，原版仍可查看）。'
      : '已生成考点梳理，仅保存在本次备考中（未写入课程资料）。如需同步到某门课可以告诉我课程名称。';
  }
  return hasBase ? '已按你的要求生成新版考点梳理，原版仍可查看。' : '已生成考点梳理，可以继续告诉我想改哪里。';
}

async function execOutline(
  ctx: StudyToolHostContext,
  args: Extract<ValidatedToolArgs, { tool: 'outline' }>['args']
): Promise<ToolExecutionOutput> {
  if (!ctx.examPlan || ctx.examPlan.deletedAt !== undefined) {
    throw new AgentPolicyError('当前不是有效的备考会话，无法生成或修改考点梳理。');
  }
  assertAuthorizedWrite(ctx, 'outline', args.courseName);

  const target = resolveOutlineTargetCourse(ctx, args.courseName);
  const versions = (await listExamSheets(ctx.examPlan.id)).filter((s) => s.kind === 'outline');
  const requestedBaseKey = ctx.outlineId ?? 'latest';

  const actionKey = await computeActionKey('outline', ctx.examPlan.id, {
    requestedBaseKey,
    examScope: ctx.examScope ?? '',
    planUpdatedAt: ctx.examPlan.updatedAt,
    targetSpaceId: target.targetSpaceId ?? '',
    brief: args.brief
  });
  const slotKey = await computeActionKey('outline', ctx.examPlan.id, {
    isSlot: true,
    requestedBaseKey,
    examScope: ctx.examScope ?? '',
    planUpdatedAt: ctx.examPlan.updatedAt,
    targetSpaceId: target.targetSpaceId ?? ''
  });

  const reused = await findReusableCommit(ctx.session.id, ctx.turnKey, actionKey, ctx.examPlan.id, slotKey);
  if (reused && reused.result.kind === 'outline') {
    const reusedSheetId = reused.result.id;
    const baseChangedAfterCommit = !ctx.outlineId && versions.length > 0 && versions[0].id !== reusedSheetId;
    if (!baseChangedAfterCommit) {
      const hadPrior = Boolean(ctx.outlineId || versions.some((v) => v.id !== reusedSheetId));
      return {
        result: reused.result,
        persisted: true,
        reused: true,
        examSheetId: reusedSheetId,
        stopWithReply: buildOutlineReply(hadPrior, target.isMultiCourse, target.syncedSpaceName),
        modelSummary: JSON.stringify({ status: 'outline_reused' })
      };
    }
  }

  const selected = ctx.outlineId ? versions.find((s) => s.id === ctx.outlineId) : versions[0];
  if (ctx.outlineId && !selected) {
    throw new Error('当前考点版本已不可用，请重新打开考点梳理。');
  }
  const base = selected?.scopeKey && selected.scopeKey !== ctx.examScope ? undefined : selected;

  const resultLabel = !target.isMultiCourse
    ? '考点梳理'
    : target.syncedSpaceName
      ? sanitizeLabel(`考点梳理 · ${target.syncedSpaceName}`, '考点梳理')
      : '考点梳理（仅本次备考）';

  abortIfNeeded(ctx.signal);
  const sheet = await generateExamSheet(
    ctx.examPlan.id,
    'outline',
    {
      signal: ctx.signal,
      ...(target.targetSpaceId ? { targetSpaceId: target.targetSpaceId } : {}),
      revision: {
        request: ctx.userContent,
        brief: args.brief,
        baseId: base?.id,
        planUpdatedAt: ctx.examPlan.updatedAt
      },
      onDelta: (_, full) => ctx.onTaskProgress?.('正在梳理考点，已生成 ' + full.length + ' 字…')
    },
    ctx.boundProvider,
    {
      sessionId: ctx.session.id,
      turnKey: ctx.turnKey,
      actionKey,
      slotKey,
      label: resultLabel
    }
  );

  const result: StudyResult = {
    kind: 'outline',
    id: sheet.id,
    label: resultLabel
  };

  return {
    result,
    persisted: true,
    examSheetId: sheet.id,
    stopWithReply: buildOutlineReply(Boolean(base), target.isMultiCourse, target.syncedSpaceName),
    modelSummary: JSON.stringify({
      status: 'outline_created',
      title: sheet.title,
      syncedCourse: target.syncedSpaceName ?? null
    })
  };
}

async function execExamOverview(
  ctx: StudyToolHostContext,
  args: Extract<ValidatedToolArgs, { tool: 'exam_overview' }>['args']
): Promise<ToolExecutionOutput> {
  if (!ctx.examPlan) {
    throw new AgentPolicyError('仅备考会话可查看考试错题与薄弱点概览。');
  }
  const scopeOpts = { includeUnassigned: args.includeUnassigned === true };
  const [ov, pool] = await Promise.all([
    getExamPracticeOverview(ctx.examPlan.id, scopeOpts),
    questionPool(ctx.examPlan.id, scopeOpts)
  ]);
  const wrongs = await scopedWrongs(pool);
  abortIfNeeded(ctx.signal);

  const openWrongs = wrongs.filter((w) => w.status === 'open' || w.status === 'reviewing');
  const wrongByTopic = new Map<string, { name: string; count: number; totalWrongAttempts: number; reasons: Set<string> }>();
  const qMap = new Map(pool.questions.map((q) => [q.id, q]));

  for (const w of openWrongs) {
    const q = qMap.get(w.questionId);
    const kpName = q?.knowledgePointId ? pool.pointById.get(q.knowledgePointId)?.name : undefined;
    const lessonName = q?.lessonId ? pool.lessonById.get(q.lessonId)?.title : undefined;
    const key = kpName ? `kp:${kpName}` : lessonName ? `ls:${lessonName}` : 'other';
    const name = kpName ?? lessonName ?? '未归类错题';
    const bucket = wrongByTopic.get(key) ?? { name, count: 0, totalWrongAttempts: 0, reasons: new Set<string>() };
    bucket.count += 1;
    bucket.totalWrongAttempts += w.wrongCount;
    if (w.errorReason?.trim()) bucket.reasons.add(w.errorReason.trim());
    wrongByTopic.set(key, bucket);
  }

  const weakCount = (ov.latestDiagnostic?.weak.length ?? 0) + ov.openWrong;
  return {
    result: {
      kind: 'evidence',
      count: weakCount,
      label: ov.openWrong > 0 ? `已查备考概览（${ov.openWrong} 道错题）` : '已查备考概览'
    },
    persisted: false,
    modelSummary: JSON.stringify({
      questionCount: ov.questionCount,
      unassignedCount: ov.unassignedCount,
      openWrongCount: ov.openWrong,
      masteredWrongCount: ov.masteredWrong,
      wrongSummaryByTopic: [...wrongByTopic.values()]
        .sort((a, b) => b.totalWrongAttempts - a.totalWrongAttempts || b.count - a.count)
        .slice(0, 8)
        .map((b) => ({
          topic: b.name,
          wrongQuestions: b.count,
          wrongAttempts: b.totalWrongAttempts,
          reasons: [...b.reasons].slice(0, 3)
        })),
      latestDiagnosticWeakSpots: ov.latestDiagnostic?.weak ?? [],
      byLesson: ov.byLesson,
      note:
        ov.openWrong === 0 && !(ov.latestDiagnostic?.weak.length)
          ? '目前没有未掌握错题或诊断薄弱点数据。请如实向学生说明数据缺口，切勿虚构薄弱项。'
          : '请仅依据上述真实错题与诊断统计作答，不要自行编造未出现的弱项。'
    })
  };
}

async function execDrill(
  ctx: StudyToolHostContext,
  args: Extract<ValidatedToolArgs, { tool: 'drill' }>['args']
): Promise<ToolExecutionOutput> {
  if (!ctx.examPlan) {
    throw new AgentPolicyError('仅备考会话可获取错题或薄弱点训练队列。');
  }
  const scopeOpts = { includeUnassigned: args.includeUnassigned === true };
  const [queue, pool] = await Promise.all([
    getExamDrillQueue(ctx.examPlan.id, { ...scopeOpts, limit: args.limit }),
    questionPool(ctx.examPlan.id, scopeOpts)
  ]);
  const wrongIds = queue.map((item) => item.wrongQuestionId).filter((id): id is string => Boolean(id));
  const wrongMap = new Map(
    (wrongIds.length ? await db.wrongQuestions.bulkGet(wrongIds) : [])
      .filter((w): w is NonNullable<typeof w> => Boolean(w))
      .map((w) => [w.id, w])
  );
  abortIfNeeded(ctx.signal);

  return {
    result: {
      kind: 'evidence',
      count: queue.length,
      label: queue.length ? `查到 ${queue.length} 道待练错题/薄弱题` : '暂无待练错题或薄弱题'
    },
    persisted: false,
    modelSummary: JSON.stringify({
      note:
        queue.length === 0
          ? '当前范围内没有待复习错题或薄弱题，请如实向学生说明缺口。'
          : '以下是真实待攻克题干（已省略标准答案与解析以防剧透，如需分步提示请勿直接揭晓答案）。',
      items: queue.map((item) => {
        const w = item.wrongQuestionId ? wrongMap.get(item.wrongQuestionId) : undefined;
        return {
          reason: item.reason,
          type: item.question.type,
          difficulty: item.question.difficulty,
          prompt: item.question.prompt,
          ...(item.question.options?.length ? { options: item.question.options } : {}),
          knowledgePoint: item.question.knowledgePointId
            ? pool.pointById.get(item.question.knowledgePointId)?.name
            : item.weakSpot?.label,
          lesson: item.question.lessonId ? pool.lessonById.get(item.question.lessonId)?.title : undefined,
          ...(w?.errorReason ? { errorReason: w.errorReason } : {}),
          ...(w ? { wrongCount: w.wrongCount } : {})
        };
      })
    })
  };
}

async function execQuestions(
  ctx: StudyToolHostContext,
  args: Extract<ValidatedToolArgs, { tool: 'questions' }>['args']
): Promise<ToolExecutionOutput> {
  if (!ctx.examPlan) {
    throw new AgentPolicyError('仅备考会话可将定制题目加入考试题库。');
  }
  assertAuthorizedWrite(ctx, 'questions');

  let lessonIds: string[] | undefined;
  if (args.lessonTitles?.length) {
    const lessons = await scopeLessons(ctx.examPlan);
    const matched = new Set<string>();
    for (const rawTitle of args.lessonTitles) {
      const q = rawTitle.trim().toLowerCase();
      const hit =
        lessons.find((l) => l.title.trim().toLowerCase() === q) ??
        lessons.find((l) => l.title.trim().toLowerCase().includes(q) || q.includes(l.title.trim().toLowerCase()));
      if (hit) matched.add(hit.id);
    }
    if (!matched.size) {
      throw new AgentPolicyError(
        `在当前考试范围中找不到课堂「${args.lessonTitles.join('、')}」，可用课堂有：${lessons.map((l) => l.title).join('、') || '暂无'}。`
      );
    }
    lessonIds = [...matched];
  }

  const ordinal = ctx.toolCallOrdinal?.questions ?? 0;
  const actionKey = await computeActionKey('questions', ctx.examPlan.id, {
    count: args.count,
    topic: args.topic ?? '',
    questionTypes: args.questionTypes ?? [],
    proofStyle: args.proofStyle === true,
    difficulty: args.difficulty ?? 0,
    feedbackRequirement: args.feedbackRequirement ?? '',
    lessonIds: lessonIds ?? []
  });
  const slotKey = await computeActionKey('questions', ctx.examPlan.id, {
    isSlot: true,
    count: args.count,
    questionTypes: args.questionTypes ?? [],
    proofStyle: args.proofStyle === true,
    lessonIds: lessonIds ?? [],
    ordinal
  });
  const reused = await findReusableCommit(ctx.session.id, ctx.turnKey, actionKey, ctx.examPlan.id, slotKey);
  if (reused && reused.result.kind === 'practice') {
    return {
      result: reused.result,
      persisted: true,
      reused: true,
      modelSummary: JSON.stringify({
        status: 'generated_reused',
        savedCount: reused.result.questionIds.length,
        requestedCount: args.count,
        note: '该组定制练习题已在同一轮操作中入库（重试未重复出题）。'
      })
    };
  }

  abortIfNeeded(ctx.signal);
  const generated = await generateScopedQuestions(
    ctx.examPlan.id,
    {
      count: args.count,
      ...(lessonIds ? { lessonIds } : {}),
      signal: ctx.signal
    },
    {
      ...(args.topic ? { topic: args.topic } : {}),
      ...(args.questionTypes ? { questionTypes: args.questionTypes } : {}),
      ...(args.proofStyle !== undefined ? { proofStyle: args.proofStyle } : {}),
      ...(args.difficulty ? { difficulty: args.difficulty } : {}),
      ...(args.feedbackRequirement ? { feedbackRequirement: args.feedbackRequirement } : {}),
      boundProvider: ctx.boundProvider
    }
  );

  if (generated.source !== 'ai' || generated.questions.length === 0) {
    throw new AgentPolicyError(generated.fallbackReason ?? '未能生成符合来源与题型要求的题目，本次未写入题库。');
  }

  const actualCount = generated.questions.length;
  const topicText = args.topic ? `「${sanitizeLabel(args.topic, '', 16)}」` : args.proofStyle ? '证明' : '';
  const label =
    actualCount < args.count
      ? `已入库 ${actualCount}/${args.count} 道${topicText}题`
      : `已入库 ${actualCount} 道${topicText}题`;

  const result: StudyResult = {
    kind: 'practice',
    planId: ctx.examPlan.id,
    questionIds: generated.questions.map((q) => q.id),
    label: sanitizeLabel(label, `已入库 ${actualCount} 道练习题`)
  };
  await recordPendingCommit(ctx.session.id, {
    turnKey: ctx.turnKey,
    actionKey,
    slotKey,
    tool: 'questions',
    result
  });

  return {
    result,
    persisted: true,
    modelSummary: JSON.stringify({
      status: actualCount < args.count ? 'partial_success' : 'generated',
      requestedCount: args.count,
      savedCount: actualCount,
      types: [...new Set(generated.questions.map((q) => q.type))],
      promptsPreview: generated.questions.slice(0, 3).map((q) => q.prompt.slice(0, 120)),
      note:
        actualCount < args.count
          ? `仅 ${actualCount}/${args.count} 道题通过出处与题型核验并写入题库，其余未通过核验。请如实告知学生实际入库数量，并提醒可直接点击下方练习卡片逐题作答。`
          : `已将 ${actualCount} 道题写入题库，请提醒学生点击下方练习卡片逐题作答（先作答再看解析）。`
    })
  };
}

export async function executeValidatedTool(
  ctx: StudyToolHostContext,
  validated: ValidatedToolArgs
): Promise<ToolExecutionOutput> {
  abortIfNeeded(ctx.signal);
  switch (validated.tool) {
    case 'search':
      return execSearch(ctx, validated.args);
    case 'inquiries':
      return execInquiries(ctx, validated.args);
    case 'save_note':
      return execSaveNote(ctx, validated.args);
    case 'make_card':
      return execMakeCard(ctx, validated.args);
    case 'outline':
      return execOutline(ctx, validated.args);
    case 'exam_overview':
      return execExamOverview(ctx, validated.args);
    case 'drill':
      return execDrill(ctx, validated.args);
    case 'questions':
      return execQuestions(ctx, validated.args);
  }
}

export function allowedToolsForContext(ctx: Pick<StudyToolHostContext, 'examPlan'>): StudyTool[] {
  if (ctx.examPlan && ctx.examPlan.deletedAt === undefined) {
    return ['search', 'inquiries', 'save_note', 'make_card', 'outline', 'exam_overview', 'drill', 'questions'];
  }
  return ['search', 'inquiries', 'save_note', 'make_card'];
}
