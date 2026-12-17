import type { BlindSpotInsight, GrowthStory, InsightReadiness, InsightStatus } from './types';
import { insightsChanged as changed } from './events';

export const onInsightsChanged = changed.subscribe;
export const INSIGHT_MIN_EVIDENCE = 12;

export async function insightReadiness(): Promise<InsightReadiness> {
  return (await import('./insights-store')).insightReadiness();
}

export async function generateInsights(signal?: AbortSignal): Promise<BlindSpotInsight[]> {
  return (await import('./insights-store')).generateInsights(signal);
}

export async function listInsights(status?: InsightStatus | { spaceId?: string }): Promise<BlindSpotInsight[]> {
  return (await import('./insights-store')).listInsights(status);
}

export async function setInsightStatus(id: string, status: InsightStatus): Promise<BlindSpotInsight | undefined> {
  return (await import('./insights-store')).setInsightStatus(id, status);
}

export async function getGrowthStories(limit = 10, filter?: { spaceId?: string }): Promise<GrowthStory[]> {
  return (await import('./insights-store')).getGrowthStories(limit, filter);
}
