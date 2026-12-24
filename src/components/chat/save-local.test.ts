import { afterEach, describe, expect, it, vi } from 'vitest';
import { localSaveNotice, mimeForFileName, saveFileToLocal } from './save-local';

type PickerWindow = Window & { showSaveFilePicker?: unknown };

afterEach(() => {
  delete (window as PickerWindow).showSaveFilePicker;
  vi.restoreAllMocks();
});

describe('save-local', () => {
  it('uses the native save dialog when available and reports the saved file name', async () => {
    const written: Blob[] = [];
    let closed = false;
    const picker = vi.fn(async (options: { suggestedName?: string }) => ({
      name: options.suggestedName,
      createWritable: async () => ({
        write: async (blob: Blob) => { written.push(blob); },
        close: async () => { closed = true; }
      })
    }));
    (window as PickerWindow).showSaveFilePicker = picker;

    const result = await saveFileToLocal('hello', '报告.md');

    expect(result).toEqual({ status: 'saved', name: '报告.md' });
    expect(picker).toHaveBeenCalledWith({ suggestedName: '报告.md' });
    expect(written).toHaveLength(1);
    expect(written[0]?.type).toContain('text/markdown');
    expect(closed).toBe(true);
    expect(localSaveNotice(result)).toBe('已保存到本地：报告.md');
  });

  it('treats closing the save dialog as cancelled without falling back to download', async () => {
    const abort = Object.assign(new Error('cancelled'), { name: 'AbortError' });
    (window as PickerWindow).showSaveFilePicker = vi.fn(async () => { throw abort; });
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');

    const result = await saveFileToLocal('hello', '草稿.txt');

    expect(result).toEqual({ status: 'cancelled' });
    expect(createUrl).not.toHaveBeenCalled();
    expect(localSaveNotice(result)).toBe('');
  });

  it('falls back to a normal download when the picker is unavailable', async () => {
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const result = await saveFileToLocal(new Uint8Array([1, 2, 3]), '导出.pdf');

    expect(result).toEqual({ status: 'downloaded', name: '导出.pdf' });
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeUrl).toBeDefined();
    expect(localSaveNotice(result)).toContain('已开始下载');
  });

  it('maps common extensions to useful mime types', () => {
    expect(mimeForFileName('讲义.PDF')).toBe('application/pdf');
    expect(mimeForFileName('讲义.html')).toContain('text/html');
    expect(mimeForFileName('讲义.md')).toContain('text/markdown');
    expect(mimeForFileName('数据.bin')).toBe('application/octet-stream');
  });
});
