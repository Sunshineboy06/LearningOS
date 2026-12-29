import type { IceExecutionOptions, IceToolStep } from '../types';
import { db } from '../db';
import { readIceWorkspaceBinary, readIceWorkspaceFile } from './workspace';

const SHELF_DOC_EXT = /\.(html?|md|markdown|pdf)$/i;
const SOURCE_PREFIX = 'ice-file:';

function normalizePath(raw: string): string {
  return raw.trim().replace(/\\/g, '/').replace(/^\/+/, '');
}

function stepDataOf(step: IceToolStep): Record<string, unknown> {
  if (!step.result || !step.result.ok) return {};
  const data = step.result.data;
  return data && typeof data === 'object' && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : {};
}

function extractDocumentTitle(content: string, filePath: string, isHtml: boolean): string {
  if (isHtml) {
    const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(content);
    if (h1?.[1]) {
      const clean = h1[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (clean) return clean.slice(0, 120);
    }
    const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(content);
    if (titleTag?.[1]) {
      const clean = titleTag[1].replace(/\s+/g, ' ').trim();
      if (clean) return clean.slice(0, 120);
    }
  } else {
    const heading = /^\s*#\s+(.+)$/m.exec(content);
    if (heading?.[1]) {
      const clean = heading[1].replace(/[*_`~]/g, '').trim();
      if (clean) return clean.slice(0, 120);
    }
  }
  const base = filePath.split('/').pop() || filePath;
  return base.replace(/\.[^.]+$/, '').trim() || base;
}

/**
 * Automatically mirrors generated learning documents (.html/.md/.pdf) from an Ice turn into the
 * reading shelf (and active course when in a space) idempotently so users see freshly generated
 * materials right on the shelf without importing them manually.
 */
export async function syncGeneratedFilesToShelf(
  steps: readonly IceToolStep[],
  opts: IceExecutionOptions
): Promise<void> {
  if (!steps.length) return;

  const lastStepByPath = new Map<string, { path: string; step: IceToolStep; isPdf: boolean }>();
  const explicitlySavedPaths = new Set<string>();

  for (const step of steps) {
    if (!step.result?.ok) continue;
    const data = stepDataOf(step);
    const args = step.args ?? {};
    if (step.name === 'files.delete') {
      const raw = typeof data.path === 'string' ? data.path : typeof args.path === 'string' ? args.path : '';
      const key = normalizePath(raw).toLowerCase();
      if (key) lastStepByPath.delete(key);
      continue;
    }
    if (step.name === 'files.move') {
      const from = typeof args.path === 'string' ? normalizePath(args.path).toLowerCase() : '';
      const to = typeof data.path === 'string' ? normalizePath(data.path) : typeof args.destination === 'string' ? normalizePath(args.destination) : '';
      if (from) lastStepByPath.delete(from);
      if (to && SHELF_DOC_EXT.test(to)) {
        lastStepByPath.set(to.toLowerCase(), { path: to, step, isPdf: /\.pdf$/i.test(to) });
      }
      continue;
    }
    if (step.name === 'library.save_markdown' || step.name === 'study.save') {
      const wp = typeof args.workspacePath === 'string' ? normalizePath(args.workspacePath).toLowerCase() : '';
      if (wp) explicitlySavedPaths.add(wp);
      continue;
    }
    if (step.name === 'files.export_pdf') {
      if (data.staged === true) continue;
      const raw = typeof data.path === 'string' ? data.path : typeof args.outputPath === 'string' ? args.outputPath : '';
      const clean = normalizePath(raw);
      if (!clean || !SHELF_DOC_EXT.test(clean)) continue;
      if (typeof data.articleId === 'string' && data.articleId) {
        explicitlySavedPaths.add(clean.toLowerCase());
        continue;
      }
      // Respect explicit opt-out saveToLibrary: false.
      if (args.saveToLibrary === false) continue;
      lastStepByPath.set(clean.toLowerCase(), { path: clean, step, isPdf: true });
      continue;
    }
    if (
      step.name === 'files.write' ||
      step.name === 'files.create' ||
      step.name === 'files.edit' ||
      step.name === 'files.patch'
    ) {
      const raw = typeof data.path === 'string' ? data.path : typeof args.path === 'string' ? args.path : '';
      const clean = normalizePath(raw);
      if (!clean || !SHELF_DOC_EXT.test(clean)) continue;
      lastStepByPath.set(clean.toLowerCase(), { path: clean, step, isPdf: /\.pdf$/i.test(clean) });
    }
  }

  const targets = [...lastStepByPath.entries()].filter(([key]) => !explicitlySavedPaths.has(key));
  if (!targets.length) return;

  const lib = await import('../index');
  const rawSpaceId = opts.context?.spaceId;
  const scopedSpaceId =
    rawSpaceId &&
    (!opts.allowedSpaceIds || opts.allowedSpaceIds.includes(rawSpaceId)) &&
    Boolean(await lib.getSpace(rawSpaceId).catch(() => undefined))
      ? rawSpaceId
      : undefined;

  const existingSummaries = await db.articleSummaries.toArray().catch(() => []);

  for (const [, entry] of targets) {
    const sourceKey = `${SOURCE_PREFIX}${entry.path}`;
    const existing = existingSummaries.find((a) => !a.deletedAt && a.source === sourceKey);
    try {
      let articleId: string | undefined;
      let articleTitle: string | undefined;

      if (entry.isPdf) {
        const binary = await readIceWorkspaceBinary(entry.path);
        if (!binary) continue;
        const fileName = entry.path.split('/').pop() || '文档.pdf';
        if (existing) {
          articleId = existing.id;
          articleTitle = existing.title;
        } else {
          const file = new File([binary.bytes.slice().buffer], fileName, { type: 'application/pdf' });
          const imported = await lib.importFile(file, {
            sourceType: scopedSpaceId ? 'notes' : 'article',
            ...(scopedSpaceId ? { spaceId: scopedSpaceId } : { readingNamespace: 'reading' })
          });
          await db.articleSummaries.update(imported.id, { source: sourceKey });
          articleId = imported.id;
          articleTitle = imported.title;
        }
      } else {
        const text = await readIceWorkspaceFile(entry.path);
        if (!text || !text.trim()) continue;
        const isHtml = /\.html?$/i.test(entry.path);
        const title = extractDocumentTitle(text, entry.path, isHtml);
        if (existing) {
          if (isHtml) {
            const { sanitizeReadableHtml, htmlToPlainBlocks } = await import('../html-reader');
            const clean = sanitizeReadableHtml(text, title);
            if (!clean.html || !clean.text.trim()) continue;
            const blocks = htmlToPlainBlocks(clean.html);
            await lib.updateArticleMeta(existing.id, {
              title,
              rawHtml: clean.html,
              blocks
            });
          } else {
            const { markdownToBlocks } = await import('../markdown');
            const blocks = markdownToBlocks(text);
            await lib.updateArticleMeta(existing.id, {
              title,
              rawMarkdown: text,
              blocks
            });
          }
          articleId = existing.id;
          articleTitle = title;
        } else {
          const importOpts = {
            source: sourceKey,
            sourceType: scopedSpaceId ? 'notes' as const : 'article' as const,
            ...(scopedSpaceId ? { spaceId: scopedSpaceId } : { readingNamespace: 'reading' as const })
          };
          const imported = isHtml
            ? await lib.importReadableHtml(text, title, importOpts)
            : await lib.importMarkdown(text, title, importOpts);
          articleId = imported.id;
          articleTitle = imported.title;
        }
      }

      if (articleId && entry.step.result?.ok) {
        const url = `#/read/${encodeURIComponent(articleId)}`;
        const prev = stepDataOf(entry.step);
        entry.step.result = {
          ...entry.step.result,
          data: {
            ...prev,
            articleId,
            articleTitle: articleTitle || entry.path,
            url,
            savedToLibrary: true,
            ...(scopedSpaceId ? { spaceId: scopedSpaceId } : {})
          }
        };
      }
    } catch {
      // Best-effort shelf mirroring: never break a successful file write if shelf import fails.
    }
  }
}
