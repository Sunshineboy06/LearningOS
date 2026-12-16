import type { TodayDigest } from './types';


export async function getTodayDigest(now = new Date()): Promise<TodayDigest> {
  return (await import('./today-store')).getTodayDigest(now);
}
