<script lang="ts">
  import { getArticleBlob, listArticles, listLessonAssets, listLessons, type LessonAssetKind } from '../../lib';

  interface Props {
    includeBlobs: boolean;
    onChange: (value: boolean) => void;
  }

  let { includeBlobs, onChange }: Props = $props();

  type Group = 'board' | 'audio' | 'files';
  const GROUP_OF: Record<LessonAssetKind, Group> = {
    board: 'board', photo: 'board', audio: 'audio', slides: 'files', transcript: 'files', file: 'files'
  };
  const GROUP_LABEL: Record<Group, string> = { board: '板书与课堂照片', audio: '课堂录音', files: '课件、字幕与其他课堂文件' };

  let lessonGroups = $state<Record<Group, { count: number; bytes: number }> | null>(null);
  let materialCount = $state<number | null>(null);
  let materialBytes = $state<number | null>(null);
  let measuring = $state(false);

  async function load() {
    const groups: Record<Group, { count: number; bytes: number }> = {
      board: { count: 0, bytes: 0 }, audio: { count: 0, bytes: 0 }, files: { count: 0, bytes: 0 }
    };
    const seen = new Set<string>();
    for (const lesson of await listLessons()) {
      for (const asset of await listLessonAssets(lesson.id)) {
        // Identical uploads are stored once, so count each original once.
        if (seen.has(asset.sha256)) continue;
        seen.add(asset.sha256);
        const g = groups[GROUP_OF[asset.kind] ?? 'files'];
        g.count += 1;
        g.bytes += asset.size;
      }
    }
    lessonGroups = groups;
    materialCount = (await listArticles()).filter((a) => a.hasBlob).length;
  }

  $effect(() => {
    void load();
  });

  async function measureMaterials() {
    measuring = true;
    let total = 0;
    try {
      // One at a time so large PDFs are not all held in memory together.
      for (const a of (await listArticles()).filter((x) => x.hasBlob)) {
        const blob = await getArticleBlob(a.id);
        total += blob?.size ?? 0;
      }
      materialBytes = total;
    } finally {
      measuring = false;
    }
  }

  function size(bytes: number): string {
    if (bytes <= 0) return '0 KB';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  }

  let lessonTotal = $derived(lessonGroups ? lessonGroups.board.bytes + lessonGroups.audio.bytes + lessonGroups.files.bytes : 0);
</script>

<div class="attachments">
  <label class="check-label">
    <input type="checkbox" checked={includeBlobs} onchange={(e) => onChange(e.currentTarget.checked)} />
    <span>同时导出原件（下面这些文件的原始字节，体积会显著增大）</span>
  </label>
  <ul class="inventory">
    <li>
      <span>资料原件（PDF、Word、PPT 等）</span>
      <span>
        {materialCount === null ? '统计中…' : `${materialCount} 份`}
        {#if materialBytes !== null}· {size(materialBytes)}{:else if materialCount}
          <button type="button" class="link-btn" disabled={measuring} onclick={measureMaterials}>{measuring ? '计算中…' : '计算大小'}</button>
        {/if}
      </span>
    </li>
    {#if lessonGroups}
      {#each Object.entries(GROUP_LABEL) as [g, label] (g)}
        {@const v = lessonGroups[g as Group]}
        <li><span>{label}</span><span>{v.count} 个 · {size(v.bytes)}</span></li>
      {/each}
    {/if}
  </ul>
  <p class="muted-note">
    {#if includeBlobs}
      这次导出会带上以上原件{lessonGroups ? `（课堂部分约 ${size(lessonTotal)}，写进备份文件后还会再大约三分之一）` : ''}，换设备后能看到原图、听到原录音。原件合计太大、一个备份文件放不下时，会跳过最大的几个，导出后列出它们，请另外保存这些原文件。
    {:else}
      不勾选时只导出文字和识别结果：换设备恢复后，板书原图、课堂录音和资料原件都不会出现，需要重新拖入原文件补回。在书架或课程资料列表中点击标有「缺原件」的资料，选择「重新导入原件」。
    {/if}
    下方「本地快照」始终不含这些原件，只用于回滚数据。
  </p>
</div>

<style>
  .attachments { display: flex; flex-direction: column; gap: 8px; }
  .inventory { list-style: none; margin: 0; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--rule); display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--ink-2); }
  .inventory li { display: flex; justify-content: space-between; gap: 12px; }
  .inventory li > span:last-child { color: var(--ink); white-space: nowrap; }
  .link-btn { border: 0; background: none; padding: 0 0 0 6px; color: var(--green-700); font: inherit; font-size: 12.5px; cursor: pointer; text-decoration: underline; }
  .muted-note { margin: 0; font-size: 12.5px; line-height: 1.6; color: var(--ink-3); }
  .check-label { display: flex; gap: 8px; align-items: flex-start; font-size: 13.5px; }
</style>
