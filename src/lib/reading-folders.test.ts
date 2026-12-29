import { it, expect, beforeEach, vi } from 'vitest';
import { createCustomFolder, writeShelfFolderState, readShelfFolderState, moveShelfArticle, convertShelfFolder, courseFolderId, createShelfCourse, classifyShelfArticle } from './reading-folders';
import { importText, getArticle, listSpaces } from './index';
import { orderReadingHomeItems } from '../components/reading/readingHomeOrder';
import { appRouteSection, parseAppHash } from '../components/ice/host/routes';

beforeEach(() => localStorage.clear());
function folder(name: string, english = false) {
  const made = createCustomFolder(readShelfFolderState(), name, 1, english ? 'english' : 'other');
  writeShelfFolderState(made.state);
  return made.folder!.id;
}
it('空课程直接可见，拒绝同名', async () => {
  const s = await createShelfCourse('几何');
  expect(orderReadingHomeItems([], [s], readShelfFolderState())[0]).toMatchObject({id: courseFolderId(s.id), count: 0});
  await expect(createShelfCourse(' 几何 ')).rejects.toThrow('同名');
});
it('课程、英语专题、个人往返保留原文', async () => {
  const a = await importText('body', 'test', {sourceType:'slides'});
  const en = folder('精读', true), own = folder('专题');
  await moveShelfArticle(a.id, en);
  expect(classifyShelfArticle((await getArticle(a.id))!)).toBe('english');
  await moveShelfArticle(a.id, own);
  expect(classifyShelfArticle((await getArticle(a.id))!)).toBe('other');
  const s = await convertShelfFolder(own);
  expect(await getArticle(a.id)).toMatchObject({spaceId:s.id, blocks:a.blocks});
  expect(readShelfFolderState().assignments[a.id]).toBeUndefined();
  await moveShelfArticle(a.id, 'english');
  expect((await getArticle(a.id))?.spaceId).toBeUndefined();
});
it('content-derived english role does not sweep ordinary books into the English folder', () => {
  expect(
    classifyShelfArticle({
      sourceType: 'article',
      role: 'english-reading'
    })
  ).toBe('other');
  expect(
    classifyShelfArticle({ sourceType: 'article', roleOverride: 'english-reading' })
  ).toBe('english');
  expect(
    classifyShelfArticle({ sourceType: 'article', readingNamespace: 'reading', role: 'english-reading' })
  ).toBe('other');
  expect(
    classifyShelfArticle({ sourceType: 'article', readingNamespace: 'english' })
  ).toBe('english');
});

it('同名确认后才合并，失效课程不接收资料', async () => {
  const s = await createShelfCourse('代数');
  const f = folder('代数');
  const a = await importText('text','test');
  await moveShelfArticle(a.id,f);
  await expect(convertShelfFolder(f)).rejects.toThrow('同名');
  await expect(moveShelfArticle(a.id,'course-gone')).rejects.toThrow();
  expect(readShelfFolderState().assignments[a.id]).toBe(f);
  expect((await convertShelfFolder(f,s.id)).id).toBe(s.id);
  expect((await listSpaces()).filter(x=>x.name===s.name)).toHaveLength(1);
});
it('阅读高亮跟随来源', () => {
  const r = parseAppHash('/read/abc');
  expect(appRouteSection(r)).toBe('reading');
  expect(appRouteSection(r, '/spaces/abc')).toBe('spaces');
  expect(appRouteSection(r, '/english')).toBe('english');
});

it('Ice 保存和移动到已有英语专题都能在英语阅读选用', async () => {
  const lib = await import('./index');
  const id = folder('阅读练习', true);
  const a = await importText('Test','待移入');
  await lib.executeIceTool({name:'library.move_to_folder', args:{ articleId:a.id,folderId:id }});
  const result = await lib.executeIceTool({name:'library.save_markdown',args:{title:'练习二',markdown:'# Test',folderId:id}});
  expect(result.ok).toBe(true);
  const items = await lib.listReadingArticles('english');
  expect(items.map(a=>a.title)).toEqual(expect.arrayContaining(['待移入','练习二']));
  expect(await lib.executeIceTool({name:'library.list_folders',args:{}})).toMatchObject({
    data:{custom:expect.arrayContaining([expect.objectContaining({id,count:2})])}
  });
});

it('本地目录写入失败时拒绝移动，保留课程归属', async () => {
  const s = await createShelfCourse('数值分析');
  const a = await importText('test','test',{spaceId:s.id});
  const f = folder('收藏');
  vi.stubGlobal('localStorage', {
    getItem: localStorage.getItem.bind(localStorage),
    setItem() { throw new Error('quota'); }
  });
  try {
    await expect(moveShelfArticle(a.id,f)).rejects.toThrow('保存');
    expect((await getArticle(a.id))?.spaceId).toBe(s.id);
  } finally { vi.unstubAllGlobals(); }
});
