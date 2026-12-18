import { it, expect, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import '../study-fixture';
import { listDictionaryWords } from '../words';

it('groups similar-looking words into clusters and supports page-number jumps', async () => {
  vi.stubGlobal('fetch', async (url: URL) => {
    return new Response(await readFile('public' + url.pathname, 'utf8'));
  });

  const page = await listDictionaryWords({ query: 'princ', limit: 20, grouped: true });
  expect(page.grouped).toBe(true);
  expect(page.page).toBe(1);
  expect(page.pageCount).toBeGreaterThanOrEqual(1);
  expect(page.groups?.length).toBeGreaterThan(0);
  const groupedWords = page.groups!.flatMap((group) => group.words.map((item) => item.word));
  expect(groupedWords).toEqual(page.items.map((item) => item.word));

  const similar = page.groups!.find(
    (group) =>
      group.words.some((item) => item.word === 'principal') &&
      group.words.some((item) => item.word === 'principle')
  );
  expect(similar).toBeTruthy();

  const small = await listDictionaryWords({ query: 'princ', limit: 2, grouped: true });
  expect(small.pageCount).toBeGreaterThan(1);
  const last = await listDictionaryWords({
    query: 'princ',
    limit: 2,
    grouped: true,
    offset: (small.pageCount! - 1) * 2
  });
  expect(last.page).toBe(small.pageCount);
  expect(last.offset).toBe((small.pageCount! - 1) * 2);
  expect(last.items.length).toBeGreaterThan(0);

  // The default ungrouped call keeps the ranked order used elsewhere.
  const plain = await listDictionaryWords({ limit: 3 });
  expect(plain.items.map((item) => item.word)).toEqual(['the', 'be', 'and']);
  expect(plain.groups).toBeUndefined();
});
