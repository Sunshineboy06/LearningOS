<script lang="ts">
  import {
    PROFILE_SECTION_LABELS,
    PROFILE_SECTION_ORDER,
    localDate
  } from './memoryView';
  import type { LearnerMemoryProfile, LearnerProfileSectionKey, StudySpace } from '../../lib';

  interface Props {
    supported: boolean;
    loading: boolean;
    profile: LearnerMemoryProfile | null;
    spaces: StudySpace[];
    mode: 'footprints' | 'space';
    scope: string;
    onScopeChange: (next: string) => void;
    onRefresh: () => void;
  }

  let {
    supported,
    loading,
    profile,
    spaces,
    mode,
    scope,
    onScopeChange,
    onRefresh
  }: Props = $props();

  let spaceName = $derived(new Map(spaces.map((space) => [space.id, space.name])));

  let populatedSections = $derived.by(() => {
    if (!profile) return [] as Array<{ key: LearnerProfileSectionKey; items: LearnerMemoryProfile['sections'][LearnerProfileSectionKey] }>;
    return PROFILE_SECTION_ORDER
      .map((key) => ({ key, items: profile.sections[key] ?? [] }))
      .filter((entry) => entry.items.length > 0);
  });

  let emptySections = $derived.by(() => {
    if (!profile) return [] as LearnerProfileSectionKey[];
    return PROFILE_SECTION_ORDER.filter((key) => (profile.sections[key]?.length ?? 0) === 0);
  });

  function unknownHint(section: LearnerProfileSectionKey): string {
    const known = profile?.unknown.find((note) => {
      if (section === 'identity') return note.includes('身份背景');
      if (section === 'goal') return note.includes('学习目标');
      if (section === 'preference') return note.includes('学习偏好');
      if (section === 'habit') return note.includes('学习习惯');
      if (section === 'confusion') return note.includes('易混');
      if (section === 'english') return note.includes('英语学习证据');
      return false;
    });
    return known ?? '暂无证据，保持留白';
  }
</script>

{#if !supported}
  <div class="profile-quiet">
    <strong>暂无个人画像</strong>
    <p>当前接口暂不支持生成画像；已确认的记忆与学习证据仍可正常查看。</p>
  </div>
{:else if loading && !profile}
  <p class="v-hint">正在根据已确认记忆与学习证据生成画像…</p>
{:else if profile}
  <div class="profile-head">
    <p class="profile-desc">
      由已确认的记忆与真实学习证据在本地生成，不调用 AI、不编造；证据不足的维度保持安静留白。
    </p>
    <div class="profile-controls">
      {#if mode !== 'space' && spaces.length > 0}
        <select
          class="v-input scope-select"
          value={scope}
          onchange={(event) => onScopeChange((event.currentTarget as HTMLSelectElement).value)}
          aria-label="按课程筛选"
        >
          <option value="all">全部课程</option>
          <option value="global">只看全局</option>
          {#each spaces as space (space.id)}
            <option value={space.id}>{space.name}</option>
          {/each}
        </select>
      {/if}
      <button type="button" class="quiet-btn" disabled={loading} onclick={onRefresh}>
        {loading ? '刷新中…' : '刷新画像'}
      </button>
    </div>
  </div>

  {#if populatedSections.length === 0}
    <div class="profile-quiet" role="status">
      <strong>目前还没有足够的证据形成画像</strong>
      <p>
        先确认几条记忆，或完成一些学习与英语练习后，画像会在本地自然生长；数据少时这里保持留白，不硬凑结论。
      </p>
    </div>
  {:else}
    {#if profile.insufficientEvidence}
      <p class="profile-note" role="status">
        已有部分维度记录，其余维度证据尚不足，已保持留白。
      </p>
    {/if}
    <div class="profile-grid">
      {#each populatedSections as entry (entry.key)}
        <section class="profile-card" data-profile-section={entry.key}>
          <h3>{PROFILE_SECTION_LABELS[entry.key]}</h3>
          <ul>
            {#each entry.items as item, index (`${entry.key}-${index}`)}
              <li>
                <p class="item-text">{item.text}</p>
                {#if item.evidence}
                  <p class="item-evidence">依据：{item.evidence}</p>
                {/if}
                <p class="item-meta">
                  {item.scope === 'global' ? '全局' : (spaceName.get(item.spaceId ?? '') ?? '课程')} · {localDate(item.updatedAt)}
                </p>
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    </div>
  {/if}

  {#if emptySections.length > 0 || profile.unknown.length > 0}
    <details class="profile-unknown">
      <summary>尚未了解的维度（{Math.max(emptySections.length, profile.unknown.length)}）</summary>
      <ul>
        {#if emptySections.length > 0}
          {#each emptySections as section (section)}
            <li data-profile-section={section}>
              <strong>{PROFILE_SECTION_LABELS[section]}</strong>：{unknownHint(section)}
            </li>
          {/each}
        {:else}
          {#each profile.unknown as note (note)}
            <li>{note}</li>
          {/each}
        {/if}
      </ul>
    </details>
  {/if}
{:else}
  <div class="profile-quiet">
    <strong>暂时无法生成画像</strong>
    <p>可以稍后点「刷新画像」重试。</p>
  </div>
{/if}

<style>
  .profile-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .profile-desc {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--ink-3);
    max-width: 58ch;
  }
  .profile-controls {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .scope-select {
    width: auto;
    max-width: 180px;
    font-size: 12.5px;
    padding: 4px 10px;
  }
  .quiet-btn {
    background: transparent;
    border: none;
    padding: 5px 10px;
    border-radius: 7px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--ink-2);
    cursor: pointer;
  }
  .quiet-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ink) 6%, transparent);
    color: var(--ink);
  }
  .quiet-btn:disabled { opacity: 0.45; cursor: not-allowed; }

  .profile-quiet {
    padding: 28px 22px;
    border-radius: 14px;
    background: color-mix(in srgb, var(--glass-fill, rgba(255, 255, 255, 0.72)) 70%, transparent);
    border: 1px solid var(--glass-edge, rgba(255, 255, 255, 0.85));
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .profile-quiet strong {
    font-size: 14.5px;
    font-weight: 600;
    color: var(--ink);
  }
  .profile-quiet p {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.7;
    color: var(--ink-3);
    max-width: 56ch;
  }

  .profile-note {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .profile-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .profile-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 16px 18px;
    border-radius: 12px;
    background: var(--glass-fill, rgba(255, 255, 255, 0.72));
    border: 1px solid var(--glass-edge, rgba(255, 255, 255, 0.86));
    min-width: 0;
  }
  .profile-card h3 {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--green-700);
  }
  .profile-card ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .profile-card li {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-top: 10px;
    border-top: 1px solid color-mix(in srgb, var(--rule) 65%, transparent);
  }
  .profile-card li:first-child { padding-top: 0; border-top: 0; }
  .item-text { margin: 0; font-size: 14px; line-height: 1.6; color: var(--ink); overflow-wrap: anywhere; }
  .item-evidence {
    margin: 0;
    padding: 4px 8px;
    border-left: 2px solid color-mix(in srgb, var(--accent, #2b7fff) 50%, transparent);
    font-size: 12px;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }
  .item-meta { margin: 0; font-size: 11.5px; color: var(--ink-3); }

  .profile-unknown {
    font-size: 12.5px;
    color: var(--ink-3);
    padding: 6px 2px;
  }
  .profile-unknown summary {
    cursor: pointer;
    font-weight: 500;
    color: var(--ink-2);
    user-select: none;
  }
  .profile-unknown ul {
    margin: 8px 0 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    line-height: 1.6;
  }
  .profile-unknown li strong {
    font-weight: 600;
    color: var(--ink-2);
  }

  @media (max-width: 720px) {
    .profile-grid { grid-template-columns: 1fr; }
  }
</style>
