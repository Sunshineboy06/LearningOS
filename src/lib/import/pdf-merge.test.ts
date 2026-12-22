// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { mergePdfBytes } from './pdf-merge';

function binaryText(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

describe('mergePdfBytes', () => {
  it('merges classic-xref PDFs into one multi-page document with remapped references', async () => {
    const sample = new Uint8Array(
      await readFile(resolve(process.cwd(), 'public/samples/learning-os-sample.pdf'))
    );
    const merged = mergePdfBytes([sample, sample]);
    const text = binaryText(merged);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('/Count 6');
    expect(text).toContain('/Type /Pages');
    expect(text).toContain('/Type /Catalog');
    expect(text).toContain('startxref');
    expect(text.match(/\/Type\s*\/Page(?![a-zA-Z])/g)?.length).toBe(6);
  });

  it('returns the single source untouched and rejects empty or invalid input', async () => {
    const sample = new Uint8Array([1, 2, 3]);
    expect(mergePdfBytes([sample])).toBe(sample);
    expect(() => mergePdfBytes([])).toThrow();
    expect(() => mergePdfBytes([sample, sample])).toThrow();
  });
});