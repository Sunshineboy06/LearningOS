import type { ArticleSummary, StudySpace } from '../../lib';
import {
  COURSE_UNFILED_FOLDER_ID,
  ENGLISH_FOLDER_ID,
  classifyShelfArticle,
  courseFolderId,
  customFolderForArticle,
  type ShelfFolderState
} from './shelfFolders';

export type ReadingHomeFolderKind = 'course' | 'english' | 'custom';

export interface ReadingHomeFolderItem {
  kind: 'folder';
  id: string;
  folderKind: ReadingHomeFolderKind;
  title: string;
  count: number;
  updatedAt: number;
  articles: ArticleSummary[];
}

export interface ReadingHomeArticleItem {
  kind: 'article';
  article: ArticleSummary;
  updatedAt: number;
}

export type ReadingHomeItem = ReadingHomeFolderItem | ReadingHomeArticleItem;

export function articleLastOpenedAt(article: Pick<ArticleSummary, 'lastOpenedAt' | 'updatedAt'>): number {
  return typeof article.lastOpenedAt === 'number' && Number.isFinite(article.lastOpenedAt)
    ? article.lastOpenedAt
    : article.updatedAt ?? 0;
}

function latestActive(articles: ArticleSummary[]): number {
  return articles.reduce((max, article) => Math.max(max, articleLastOpenedAt(article)), 0);
}

const FOLDER_RANK: Record<ReadingHomeFolderKind, number> = { course: 0, english: 1, custom: 2 };

/** Order the reading home grid: non-empty course folders > English folder > custom folders > loose articles. */
export function orderReadingHomeItems(
  articles: ArticleSummary[],
  spaces: StudySpace[],
  folderState: ShelfFolderState
): ReadingHomeItem[] {
  const live = articles.filter((article) => article.deletedAt === undefined);
  const courseArticles = live.filter((article) => classifyShelfArticle(article) === 'course');
  const englishArticles = live.filter((article) => classifyShelfArticle(article) === 'english');
  const otherArticles = live.filter((article) => classifyShelfArticle(article) === 'other');
  const knownSpaces = new Set(spaces.map((space) => space.id));
  const bySpace = new Map<string, ArticleSummary[]>();
  const unassignedCourse: ArticleSummary[] = [];
  for (const article of courseArticles) {
    const spaceId = article.spaceId?.trim();
    if (spaceId && knownSpaces.has(spaceId)) {
      const list = bySpace.get(spaceId) ?? [];
      list.push(article);
      bySpace.set(spaceId, list);
    } else {
      unassignedCourse.push(article);
    }
  }
  const folders: ReadingHomeFolderItem[] = [];
  for (const space of spaces) {
    const list = bySpace.get(space.id) ?? [];
    if (!list.length) continue;
    folders.push({
      kind: 'folder', id: courseFolderId(space.id), folderKind: 'course', title: space.name,
      count: list.length, updatedAt: latestActive(list), articles: list
    });
  }
  if (unassignedCourse.length) {
    folders.push({
      kind: 'folder', id: COURSE_UNFILED_FOLDER_ID, folderKind: 'course', title: '未归属课程',
      count: unassignedCourse.length, updatedAt: latestActive(unassignedCourse), articles: unassignedCourse
    });
  }
  if (englishArticles.length) {
    folders.push({
      kind: 'folder', id: ENGLISH_FOLDER_ID, folderKind: 'english', title: '英语资料',
      count: englishArticles.length, updatedAt: latestActive(englishArticles), articles: englishArticles
    });
  }
  for (const folder of folderState.folders) {
    const list = otherArticles.filter((article) => customFolderForArticle(article, folderState)?.id === folder.id);
    if (!list.length) continue;
    folders.push({
      kind: 'folder', id: folder.id, folderKind: 'custom', title: folder.name,
      count: list.length, updatedAt: latestActive(list), articles: list
    });
  }
  folders.sort((a, b) =>
    FOLDER_RANK[a.folderKind] - FOLDER_RANK[b.folderKind]
    || b.updatedAt - a.updatedAt
    || a.title.localeCompare(b.title, 'zh-Hans-CN')
  );
  const loose = otherArticles
    .filter((article) => customFolderForArticle(article, folderState) === null)
    .sort((a, b) => articleLastOpenedAt(b) - articleLastOpenedAt(a) || b.updatedAt - a.updatedAt);
  return [
    ...folders,
    ...loose.map((article): ReadingHomeArticleItem => ({ kind: 'article', article, updatedAt: articleLastOpenedAt(article) }))
  ];
}

export interface ReadingHomeGrid {
  columns: number;
  rows: number;
  count: number;
}

/** Columns follow container width; rows follow window height so the grid adapts to both. */
export function computeReadingHomeGrid(containerWidth: number, viewportHeight: number): ReadingHomeGrid {
  const minCardWidth = 156;
  const gap = 12;
  const safeWidth = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 900;
  const safeHeight = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 760;
  const columns = Math.max(1, Math.min(7, Math.floor((safeWidth + gap) / (minCardWidth + gap))));
  const rowHeight = 174;
  const targetHeight = Math.min(620, Math.max(208, safeHeight * 0.44));
  const rows = Math.max(1, Math.min(5, Math.round(targetHeight / (rowHeight + gap)) || 1));
  return { columns, rows, count: columns * rows };
}
