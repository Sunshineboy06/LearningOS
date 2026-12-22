import { aiConfigured } from '../ai';
import { getDataBackendStatus } from '../data-backend';
import { listLocalModels } from '../local-ai';
import type { AgentHostCapabilities, StudyPlanMutationTool, StudyTool } from '../types';
import { probeBrowserCapability } from './browser-bridge';

const ALL_STUDY_TOOLS: StudyTool[] = [
  'search',
  'inquiries',
  'search_notes',
  'save_note',
  'make_card',
  'outline',
  'exam_overview',
  'drill',
  'questions',
  'handoff_english_coach',
  'create_study_plan',
  'web_browse'
];

const ALL_PLAN_TOOLS: StudyPlanMutationTool[] = [
  'update_study_plan',
  'cancel_study_plan'
];

export async function getAgentHostCapabilities(): Promise<AgentHostCapabilities> {
  const [browserCap, backend, models] = await Promise.all([
    probeBrowserCapability(),
    getDataBackendStatus().catch(() => ({ kind: 'indexeddb' as const })),
    listLocalModels().catch(() => [])
  ]);

  const pronPack = models.find((m) => m.pack === 'pronunciation-en');
  return {
    aiConfigured: aiConfigured(),
    localDataService: backend.kind === 'local-service',
    pronunciationScoring: pronPack?.state === 'installed',
    controlledBrowser: browserCap,
    studyTools: [...ALL_STUDY_TOOLS],
    planTools: [...ALL_PLAN_TOOLS]
  };
}
