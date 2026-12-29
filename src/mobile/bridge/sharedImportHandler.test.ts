import { describe, expect, it, vi } from 'vitest';
import {
  BOARD_UPLOAD_QUEUE_KEY,
  createSharedImportHandler,
  type SharedFileRecord,
  type SharedImportHandlerOptions,
  type StorageLike
} from './sharedImportHandler';

function memoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    }
  };
}

function makeFetchMock() {
  return vi.fn(async (url: string) => {
    const name = url.split('/').pop() ?? 'file.jpg';
    const type = name.toLowerCase().endsWith('.pdf')
      ? 'application/pdf'
      : name.toLowerCase().endsWith('.png')
        ? 'image/png'
        : 'image/jpeg';
    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type });
    return {
      ok: true,
      status: 200,
      blob: async () => blob
    } as unknown as Response;
  });
}

function makeToast() {
  return {
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn()
  };
}

function makeOptions(overrides: Partial<SharedImportHandlerOptions> = {}) {
  const toast = makeToast();
  const addLessonAssets = vi.fn(async () => ({ added: [], duplicates: [] }));
  const importFile = vi.fn(async () => ({ id: 'article-1', title: '导入成功' }));
  const sendFileToCompanion = vi.fn(async () => ({ articleId: 'article-1', title: '板书' }));
  const options: SharedImportHandlerOptions = {
    fetch: makeFetchMock(),
    addLessonAssets,
    importFile,
    sendFileToCompanion,
    isCompanionOnline: vi.fn(() => true),
    toast,
    storage: memoryStorage(),
    now: () => 1_700_000_000_000,
    ...overrides
  };
  return { options, toast, addLessonAssets, importFile, sendFileToCompanion };
}

describe('sharedImportHandler · 系统分享接收', () => {
  it('多图分享：逐张导入当前课堂资产并确认，汇总提示 toast', async () => {
    const records: SharedFileRecord[] = [
      {
        id: 'shared-1',
        name: '板书一.jpg',
        localUrl: 'https://appassets.learningos.local/imports/shared-1.jpg',
        mimeType: 'image/jpeg'
      },
      {
        id: 'shared-2',
        name: '板书二.png',
        localUrl: 'https://appassets.learningos.local/imports/shared-2.png',
        mimeType: 'image/png'
      }
    ];
    const acked: string[] = [];
    const { options, toast, addLessonAssets, importFile } = makeOptions({
      native: {
        getPendingSharedFiles: () => records,
        acknowledgeSharedFile: (id) => {
          acked.push(id);
        }
      }
    });
    const handler = createSharedImportHandler(options);

    const summary = await handler.processPendingSharedFiles({ lessonId: 'lesson-1' });

    expect(summary).toMatchObject({ imported: 2, skipped: 0, failed: 0 });
    expect(addLessonAssets).toHaveBeenCalledTimes(2);
    const firstCall = addLessonAssets.mock.calls[0] as unknown as [string, File[]];
    const secondCall = addLessonAssets.mock.calls[1] as unknown as [string, File[]];
    expect(firstCall[0]).toBe('lesson-1');
    expect(firstCall[1][0]).toBeInstanceOf(File);
    expect(firstCall[1][0].name).toBe('板书一.jpg');
    expect(firstCall[1][0].type).toBe('image/jpeg');
    expect(secondCall[1][0].name).toBe('板书二.png');
    expect(secondCall[1][0].type).toBe('image/png');
    expect(importFile).not.toHaveBeenCalled();
    expect(acked).toEqual(['shared-1', 'shared-2']);
    expect(toast.success).toHaveBeenCalledWith('已导入 2 份资料');
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('去重确认：同一批重复 id 只导入一次，重复事件不二次导入也不重复 acknowledge', async () => {
    const records: SharedFileRecord[] = [
      {
        id: 'dup-1',
        name: '重复一.jpg',
        localUrl: 'https://appassets.learningos.local/imports/dup-1.jpg',
        mimeType: 'image/jpeg'
      },
      {
        id: 'dup-1',
        name: '重复一副本.jpg',
        localUrl: 'https://appassets.learningos.local/imports/dup-1.jpg',
        mimeType: 'image/jpeg'
      },
      {
        id: 'dup-2',
        name: '不同图片.jpg',
        localUrl: 'https://appassets.learningos.local/imports/dup-2.jpg',
        mimeType: 'image/jpeg'
      }
    ];
    const acked: string[] = [];
    const fetchMock = makeFetchMock();
    const { options, toast, addLessonAssets } = makeOptions({
      fetch: fetchMock,
      native: {
        getPendingSharedFilesJson: () => JSON.stringify(records),
        acknowledgeSharedFile: (id) => {
          acked.push(id);
        }
      }
    });
    const handler = createSharedImportHandler(options);

    const first = await handler.processPendingSharedFiles({ lessonId: 'lesson-1' });
    expect(first).toMatchObject({ imported: 2, skipped: 1, failed: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(addLessonAssets).toHaveBeenCalledTimes(2);
    expect(acked).toEqual(['dup-1', 'dup-2']);
    expect(toast.success).toHaveBeenCalledTimes(1);

    const second = await handler.processPendingSharedFiles({ lessonId: 'lesson-1' });
    expect(second).toMatchObject({ imported: 0, skipped: 3, failed: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(addLessonAssets).toHaveBeenCalledTimes(2);
    expect(acked).toEqual(['dup-1', 'dup-2']);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it('PDF 分享到本地书架；导入失败时保留待确认并提示', async () => {
    const pdfRecord: SharedFileRecord = {
      id: 'pdf-1',
      name: '高等数学.pdf',
      localUrl: 'https://appassets.learningos.local/imports/pdf-1.pdf',
      mimeType: 'application/pdf'
    };
    const acked: string[] = [];
    const { options, toast, importFile, addLessonAssets } = makeOptions({
      native: {
        getPendingSharedFilesJson: () => JSON.stringify([pdfRecord]),
        acknowledgeSharedFile: (id) => {
          acked.push(id);
        }
      }
    });
    const handler = createSharedImportHandler(options);
    const summary = await handler.processPendingSharedFiles({ spaceId: 'space-1' });
    expect(summary).toMatchObject({ imported: 1, failed: 0 });
    expect(importFile).toHaveBeenCalledTimes(1);
    const call = importFile.mock.calls[0] as unknown as [File, { spaceId?: string }];
    expect(call[0].name).toBe('高等数学.pdf');
    expect(call[0].type).toBe('application/pdf');
    expect(call[1]).toEqual({ spaceId: 'space-1' });
    expect(addLessonAssets).not.toHaveBeenCalled();
    expect(acked).toEqual(['pdf-1']);
    expect(toast.success).toHaveBeenCalledWith('已导入「高等数学.pdf」');

    const failAcked: string[] = [];
    const { options: failOptions, toast: failToast } = makeOptions({
      fetch: vi.fn(async () => {
        throw new Error('network down');
      }),
      native: {
        getPendingSharedFilesJson: () => JSON.stringify([pdfRecord]),
        acknowledgeSharedFile: (id) => {
          failAcked.push(id);
        }
      }
    });
    const failHandler = createSharedImportHandler(failOptions);
    const failed = await failHandler.processPendingSharedFiles();
    expect(failed).toMatchObject({ imported: 0, failed: 1 });
    expect(failAcked).toEqual([]);
    expect(failToast.warning).toHaveBeenCalledWith('1 份文件导入失败，可稍后重新分享');
  });

  it('lo:shared-files 原生自定义事件触发导入并遵守 getContext 课堂上下文', async () => {
    const record: SharedFileRecord = {
      id: 'event-1',
      name: '课堂板书.jpg',
      localUrl: 'https://appassets.learningos.local/imports/event-1.jpg',
      mimeType: 'image/jpeg'
    };
    const acked: string[] = [];
    const { options, addLessonAssets } = makeOptions({
      native: {
        getPendingSharedFilesJson: () => '[]',
        acknowledgeSharedFile: (id) => {
          acked.push(id);
        }
      }
    });
    const handler = createSharedImportHandler(options);
    const stop = handler.startReceiver({
      window,
      getContext: () => ({ lessonId: 'lesson-live' })
    });

    window.dispatchEvent(new CustomEvent('lo:shared-files', { detail: [record] }));
    await vi.waitFor(() => expect(acked).toEqual(['event-1']));
    expect(addLessonAssets).toHaveBeenCalledTimes(1);
    const call = addLessonAssets.mock.calls[0] as unknown as [string, File[]];
    expect(call[0]).toBe('lesson-live');
    expect(call[1][0].name).toBe('课堂板书.jpg');
    stop();
  });
});

describe('sharedImportHandler · 板书拍照异步回传', () => {
  it('拍照立即可见低内存预览；伴侣离线入队，联网后补传并清空队列', async () => {
    let online = false;
    const fetchMock = makeFetchMock();
    const { options, addLessonAssets, sendFileToCompanion } = makeOptions({
      fetch: fetchMock,
      isCompanionOnline: vi.fn(() => online)
    });
    const handler = createSharedImportHandler(options);
    const localUrl = 'https://appassets.learningos.local/captures/lesson-1/board-a.jpg';

    const { photo, upload } = handler.handleBoardPhotoCapture(
      { localUrl, bytes: 4096, timeMs: 5000 },
      { lessonId: 'lesson-1', photoIndex: 1 }
    );

    // 同步返回预览，直接引用本地 URL，不读取原图
    expect(photo).toMatchObject({ timeMs: 5000, src: localUrl, caption: '板书 1' });
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(upload).resolves.toMatchObject({ status: 'queued' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(addLessonAssets).not.toHaveBeenCalled();
    expect(sendFileToCompanion).not.toHaveBeenCalled();
    expect(handler.getPendingBoardUploads()).toHaveLength(1);
    const stored = JSON.parse(String(options.storage?.getItem(BOARD_UPLOAD_QUEUE_KEY)));
    expect(stored).toHaveLength(1);
    expect(stored[0].localUrl).toBe(localUrl);

    online = true;
    const flushed = await handler.flushBoardUploads();
    expect(flushed).toEqual({ uploaded: 1, remaining: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(localUrl);
    expect(addLessonAssets).toHaveBeenCalledTimes(1);
    const lessonCall = addLessonAssets.mock.calls[0] as unknown as [string, File[]];
    expect(lessonCall[0]).toBe('lesson-1');
    expect(lessonCall[1][0]).toBeInstanceOf(File);
    expect(lessonCall[1][0].type).toBe('image/jpeg');
    expect(sendFileToCompanion).toHaveBeenCalledTimes(1);
    expect(handler.getPendingBoardUploads()).toHaveLength(0);
    expect(options.storage?.getItem(BOARD_UPLOAD_QUEUE_KEY)).toBeNull();

    // 再次补传不会重复上传
    const again = await handler.flushBoardUploads();
    expect(again).toEqual({ uploaded: 0, remaining: 0 });
    expect(sendFileToCompanion).toHaveBeenCalledTimes(1);
  });

  it('伴侣在线时后台直接上传原图；上传失败也会入队等待重试', async () => {
    const fetchMock = makeFetchMock();
    const sendFileToCompanion = vi
      .fn()
      .mockRejectedValueOnce(new Error('503 companion busy'))
      .mockResolvedValueOnce({ articleId: 'article-2' });
    const { options, addLessonAssets } = makeOptions({
      fetch: fetchMock,
      sendFileToCompanion,
      isCompanionOnline: vi.fn(async () => true)
    });
    const handler = createSharedImportHandler(options);
    const localUrl = 'https://appassets.learningos.local/captures/session-9/board-b.jpg';

    const first = handler.handleBoardPhotoCapture(
      { localUrl, name: 'board-b.jpg', timeMs: 9000 },
      { sessionId: 'session-9' }
    );
    expect(first.photo.src).toBe(localUrl);
    await expect(first.upload).resolves.toMatchObject({ status: 'queued' });
    expect(fetchMock).toHaveBeenCalledWith(localUrl);
    expect(sendFileToCompanion).toHaveBeenCalledTimes(1);
    expect(addLessonAssets).not.toHaveBeenCalled();
    expect(handler.getPendingBoardUploads()).toHaveLength(1);

    const flushed = await handler.flushBoardUploads();
    expect(flushed).toEqual({ uploaded: 1, remaining: 0 });
    expect(sendFileToCompanion).toHaveBeenCalledTimes(2);
    const uploadedFile = sendFileToCompanion.mock.calls[1][0] as File;
    expect(uploadedFile.name).toBe('board-b.jpg');
    expect(uploadedFile.type).toBe('image/jpeg');
    expect(handler.getPendingBoardUploads()).toHaveLength(0);
  });

  it('没有 localUrl 的拍照回执只返回占位预览，不触发上传', async () => {
    const { options, sendFileToCompanion } = makeOptions();
    const handler = createSharedImportHandler(options);
    const { photo, upload } = handler.handleBoardPhotoCapture(
      { timeMs: 12000 },
      { photoIndex: 3 }
    );
    expect(photo).toMatchObject({ timeMs: 12000, caption: '板书 3' });
    expect(photo.src).toBeUndefined();
    await expect(upload).resolves.toEqual({ status: 'skipped' });
    expect(sendFileToCompanion).not.toHaveBeenCalled();
    expect(handler.getPendingBoardUploads()).toHaveLength(0);
  });
});
