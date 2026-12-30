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
  it('keeps the exponent in a wrapped sentence about information and entropy', async () => {
    const { blocks } = await reconstructPdf([page(
      line('Information can be conveyed with', 50, 120),
      line('n', 59, 127, 7),
      line('2', 50, 132, 10, 8),
      line('outcomes with n bits.', 66, 132)
    )]);
    expect(blocks).toEqual([{ type: 'p', text: 'Information can be conveyed with 2ⁿ outcomes with n bits.' }]);
  });

  it('attaches subscripts and superscripts with Unicode or a plain-text fallback', async () => {
    const { blocks } = await reconstructPdf([page(
      line('H', 50, 120), line('2', 55, 123, 7), line('O', 59, 120),
      line('x', 70, 120), line('2', 77, 115, 7),
      line('a', 85, 120), line('i+1', 90, 122, 8),
      line('b', 110, 120), line('Δ', 115, 115, 7),
      line('c', 125, 120), line('Q', 130, 125, 7)
    )]);
    expect(blocks).toEqual([{ type: 'p', text: 'H₂O x² aᵢ₊₁ b^(Δ) c_(Q)' }]);
  });

  it('keeps a footnote number with the note and out of nearby prose', async () => {
    const { blocks } = await reconstructPdf([page(
      line('A normal line of prose.', 50, 650),
      line('More prose on this page.', 50, 662),
      line('The text ends here.', 50, 674, 10, 100),
      line('1', 151, 679, 7),
      line('Footnote text.', 158, 679, 7)
    )]);
    expect(blocks.map(b => b.text)).toEqual([
      'A normal line of prose. More prose on this page. The text ends here.', '1 Footnote text.'
    ]);
  });

  it('keeps scripts within their columns and filters running headers and page numbers', async () => {
    const sample = (num: number) => page(
      line('Entropy notes', 55, 40), line(String(num), 295, 770),
      line('Left column starts with x', 50, 120, 10, 117),
      line('2', 167, 115, 7),
      line('Right column starts with H', 320, 120, 10, 120),
      line('2', 440, 124, 7), line('O.', 444, 120),
      line('Left column ends here.', 50, 132),
      line('Right column ends here.', 320, 132)
    );
    const { blocks } = await reconstructPdf([sample(1), sample(2)]);
    const columns = ['Left column starts with x² Left column ends here.', 'Right column starts with H₂O. Right column ends here.'];
    expect(blocks.map(b => b.text)).toEqual([...columns, ...columns]);
  });

  it('sorts single-column items, restores words and separates the title and references', async () => {
    expect(await reconstructPdf([page(
      line('A field study', 160, 90, 20),
      line('A state-of-the-art inter-', 50, 126),
      line('national study.', 50, 138, 10, 151),
      line('recorded twice.', 114, 150),
      line('A sample was', 50, 150),
      line('A new indented paragraph.', 64, 162),
      line('A final paragraph after a gap.', 50, 194),
      line('References', 50, 230, 13),
      line('[1] A published journal article.', 50, 245),
      line('Continued citation text.', 61, 257)
    )], (word) => word === 'international')).toEqual({
      title: 'A field study',
      blocks: [
        { type: 'p', text: 'A state-of-the-art international study. A sample was recorded twice.' },
        { type: 'p', text: 'A new indented paragraph.' },
        { type: 'p', text: 'A final paragraph after a gap.' },
        { type: 'h2', text: 'References' },
        { type: 'p', text: '[1] A published journal article. Continued citation text.' }
      ]
    });
  });

  it('reads all of the left column before the right under the separate title', async () => {
    const { blocks, title } = await reconstructPdf([page(
      line('A wide title across the two neighboring columns', 80, 104, 19, 445),
      line('Left column starts here.', 48, 142),
      line('Right column starts here.', 315, 142),
      line('Right column continues.', 315, 157),
      line('Left column continues.', 48, 154),
      line('Left column ends here.', 48, 166),
      line('Right column ends here.', 315, 169)
    )]);
    expect(title).toBe('A wide title across the two neighboring columns');
    expect(blocks).toEqual([
      { type: 'p', text: 'Left column starts here. Left column continues. Left column ends here.' },
      { type: 'p', text: 'Right column starts here. Right column continues. Right column ends here.' }
    ]);
  });

  it('drops repeated running matter and changing page numbers at the margins', async () => {
    const { blocks } = await reconstructPdf([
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

  it('keeps a large heading inside its column while the other column continues', async () => {
    const { blocks } = await reconstructPdf([page(
      line('A methods introduction', 120, 90, 20, 375),
      line('The left column starts with background.', 50, 130),
      line('The right column starts here.', 318, 130),
      line('Methods', 50, 155, 15),
      line('The right column continues.', 318, 155),
      line('The methods follow the background.', 50, 169),
      line('The right column ends here.', 318, 169)
    )]);
    expect(blocks.map(({ text }) => text)).toEqual([
      'The left column starts with background.',
      'Methods',
      'The methods follow the background.',
      'The right column starts here.',
      'The right column continues. The right column ends here.'
    ]);
  });

  it('keeps a narrow ragged single column and joins word fragments without extra spaces', async () => {
    const { blocks, title } = await reconstructPdf([page(
      line('Mem', 48, 112, 10, 20),
      line('ory', 68, 112, 10, 14),
      line('retains earlier information.', 86, 112, 10, 165),
      line('Some words may appear closer together.', 48, 124, 10, 204),
      line('An existing hyphen stays in well-known phrases.', 48, 136, 10, 205)
    )]);
    expect(title).toBeUndefined();
    expect(blocks).toEqual([{
      type: 'p',
      text: 'Memory retains earlier information. Some words may appear closer together. An existing hyphen stays in well-known phrases.'
    }]);
  });

  it('joins equal-sized title lines and separates a short paragraph ending from the next paragraph', async () => {
    const { title, blocks } = await reconstructPdf([page(
      line('A Measure of Coastal Change', 195, 100, 14.3, 210),
      line('Across Three Seasons', 226, 116, 14.3, 148),
      line('Abstract', 85, 210, 12),
      line('The survey measured sediment movement through the entire spring.', 75, 230, 10, 300),
      line('Very little moved.', 75, 242, 10, 84),
      line('Later results showed that the southern beach recovered rapidly.', 75, 254, 10, 300),
      line('This was consistent with our most recent field measurements.', 75, 266, 10, 292)
    )]);
    expect(title).toBe('A Measure of Coastal Change Across Three Seasons');
    expect(blocks).toEqual([
      { type: 'h2', text: 'Abstract' },
      { type: 'p', text: 'The survey measured sediment movement through the entire spring. Very little moved.' },
      { type: 'p', text: 'Later results showed that the southern beach recovered rapidly. This was consistent with our most recent field measurements.' }
    ]);
  });

  it('keeps each bibliography column in order even when the heading shares a row with a citation', async () => {
    const { blocks } = await reconstructPdf([page(
      line('References', 40, 105, 12),
      line('[8]', 310, 105, 9, 12),
      line('A journal article on tidal erosion.', 333, 105, 9, 168),
      line('Published by the science association.', 334, 118, 9, 169),
      line('[1] A handbook of marine sediments.', 40, 125, 9, 172),
      line('This edition includes new maps.', 63, 137, 9, 168),
      line('[9] A guide to field surveys.', 310, 139, 9, 145),
      line('Includes two practical examples.', 334, 150, 9, 155),
      line('[2] A report on winter flooding.', 40, 156, 9, 173)
    )]);
    expect(blocks.map(({ type, text }) => [type, text.match(/^(?:References|\[\d+\])/)?.[0]])).toEqual([
      ['h2', 'References'], ['p', '[1]'], ['p', '[2]'], ['p', '[8]'], ['p', '[9]']
    ]);
    expect(blocks[3].text).toContain('Published by the science association.');
  });

  it('puts the caption and spanning line in separate blocks and continues prose past a figure', async () => {
    const { blocks } = await reconstructPdf([page(
      line('Coastal Measurements', 188, 100, 19, 224),
      line('Upper left prose has its own section.', 48, 140, 10, 202),
      line('Upper right prose has its own section.', 315, 140, 10, 215),
      line('A full-width section across the reading area', 50, 200, 13, 482),
      line('30', 330, 260, 6, 10),
      line('tide', 352, 285, 6, 16),
      line('Axis scale', 334, 305, 6, 27),
      line('Figure 1. The measured height of\u0001each wave.', 315, 332, 8, 200),
      line('Lower left prose starts after the spanning line.', 48, 365, 10, 220),
      line('remained visible throughout the survey.', 315, 379, 10, 210),
      line('The waves carried sediment that', 48, 686, 10, 220),
      line('Additional findings are recorded separately.', 315, 700, 10, 220)
    )]);
    const texts = blocks.map((block) => block.text);
    expect(texts).toContain('A full-width section across the reading area');
    expect(texts.indexOf('A full-width section across the reading area')).toBeGreaterThan(texts.indexOf('Upper right prose has its own section.'));
    expect(texts).toContain('Figure 1. The measured height of each wave.');
    expect(texts).toContain('The waves carried sediment that remained visible throughout the survey.');
    expect(texts.join(' ')).not.toMatch(/Axis scale|\u0001/);
  });

  it('keeps wrapped lines of a label-and-content notes table inside the same paragraph', async () => {
    const { blocks } = await reconstructPdf([page(
      line('问好 + 抛题', 57, 100, 10, 60),
      line('Good morning/afternoon, everyone. / Today I would like to talk about a very', 175, 101, 11, 345),
      line('real question: / who should be held responsible / when AI gives harmful or false', 175, 118, 11, 360),
      line('advice?', 175, 134, 11, 30),
      line('总立场：共担', 57, 161, 10, 60),
      line('In my view, / this should be a shared responsibility,', 175, 163, 11, 280)
    )]);
    expect(blocks.map((block) => block.text)).toEqual([
      '问好 + 抛题 Good morning/afternoon, everyone. / Today I would like to talk about a very real question: / who should be held responsible / when AI gives harmful or false advice?',
      '总立场：共担 In my view, / this should be a shared responsibility,'
    ]);
  });

  it('keeps hanging-indented numbered outline items together and starts the next item cleanly', async () => {
    const { blocks } = await reconstructPdf([page(
      line('脱稿自测「记忆地图」', 51, 100, 11, 150),
      line('1. Intro: real question', 54, 120, 11, 200),
      line('2. Company: main party', 54, 138, 11, 210),
      line('(manufacturer, not driver)', 66, 154, 11, 200),
      line('3. User: not off the hook', 54, 176, 11, 210)
    )]);
    expect(blocks.map((block) => block.text)).toEqual([
      '脱稿自测「记忆地图」',
      '1. Intro: real question',
      '2. Company: main party (manufacturer, not driver)',
      '3. User: not off the hook'
    ]);
  });

  it('uses dictionary evidence before removing a line-end hyphen', async () => {
    const words = new Set(['information', 'indoor', 'in-door']);
    const { blocks } = await reconstructPdf([page(
      line('We recorded infor-', 52, 150),
      line('mation on a task-', 52, 162),
      line('specific chart and fine-', 52, 174),
      line('tuned an instrument with a position-', 52, 186),
      line('wise scale and a high-', 52, 198),
      line('level relay in the in-', 52, 210),
      line('door chamber.', 52, 222)
    )], (word) => words.has(word));
    expect(blocks).toEqual([{
      type: 'p',
      text: 'We recorded information on a task-specific chart and fine-tuned an instrument with a position-wise scale and a high-level relay in the in-door chamber.'
    }]);
  });
});
