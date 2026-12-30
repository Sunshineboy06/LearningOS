// Coordinator-owned acceptance guard. Do not edit or delete: if this fails, the
// public contract in src/lib/index.ts was broken.
import { describe, expect, it } from 'vitest';
import * as lib from './index';

const FUNCTIONS = [
  'saveAnswerToNotes', 'setAnswerNotUnderstood', 'answerFlags',
  'recentPracticeArticles', 'articlePracticePrompt',
  // V3b / V3c local model packs
  'listLocalModels', 'installLocalModel', 'removeLocalModel', 'getModelDownloadSource', 'setModelDownloadSource',
  'onLocalModelsChanged', 'getSemanticIndexStatus', 'rebuildSemanticIndex', 'onSemanticIndexChanged',
  'transcribeLessonAudio', 'proofreadTranscript',
  'attachArticleOriginal',
  'nextPracticePrompt', 'generatePracticePrompt', 'savePassageToShelf',
  'getVocabPlan', 'setVocabPlan', 'getVocabToday', 'markNewWordLearned',
  // vocabulary books
  'getVocabGoalState', 'chooseVocabGoals', 'listVocabBooks', 'listMyVocabBooks',
  'addVocabBook', 'removeVocabBook', 'setActiveVocabBook', 'setVocabDailyNew',
  'getVocabBookToday', 'learnVocabBookWord', 'setWordMemorized',
  // english coach
  'getEnglishCoachHome', 'listEnglishCoachSessions', 'getEnglishCoachSession',
  'getLastEnglishCoachSession', 'createEnglishCoachSession', 'deleteEnglishCoachSession',
  'createEnglishCoachMaterial', 'createEnglishCoachMaterialFromArticle',
  'setEnglishCoachMaterial', 'switchEnglishCoachMode', 'resumeEnglishCoachTask',
  'saveEnglishCoachDraft', 'getEnglishCoachDraft', 'listEnglishCoachDrafts',
  'assignEnglishCoachLegacyDraft', 'updateEnglishCoachTaskConfig', 'updateEnglishCoachSessionPreferences',
  'sendEnglishCoachMessage', 'completeEnglishCoachTask',
  'recordEnglishCoachPronunciation', 'generateEnglishCoachQuiz', 'requestEnglishCoachQuizHint',
  'submitEnglishCoachQuizAnswer', 'gradeEnglishCoachDraft', 'getEnglishCoachEvidenceProfile',
  'confirmEnglishCoachAction', 'onEnglishCoachChanged',
  // pronunciation scoring
  'scorePronunciation', 'releasePronunciation',
  'listExamPlansForSpace', 'previewSpaceExamMigration', 'migrateSpaceExamDates',
  'classifyMaterial',
  'listDictionaryWords',
  'classifyInquiryKind',
  'getArticleReadability',
  'getArticleSummary',
  'findLinkedAlignedArticle',
  'listArticles', 'getArticle', 'createArticle', 'updateProgress', 'deleteArticle', 'ensureSampleArticle', 'onArticlesChanged',
  'reblockPdfArticle', 'runPdfBlockSelfCheck',
  'importText', 'importHtml', 'importFile', 'listenForBookmarklet', 'bookmarkletSource',
  'lookup', 'lookupLearnerExtension', 'getDictLearnerMeta', 'matchContextSense', 'lookupWithLearnerDetails',
  'saveWord', 'unsaveWord', 'getSavedWord', 'listSavedWords', 'savedForms', 'onWordsChanged',
  'dueWords', 'dueCount', 'reviewWord', 'previewIntervals',
  'ttsSupported', 'listVoices', 'getVoiceId', 'setVoiceId', 'speakWord', 'stopSpeaking', 'playVoicePreview', 'readAloud',
  'gatewayAvailable', 'listGatewayAccounts', 'startGatewayLogin', 'pollGatewayLogin', 'logoutGateway',
  'getGatewayCredits', 'claimGatewayCheckin', 'listGatewayModels', 'isProviderUsable',
  'getAiSettings', 'setAiSettings', 'aiConfigured', 'explainInContext', 'testAiConnection',
  'wordAtPoint', 'sentenceAt', 'countWords', 'findFormRanges', 'repairGarbledText', 'speechText',
  'getHomeStats', 'logReading', 'getDailyGoal', 'setDailyGoal', 'onStatsChanged',
  'translateText', 'translationEngines',
  'accountAvailable', 'getCurrentUser', 'register', 'login', 'logout', 'changePassword', 'deleteAccount',
  'syncNow', 'getSyncStatus', 'onSyncStatus', 'onAccountChanged',
  'exerciseAvailability', 'generateExercises', 'listExerciseSets', 'deleteExerciseSet', 'checkAnswer', 'listResults',
  'onExercisesChanged',
  'getVocabLevel', 'setVocabLevel', 'getVocabProfile', 'wordStatus', 'setWordKnown', 'noteLookup',
  'markArticleRead', 'articleDifficulty', 'getTodayPlan', 'onVocabChanged',
  // V1
  'getModelTiers', 'setModelTiers',
  'getModelContextWindowOverrides', 'setModelContextWindowOverride', 'onModelContextWindowChanged',
  'listLessons', 'getLesson', 'createLesson', 'updateLesson', 'deleteLesson', 'getCurrentLesson',
  'addLessonAssets', 'listLessonAssets', 'getLessonAssetBlob', 'updateLessonAsset', 'deleteLessonAsset',
  'processLessonAsset', 'organizeLesson', 'confirmLessonNotes',
  'createLessonMark', 'listLessonMarks', 'updateLessonMark', 'deleteLessonMark', 'onLessonsChanged',
  'createInquiry', 'listInquiries', 'getInquiry', 'updateInquiry', 'deleteInquiry', 'classifyInquiryGap',
  'getRevisitInquiries', 'onInquiriesChanged',
  'insightReadiness', 'generateInsights', 'listInsights', 'setInsightStatus', 'getGrowthStories', 'onInsightsChanged',
  'listNotes', 'getNote', 'createNote', 'saveNote', 'deleteNote', 'generateDigest', 'proposeFromDigest',
  'listNoteProposals', 'applyNoteProposal', 'dismissNoteProposal', 'suggestNoteLinks', 'linkNotes', 'unlinkNotes',
  'exportKnowledgeMarkdown', 'onNotesChanged',
  'listExamPlans', 'getExamPlan', 'createExamPlan', 'updateExamPlan', 'deleteExamPlan', 'collectExamScope',
  'generateExamSheet', 'listExamSheets', 'deleteExamSheet', 'onExamPlansChanged',
  'getTodayDigest',
  'getListeningProgress', 'setListeningStage', 'toggleHardSentence', 'gradeWriting', 'listWritingAttempts',
  'getEnglishErrorProfile', 'listExpressions', 'saveExpression', 'deleteExpression', 'recordSkillEvidence',
  'getWordSkills', 'buildSpeakingPrompt', 'saveSpeakingReview', 'reviewSpeaking', 'listSpeakingReviews',
  'onEnglishChanged',
  // V2
  'getDataBackendStatus', 'migrateToLocalService', 'setDataBackend', 'onDataBackendChanged',
  // W1
  'getExamPracticeOverview', 'generateExamQuestions', 'startExamDiagnostic', 'getExamDrillQueue', 'assembleExamMock',
  // W4
  'updateMemory', 'isMemoryEnabled', 'setMemoryEnabled',
  // V3a desktop shell
  'isDesktopShell', 'minimizeWindow', 'toggleMaximizeWindow', 'isWindowMaximized', 'closeWindow',
  'startWindowDragging', 'onWindowMaximizedChanged', 'onDesktopOpenCompanion',
  // R3 guard completion: every remaining runtime function export (plus constructor exports)
  // from src/lib/index.ts, appended after the historical guarded list.
  'AccountError', 'AiError', 'BilingualQueue', 'ExerciseError', 'ImportError',
  'StudyBrowserError', 'addDaysToDateStr', 'addRecallToReview', 'analyzeSpaceMemories', 'applyBackupRetention',
  'archiveSpace', 'assembleMockExam', 'attachExamMaterial', 'autoClaimGatewayCheckins', 'buildAlignedPageSlices',
  'buildBilingualBag', 'buildMemoryPromptContext', 'buildRecallOutline', 'buildRecallPractice', 'buildVirtualPagesFromBlocks',
  'analyzeLearnerMemories', 'buildLearnerProfile', 'organizeMemoriesWithAi', 'selectMemoriesForPrompt', 'selectPromptMemories',
  'chatMessageToFlashcard', 'checkDesktopUpdate', 'checkRecallAnswer', 'chooseGatewayModel', 'classifyMasteryStatus',
  'clearBilingualCache', 'clearLastLearningLocation', 'clearTimeline', 'cloneAndAlignTranslateArticle', 'compileDiagramExpression',
  'computeKnowledgeMastery', 'confirmMemory', 'continueAlignedTranslation', 'convertFile',
  'cosineSimilarity', 'createCapture', 'createChatSession', 'createChatSubSession', 'createFlashcard',
  'createKnowledgePoint', 'createLocalBackupSnapshot', 'createMemory', 'createQuestion', 'createSpace',
  'createStudyTask', 'deleteAiProvider', 'deleteBackupSnapshot', 'deleteCapture', 'deleteChatSession',
  'deleteFlashcard', 'deleteKnowledgePoint', 'deleteMemory', 'deleteQuestion', 'deleteSpace',
  'deleteStudyTask', 'deleteWritingAttempt', 'deriveRecallClue', 'detectBilingualDirection', 'detectMemoryConflicts',
  'dismissNotification', 'dueFlashcardCount', 'dueFlashcards', 'emitArticlesChanged', 'emptyTrash',
  'ensureBetaDefaultProvider', 'estimateCostUsd', 'estimateTokensFromText', 'evaluateDiagramExpression', 'exportAlignedMarkdown',
  'exportBackupJson', 'extractLeadingSentenceFragment', 'extractRecallKeyPoints', 'findRecallSuggestion', 'fitDesktopWindowToScreen',
  'formatDiagramNumber', 'formatLocalDate', 'formatMonthKey', 'gatewayLoggedIn', 'generateSpaceQuestions',
  'generateStudyPlan', 'generateWeeklyReport', 'getAgentHostCapabilities', 'getAiBudget', 'getAnalyticsOverview',
  'getArticleBlob', 'getArticlePage', 'getArticlePages', 'getCachedBilingual', 'getCachedEnSenses',
  'getChatSession', 'getDiagnosticSession', 'getEnglishCoachAsyncIdentity', 'getExam', 'getExamOutlineMaterial',
  'getFlashcard', 'getGatewayModel', 'getGatewayOrder', 'getLastLearningLocation', 'getManualAiSettings',
  'getMonthlyAiUsage', 'getOrCreateArticleChatSession', 'getPageViewStats', 'getRecallItem', 'getRecallItemForSource',
  'getSectionRoute', 'getSpace', 'getSpaceStats', 'getSpaceWeakPoints', 'getTrashStats',
  'globalSearch', 'hasActiveBudgetLimits', 'hasUserConfiguredAi', 'hashBilingualSource', 'importBackupJson',
  'importConvertedToLibrary', 'importFromUrl', 'installDesktopUpdate', 'interpolateDiagramText', 'isMemoryLocked',
  'isPageEndingIncomplete', 'isUtilityPrompt', 'latexToMathNodes', 'listAiProviders', 'listBackupSnapshots',
  'listBilingualSegments', 'listCaptures', 'listChatMessages', 'listChatSessions', 'listDiagnosticSessions',
  'listExams', 'listFlashcards', 'listGatewayLogs', 'listGatewayRewards', 'listKnowledgePoints',
  'listMemories', 'listNotifications', 'listQuestions', 'listRecallItems', 'listSpaces',
  'listStudyTasks', 'listTimelineEvents', 'listTrashItems', 'listWeekCalendar', 'listWrongQuestions',
  'markAllNotificationsRead', 'markNotificationRead', 'markdownToBlocks', 'moveTaskToDate', 'moveToTrash',
  'onCapturesChanged', 'onChatChanged', 'onExamsChanged', 'onFlashcardsChanged', 'onKnowledgeChanged',
  'onMemoryChanged', 'onModelTiersChanged', 'onNotificationsChanged', 'onPlannerChanged', 'onProvidersChanged',
  'onRecallChanged', 'onSpacesChanged', 'onTimelineChanged', 'onTrashChanged', 'openBookBrowser',
  'pairAlignedParagraphs', 'parseDiagramSpec', 'parseInline', 'parseIsoDate', 'parseMarkdown',
  'previewBackupRetention', 'previewFlashcardIntervals', 'providerToAiSettings', 'purgeExpiredTrash', 'purgeTrashItem',
  'recalculateSpaceMastery', 'recallCandidatesFromMessages', 'recallClueOptions', 'recallSourceFromItem', 'recallTransferPrompt',
  'reconstructAlignedSourceText', 'recordAiUsage', 'recordEnglishCoachPlaybackRange', 'recordKnowledgeAttempt', 'recordPageView',
  'recordTimelineEvent', 'refreshNotifications', 'rejectMemory', 'removeRecallItem', 'resolveAiProvider',
  'resolveLegacyAiSettings', 'resolveWrongQuestion', 'restoreBackupSnapshot', 'restoreGateways', 'restoreSpace',
  'restoreTrashItem', 'retranslateAlignedPage', 'retrieveMaterialCitations', 'retryEnglishCoachQuizGrade', 'reviewFlashcard',
  'sanitizeUrl', 'saveAiProvider', 'saveArticlePageOcr', 'saveCachedEnSenses', 'saveExamDraft', 'saveLastLearningLocation',
  'saveRecallItem', 'saveSectionRoute', 'sendChatMessageStream', 'setAiBudget', 'setDefaultAiProvider',
  'setDesktopUiZoom', 'setGatewayOrder', 'setTaskStatus', 'startDiagnostic', 'startMockExam',
  'streamComplete', 'submitDiagnosticAnswer', 'submitMockExam', 'submitQuestionAttempt', 'syncFromLegacyAiSettings',
  'takeGatewayReward', 'textSimilarity', 'toggleMemoryLock', 'toggleSpaceFavorite', 'tokenizeWeighted',
  'transcribeAudioBlob', 'translateBilingualStream', 'unreadNotificationCount', 'updateArticleMeta', 'updateCapture',
  'updateFlashcard', 'updateKnowledgePoint', 'updateRecallItem', 'updateSpace', 'updateStudyTask',
  'validateLastLearningLocation', 'warmLocalSpeech', 'withdrawChatMessage',
  // B-09 unified IceTask & recurring background tasks
  'listBackgroundTasks', 'scheduleBackgroundTask', 'cancelBackgroundTask', 'computeNextBackgroundRunAt',
  'formatBackgroundRecurrenceLabel', 'startIceBackgroundRunner', 'tickIceBackgroundTasks',
  'listIceTasks', 'getIceTask', 'revalidateIceTask', 'cancelIceTask', 'dismissIceTask', 'onIceTasksChanged',
  // Ice document format choice
  'explicitDocumentFormats', 'recommendDocumentFormat',
  // Reading shelf folders
  'courseFolderId', 'courseSpaceIdFromFolder', 'sanitizeFolderName', 'readShelfFolderState',
  'writeShelfFolderState', 'createCustomFolder', 'renameCustomFolder', 'deleteCustomFolder',
  'assignArticleToCustomFolder', 'classifyShelfArticle', 'customFolderForArticle', 'onReadingFoldersChanged', 'createShelfCourse', 'moveShelfArticle', 'convertShelfFolder',
  // Companion pairing QR code
  'encodeQrMatrix', 'qrMatrixPath'
] as const;

describe('public contract', () => {
  it.each(FUNCTIONS)('exports %s as a function', (name) => {
    expect(typeof (lib as Record<string, unknown>)[name]).toBe('function');
  });

  it('exports error classes and presets', () => {
    expect(typeof lib.AiError).toBe('function');
    expect(typeof lib.ImportError).toBe('function');
    expect(typeof lib.AccountError).toBe('function');
    expect(typeof lib.ExerciseError).toBe('function');
    expect(Array.isArray(lib.AI_PRESETS) && lib.AI_PRESETS.length).toBeTruthy();
  });

  it('exports the single-file import limit', () => {
    expect(lib.MAX_IMPORT_BYTES).toBe(200 * 1024 * 1024);
    expect(lib.MAX_IMPORT_LABEL).toBe('200 MB');
  });

  it('exports the document output format options', () => {
    expect(lib.DOCUMENT_OUTPUT_FORMATS).toEqual(['html', 'markdown', 'pdf']);
  });

  it('round-trips the sample article and a saved word', async () => {
    await lib.ensureSampleArticle();
    await lib.ensureSampleArticle(); // idempotent
    const list = await lib.listArticles();
    expect(list.filter((a) => a.kind === 'sample')).toHaveLength(1);
    const article = await lib.getArticle(list[0].id);
    expect(article?.blocks.length).toBeGreaterThan(0);

    // Real ECDICT data: "consolidated" is its own adjective headword, so probe a verb form.
    const hit = await lib.lookup('Consolidates');
    expect(hit.entry?.word).toBe('consolidate');
    expect((await lib.lookup('went')).entry?.word).toBe('go'); // irregular, across shards
    expect((await lib.lookup('zzqxj')).entry).toBeNull();
    await lib.saveWord(hit.entry!, { articleId: list[0].id, articleTitle: list[0].title, sentence: 'Memories consolidate.' });
    expect((await lib.savedForms()).has('consolidating')).toBe(true);
    expect(await lib.dueCount()).toBeGreaterThan(0);
  });

  it('home stats reflect logged reading and saved words', async () => {
    // Reading is capped per article by its wordCount, so log against a real stored article.
    const text = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ') + '.';
    const article = await lib.importText(text, 'Stats fixture');
    expect(article.wordCount).toBeGreaterThanOrEqual(150);
    await lib.logReading(article.id, 120);
    await lib.logReading(article.id, 30);
    const s = await lib.getHomeStats();
    expect(s.todayWordsRead).toBe(150);
    expect(s.last14Days).toHaveLength(14);
    expect(s.streakDays).toBeGreaterThanOrEqual(1);
    expect(s.weekWordsRead).toBeGreaterThanOrEqual(150);
    expect(s.savedCount).toBeGreaterThan(0);
    expect(s.dailyGoal).toBeGreaterThan(0);
  });

  it('vocabulary level, known marks and the today plan', async () => {
    lib.setVocabLevel('cet4');
    expect(lib.getVocabLevel()).toBe('cet4');
    await lib.setWordKnown('Ubiquitous', true);
    expect(await lib.wordStatus('ubiquitous')).toBe('known');
    await lib.setWordKnown('ubiquitous', false);
    expect(await lib.wordStatus('ubiquitous')).not.toBe('known');

    const profile = await lib.getVocabProfile();
    expect(profile.level).toBe('cet4');
    expect(profile.knownCount).toBeGreaterThanOrEqual(0);

    const plan = await lib.getTodayPlan();
    expect(plan.reviewDue).toBeGreaterThanOrEqual(0);
    expect(plan.dailyGoal).toBeGreaterThan(0);
    expect(typeof plan.done.review).toBe('boolean');
    if (plan.reading) {
      expect(['continue', 'fit']).toContain(plan.reading.reason);
      const d = plan.reading.difficulty;
      if (d) {
        expect(d.coverage).toBeGreaterThanOrEqual(0);
        expect(d.coverage).toBeLessThanOrEqual(1);
        expect(d.preview.length).toBeLessThanOrEqual(8);
      }
    }
  });

  it('V1: lessons, inquiries, notes and exam plans round-trip', async () => {
    const space = await lib.createSpace({ name: 'Contract V1 course', category: 'math' });
    const lesson = await lib.createLesson({ spaceId: space.id });
    expect(lesson.index).toBe(1);
    expect(lesson.title).toBe('第 1 讲');
    expect((await lib.createLesson({ spaceId: space.id })).index).toBe(2);

    const file = new File(['board-bytes'], 'board.jpg', { type: 'image/jpeg' });
    const first = await lib.addLessonAssets(lesson.id, [file]);
    expect(first.added).toHaveLength(1);
    expect(first.added[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    const again = await lib.addLessonAssets(lesson.id, [new File(['board-bytes'], 'copy.jpg', { type: 'image/jpeg' })]);
    expect(again.added).toHaveLength(0);
    expect(again.duplicates).toHaveLength(1);

    const mark = await lib.createLessonMark({ lessonId: lesson.id, kind: 'revisit', text: '换元那步' });
    expect(mark.spaceId).toBe(space.id);
    const draft = await lib.organizeLesson(lesson.id, { useAi: false });
    expect(typeof draft).toBe('string');
    const confirmed = await lib.confirmLessonNotes(lesson.id, '# 笔记');
    expect(confirmed.status).toBe('organized');
    expect(confirmed.notesMarkdown).toBe('# 笔记');

    const inquiry = await lib.createInquiry({ text: '为什么要换元？', source: 'lesson', spaceId: space.id, lessonId: lesson.id });
    expect(inquiry.status).toBe('open');
    const set = await lib.updateInquiry(inquiry.id, { gapKind: 'reasoning_gap', status: 'understood' });
    expect(set?.gapSource).toBe('user');
    expect(set?.resolvedAt).toBeGreaterThan(0);
    const classified = await lib.classifyInquiryGap(inquiry.id);
    expect(classified.gapKind).toBe('reasoning_gap'); // user choice kept

    const readiness = await lib.insightReadiness();
    expect(readiness.needed).toBeGreaterThan(0);

    const note = await lib.createNote({ layer: 'knowledge', title: '条件期望', markdown: '原文', spaceId: space.id });
    const edited = await lib.saveNote(note.id, { markdown: '我写的' });
    expect(edited?.userEdited).toBe(true);
    const files = await lib.exportKnowledgeMarkdown();
    expect(files.some((f) => f.path.endsWith('.md'))).toBe(true);

    const plan = await lib.createExamPlan({ title: '概率论期末', date: '2099-01-10', spaceIds: [space.id] });
    expect(plan.stage).toBe('outline');
    const scope = await lib.collectExamScope(plan.id);
    expect(scope.planId).toBe(plan.id);
    const sheet = await lib.generateExamSheet(plan.id, 'night_before', { useAi: false });
    expect(sheet.markdown.length).toBeGreaterThan(0);

    const digest = await lib.getTodayDigest();
    expect(digest.revisit.length).toBeLessThanOrEqual(3);

    const prompt = await lib.buildSpeakingPrompt({ focus: 'retell', target: 'chatgpt' });
    expect(prompt.length).toBeGreaterThan(20);
    await lib.recordSkillEvidence('pivotal', 'write', true);
    expect((await lib.getWordSkills('Pivotal')).write.evidence).toBe(1);
    expect((await lib.getWordSkills('Pivotal')).speak.level).toBe('none');

    const backend = await lib.getDataBackendStatus();
    expect(['indexeddb', 'local-service']).toContain(backend.kind);
  });

  it('extracts the sentence around a word', () => {
    const t = 'First one. The word consolidate sits here! Last.';
    expect(lib.sentenceAt(t, t.indexOf('consolidate'))).toBe('The word consolidate sits here!');
  });
});

describe('Ice public contracts', () => {
  it('keeps the frozen names, routes and context snapshots', () => {
    const names = lib.ICE_CAPABILITY_NAMES;
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter(n => n.startsWith('coach.'))).toHaveLength(12);
    for (const group of ['ice', 'nav', 'courses', 'lessons', 'notes', 'review', 'exam', 'plan', 'english', 'coach', 'library', 'footprints', 'dictionary', 'settings', 'files', 'bookshelf', 'memory', 'ui']) {
      expect(names.some(n => n.startsWith(group + '.')), group).toBe(true);
    }
    expect(lib.ICE_ROUTE_TARGETS).toContain('reading');
    const old = lib.getIcePageContext();
    const page: lib.IcePageContext = { page: 'lesson', route: '#/lessons/a', title: '课堂', visibleItems: ['极限'] };
    lib.setIcePageContext(page);
    page.visibleItems!.push('变化');
    expect(lib.getIcePageContext().visibleItems).toEqual(['极限']);
    lib.setIcePageContext(old);
  });
});

it('exports the Ice runtime, data services and strict tool manifests', () => {
  for (const fn of [lib.runIceTurn, lib.executeIceTool, lib.setIceUiHandler, lib.listIceCapabilities, lib.getIceToolSchemas,
  lib.getBookshelfDaily, lib.setBookshelfSettings, lib.refreshBookshelf, lib.listReadingArticles, lib.setIceFileBackend,
  lib.saveBookshelfItem, lib.dismissBookshelfItem, lib.createIceDirectoryBackend, lib.revokeIceFileSession, lib.rejectIceMemoryCandidate, lib.recordIceMemoryEvent, lib.getIceMemoryState, lib.consolidateIceMemory, lib.confirmIceMemory,
  lib.resolveIceMemoryConflict, lib.undoIceMemoryBatch, lib.clearIceMemoryData, lib.exportIceMemoryData]) expect(typeof fn).toBe('function');
  const active = [...lib.listIceCapabilities(), ...lib.listIceCapabilities('coach')].map(c => c.name);
  expect(active.sort()).toEqual([...lib.ICE_CAPABILITY_NAMES].sort());
  for (const mode of ['ice', 'coach'] as const) {
    const caps = lib.listIceCapabilities(mode);
    expect(lib.getIceToolSchemas(mode)).toHaveLength(caps.length);
    for (const cap of caps) {
      expect(lib.ICE_CAPABILITY_NAMES).toContain(cap.name);
      expect(cap.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
    }
  }
});
