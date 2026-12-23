import { examsChanged } from './events';

export type {
  AddWrongQuestionInput,
  CreateQuestionInput,
  GenerateSpaceQuestionsOptions,
  GenerateSpaceQuestionsResult,
  QuestionAttemptResult,
  AssembleMockExamOptions,
  MockExamTypeStat,
  MockExamErrorDistribution,
  DetailedMockExamReport,
  DiagnosticKnowledgeAccuracy,
  DetailedDiagnosticResult,
  StartDiagnosticOutput,
  SubmitDiagnosticAnswerOutput
} from './exams-store';

export const onExamsChanged = examsChanged.subscribe;

type Store = typeof import('./exams-store');
const load = () => import('./exams-store');

export const listQuestions: Store['listQuestions'] = async (...args) =>
  (await load()).listQuestions(...args);

export const createQuestion: Store['createQuestion'] = async (...args) =>
  (await load()).createQuestion(...args);

export const deleteQuestion: Store['deleteQuestion'] = async (...args) =>
  (await load()).deleteQuestion(...args);

export const generateSpaceQuestions: Store['generateSpaceQuestions'] = async (...args) =>
  (await load()).generateSpaceQuestions(...args);

export const addWrongQuestion: Store['addWrongQuestion'] = async (...args) =>
  (await load()).addWrongQuestion(...args);

export const listWrongQuestions: Store['listWrongQuestions'] = async (...args) =>
  (await load()).listWrongQuestions(...args);

export const deleteWrongQuestion: Store['deleteWrongQuestion'] = async (...args) =>
  (await load()).deleteWrongQuestion(...args);

export const resolveWrongQuestion: Store['resolveWrongQuestion'] = async (...args) =>
  (await load()).resolveWrongQuestion(...args);

export const submitQuestionAttempt: Store['submitQuestionAttempt'] = async (...args) =>
  (await load()).submitQuestionAttempt(...args);

export const listExams: Store['listExams'] = async (...args) =>
  (await load()).listExams(...args);

export const getExam: Store['getExam'] = async (...args) =>
  (await load()).getExam(...args);

export const assembleMockExam: Store['assembleMockExam'] = async (...args) =>
  (await load()).assembleMockExam(...args);

export const startMockExam: Store['startMockExam'] = async (...args) =>
  (await load()).startMockExam(...args);

export const saveExamDraft: Store['saveExamDraft'] = async (...args) =>
  (await load()).saveExamDraft(...args);

export const submitMockExam: Store['submitMockExam'] = async (...args) =>
  (await load()).submitMockExam(...args);

export const startDiagnostic: Store['startDiagnostic'] = async (...args) =>
  (await load()).startDiagnostic(...args);

export const getDiagnosticSession: Store['getDiagnosticSession'] = async (...args) =>
  (await load()).getDiagnosticSession(...args);

export const listDiagnosticSessions: Store['listDiagnosticSessions'] = async (...args) =>
  (await load()).listDiagnosticSessions(...args);

export const submitDiagnosticAnswer: Store['submitDiagnosticAnswer'] = async (...args) =>
  (await load()).submitDiagnosticAnswer(...args);
