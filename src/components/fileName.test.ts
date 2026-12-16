import { describe, expect, it } from 'vitest';
import { splitFileName } from './fileName';

describe('splitFileName', () => {
  it('keeps the final extension separate from the body', () => {
    expect(splitFileName('report.pdf')).toEqual({ base: 'report', ext: '.pdf' });
    expect(splitFileName('archive.tar.gz')).toEqual({ base: 'archive.tar', ext: '.gz' });
  });

  it('returns an empty extension when there is none or the dot is leading', () => {
    expect(splitFileName('README')).toEqual({ base: 'README', ext: '' });
    expect(splitFileName('.gitignore')).toEqual({ base: '.gitignore', ext: '' });
    expect(splitFileName('trailing.')).toEqual({ base: 'trailing.', ext: '' });
  });

  it('trims surrounding whitespace', () => {
    expect(splitFileName('  long 文档名称.docx ')).toEqual({
      base: 'long 文档名称',
      ext: '.docx'
    });
  });
});
