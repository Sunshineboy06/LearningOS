import { beforeEach, expect, it, vi } from 'vitest';
import { greetingEnabled, greetingPeriod, initialGreeting, nickname, saveNickname, setGreetingEnabled } from './greeting';

const fake = vi.hoisted(() => vi.fn());
vi.mock('../lib', () => ({
  getAiSettings: () => ({ apiKey: 'test' }),
  isProviderUsable: () => true,
  resolveAiProvider: () => null,
  streamComplete: fake
}));

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
  fake.mockReset();
});

it('resolves all five time boundaries', () => {
  expect([4,5,10,11,12,13,17,18,22,23].map(greetingPeriod)).toEqual(
    ['夜深了','早上好','早上好','中午好','中午好','下午好','下午好','晚上好','晚上好','夜深了']);
});

it('defaults the nickname to ice until the user changes it', () => {
  expect(nickname()).toBe('ice');
  expect(saveNickname('   ')).toBe('ice');
  expect(nickname()).toBe('ice');
  expect(saveNickname('小雨')).toBe('小雨');
  expect(nickname()).toBe('小雨');
});

it('uses a cache only for the same local day and nickname', () => {
  expect(greetingEnabled()).toBe(true);
  saveNickname('  小田  ');
  expect(nickname()).toBe('小田');
  localStorage.setItem('lo.greeting.last', JSON.stringify({ day:'today', name:'小田', line:'缓存' }));
  expect(initialGreeting('today','早上好')).toBe('缓存');
  expect(initialGreeting('tomorrow','早上好')).not.toBe('缓存');
  saveNickname('   ');
  expect(initialGreeting('today','早上好')).not.toBe('缓存');
});

const summary = { day:'today', name:'ice', period:'早上好', weekday:'周五', due:2 };
it('shares a single light request and caches only cleaned short text', async () => {
  const { generateGreeting } = await import('./generateGreeting');
  fake.mockResolvedValue('“早\n安！”' + '读'.repeat(80));
  const line = await generateGreeting(summary);
  expect(line).toBe('早安！' + '读'.repeat(57));
  expect(await generateGreeting(summary)).toBe(line);
  expect(fake).toHaveBeenCalledTimes(1);
  expect(fake.mock.calls[0][2]).toMatchObject({tier:'light', maxTokens:80, temperature:0.9, feature:'other'});
  expect(initialGreeting('today','早上好')).toBe(line);
});

it('stays local when disabled or the AI rejects the request', async () => {
  const { generateGreeting } = await import('./generateGreeting');
  setGreetingEnabled(false);
  expect(generateGreeting(summary)).toBeUndefined();
  expect(fake).not.toHaveBeenCalled();
  setGreetingEnabled(true);
  fake.mockRejectedValue(new Error('budget'));
  expect(await generateGreeting(summary)).toBeUndefined();
  expect(localStorage.getItem('lo.greeting.last')).toBeNull();
});
