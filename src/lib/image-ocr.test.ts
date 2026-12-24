import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';
import { cleanRecognizedText, MAX_IMAGE_OCR_BYTES, recognizeImageText } from './image-ocr';
import { AiError } from './types';

const settings = { baseUrl: 'https://ai.example.test/v1', apiKey: 'fixture-secret', model: 'vision-fixture' };
const fetchMock = vi.fn<typeof fetch>();

function completion(content: string): Response {
  return Response.json({ choices: [{ message: { content } }] });
}

function pngBlob(): Blob {
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' });
}

beforeEach(() => {
  localStorage.clear();
  setAiSettings(settings);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('recognizeImageText', () => {
  it('sends the image to the configured vision model and returns cleaned text', async () => {
    fetchMock.mockResolvedValueOnce(completion('```text\nStudents should review notes regularly.\n```'));

    await expect(recognizeImageText(pngBlob(), { hint: '手写的英语译文' })).resolves.toEqual({
      text: 'Students should review notes regularly.'
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://ai.example.test/v1/chat/completions');
    expect(init?.redirect).toBe('error');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer fixture-secret' });
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ model: 'vision-fixture', stream: true });
    expect(body.messages[0]).toMatchObject({ role: 'system', content: expect.stringContaining('不翻译、不改写') });
    expect(body.messages[1]).toMatchObject({
      role: 'user',
      content: [
        { type: 'text', text: expect.stringContaining('图片场景：手写的英语译文') },
        { type: 'image_url', image_url: { url: expect.stringMatching(/^data:image\/png;base64,/) } }
      ]
    });
  });

  it('rejects non-image, empty and oversized inputs without calling the model', async () => {
    await expect(recognizeImageText(new Blob(['text'], { type: 'text/plain' }))).rejects.toMatchObject({
      code: 'parse',
      message: '请选择图片文件（JPG、PNG、WebP 等）'
    });
    await expect(recognizeImageText(new Blob([], { type: 'image/png' }))).rejects.toMatchObject({
      code: 'parse',
      message: '图片文件是空的，请重新选择'
    });
    const huge = { type: 'image/png', size: MAX_IMAGE_OCR_BYTES + 1 } as Blob;
    await expect(recognizeImageText(huge)).rejects.toMatchObject({
      code: 'parse',
      message: '图片超过 15 MB，请压缩或裁剪后再试'
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('turns a model that cannot read images into a helpful error', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'image input is not supported' } }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      })
    );
    await expect(recognizeImageText(pngBlob())).rejects.toSatisfy((error: unknown) =>
      error instanceof AiError &&
      error.code === 'http' &&
      error.status === 400 &&
      error.message.includes('支持视觉的模型')
    );
  });

  it('reports an empty recognition result instead of filling blanks', async () => {
    fetchMock.mockResolvedValueOnce(completion('   \n  '));
    await expect(recognizeImageText(pngBlob())).rejects.toMatchObject({
      code: 'parse',
      message: '没有从图片中识别到文字，请换一张更清晰、光线均匀的图片。'
    });
  });

  it('does not fetch after cancellation', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(recognizeImageText(pngBlob(), { signal: controller.signal })).rejects.toMatchObject({
      code: 'aborted'
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('cleanRecognizedText', () => {
  it('normalizes line endings, wrapping fences and excess blank lines', () => {
    expect(cleanRecognizedText('```markdown\r\n第一段  \r\n\r\n\r\n\r\n第二段\r\n```')).toBe('第一段\n\n第二段');
  });

  it('keeps plain text untouched apart from trimming', () => {
    expect(cleanRecognizedText('\n  Keep [this] spelling exactly.\n  ')).toBe('Keep [this] spelling exactly.');
  });
});