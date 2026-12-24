import { selectMemoriesForPrompt } from '../memory';

/** Shared learner-memory block for English Coach AI calls (global memories only). */
export async function coachMemoryContext(query: string, budget = 800): Promise<string> {
  try {
    return await selectMemoriesForPrompt(query, null, { budget, maxItems: 10 });
  } catch {
    return '';
  }
}
