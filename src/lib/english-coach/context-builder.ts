import type {
  Block,
  EnglishCoachDraft,
  EnglishCoachMaterial,
  EnglishCoachSessionDetail,
  EnglishCoachTurnContext
} from '../types';
import { splitParagraphs, splitSentences } from './shared';

export interface ResolvedTurnFocus {
  materialScope?: {
    blockIndices: number[];
    reason: string;
    selectedText?: string;
    truncatedOverview: boolean;
    totalBlocks: number;
  };
  draftScope?: {
    present: boolean;
    paragraphCount: number;
    requestedParagraph?: number;
    missingRequestedParagraph?: boolean;
    paragraphs: { index: number; text: string }[];
    cursor?: number;
    selectionEnd?: number;
    selectedText?: string;
    version?: number;
  };
  playbackScope?: {
    blockIndex: number;
    playing: boolean;
    sentenceIndex?: number;
    range?: { startBlock: number; endBlock: number };
  };
  validatedTaskMatch: boolean;
  validatedMaterialMatch: boolean;
  rejectedClientContextNotes: string[];
}

const CHINESE_NUMERAL_MAP: Record<string, number> = {
  一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10
};

function parseOrdinal(token: string): number | undefined {
  if (/^\d+$/.test(token)) {
    const num = Number(token);
    return Number.isSafeInteger(num) && num >= 1 ? num : undefined;
  }
  return CHINESE_NUMERAL_MAP[token];
}

/**
 * Inspect the user message for explicit position/range references (e.g. "最后两段", "最后一句",
 * "第2段"), validate workbench context ownership, and build a minimal accurate context payload
 * without leaking unrelated passages, other sessions' drafts, audio blobs or credentials (C03/C04).
 */
export function buildCoachTurnContext(
  detail: EnglishCoachSessionDetail,
  userText: string,
  turnContext?: EnglishCoachTurnContext
): { payload: Record<string, unknown>; focusInfo: ResolvedTurnFocus } {
  const rejectedNotes: string[] = [];
  const activeTask = detail.activeTask;
  const material = detail.material;
  const draft = detail.draft;

  let validatedTaskMatch = true;
  let validatedMaterialMatch = true;
  let validFocus = turnContext?.focus;
  let validPlayback = turnContext?.playback;

  if (turnContext) {
    if (activeTask && turnContext.taskId !== activeTask.id) {
      validatedTaskMatch = false;
      validFocus = undefined;
      validPlayback = undefined;
      rejectedNotes.push('客户端传入的 taskId 与当前活动任务不一致，已忽略过期工作台定位');
    }
    const expectedMaterialId = material?.id ?? null;
    if (turnContext.materialId !== expectedMaterialId) {
      validatedMaterialMatch = false;
      if (validFocus?.source === 'material') validFocus = undefined;
      validPlayback = undefined;
      rejectedNotes.push('客户端传入的 materialId 与当前任务素材不一致，已拒绝跨材料引用');
    }
  }

  const blocks: Block[] = material?.blocks ?? [];
  const totalBlocks = blocks.length;
  const activeScope = material && activeTask?.playbackScope?.materialId === material.id
    ? activeTask.playbackScope
    : undefined;
  const hardRange = activeScope
    ? {
        min: Math.max(0, Math.min(totalBlocks - 1, activeScope.startBlock)),
        max: Math.max(0, Math.min(totalBlocks - 1, activeScope.endBlock))
      }
    : undefined;
  const addBoundedNeighbors = (indices: Set<number>, center: number) => {
    const lo = hardRange ? hardRange.min : 0;
    const hi = hardRange ? hardRange.max : totalBlocks - 1;
    if (center - 1 >= lo) indices.add(center - 1);
    if (center >= lo && center <= hi) indices.add(center);
    if (center + 1 <= hi) indices.add(center + 1);
  };
  const selectedIndices = new Set<number>();
  let scopeReason = '';
  let selectedText: string | undefined;
  let truncatedOverview = false;

  // 1. Explicit range/location references in user's message always take priority (CONTRACT.md).
  const lastNParasMatch = userText.match(/(?:最后|末尾|结尾)(?:的)?(\d+|一|二|两|三|四|五)\s*段/);
  const nthParaMatch = userText.match(/第\s*(\d+|一|二|两|三|四|五|六|七|八|九|十)\s*段/);
  const asksLastSentence = /(?:最后|末尾|结尾)(?:一?句|那句)|末句/.test(userText);
  const asksLast = /(?:最后|结尾|结局|最终)/.test(userText);
  const asksDraft = /草稿|我写的|已经写|译文|作文|这段|第二段|第\d+段|改得更地道|哪里啰嗦/.test(userText);

  if (totalBlocks > 0) {
    if (lastNParasMatch) {
      const count = Math.min(totalBlocks, Math.max(1, parseOrdinal(lastNParasMatch[1]) ?? 2));
      const startIdx = Math.max(hardRange?.min ?? 0, totalBlocks - count);
      for (let i = startIdx; i <= (hardRange?.max ?? totalBlocks - 1); i++) selectedIndices.add(i);
      scopeReason = `用户明确指定最后 ${count} 段`;
    } else if (asksLastSentence || asksLast) {
      const lastIdx = hardRange ? hardRange.max : totalBlocks - 1;
      const lo = hardRange ? hardRange.min : 0;
      if (lastIdx - 1 >= lo) selectedIndices.add(lastIdx - 1);
      selectedIndices.add(lastIdx);
      const sentences = splitSentences(blocks[lastIdx].text);
      if (sentences.length > 0 && asksLastSentence) {
        selectedText = sentences[sentences.length - 1];
      }
      scopeReason = asksLastSentence ? '用户询问材料最后一句' : '用户询问材料结尾部分';
    } else if (nthParaMatch && !asksDraft) {
      const idx = (parseOrdinal(nthParaMatch[1]) ?? 1) - 1;
      if (idx >= 0 && idx < totalBlocks && (!hardRange || (idx >= hardRange.min && idx <= hardRange.max))) {
        addBoundedNeighbors(selectedIndices, idx);
        scopeReason = `用户指定材料第 ${idx + 1} 段`;
      }
    }

    // 2. Apply explicit material focus from workbench if valid and no explicit text range already picked.
    if (selectedIndices.size === 0 && validFocus?.source === 'material') {
      const idx = validFocus.blockIndex;
      if (Number.isSafeInteger(idx) && idx >= 0 && idx < totalBlocks && (!hardRange || (idx >= hardRange.min && idx <= hardRange.max))) {
        addBoundedNeighbors(selectedIndices, idx);
        const blockText = blocks[idx].text;
        if (
          typeof validFocus.start === 'number' && typeof validFocus.end === 'number'
          && Number.isFinite(validFocus.start) && Number.isFinite(validFocus.end)
        ) {
          const s = Math.max(0, Math.min(blockText.length, Math.trunc(validFocus.start)));
          const e = Math.max(s, Math.min(blockText.length, Math.trunc(validFocus.end)));
          if (e > s) selectedText = blockText.slice(s, e);
        }
        scopeReason = `工作台当前选中材料第 ${idx + 1} 段`;
      } else if (hardRange && Number.isSafeInteger(idx) && (idx < hardRange.min || idx > hardRange.max)) {
        rejectedNotes.push('材料选区超出当前已播放范围，已限定回播放范围');
      } else {
        rejectedNotes.push('材料选区 blockIndex 越界，已忽略');
      }
    }

    // 3. Apply persisted playback scope (A5) or workbench playback position without leaking outside blocks.
    if (selectedIndices.size === 0 && hardRange) {
      for (let i = hardRange.min; i <= hardRange.max; i++) selectedIndices.add(i);
      scopeReason = `限定在当前已播放范围（第 ${hardRange.min + 1}–${hardRange.max + 1} 段）`;
    } else if (selectedIndices.size === 0 && validPlayback) {
      const idx = validPlayback.blockIndex;
      if (Number.isSafeInteger(idx) && idx >= 0 && idx < totalBlocks) {
        if (validPlayback.range) {
          const rs = Math.max(0, Math.trunc(validPlayback.range.startBlock));
          const re = Math.min(totalBlocks - 1, Math.trunc(validPlayback.range.endBlock));
          for (let i = rs; i <= re && selectedIndices.size < 6; i++) selectedIndices.add(i);
        } else {
          addBoundedNeighbors(selectedIndices, idx);
        }
        scopeReason = `工作台当前播放位置第 ${idx + 1} 段`;
      }
    }

    // 4. Fallback: send full short material, or bounded head+tail overview for long materials (never leak middle).
    if (selectedIndices.size === 0) {
      const totalChars = blocks.reduce((sum, b) => sum + b.text.length, 0);
      if (totalChars <= 2600 && totalBlocks <= 12) {
        for (let i = 0; i < totalBlocks; i++) selectedIndices.add(i);
        scopeReason = '完整短材料';
      } else {
        selectedIndices.add(0);
        if (totalBlocks > 1) selectedIndices.add(1);
        if (totalBlocks > 2) selectedIndices.add(totalBlocks - 2);
        if (totalBlocks > 3) selectedIndices.add(totalBlocks - 1);
        truncatedOverview = true;
        scopeReason = '长材料首尾概览（中间段可通过 read_material_range 工具按需读取）';
      }
    }
  }

  const orderedIndices = [...selectedIndices].sort((a, b) => a - b);
  const materialBlocksView = orderedIndices.map((idx) => ({
    blockIndex: idx,
    text: blocks[idx].text
  }));

  // Draft scoping (C03)
  let draftScope: ResolvedTurnFocus['draftScope'] | undefined;
  let draftPayload: Record<string, unknown> | null = null;
  if (draft && draft.content.trim().length > 0) {
    const paras = splitParagraphs(draft.content);
    const requestedPara = nthParaMatch ? parseOrdinal(nthParaMatch[1]) : undefined;
    const missingRequestedParagraph = Boolean(requestedPara && requestedPara > paras.length);
    const selectedParaIndexes = new Set<number>();
    if (requestedPara && requestedPara >= 1 && requestedPara <= paras.length) {
      selectedParaIndexes.add(requestedPara - 1);
      if (requestedPara - 2 >= 0) selectedParaIndexes.add(requestedPara - 2);
    } else if (validFocus?.source === 'draft') {
      const s = Math.max(0, Math.min(draft.content.length, Math.trunc(validFocus.start)));
      const e = Math.max(s, Math.min(draft.content.length, Math.trunc(validFocus.end)));
      // Locate paragraph containing cursor/selection
      let acc = 0;
      for (let i = 0; i < paras.length; i++) {
        const startPos = draft.content.indexOf(paras[i], acc);
        const endPos = startPos >= 0 ? startPos + paras[i].length : acc;
        if (startPos >= 0) acc = endPos;
        if (s <= endPos && e >= startPos) {
          selectedParaIndexes.add(i);
          if (i - 1 >= 0) selectedParaIndexes.add(i - 1);
          if (i + 1 < paras.length) selectedParaIndexes.add(i + 1);
        }
      }
    }
    if (selectedParaIndexes.size === 0) {
      for (let i = 0; i < Math.min(paras.length, 6); i++) selectedParaIndexes.add(i);
    }
    const visibleParas = [...selectedParaIndexes].sort((a, b) => a - b).map((idx) => ({
      paragraphNumber: idx + 1,
      text: paras[idx]
    }));

    let draftSelectedText: string | undefined;
    if (validFocus?.source === 'draft') {
      const s = Math.max(0, Math.min(draft.content.length, Math.trunc(validFocus.start)));
      const e = Math.max(s, Math.min(draft.content.length, Math.trunc(validFocus.end)));
      if (e > s) draftSelectedText = draft.content.slice(s, e);
    }

    draftScope = {
      present: true,
      paragraphCount: paras.length,
      ...(requestedPara ? { requestedParagraph: requestedPara } : {}),
      ...(missingRequestedParagraph ? { missingRequestedParagraph: true } : {}),
      paragraphs: visibleParas.map((p) => ({ index: p.paragraphNumber, text: p.text })),
      cursor: validFocus?.source === 'draft' ? validFocus.start : draft.cursor,
      selectionEnd: validFocus?.source === 'draft' ? validFocus.end : draft.selectionEnd,
      ...(draftSelectedText ? { selectedText: draftSelectedText } : {}),
      version: draft.version
    };

    draftPayload = {
      materialId: draft.materialId ?? null,
      mode: draft.mode,
      level: draft.level ?? activeTask?.level ?? null,
      paragraphCount: paras.length,
      ...(requestedPara ? { requestedParagraph: requestedPara, missingRequestedParagraph } : {}),
      paragraphs: visibleParas,
      ...(draftSelectedText ? { selectedText: draftSelectedText } : {}),
      version: draft.version ?? 1
    };
  } else if (nthParaMatch && asksDraft) {
    const requestedPara = parseOrdinal(nthParaMatch[1]);
    draftScope = {
      present: false,
      paragraphCount: 0,
      ...(requestedPara ? { requestedParagraph: requestedPara, missingRequestedParagraph: true } : {}),
      paragraphs: []
    };
    draftPayload = {
      present: false,
      paragraphCount: 0,
      ...(requestedPara ? { requestedParagraph: requestedPara, missingRequestedParagraph: true } : {})
    };
  }

  // Pronunciation summary (numeric scores and weak words only, never audio!)
  const rawPron = turnContext?.pronunciation;
  const pronPayload = rawPron
    ? {
        totalScore: rawPron.scores?.total ?? Math.round(rawPron.prob * 100),
        accuracy: rawPron.scores?.accuracy,
        fluency: rawPron.scores?.fluency,
        prosodic: rawPron.scores?.prosodic,
        omittedWords: rawPron.words.filter((w) => w.omitted).map((w) => w.text),
        weakWords: rawPron.words
          .filter((w) => !w.omitted && w.prob < 0.72)
          .slice(0, 8)
          .map((w) => ({ word: w.text, score: Math.round(w.prob * 100) }))
      }
    : activeTask?.lastPronunciation
      ? {
          blockIndex: activeTask.lastPronunciation.blockIndex,
          totalScore: activeTask.lastPronunciation.totalScore,
          omittedWords: activeTask.lastPronunciation.omittedWords,
          weakWords: activeTask.lastPronunciation.weakWords
        }
      : null;

  // Quiz summary (hide unrevealed answers from client view, provide structured reference for Coach)
  const quiz = activeTask?.quiz;
  const quizPayload = quiz
    ? {
        id: quiz.id,
        examStyle: quiz.examStyle,
        delivery: quiz.delivery,
        currentIndex: quiz.currentIndex,
        totalQuestions: quiz.questions.length,
        questions: quiz.questions.map((q) => ({
          id: q.id,
          index: q.index,
          kind: q.kind,
          stem: q.stem,
          options: q.options,
          status: q.status,
          attempts: q.attempts,
          hint: q.hint,
          coachOnlyAnswer: q.answer,
          coachOnlyEvidence: q.evidence
        }))
      }
    : null;

  const matTitleMap = new Map(detail.materials.map((m) => [m.id, m.title]));
  const pausedTasks = detail.tasks
    .filter((task) => task.status === 'paused')
    .map((task) => ({
      taskId: task.id,
      mode: task.mode,
      materialId: task.materialId,
      materialTitle: task.materialId ? matTitleMap.get(task.materialId) ?? null : null
    }));

  const payload: Record<string, unknown> = {
    session: {
      id: detail.session.id,
      currentMode: activeTask?.mode ?? detail.session.mode,
      preferences: detail.session.preferences ?? {}
    },
    activeTask: activeTask
      ? {
          id: activeTask.id,
          mode: activeTask.mode,
          materialId: activeTask.materialId,
          level: activeTask.level ?? detail.session.preferences?.preferredLevel ?? 'cet4',
          focusRange: activeTask.focusRange ?? null,
          playbackScope: activeTask.playbackScope ?? null
        }
      : null,
    material: material
      ? {
          id: material.id,
          title: material.title,
          sourceType: material.sourceType,
          language: material.language ?? 'en',
          level: material.level ?? null,
          genre: material.genre ?? null,
          totalBlocks,
          scopeReason,
          truncatedOverview,
          ...(selectedText ? { selectedText } : {}),
          blocks: materialBlocksView
        }
      : null,
    draft: draftPayload,
    playback: validPlayback
      ? {
          blockIndex: validPlayback.blockIndex,
          playing: validPlayback.playing,
          ...(validPlayback.sentenceIndex !== undefined ? { sentenceIndex: validPlayback.sentenceIndex } : {}),
          ...(validPlayback.range ? { range: validPlayback.range } : {})
        }
      : null,
    pronunciation: pronPayload,
    quiz: quizPayload,
    pausedTasks,
    unassignedLegacyDraftCount: detail.unassignedDrafts?.length ?? 0,
    // Earlier replies can quote previously unrestricted material or old quiz evidence.
    recentMessages: detail.messages.filter((m) => !activeScope || m.createdAt > activeScope.updatedAt).slice(-10).map((m) => ({
      role: m.role,
      content: m.content.slice(0, 1200)
    })),
    userMessage: userText
  };

  return {
    payload,
    focusInfo: {
      ...(material
        ? {
            materialScope: {
              blockIndices: orderedIndices,
              reason: scopeReason,
              ...(selectedText ? { selectedText } : {}),
              truncatedOverview,
              totalBlocks
            }
          }
        : {}),
      ...(draftScope ? { draftScope } : {}),
      ...(validPlayback ? { playbackScope: validPlayback } : {}),
      validatedTaskMatch,
      validatedMaterialMatch,
      rejectedClientContextNotes: rejectedNotes
    }
  };
}

export function extractMaterialRangeText(
  material: EnglishCoachMaterial,
  startBlock: number,
  endBlock: number
): { blockIndex: number; text: string }[] {
  const s = Math.max(0, Math.min(material.blocks.length - 1, Math.trunc(startBlock)));
  const e = Math.max(s, Math.min(material.blocks.length - 1, Math.trunc(endBlock)));
  const out: { blockIndex: number; text: string }[] = [];
  for (let i = s; i <= e; i++) {
    out.push({ blockIndex: i, text: material.blocks[i].text });
  }
  return out;
}

export function extractDraftParagraphRange(
  draft: EnglishCoachDraft | null,
  startParagraph = 1,
  endParagraph?: number
): { paragraphCount: number; paragraphs: { paragraphNumber: number; text: string }[] } {
  if (!draft || !draft.content.trim()) return { paragraphCount: 0, paragraphs: [] };
  const paras = splitParagraphs(draft.content);
  const s = Math.max(1, Math.trunc(startParagraph));
  const e = Math.min(paras.length, Math.max(s, Math.trunc(endParagraph ?? paras.length)));
  const out: { paragraphNumber: number; text: string }[] = [];
  for (let p = s; p <= e; p++) {
    out.push({ paragraphNumber: p, text: paras[p - 1] });
  }
  return { paragraphCount: paras.length, paragraphs: out };
}
