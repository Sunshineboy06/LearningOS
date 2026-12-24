import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { AiError } from '../lib';

const mocks = vi.hoisted(() => ({ recognizeImageText: vi.fn() }));

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return { ...actual, recognizeImageText: mocks.recognizeImageText };
});

import ImageTextImport from './ImageTextImport.svelte';

let app: ReturnType<typeof mount> | null = null;
let onText: ReturnType<typeof vi.fn>;
let onError: ReturnType<typeof vi.fn>;

function mountComp(props: Record<string, unknown> = {}) {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  onText = vi.fn(async () => true);
  onError = vi.fn();
  app = mount(ImageTextImport, {
    target: document.body,
    props: {
      label: '传图识字',
      hint: '手写的英语译文',
      onText,
      onError,
      ...props
    }
  });
  flushSync();
}

function pickFile(file: File) {
  const input = document.querySelector<HTMLInputElement>('.image-ocr input[type=file]')!;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function button(): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>('.image-ocr button')!;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('ImageTextImport', () => {
  it('recognizes an uploaded photo and hands the trimmed text to the caller', async () => {
    mocks.recognizeImageText.mockResolvedValueOnce({ text: '  Students should rest.  ' });
    mountComp();
    const file = new File(['fake-image'], 'essay.jpg', { type: 'image/jpeg' });

    pickFile(file);

    await vi.waitFor(() =>
      expect(onText).toHaveBeenCalledWith('Students should rest.', { fileName: 'essay.jpg' })
    );
    expect(mocks.recognizeImageText).toHaveBeenCalledWith(
      expect.any(File),
      expect.objectContaining({ hint: '手写的英语译文', signal: expect.any(AbortSignal) })
    );
    await vi.waitFor(() => expect(document.body.textContent).toContain('已识别并填入'));
    expect(button().disabled).toBe(false);
  });

  it('shows a busy state and disables the button while recognizing', async () => {
    let resolveOcr!: (value: { text: string }) => void;
    mocks.recognizeImageText.mockReturnValueOnce(
      new Promise<{ text: string }>((resolve) => {
        resolveOcr = resolve;
      })
    );
    mountComp();
    pickFile(new File(['fake-image'], 'notes.png', { type: 'image/png' }));

    await vi.waitFor(() => expect(button().textContent).toContain('识别中…'));
    expect(button().disabled).toBe(true);

    resolveOcr({ text: 'Lecture notes' });
    await vi.waitFor(() => expect(onText).toHaveBeenCalledWith('Lecture notes', { fileName: 'notes.png' }));
    await vi.waitFor(() => expect(button().disabled).toBe(false));
  });

  it('rejects non-image files and keeps the caller untouched', async () => {
    mountComp();
    pickFile(new File(['plain'], 'notes.txt', { type: 'text/plain' }));

    await vi.waitFor(() => {
      expect(document.querySelector('.image-ocr [role=alert]')?.textContent).toContain('请选择图片文件');
    });
    expect(mocks.recognizeImageText).not.toHaveBeenCalled();
    expect(onText).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('请选择图片文件'));
  });

  it('surfaces model errors and does not claim success when the caller declines', async () => {
    mocks.recognizeImageText.mockRejectedValueOnce(
      new AiError('http', '模型未能处理图片，请检查图片格式或切换到支持视觉的模型。', 400)
    );
    mountComp();
    pickFile(new File(['fake-image'], 'blur.png', { type: 'image/png' }));
    await vi.waitFor(() => expect(document.body.textContent).toContain('支持视觉的模型'));
    expect(onText).not.toHaveBeenCalled();

    mocks.recognizeImageText.mockResolvedValueOnce({ text: 'Declined text' });
    onText.mockResolvedValueOnce(false);
    pickFile(new File(['fake-image'], 'again.png', { type: 'image/png' }));
    await vi.waitFor(() => expect(onText).toHaveBeenCalledWith('Declined text', { fileName: 'again.png' }));
    expect(document.body.textContent).not.toContain('已识别并填入');
  });
});