import type { Block, NewArticle } from './types';
import SAMPLE_PDF_CONTENT from './sample-pdf.json';

// Original text written for this product; safe to ship.
export const SAMPLE_ARTICLE: NewArticle = {
  title: 'Why the Words You Look Up Are the Words You Keep',
  kind: 'sample',
  siteName: 'Learning OS',
  byline: '示例文章',
  blocks: [
    {
      type: 'p',
      text: 'Most readers treat a dictionary as an interruption. You meet an unfamiliar word, you glance at its meaning, and you return to the sentence as quickly as possible. Yet that brief detour may be the most valuable moment in the whole reading session.'
    },
    { type: 'h2', text: 'A small puzzle, solved in context' },
    {
      type: 'p',
      text: 'When you look up a word in the middle of a real article, you are not memorising an isolated item. You already hold a question in your mind: what does this word mean here? The answer arrives attached to a vivid sentence, a topic you care about, and the effort you spent noticing the gap. Psychologists call this kind of effortful retrieval a desirable difficulty, because the extra work helps memory rather than harming it.'
    },
    {
      type: 'p',
      text: 'Compare that with a word list. Every entry looks the same, nothing connects one word to the next, and the context that would anchor the meaning is missing. It is no surprise that such lists fade within days.'
    },
    { type: 'h2', text: 'Meeting the word again' },
    {
      type: 'p',
      text: 'A single encounter is rarely enough. Memories consolidate when they are revisited at growing intervals: first after a few minutes, then after a day, then after a week. Each successful recall makes the next one easier and pushes the following review further into the future.'
    },
    {
      type: 'p',
      text: 'The most natural second encounter, however, is simply another article. If a word you saved last week reappears in something you are reading today, you recognise it with a small spark of satisfaction. That moment of recognition is evidence that the word is becoming yours.'
    },
    { type: 'h2', text: 'Try it now' },
    {
      type: 'p',
      text: 'Click any word in this article to see its meaning. Save the ones you want to keep, and they will be quietly underlined wherever they appear again.'
    }
  ]
};

// Beta-only bundled sample PDF (public/samples/learning-os-sample.pdf), generated from the same
// text so the stored blocks and pages match the original file.
export const SAMPLE_PDF_URL = 'samples/learning-os-sample.pdf';

function asBlocks(blocks: Array<{ type: string; text: string }>): Block[] {
  return blocks.map((block) => ({ type: block.type as Block['type'], text: block.text }));
}

export const SAMPLE_PDF_PAGES = SAMPLE_PDF_CONTENT.pages.map((page, index) => {
  const blocks = asBlocks(page.blocks);
  return {
    page: index + 1,
    text: blocks.map((block) => block.text).join('\n\n'),
    blocks
  };
});

export const SAMPLE_PDF_ARTICLE: NewArticle = {
  title: SAMPLE_PDF_CONTENT.title,
  kind: 'pdf',
  siteName: '示例 PDF',
  byline: 'Learning OS 示例',
  source: 'Learning OS 示例.pdf',
  blocks: SAMPLE_PDF_PAGES.flatMap((page) => page.blocks),
  pageCount: SAMPLE_PDF_PAGES.length,
  lastPage: 1,
  hasBlob: true,
  studyStatus: 'not_started',
  builtIn: true
};
