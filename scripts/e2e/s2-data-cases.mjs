import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { until } from './full-browser.mjs';
import { aiHost, fakeKey } from './s2-service.mjs';
import { offline, openRoute } from './s2-ui-cases.mjs';

const secret = 's2-data-fixture-password';
const identity = { username: 's2_pair', password: secret };
const open = async (page, origin, attach) => {
  await openRoute(page, origin);
  await page.wait('.shelf', 12000);
  await attach(page);
};

async function login(page, credentials = identity) {
  const user = await page.eval(({ username, password }) => window.s2.learning.login(username, password), credentials);
  assert.equal(user.mustChangePassword, false);
  assert.equal(user.username, credentials.username);
}

async function sync(page) {
  const status = await page.eval(() => window.s2.learning.syncNow());
  assert.equal(status.phase, 'idle', JSON.stringify(status));
  assert.equal(status.pending, 0);
  return status;
}

const snapshot = (page) => page.eval(async () => {
  const { db, learning } = window.s2;
  const words = (await db.words.toArray()).map(({ word, srs, updatedAt, contexts }) => ({ word, srs, updatedAt, contexts }));
  const today = (await learning.getHomeStats()).todayWordsRead;
  return { today, words };
});

async function readFixture(page, count) {
  return page.eval(async (count) => {
    const { learning } = window.s2;
    const article = await learning.createArticle({ kind: 'text', title: 'Local S2 reading fixture',
      blocks: [{ type: 'p', text: 'A quiet garden has a blue door and many lovely tall trees.' }] });
    await learning.logReading(article.id, count);
    return article.id;
  }, count);
}

async function editWord(page, sentence) {
  return page.eval(async (sentence) => {
    const { learning, db } = window.s2;
    const { entry } = await learning.lookup('memory');
    await learning.saveWord(entry, { articleId: 'conflict', articleTitle: 'Offline edit', sentence });
    return (await db.words.get('memory')).updatedAt;
  }, sentence);
}

async function seedV3(page, origin) {
  // Open a same-origin resource that never starts the app. Dexie 3's schema is IDB version 30.
  await page.navigate(origin + '/precache.json');
  await until(() => page.eval(() => location.pathname === '/precache.json'), '打开 v3 数据种子页');
  return page.eval(async () => {
    const today = new Date();
    const date = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
      .map((part) => String(part).padStart(2, '0')).join('-');
    const id = 'v3-article';
    const word = 'memory';
    const now = Date.now();
    const fixtures = {
      articles: { id, blocks: [{ type: 'p', text: 'This article predates synchronization.' }] },
      articleSummaries: { id, title: 'Saved with M5', kind: 'text', wordCount: 5, createdAt: now - 4000,
        updatedAt: now - 1000, progress: 0.65 },
      words: { word, entry: { word, senses: [], forms: [word], tags: [], collins: 0, oxford: false },
        contexts: [{ articleId: id, articleTitle: 'Saved with M5', sentence: 'An old memory.', addedAt: now - 3000 }],
        savedAt: now - 4000, srs: { due: now + 600000, stability: 2, difficulty: 5, elapsedDays: 0,
          scheduledDays: 0, reps: 2, lapses: 0, state: 1, lastReview: now - 2000, learningSteps: 1 } },
      metadata: { key: 'sample-seeded' },
      readingRecords: { date, articleId: id, words: 5 },
      readingDays: { date, words: 5 },
      translations: { source: 'A legacy entry.', engine: 'browser', text: '旧版缓存', notes: [], lastUsed: now - 1000 }
    };
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('learningos', 30);
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => {
        const db = request.result;
        const articleSummary = db.createObjectStore('articleSummaries', { keyPath: 'id' });
        articleSummary.createIndex('createdAt', 'createdAt');
        const words = db.createObjectStore('words', { keyPath: 'word' });
        words.createIndex('savedAt', 'savedAt');
        words.createIndex('srs.due', 'srs.due');
        db.createObjectStore('articles', { keyPath: 'id' });
        db.createObjectStore('metadata', { keyPath: 'key' });
        const records = db.createObjectStore('readingRecords', { keyPath: ['date', 'articleId'] });
        records.createIndex('articleId', 'articleId');
        db.createObjectStore('readingDays', { keyPath: 'date' });
        db.createObjectStore('translations', { keyPath: ['source', 'engine'] }).createIndex('lastUsed', 'lastUsed');
        for (const [table, value] of Object.entries(fixtures)) request.transaction.objectStore(table).add(value);
      };
      request.onsuccess = () => { request.result.close(); resolve(); };
    });
    localStorage.setItem('lo.dailyGoal', '850');
    return fixtures;
  });
}

async function exactly(page, user) {
  const records = await page.eval(async () => {
    let since = 0;
    const all = [];
    while (true) {
      const response = await fetch('./api/sync?limit=500&since=' + since);
      const envelope = await response.json();
      if (!envelope.ok) throw new Error('拉取测试账号数据失败');
      const { records, cursor, hasMore } = envelope.data;
      all.push(...records);
      if (!hasMore) return all;
      since = cursor;
    }
  });
  assert.equal((await page.eval(() => window.s2.learning.getCurrentUser())).username, user);
  return records;
}

export async function runData({ a, b, old, bulk, hosted, origin, hostedOrigin, attach, fixture, cases }) {
  const note = (id, detail) => { cases[id] = { status: '通过', detail }; console.log(id, '通过'); };
  await Promise.all([open(a, origin, attach), open(b, origin, attach)]);
  assert.equal(await b.eval(() => window.s2.learning.getCurrentUser()), null);
  const first = await a.eval(({ username, password }) => window.s2.learning.register(username, password, true), identity);
  assert.equal(first.mustChangePassword, false);
  await sync(a);
  const articleA = await readFixture(a, 12);
  await a.eval(async (articleId) => {
    const { learning } = window.s2;
    for (const word of ['memory', 'dictionary', 'garden', 'quiet', 'door']) {
      const { entry } = await learning.lookup(word);
      await learning.saveWord(entry, { articleId, articleTitle: 'A only', sentence: 'Remember the ' + word + '.' });
    }
    await learning.reviewWord('memory', 3);
    await learning.reviewWord('dictionary', 3);
    await learning.reviewWord('memory', 2);
  }, articleA);
  const statusA = await sync(a);
  const stateA = await snapshot(a);
  assert.equal(stateA.words.length, 5);
  assert.equal(stateA.words.filter(({ srs }) => srs.reps > 0).length, 2);
  assert.equal(stateA.words.find(({ word }) => word === 'memory').srs.learningSteps, 1);
  assert.equal(stateA.today, 12);
  await login(b);
  await sync(b);
  assert.deepEqual(await snapshot(b), stateA);
  await readFixture(b, 7);
  await sync(b);
  await sync(a);
  assert.deepEqual(await snapshot(a), { ...stateA, today: 19 });
  assert.deepEqual(await snapshot(b), { ...stateA, today: 19 });
  for (const page of [a, b]) await page.waitText('main', '19 / 1,000 词');
  assert.equal(await b.eval((id) => window.s2.learning.getArticle(id), articleA), undefined);
  note('V01', { savedWords: 5, reviewedWords: 2, lastSyncedAt: statusA.lastSyncedAt, reading: [12, 7, 19],
    due: stateA.words.filter(({ srs }) => srs.reps > 0).map(({ word, srs }) => ({ word, due: srs.due, learningSteps: srs.learningSteps })) });

  await Promise.all([offline(a, true), offline(b, true)]);
  const stampA = await editWord(a, 'Earlier offline change on A.');
  await sleep(40);
  const stampB = await editWord(b, 'Later offline change on B.');
  assert.ok(stampB > stampA);
  await offline(b, false);
  await sync(b);
  await offline(a, false);
  await sync(a);
  await sync(b);
  const merged = await snapshot(a);
  assert.equal(merged.words.find(({ word }) => word === 'memory').contexts[0].sentence, 'Later offline change on B.');
  assert.deepEqual(await snapshot(b), merged);
  note('V02', { stampA, stampB, uploadOrder: ['B', 'A'], winner: 'B' });

  await offline(a, true);
  const stale = await a.eval(() => window.s2.db.words.get('dictionary'));
  await b.eval(() => window.s2.learning.unsaveWord('dictionary'));
  await sync(b);
  await offline(a, false);
  await sync(a);
  assert.equal(await a.eval(() => window.s2.learning.getSavedWord('dictionary')), undefined);
  // Retry the older visible version through the same signed-in protocol after the tombstone.
  const replay = await a.eval(async ({ contexts, savedAt, srs, updatedAt }) => {
    const response = await fetch('./api/sync', { method: 'POST',
      headers: { 'X-LO-Client': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId: crypto.randomUUID(), records: [
        { kind: 'word', key: 'dictionary', deleted: false, updatedAt, data: { contexts, savedAt, srs } }
      ] }) });
    return (await response.json()).data;
  }, stale);
  assert.equal(replay.ignored, 1);
  for (const page of [a, b]) {
    await sync(page);
    assert.equal(await page.eval(() => window.s2.learning.getSavedWord('dictionary')), undefined);
  }
  assert.equal((await exactly(b, identity.username)).find(({ key }) => key === 'dictionary').deleted, true);
  note('V03', { rejectedStaleReplay: replay.ignored, tombstone: true });

  const legacy = await seedV3(old, origin);
  await open(old, origin, attach);
  const migrated = await old.eval(async (legacy) => {
    const { db, learning } = window.s2;
    const records = {};
    for (const [table, row] of Object.entries(legacy)) {
      const key = table === 'words' ? row.word : table === 'metadata' ? row.key : table === 'readingDays' ? row.date
        : table === 'readingRecords' ? [row.date, row.articleId]
          : table === 'translations' ? [row.source, row.engine] : row.id;
      records[table] = await db.table(table).get(key);
    }
    return { records, version: db.verno, goal: learning.getDailyGoal() };
  }, legacy);
  assert.deepEqual(migrated, { version: 4, goal: 850, records: { ...legacy,
    words: { ...legacy.words, updatedAt: legacy.words.srs.lastReview } } });
  const legacyUser = { username: 's2_m5_upgrade', password: secret };
  const seededUser = await fetch(fixture.origin + '/app/api/auth/register', {
    method: 'POST', headers: { 'X-LO-Client': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...legacyUser, agreePrivacy: true })
  });
  assert.equal(seededUser.status, 200);
  await login(old, legacyUser);
  await sync(old);
  const uploaded = await exactly(old, legacyUser.username);
  assert.deepEqual(uploaded.map(({ kind }) => kind).sort(), ['day', 'pref', 'word']);
  assert.equal(uploaded.find(({ kind }) => kind === 'word').data.srs.learningSteps, 1);
  assert.equal(uploaded.find(({ kind }) => kind === 'day').data.words, 5);
  assert.equal(uploaded.find(({ kind }) => kind === 'pref').data.value, 850);
  note('V04', { retainedStores: Object.keys(legacy), version: migrated.version, uploaded: uploaded.map(({ kind }) => kind) });

  await open(bulk, origin, attach);
  const batchUser = { username: 's2_batch_resume', password: secret };
  await bulk.eval(async ({ username, password }) => {
    const { db, learning } = window.s2;
    await learning.register(username, password, true);
    await learning.syncNow();
    const now = Date.now();
    await db.words.bulkAdd(Array.from({ length: 523 }, (_, index) => {
      const word = 's2bulk_' + String(index).padStart(3, '0');
      return { word, entry: { word, senses: [], forms: [word], tags: [], collins: 0, oxford: false }, contexts: [],
        savedAt: now, srs: { due: now, stability: 0, difficulty: 0, elapsedDays: 0, scheduledDays: 0,
          reps: 0, lapses: 0, state: 0, learningSteps: 0 } };
    }));
    const fetch = window.fetch;
    window.s2Batches = [];
    let interrupt = true;
    window.fetch = async (url, init) => {
      const response = await fetch(url, init);
      if (String(url) !== './api/sync' || init?.method !== 'POST') return response;
      const { requestId, records } = JSON.parse(init.body);
      const receipt = (await response.clone().json()).data;
      window.s2Batches.push({ requestId, status: response.status, length: records.length, receipt, body: init.body });
      if (!interrupt) return response;
      interrupt = false;
      // The write has reached SQLite. Cut the browser link before delivering its response to the sync engine.
      await new Promise((_, reject) => addEventListener('offline', () => reject(new TypeError('测试断网')), { once: true }));
    };
    void learning.syncNow();
  }, batchUser);
  await until(() => bulk.eval(() => window.s2Batches.length === 1), '首批已由服务端写入', 14000);
  await offline(bulk, true);
  await until(() => bulk.eval(() => window.s2.learning.getSyncStatus().phase === 'offline'), '待重试批次进入离线状态');
  assert.equal((await fixture.inspect(batchUser.username)).active_words, 500);
  const persisted = await bulk.eval(async () => (await window.s2.db.syncCheckpoints.toArray())[0].batch.records.length);
  assert.equal(persisted, 500);
  await offline(bulk, false);
  await until(() => bulk.eval(() => {
    const status = window.s2.learning.getSyncStatus();
    return window.s2Batches.length >= 3 && status.phase === 'idle' && status.pending === 0;
  }), '恢复联网后自动补传', 20000);
  const sends = await bulk.eval(() => {
    const [initial, retry] = window.s2Batches;
    return { sameBody: initial.body === retry.body,
      batches: window.s2Batches.map(({ body: _body, ...batch }) => batch) };
  });
  assert.equal(sends.sameBody, true);
  assert.deepEqual(sends.batches.map(({ length }) => length), [500, 500, 23]);
  assert.deepEqual(sends.batches.map(({ status }) => status), [200, 200, 200]);
  assert.equal(sends.batches[0].requestId, sends.batches[1].requestId);
  assert.deepEqual(sends.batches[0].receipt, sends.batches[1].receipt);
  const final = await exactly(bulk, batchUser.username);
  assert.equal(final.length, 523);
  assert.equal(new Set(final.map(({ key }) => key)).size, 523);
  assert.deepEqual(final.map(({ key }) => key).sort(), Array.from({ length: 523 }, (_, i) => 's2bulk_' + String(i).padStart(3, '0')));
  assert.equal(await bulk.eval(() => window.s2.db.words.count()), 523);
  const counts = await fixture.inspect(batchUser.username);
  assert.equal(counts.sync_receipts, 2);
  note('V05', { persisted, sameBody: sends.sameBody, batches: sends.batches, activeWords: counts.active_words });

  for (const page of hosted) {
    await page.send('Network.setBlockedURLs', { urls: ['https://' + aiHost + '/*'] });
    await open(page, hostedOrigin, attach);
    const call = () => page.eval(async ({ aiHost, fakeKey }) => {
      const { complete } = window.s2;
      try {
        return { content: await complete({ baseUrl: 'https://' + aiHost + '/api/v1', model: 'local-fixture', apiKey: fakeKey },
          [{ role: 'user', content: 'test fixture' }], 10) };
      } catch (error) { return { message: error.message, code: error.code }; }
    }, { aiHost, fakeKey });
    const size = fixture.requests.length;
    assert.match((await call()).message, /登录后可使用/);
    assert.equal(fixture.requests.length, size);
    await login(page);
    const path = '/api/ai-proxy/' + aiHost + '/api/v1/chat/completions';
    await page.eval(() => {
      const fetch = window.fetch;
      window.fetch = (url, init) => {
        if (String(url).includes('/api/ai-proxy/')) window.s2AiPath = new URL(url, location.href).pathname;
        return fetch(url, init);
      };
    });
    assert.deepEqual(await call(), { content: '本机模拟上游响应' });
    assert.equal(await page.eval(() => window.s2AiPath), path);
    assert.deepEqual(fixture.requests.at(-1), {
      path: '/api/v1/chat/completions', model: 'local-fixture', fixtureKey: true, forwardedClientHeaders: []
    });
  }
  note('V06', { hostedOrigin, browsers: hosted.length, upstream: fixture.requests });
}
