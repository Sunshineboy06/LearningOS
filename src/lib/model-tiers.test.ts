import { expect, it } from 'vitest';
import { mockAI } from './study-fixture';
import { saveAiProvider } from './ai-providers';
import { streamComplete } from './ai';
import { setModelTiers } from './model-tiers';
import { db } from './db';

it('selects a tier unless a provider was explicitly chosen', async () => {
  const calls = mockAI('ok');
  const p = saveAiProvider({ baseUrl: 'https://second.test/v1', apiKey: 'test-key', model: 'mini' });
  setModelTiers({ light: p.id, lightModel: 'fast' });
  await streamComplete(p, [], { tier: 'light' });
  await streamComplete(p, [], { tier: 'light', providerId: p.id });
  expect(calls.map(c => c.model)).toEqual(['fast','mini']);
  expect(await db.aiUsageLogs.count()).toBe(2);
});