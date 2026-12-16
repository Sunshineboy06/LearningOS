import { ImportError } from './errors';

export function decodeText(bytes: Uint8Array): string {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    if (!text.includes('\0')) return text;
  } catch {
    // An invalid byte sequence would otherwise become a replacement character.
  }
  throw new ImportError('parse', '无法识别文件编码，请用文本编辑器另存为 UTF-8 后重试');
}
