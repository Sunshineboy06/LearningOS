import Dexie from 'dexie';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { accountAvailable, changePassword, deleteAccount, getCurrentUser, getSyncStatus, login,
  logout, onAccountChanged, register, syncNow } from './account';
import { complete } from './ai';
import { createArticle, getArticle } from './articles';
import { db, DEVICE_KEY } from './db';
import { dueWords, reviewWord } from './review';
import { getDailyGoal, getHomeStats, logReading, onStatsChanged, setDailyGoal } from './stats';
import { accountKey, type SyncBatch, type SyncRecord } from './sync-types';
import type { DictEntry, SavedWord } from './types';
import { getSavedWord, listSavedWords, onWordsChanged, saveWord, unsaveWord } from './words';

const originalFetch = globalThis.fetch;
const account = { username: 'fixture', createdAt: 100 };
const liveAccount = () => ({ ...account, mustChangePassword: false });
const good = (data: unknown) => Response.json({ ok: true, data });
const bad = (status: number, code: string, message: string) => Response.json({ ok: false, error: { code, message } }, { status });
const emptyPage = (cursor: number) => ({ records: [], cursor, hasMore: false });
const fixtureEntry = (word: string): DictEntry => ({ word, forms: [word], senses: [], tags: [], collins: 0, oxford: false });
const context = { articleId: 'a', articleTitle: 'Article', sentence: 'Fixture text.' };
const baseSrs: SavedWord['srs'] = { due: 1000, stability: 1, difficulty: 4, elapsedDays: 0,
  scheduledDays: 0, reps: 1, lapses: 0, state: 1, lastReview: 300 };
const saved = (word: string): SavedWord => ({
  word, entry: fixtureEntry(word), contexts: [{ ...context, addedAt: 200 }], savedAt: 100, srs: baseSrs
});
const createdArticle = () => createArticle({ title: 'Article', kind: 'text', blocks: [{ type: 'p', text: 'A quiet garden has a blue door.' }] });

let requests: { url: string; init?: RequestInit }[];
let pushes: SyncBatch[];
let me: () => Response;
let loginReply: () => Response;
let submit: (batch: SyncBatch) => Response | Promise<Response>;
let pull: (since: number) => Response | Promise<Response>;
let online: boolean;

beforeEach(async () => {
  await db.delete({ disableAutoOpen: false });
  localStorage.clear();
  requests = [];
  pushes = [];
  me = () => good({ user: liveAccount() });
  loginReply = () => good({ user: liveAccount() });
  submit = () => good({ applied: 1, ignored: 0, cursor: 400 });
  pull = (since) => good(emptyPage(since));
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/dict/')) return originalFetch(input, init);
    requests.push({ url, init });
    if (url === './api/health') return good({ version: 'fixture', time: Date.now() });
    if (url === './api/auth/me') return me();
    if (url === './api/auth/login' || url === './api/auth/register') return loginReply();
    if (url === './api/auth/logout' || url === './api/auth/delete' || url === './api/auth/password') return good({});
    if (url === './api/sync') {
      const batch = JSON.parse(String(init?.body)) as SyncBatch;
      pushes.push(batch);
      return submit(batch);
    }
    if (url.startsWith('./api/sync?')) return pull(Number(new URL(url, document.baseURI).searchParams.get('since')));
    throw new TypeError('Fixture rejected a network request');
  }));
});

afterEach(async () => {
  if (await getCurrentUser()) await logout({ keepLocalData: true });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function signIn() {
  await login(account.username, 'fixture-password');
  expect((await syncNow()).phase).toBe('idle');
}

it('caches health for the page and marks mutations with the client header', async () => {
  expect(await Promise.all([accountAvailable(), accountAvailable()])).toEqual([true, true]);
  expect(requests.filter(({ url }) => url === './api/health')).toHaveLength(1);
  await register(account.username, 'fixture-password', true);
  await syncNow();
  const request = requests.find(({ url }) => url === './api/auth/register')!;
  expect(request.init).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: { 'X-LO-Client': '1' } });
  expect(JSON.parse(String(request.init?.body))).toEqual({ username: account.username, password: 'fixture-password', agreePrivacy: true });
});

it('preserves all v3 stores, FSRS, the legacy preference and daily totals through v5', async () => {
  const v3 = new Dexie(db.name);
  v3.version(3).stores({
    articles: 'id', articleSummaries: 'id, createdAt', words: 'word, savedAt, srs.due', metadata: 'key',
    readingRecords: '[date+articleId], articleId', readingDays: 'date', translations: '[source+engine], lastUsed'
  });
  const date = '2026-03-11';
  const contents = {
    articles: { id: 'a', blocks: [{ type: 'p', text: 'Text saved on v3.' }] },
    articleSummaries: { id: 'a', title: 'Saved on v3', kind: 'text', wordCount: 4, progress: 0.5, createdAt: 50, updatedAt: 60 },
    words: { ...saved('memory'), srs: { ...baseSrs, learningSteps: 1 } },
    metadata: { key: 'sample-seeded' },
    readingRecords: { date, articleId: 'a', words: 3 },
    readingDays: { date, words: 3 },
    translations: { source: 'Text saved on v3.', text: '译文', engine: 'browser', notes: [], lastUsed: 400 }
  };
  await v3.open();
  try {
    for (const [table, row] of Object.entries(contents)) await v3.table(table).add(row);
  } finally { v3.close(); }
  localStorage.setItem('lo.dailyGoal', '875');
  await db.open();
  expect(db.verno).toBe(11);
  for (const [table, row] of Object.entries(contents)) expect(await db.table(table).toArray()).toContainEqual(
    table === 'words' ? { ...row, lastMarkedAt: 200, updatedAt: baseSrs.lastReview } : row
  );
  expect(await getSavedWord('memory')).toEqual({...contents.words, lastMarkedAt:200});
  expect(getDailyGoal()).toBe(875);
  const deviceId = (await db.metadata.get(DEVICE_KEY))?.value;
  expect(deviceId).toMatch(/^[0-9a-f]{32}$/);
  expect(await db.deviceReadingDays.get([date, deviceId!])).toEqual({ date, deviceId, words: 3, updatedAt: 0 });
  db.close();
  await db.open();
  expect(await db.metadata.get(DEVICE_KEY)).toEqual({ key: DEVICE_KEY, value: deviceId });
});

it('hides tombstones from list, due and get, pushes only new versions, and restores newer saves', async () => {
  await signIn();
  await saveWord(fixtureEntry('memory'), context);
  await syncNow();
  await unsaveWord('MEMORY');
  expect(await listSavedWords()).toEqual([]);
  expect(await getSavedWord('memory')).toBeUndefined();
  expect(await dueWords()).toEqual([]);
  await syncNow();
  const [created, tombstone] = pushes.map(({ records }) => records[0]);
  expect(created).toMatchObject({ kind: 'word', key: 'memory', deleted: false });
  expect(created.data).toMatchObject({ srs: { learningSteps: 0 } });
  expect(created.data).not.toHaveProperty('entry');
  expect(tombstone).toMatchObject({ kind: 'word', key: 'memory', deleted: true, data: null });
  expect(tombstone.updatedAt).toBeGreaterThan(created.updatedAt);
  await syncNow();
  expect(pushes).toHaveLength(2);
  await saveWord(fixtureEntry('memory'), context);
  await syncNow();
  expect(pushes[2].records[0].updatedAt).toBeGreaterThan(tombstone.updatedAt);
  expect(await db.wordTombstones.count()).toBe(0);
});

it('pushes then pulls pages, keeps equal and older local records and merges dictionary entries, day totals and preferences', async () => {
  const time = new Date(2026, 2, 11, 12).getTime();
  const { id } = await createdArticle();
  await logReading(id, 4, time);
  const device = (await db.metadata.get(DEVICE_KEY))!.value;
  await db.words.bulkAdd(['equal', 'older', 'erase'].map((word) => ({ ...saved(word), updatedAt: 20 })));
  const wordData = { contexts: [], savedAt: 150, srs: { ...baseSrs, due: 3333, learningSteps: 1 } };
  const legacyWordData = { ...wordData, srs: { ...baseSrs, due: baseSrs.lastReview! + 600_000 } };
  const first: SyncRecord[] = [
    { kind: 'word', key: 'equal', updatedAt: 20, deleted: true, data: null },
    { kind: 'word', key: 'older', updatedAt: 19, deleted: true, data: null },
    { kind: 'word', key: 'erase', updatedAt: 21, deleted: true, data: null },
    { kind: 'word', key: 'memory', updatedAt: 25, deleted: false, data: wordData },
    { kind: 'day', key: '2026-03-11:remote', updatedAt: 30, deleted: false, data: { words: 8 } }
  ];
  const second: SyncRecord[] = [
    { kind: 'word', key: 'zzzzquuxnotinlexicon', updatedAt: 30, deleted: false, data: legacyWordData },
    { kind: 'pref', key: 'dailyGoal', updatedAt: 30, deleted: false, data: { value: 550 } }
  ];
  pull = (since) => good(since === 0 ? { records: first, cursor: 5, hasMore: true }
    : since === 5 ? { records: second, cursor: 7, hasMore: false } : emptyPage(since));
  const wordsChanged = vi.fn();
  const statsChanged = vi.fn();
  const off1 = onWordsChanged(wordsChanged);
  const off2 = onStatsChanged(statsChanged);
  try {
    await signIn();
    expect(requests.filter(({ url }) => url.includes('/sync')).map(({ url }) => url)).toEqual([
      './api/sync', './api/sync?since=0&limit=500', './api/sync?since=5&limit=500'
    ]);
    expect(pushes[0].records.find(({ kind }) => kind === 'day')).toMatchObject({ key: '2026-03-11:' + device, data: { words: 4 } });
    expect((await getSavedWord('equal'))?.srs).toEqual(baseSrs);
    expect(await getSavedWord('older')).toBeDefined();
    expect(await getSavedWord('erase')).toBeUndefined();
    expect(await db.wordTombstones.get('erase')).toEqual({ word: 'erase', updatedAt: 21 });
    expect(await getSavedWord('memory')).toMatchObject({ srs: { due: 3333, learningSteps: 1 },
      entry: { senses: expect.arrayContaining([expect.any(Object)]) } });
    expect(await getSavedWord('zzzzquuxnotinlexicon')).toMatchObject({
      srs: { learningSteps: 1 }, entry: { word: 'zzzzquuxnotinlexicon', senses: [] }
    });
    expect(getDailyGoal()).toBe(550);
    expect((await getHomeStats(time)).todayWordsRead).toBe(12);
    expect(wordsChanged).toHaveBeenCalledTimes(2);
    expect(statsChanged).toHaveBeenCalledTimes(2);
    await syncNow();
    expect(pushes).toHaveLength(1);
    expect(requests.at(-1)?.url).toBe('./api/sync?since=7&limit=500');
  } finally { off1(); off2(); }
});

it('reuses the persisted request ID and exact payload after a lost response, then uploads edits made during retry', async () => {
  await signIn();
  await saveWord(fixtureEntry('sleep'), context);
  submit = () => { throw new TypeError('response lost'); };
  expect(await syncNow()).toMatchObject({ phase: 'error', pending: 1, error: '无法连接账号服务，请检查网络后重试' });
  expect((await db.syncCheckpoints.get(accountKey(account)))?.batch).toEqual(pushes[0]);
  db.close();
  await db.open();
  await saveWord(fixtureEntry('sleep'), { ...context, sentence: 'Second example.' });
  submit = () => good({ applied: 1, ignored: 0, cursor: 0 });
  expect(await syncNow()).toMatchObject({ phase: 'idle', pending: 0 });
  expect(pushes[1]).toEqual(pushes[0]);
  expect(pushes[2].requestId).not.toBe(pushes[0].requestId);
  expect(pushes[2].records[0].data).toMatchObject({ contexts: [{ sentence: 'Second example.' }, { sentence: 'Fixture text.' }] });
});

it('splits by count and UTF-8 bytes and coalesces concurrent sync requests', async () => {
  await signIn();
  await db.words.bulkAdd(Array.from({ length: 515 }, (_, i) => saved('word-' + i)));
  await db.words.bulkAdd(Array.from({ length: 90 }, (_, i) => {
    const word = saved('large-' + i);
    word.contexts[0].sentence = '中'.repeat(4500);
    return word;
  }));
  const [one, two] = await Promise.all([syncNow(), syncNow()]);
  expect(one).toEqual(two);
  expect(one).toMatchObject({ phase: 'idle', pending: 0 });
  expect(pushes).toHaveLength(3);
  expect(pushes.flatMap(({ records }) => records)).toHaveLength(605);
  expect(pushes.some(({ records }) => records.length === 500)).toBe(true);
  for (const batch of pushes) expect(new TextEncoder().encode(JSON.stringify(batch)).byteLength).toBeLessThanOrEqual(1024 * 1024);
});

it('reports offline pending work, resumes on reconnect and signs out on a server 401 without losing data', async () => {
  await signIn();
  const before = requests.length;
  online = false;
  await saveWord(fixtureEntry('memory'), context);
  expect(await syncNow()).toMatchObject({ phase: 'offline', pending: 1 });
  expect(requests).toHaveLength(before);
  submit = () => bad(429, 'rate_limited', '服务端限流提示');
  online = true;
  window.dispatchEvent(new Event('online'));
  expect(await syncNow()).toMatchObject({ phase: 'error', pending: 1, error: '服务端限流提示' });
  const events = vi.fn();
  const stop = onAccountChanged(events);
  try {
    me = () => bad(401, 'unauthenticated', '会话过期');
    expect(await syncNow()).toMatchObject({ phase: 'signed-out', pending: 0 });
    expect(events).toHaveBeenCalledWith(null);
    expect(await getSavedWord('memory')).toBeDefined();
    expect(await getCurrentUser()).toBeNull();
  } finally { stop(); }
});

it('uses the temporary-password flag directly and still handles a later server denial', async () => {
  loginReply = () => good({ user: { ...account, mustChangePassword: true } });
  await saveWord(fixtureEntry('memory'), context);
  expect(await login(account.username, 'temporary-password')).toMatchObject({ mustChangePassword: true });
  expect(await getCurrentUser()).toMatchObject({ mustChangePassword: true });
  expect(await syncNow()).toMatchObject({ phase: 'error', pending: 1, error: '请先修改临时密码' });
  expect(requests.some(({ url }) => url.startsWith('./api/sync'))).toBe(false);
  expect(pushes).toHaveLength(0);
  await changePassword('temporary-password', 'new-password');
  expect(await getCurrentUser()).toMatchObject({ mustChangePassword: false });
  expect(await syncNow()).toMatchObject({ phase: 'idle', pending: 0 });
  await saveWord(fixtureEntry('dictionary'), context);
  submit = () => bad(403, 'password_change_required', '必须改密才能同步');
  expect(await syncNow()).toMatchObject({ phase: 'error', pending: 1, error: '必须改密才能同步' });
  expect(await getCurrentUser()).toMatchObject({ mustChangePassword: true });
});

it('keeps or clears local learning on logout, keeps articles and settings, and retains local data after deletion', async () => {
  await signIn();
  const { id } = await createdArticle();
  await logReading(id, 3);
  await saveWord(fixtureEntry('memory'), context);
  await reviewWord('memory', 3);
  await syncNow();
  setDailyGoal(750);
  await logout({ keepLocalData: true });
  expect(await db.deviceReadingDays.count()).toBe(1);
  expect((await getSavedWord('memory'))?.srs.reps).toBe(1);
  await signIn();
  await logout({ keepLocalData: false });
  expect(await listSavedWords()).toEqual([]);
  expect(await db.readingRecords.count()).toBe(0);
  expect(await db.readingDays.count()).toBe(0);
  expect(await db.deviceReadingDays.count()).toBe(0);
  expect(await db.syncCheckpoints.count()).toBe(0);
  expect(await getArticle(id)).toBeDefined();
  expect(getDailyGoal()).toBe(750);
  await signIn();
  await saveWord(fixtureEntry('work'), context);
  await deleteAccount('fixture-password');
  expect(getSyncStatus()).toEqual({ phase: 'signed-out', pending: 0 });
  expect(await getSavedWord('work')).toBeDefined();
});

it('routes only eligible hosted AI requests through the authenticated relative API', async () => {
  const fixtureWindow = window as Window & { happyDOM?: { setURL(url: string): void } };
  const happyDOM = fixtureWindow.happyDOM!;
  const previous = location.href;
  happyDOM.setURL('https://fixture.example.test/app/');
  const ai = { preset: 'custom' as const, model: 'fixture', apiKey: 'placeholder-key', baseUrl: 'https://chat.intern-ai.org.cn/api/v1' };
  try {
    await expect(complete(ai, [], 10)).rejects.toMatchObject({ code: 'cors', message: expect.stringContaining('登录后可使用') });
    await signIn();
    await expect(complete(ai, [], 10)).rejects.toMatchObject({ code: 'cors' });
    expect(requests.at(-1)).toMatchObject({
      url: 'https://fixture.example.test/app/api/ai-proxy/chat.intern-ai.org.cn/api/v1/chat/completions',
      init: { credentials: 'same-origin', headers: { 'X-LO-Client': '1', Authorization: 'Bearer placeholder-key' } }
    });
    await expect(complete({ ...ai, baseUrl: 'https://example.test/v1' }, [], 10)).rejects.toMatchObject({ code: 'cors' });
    expect(requests.at(-1)?.url).toBe('https://example.test/v1/chat/completions');
    await logout({ keepLocalData: true });
  } finally { happyDOM.setURL(previous); }
});
