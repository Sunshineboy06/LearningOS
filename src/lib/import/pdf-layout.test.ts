import { describe, expect, it } from 'vitest';
import { reconstructPdf } from './pdf-layout';
import type { PdfTextItem, PdfTextPage } from './pdf-layout';

function line(str: string, x: number, y: number, size = 10, width = str.length * size * 0.5): PdfTextItem {
  return { str, width, height: size, transform: [size, 0, 0, size, x, 800 - y] };
}

function page(...items: PdfTextItem[]): PdfTextPage {
  return { width: 600, height: 800, items };
}

describe('PDF text reconstruction', () => {
  it('sorts single-column items, restores words and marks the large-font title and references', () => {
    expect(reconstructPdf([page(
      line('A field study', 160, 90, 20),
      line('A state-of-the-art inter-', 50, 126),
      line('national study.', 50, 138),
      line('recorded twice.', 114, 150),
      line('A sample was', 50, 150),
      line('A new indented paragraph.', 64, 162),
      line('A final paragraph after a gap.', 50, 194),
      line('References', 50, 230, 13),
      line('[1] A published journal article.', 50, 245),
      line('Continued citation text.', 61, 257)
    )])).toEqual({
      title: 'A field study',
      blocks: [
        { type: 'h1', text: 'A field study' },
        { type: 'p', text: 'A state-of-the-art international study. A sample was recorded twice.' },
        { type: 'p', text: 'A new indented paragraph.' },
        { type: 'p', text: 'A final paragraph after a gap.' },
        { type: 'h2', text: 'References' },
        { type: 'p', text: '[1] A published journal article. Continued citation text.' }
      ]
    });
  });

  it('reads a spanning heading and then all of the left column before the right', () => {
    const { blocks } = reconstructPdf([page(
      line('A wide title across the two neighboring columns', 80, 104, 19, 445),
      line('Left column starts here.', 48, 142),
      line('Right column starts here.', 315, 142),
      line('Right column continues.', 315, 157),
      line('Left column continues.', 48, 154),
      line('Left column ends here.', 48, 166),
      line('Right column ends here.', 315, 169)
    )]);
    expect(blocks).toEqual([
      { type: 'h1', text: 'A wide title across the two neighboring columns' },
      { type: 'p', text: 'Left column starts here. Left column continues. Left column ends here.' },
      { type: 'p', text: 'Right column starts here. Right column continues. Right column ends here.' }
    ]);
  });

  it('drops repeated running matter and changing page numbers at the margins', () => {
    const { blocks } = reconstructPdf([
      page(
        line('The Coastal Review', 70, 35),
        line('The first page contains a numbered result.', 61, 100),
        line('123', 61, 112),
        line('Visit the archive / 1', 240, 750),
        line('1', 300, 775)
      ),
      page(
        line('The Coastal Review', 70, 35),
        line('The second page contains another result.', 61, 100),
        line('Visit the archive / 2', 240, 750),
        line('2', 300, 775)
      )
    ]);
    expect(blocks).toEqual([
      { type: 'p', text: 'The first page contains a numbered result. 123' },
      { type: 'p', text: 'The second page contains another result.' }
    ]);
  });

  it('keeps a large heading inside its column while the other column continues', () => {
    const { blocks } = reconstructPdf([page(
      line('A methods introduction', 120, 90, 20, 375),
      line('The left column starts with background.', 50, 130),
      line('The right column starts here.', 318, 130),
      line('Methods', 50, 155, 15),
      line('The right column continues.', 318, 155),
      line('The methods follow the background.', 50, 169),
      line('The right column ends here.', 318, 169)
    )]);
    expect(blocks.map(({ text }) => text)).toEqual([
      'A methods introduction',
      'The left column starts with background.',
      'Methods The methods follow the background.',
      'The right column starts here.',
      'The right column continues. The right column ends here.'
    ]);
  });

  it('keeps a narrow ragged single column and joins word fragments without extra spaces', () => {
    const { blocks, title } = reconstructPdf([page(
      line('Mem', 48, 112, 10, 20),
      line('ory', 68, 112, 10, 14),
      line('retains earlier information.', 86, 112),
      line('Some words may appear closer together.', 48, 124),
      line('An existing hyphen stays in well-known phrases.', 48, 136)
    )]);
    expect(title).toBeUndefined();
    expect(blocks).toEqual([{
      type: 'p',
      text: 'Memory retains earlier information. Some words may appear closer together. An existing hyphen stays in well-known phrases.'
    }]);
  });
});
