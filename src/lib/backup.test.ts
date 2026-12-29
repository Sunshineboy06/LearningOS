import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createArticle, getArticleBlob, getArticleReadability, onArticlesChanged } from './articles';
import {
  applyBackupRetention,
  BACKUP_SCHEMA_VERSION,
  createLocalBackupSnapshot,
  deleteBackupSnapshot,
  exportBackupJson,
  importBackupJson,
  listBackupSnapshots,
  previewBackupRetention,
  restoreBackupSnapshot
} from './backup';
import { db } from './db';

beforeEach(async () => {
  await Promise.all([
    db.backups.clear(),
    db.spaces.clear(),
    db.articleSummaries.clear(),
    db.articles.clear(),
    db.objects.clear(),
    db.materialBlobs.clear(),
    db.knowledgePoints.clear(),
    db.dictEnCache.clear(),
    db.chatFolders.clear(),
    db.chatSessions.clear()
  ]);
});

describe('local backup & retention policy (G3)', () => {
  it('exports with Base64 blobs, imports with automatic pre_restore snapshot and restores cleanly', async () => {
    const now = Date.now();
    await db.spaces.put({
      id: 'sp-1',
      name: '操作系统',
      category: 'programming',
      description: '进程与内存管理',
      status: 'active',
      isFavorite: true,
      createdAt: now,
      updatedAt: now
    });
    const rawBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]); // %PDF-1.7
    await db.materialBlobs.put({
      articleId: 'art-pdf',
      mimeType: 'application/pdf',
      data: rawBytes.buffer,
      size: rawBytes.byteLength,
      updatedAt: now,
      fileName: 'os.pdf'
    });

    const exported = await exportBackupJson({ includeBlobs: true });
    expect(exported.counts.spaces).toBe(1);
    expect(exported.counts.materialBlobs).toBe(1);
    expect(exported.sizeBytes).toBeGreaterThan(0);

    // Mutate current DB before importing.
    await db.spaces.clear();
    await db.materialBlobs.clear();
    await db.spaces.put({
      id: 'sp-temp',
      name: '临时数据',
      category: 'general',
      description: '',
      status: 'active',
      isFavorite: false,
      createdAt: now + 1000,
      updatedAt: now + 1000
    });

    const imported = await importBackupJson(exported.json, { mode: 'replace' });
    expect(imported.safetySnapshotId).toBeTruthy();
    expect(imported.restoredCounts.spaces).toBe(1);
    expect(imported.restoredCounts.materialBlobs).toBe(1);

    const restoredSpace = await db.spaces.get('sp-1');
    expect(restoredSpace?.name).toBe('操作系统');
    expect(await db.spaces.get('sp-temp')).toBeUndefined();

    const restoredBlob = await getArticleBlob('art-pdf');
    expect(restoredBlob?.fileName).toBe('os.pdf');
    expect(Array.from(new Uint8Array(restoredBlob!.data))).toEqual(Array.from(rawBytes));

    // Verify pre_restore safety snapshot exists and can restore the previous state back!
    const snapshots = await listBackupSnapshots();
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].reason).toBe('pre_restore');

    await restoreBackupSnapshot(imported.safetySnapshotId!, { mode: 'replace' });
    expect((await db.spaces.get('sp-temp'))?.name).toBe('临时数据');
    expect(await db.spaces.get('sp-1')).toBeUndefined();
    expect((await listBackupSnapshots())).toHaveLength(2);
  });

  it('drops just the largest file when the other original fits, including Base64 padding', async () => {
    await db.materialBlobs.bulkPut([
      { articleId: 'big', fileName: 'big.pdf', data: { $blob: 'b'.repeat(64) },
        size: 374_999_997, mimeType: 'application/pdf', updatedAt: 1 },
      { articleId: 'small', data: new Uint8Array([1, 2, 3, 4]).buffer, size: 4,
        mimeType: 'application/pdf', updatedAt: 1 }
    ]);
    const result = await exportBackupJson({ includeBlobs: true });
    expect(result.skippedOriginals).toEqual([{ articleId: 'big', title: 'big.pdf', size: 374_999_997 }]);
    expect(result.counts.materialBlobs).toBe(1);
    expect(JSON.parse(result.json).tables.materialBlobs[0].dataBase64).toBe('AQIDBA==');
    expect(result.sizeBytes).toBe(new TextEncoder().encode(result.json).length);
  });

  it('skips the largest original across both tables and restores the rest', async () => {
    const scanned = await createArticle({ title: '扫描讲义', kind: 'pdf', blocks: [], hasBlob: true });
    const bytes = new Uint8Array(24577).fill(8);
    const large = 375_000_000;
    // Simulate service references. Neither oversized item should be fetched.
    const ref = { $blob: 'a'.repeat(64) };
    await db.materialBlobs.bulkPut([
      { articleId: scanned.id, data: ref, size: large, mimeType: 'application/pdf', updatedAt: 1 },
      { articleId: 'small', data: bytes.buffer, size: bytes.length, mimeType: 'application/pdf', updatedAt: 1 }
    ]);
    await db.objects.put({ sha256: 'a'.repeat(64), blob: ref, size: large - 2, mime: 'audio/wav', refCount: 1 });
    await db.objects.put({ sha256: 'b'.repeat(64), blob: ref, size: large, mime: 'audio/wav', refCount: 0 });
    const { sha256Hex } = await import('./study-utils');
    const sha256 = await sha256Hex(bytes.buffer);
    await db.objects.put({ sha256, blob: bytes.buffer, size: bytes.length, mime: 'audio/wav', refCount: 1 });

    const exported = await exportBackupJson({ includeBlobs: true });
    expect(exported.skippedOriginals).toEqual([
      { articleId: scanned.id, title: '扫描讲义', size: large },
      { title: '课堂原件（audio/wav）', size: large - 2 }
    ]);
    expect(exported.counts).toMatchObject({ materialBlobs: 1, objects: 1 });
    await db.objects.clear();
    await db.materialBlobs.clear();
    await importBackupJson(exported.json, { mode: 'replace', skipPreRestoreSnapshot: true });
    expect(await getArticleReadability(scanned.id)).toBe('missing-original');
    expect(new Uint8Array((await getArticleBlob('small'))!.data)).toEqual(bytes);
    expect((await db.objects.get(sha256))!.blob).toEqual(bytes.buffer);
  });

  it('supports manual snapshots, merge import and deletion', async () => {
    const now = Date.now();
    await db.spaces.put({
      id: 'sp-a',
      name: '空间 A',
      category: 'general',
      description: '',
      status: 'active',
      isFavorite: false,
      createdAt: now,
      updatedAt: now
    });
    const snap = await createLocalBackupSnapshot('手动快照 1');

    await db.spaces.clear();
    await db.spaces.put({
      id: 'sp-b',
      name: '空间 B',
      category: 'general',
      description: '',
      status: 'active',
      isFavorite: false,
      createdAt: now + 10,
      updatedAt: now + 10
    });

    await importBackupJson(snap.payload, { mode: 'merge' });
    const allSpaces = await db.spaces.toArray();
    expect(allSpaces.map((s) => s.id).sort()).toEqual(['sp-a', 'sp-b']);

    expect(await deleteBackupSnapshot(snap.id)).toBe(true);
    expect(await deleteBackupSnapshot('non-existent')).toBe(false);
  });

  it('enforces dual retention rule (>10 snapshots AND >30 days) while never pruning protected safety snapshots', async () => {
    const dayMs = 24 * 60 * 60 * 1000;
    const now = new Date(2026, 5, 1, 12, 0, 0).getTime();

    // 1. Create 1 protected pre_restore snapshot from 90 days ago (must NEVER be pruned).
    const protectedSnap = await createLocalBackupSnapshot('重要恢复前快照', {
      reason: 'pre_restore',
      createdAt: now - 90 * dayMs
    });

    // 2. Create 8 recent regular snapshots (within 10 days) and 4 old regular snapshots (40–60 days ago).
    // Total regular = 12. Latest 10 are kept (8 recent + 2 newest of the old ones); only the 2 oldest (>10th AND >30d) can be pruned!
    for (let i = 0; i < 8; i++) {
      await createLocalBackupSnapshot(`recent-${i}`, {
        reason: 'manual',
        createdAt: now - (i + 1) * dayMs
      });
    }
    const oldSnaps = [];
    for (let i = 0; i < 4; i++) {
      oldSnaps.push(
        await createLocalBackupSnapshot(`old-${i}`, {
          reason: 'auto',
          createdAt: now - (40 + i * 5) * dayMs
        })
      );
    }

    const preview = await previewBackupRetention({ keepCount: 10, keepDays: 30, now });
    expect(preview.totalCount).toBe(13);
    expect(preview.pruneIds).toHaveLength(2);
    expect(preview.pruneIds).not.toContain(protectedSnap.id);
    // old-2 (50d) and old-3 (55d) are beyond top 10 AND older than 30 days.
    expect(preview.pruneIds.sort()).toEqual([oldSnaps[2].id, oldSnaps[3].id].sort());
    expect(preview.keepCount).toBe(11);
    expect(preview.reclaimBytes).toBeGreaterThan(0);

    // Even if caller maliciously passes protectedSnap.id in pruneIds, applyBackupRetention refuses to delete it.
    const applied = await applyBackupRetention({
      keepCount: 10,
      keepDays: 30,
      now,
      pruneIds: [protectedSnap.id, ...preview.pruneIds]
    });
    expect(applied.deletedIds).toHaveLength(2);
    expect(applied.deletedIds).not.toContain(protectedSnap.id);
    expect(applied.remainingCount).toBe(11);
    expect(await db.backups.get(protectedSnap.id)).toBeDefined();
  });

  it('keeps snapshots exceeding keepCount when they are all within 30 days', async () => {
    const dayMs = 24 * 60 * 60 * 1000;
    const now = new Date(2026, 5, 1, 12, 0, 0).getTime();

    for (let i = 0; i < 15; i++) {
      await createLocalBackupSnapshot(`fresh-${i}`, {
        reason: 'manual',
        createdAt: now - (i + 1) * dayMs
      });
    }

    const preview = await previewBackupRetention({ keepCount: 10, keepDays: 30, now });
    expect(preview.pruneIds).toHaveLength(0);
    expect(preview.keepCount).toBe(15);
  });

  it('skips corrupted Base64 blob entries safely without aborting import and notifies articles signal', async () => {
    const now = Date.now();
    const articlesSpy = vi.fn();
    const unsub = onArticlesChanged(articlesSpy);

    const payload = JSON.stringify({
      format: 'learningos-backup',
      schemaVersion: 6,
      exportedAt: now,
      includeBlobs: true,
      counts: { spaces: 1, materialBlobs: 1 },
      tables: {
        spaces: [
          {
            id: 'sp-ok',
            name: '正常空间',
            category: 'general',
            description: '',
            status: 'active',
            isFavorite: false,
            createdAt: now,
            updatedAt: now
          }
        ],
        materialBlobs: [
          {
            articleId: 'art-corrupt',
            mimeType: 'application/pdf',
            dataBase64: '!!!not-valid-base64###',
            size: 10,
            updatedAt: now
          }
        ]
      }
    });

    const result = await importBackupJson(payload, { mode: 'replace' });
    expect(result.restoredCounts.spaces).toBe(1);
    expect(result.restoredCounts.materialBlobs).toBe(0);
    expect(result.restoredCounts.dictEnCache).toBe(0);
    expect((await db.spaces.get('sp-ok'))?.name).toBe('正常空间');
    expect(articlesSpy).toHaveBeenCalled();
    unsub();
  });

  it('includes dictEnCache records in backup export and import', async () => {
    const now = 1_700_000_000_000;
    const record = {
      word: 'serendipity',
      enSenses: [{ pos: '', meaning: 'finding something good by accident' }],
      source: 'ai' as const,
      model: 'test-model',
      updatedAt: now
    };
    await db.dictEnCache.put(record);

    const exported = await exportBackupJson();
    expect(exported.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(exported.schemaVersion).toBe(11);
    expect(exported.counts.dictEnCache).toBe(1);
    const parsed = JSON.parse(exported.json) as { tables: { dictEnCache: unknown[] } };
    expect(parsed.tables.dictEnCache).toEqual([record]);

    await db.dictEnCache.clear();
    const imported = await importBackupJson(exported.json, {
      mode: 'replace',
      skipPreRestoreSnapshot: true
    });
    expect(imported.restoredCounts.dictEnCache).toBe(1);
    expect(await db.dictEnCache.get('serendipity')).toEqual(record);

    // Merge mode keeps both existing and imported cache entries.
    await db.dictEnCache.put({
      word: 'local-only',
      enSenses: [{ pos: '', meaning: 'kept during merge' }],
      source: 'ai',
      updatedAt: now + 1
    });
    const merged = await importBackupJson(exported.json, { mode: 'merge', skipPreRestoreSnapshot: true });
    expect(merged.restoredCounts.dictEnCache).toBe(1);
    expect((await db.dictEnCache.toArray()).map((entry) => entry.word).sort()).toEqual([
      'local-only',
      'serendipity'
    ]);
  });

  it('exports and restores chatFolders and still accepts v10 backups without them', async () => {
    const now = 1_700_000_000_000;
    const folder = { id: 'folder-1', name: '期末复习', createdAt: now, updatedAt: now };
    await db.chatFolders.put(folder);
    await db.chatSessions.put({
      id: 'session-1',
      title: '极限复习',
      origin: 'ice',
      createdAt: now,
      updatedAt: now,
      folderId: folder.id
    });

    const exported = await exportBackupJson();
    expect(exported.counts.chatFolders).toBe(1);
    const parsed = JSON.parse(exported.json) as { tables: { chatFolders: unknown[] } };
    expect(parsed.tables.chatFolders).toEqual([folder]);

    await db.chatFolders.clear();
    const imported = await importBackupJson(exported.json, {
      mode: 'replace',
      skipPreRestoreSnapshot: true
    });
    expect(imported.restoredCounts.chatFolders).toBe(1);
    expect(await db.chatFolders.get('folder-1')).toEqual(folder);
    expect((await db.chatSessions.get('session-1'))?.folderId).toBe('folder-1');

    // Legacy v10 backups exported before chatFolders existed are still accepted.
    const legacy = JSON.parse(exported.json) as {
      schemaVersion: number;
      counts: Record<string, number>;
      tables: Record<string, unknown[]>;
    };
    legacy.schemaVersion = 10;
    delete legacy.counts.chatFolders;
    delete legacy.tables.chatFolders;
    const legacyImported = await importBackupJson(JSON.stringify(legacy), {
      mode: 'merge',
      skipPreRestoreSnapshot: true
    });
    expect(legacyImported.restoredCounts.chatFolders).toBe(0);
    expect(await db.chatFolders.get('folder-1')).toEqual(folder);
  });
});
