/**
 * 安卓端今日推送：从已配对的电脑伴侣目录中找出今天尚未拉取的每日推送文章，
 * 复用按需拉取通道写入本机，供今天页「今日轻读」与阅读书架离线展示。
 */
import * as libApi from '../../../lib';
import type { CompanionCatalog, CompanionCatalogItem } from '../../../lib';

export interface PullTodayPushResult {
  paired: boolean;
  available: number;
  pulled: string[];
}

function getLibFunction<T>(name: string): T | null {
  try {
    const api = libApi as unknown as Record<string, unknown>;
    const fn = api[name];
    return typeof fn === 'function' ? (fn as T) : null;
  } catch {
    return null;
  }
}

export function localDateStamp(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayPushItems(
  items: readonly CompanionCatalogItem[] | undefined,
  date: string
): CompanionCatalogItem[] {
  if (!Array.isArray(items)) return [];
  return items.filter((item) => item?.dailyPush?.date === date);
}

export function missingTodayPushItems(
  items: readonly CompanionCatalogItem[] | undefined,
  date: string,
  localIds: ReadonlySet<string>
): CompanionCatalogItem[] {
  return todayPushItems(items, date).filter((item) => !localIds.has(item.id));
}

/** 今天推送自动同步成功后的系统通知正文（简洁、限长）。 */
export function todayPushNotificationBody(count: number, titles: readonly string[]): string {
  const total = Math.max(1, Math.floor(count));
  const clean = titles.map((title) => String(title ?? '').trim()).filter(Boolean);
  if (clean.length === 0) return `今天有 ${total} 篇新的英文轻读，点开查看`;
  const head = clean.length > 1 ? `${clean[0]} 等 ${total} 篇` : clean[0];
  return `今天有 ${total} 篇新的英文轻读：${head}`.slice(0, 150);
}

export async function pullTodayDailyPush(
  options: { date?: string } = {}
): Promise<PullTodayPushResult> {
  const getConfig = getLibFunction<() => unknown>('getCompanionConfig');
  let paired = false;
  try {
    paired = Boolean(getConfig?.());
  } catch {
    paired = false;
  }
  if (!paired) return { paired: false, available: 0, pulled: [] };

  const fetchCatalog = getLibFunction<() => Promise<CompanionCatalog | undefined>>(
    'fetchCompanionCatalog'
  );
  const listLocal = getLibFunction<() => Promise<Set<string>>>('listLocalArticleIds');
  const syncSelected = getLibFunction<
    (input: {
      articleIds: string[];
      syncLearningData: boolean;
      downloadBinaries: boolean;
    }) => Promise<unknown>
  >('syncSelectedFromCompanion');
  if (!fetchCatalog || !listLocal || !syncSelected) {
    return { paired: true, available: 0, pulled: [] };
  }

  const date = options.date ?? localDateStamp();
  const catalog = await fetchCatalog();
  if (!catalog) return { paired: true, available: 0, pulled: [] };
  const localIds = (await listLocal()) ?? new Set<string>();
  const todays = todayPushItems(catalog.items, date);
  const missing = todays.filter((item) => !localIds.has(item.id));
  if (missing.length === 0) return { paired: true, available: todays.length, pulled: [] };

  const ids = missing.map((item) => item.id);
  await syncSelected({
    articleIds: ids,
    syncLearningData: false,
    downloadBinaries: true
  });
  return { paired: true, available: todays.length, pulled: ids };
}
