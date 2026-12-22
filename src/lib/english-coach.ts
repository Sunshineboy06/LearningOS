// English "练" Coach: sessions, material snapshots, tasks, isolated drafts, agent harness & tools.
// Persistence is local-only (Dexie + backup). Playback/recording is never started or restored here;
// the core only returns effects/playbackCommands for the UI to handle.
export { onEnglishCoachChanged } from './events';

export {
  assignEnglishCoachLegacyDraft,
  completeEnglishCoachTask,
  createEnglishCoachMaterial,
  createEnglishCoachMaterialFromArticle,
  createEnglishCoachSession,
  deleteEnglishCoachSession,
  getEnglishCoachAsyncIdentity,
  getEnglishCoachDraft,
  getEnglishCoachHome,
  getEnglishCoachSession,
  getLastEnglishCoachSession,
  listEnglishCoachDrafts,
  listEnglishCoachSessions,
  recordEnglishCoachPlaybackRange,
  resumeEnglishCoachTask,
  saveEnglishCoachDraft,
  setEnglishCoachMaterial,
  switchEnglishCoachMode,
  updateEnglishCoachSessionPreferences,
  updateEnglishCoachTaskConfig
} from './english-coach/store';

export {
  confirmEnglishCoachAction,
  generateEnglishCoachQuiz,
  getEnglishCoachEvidenceProfile,
  gradeEnglishCoachDraft,
  recordEnglishCoachPronunciation,
  requestEnglishCoachQuizHint,
  retryEnglishCoachQuizGrade,
  sendEnglishCoachMessage,
  submitEnglishCoachQuizAnswer
} from './english-coach/harness';
