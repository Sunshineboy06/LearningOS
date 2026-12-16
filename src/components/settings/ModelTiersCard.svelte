<script lang="ts">
  import {
    getModelTiers,
    listAiProviders,
    onModelTiersChanged,
    onProvidersChanged,
    setModelTiers,
    type AiProviderConfig,
    type ModelTier,
    type ModelTierConfig
  } from '../../lib';

  let tiers = $state<ModelTierConfig>(getModelTiers());
  let providers = $state<AiProviderConfig[]>(listAiProviders().filter((p) => p.enabled));
  let saved = $state(false);

  $effect(() => {
    const offTiers = onModelTiersChanged(() => {
      tiers = getModelTiers();
    });
    // Adding, enabling or removing a provider elsewhere on this page must show up here at once.
    const offProviders = onProvidersChanged(refreshProviders);
    return () => {
      offTiers();
      offProviders();
    };
  });

  const ROWS: { id: ModelTier; label: string; hint: string }[] = [
    { id: 'light', label: '轻量模型', hint: '查词、翻译、整理草稿、分类问题。要快、要便宜。' },
    { id: 'strong', label: '强推理模型', hint: '深度理解、批判思维、跨课程洞察、考前讲义。要准、要深。' }
  ];

  function providerFor(tier: ModelTier): string {
    return (tier === 'light' ? tiers.light : tiers.strong) ?? '';
  }

  function modelFor(tier: ModelTier): string {
    return (tier === 'light' ? tiers.lightModel : tiers.strongModel) ?? '';
  }

  function modelsOf(id: string): string[] {
    const p = providers.find((x) => x.id === id) ?? providers.find((x) => x.isDefault) ?? providers[0];
    if (!p) return [];
    return [...new Set([p.model, ...(p.models ?? [])].filter(Boolean))];
  }

  function update(tier: ModelTier, field: 'provider' | 'model', value: string) {
    const v = value || null;
    const patch = field === 'provider'
      ? (tier === 'light' ? { light: v, lightModel: null } : { strong: v, strongModel: null })
      : (tier === 'light' ? { lightModel: v } : { strongModel: v });
    tiers = setModelTiers(patch);
    saved = true;
    setTimeout(() => (saved = false), 1600);
  }

  function refreshProviders() {
    providers = listAiProviders().filter((p) => p.enabled);
  }
</script>

<section class="tile-card settings-card" aria-labelledby="tiers-heading">
  <div class="section-head">
    <h2 id="tiers-heading" class="section-title">模型分工</h2>
    <p class="section-desc">
      日常的小事交给便宜的模型，真正需要思考的交给强模型。不设置时都用默认服务商。
      {#if saved}<span class="ok" role="status">已保存</span>{/if}
    </p>
  </div>
  {#if providers.length === 0}
    <p class="section-desc">先在上面的「多 AI 服务商」里添加并启用至少一个服务商，就可以在这里分工。</p>
  {:else}
    <div class="rows">
      {#each ROWS as row (row.id)}
        {@const pid = providerFor(row.id)}
        <div class="row">
          <div class="row-head">
            <strong>{row.label}</strong>
            <span>{row.hint}</span>
          </div>
          <select class="v-input" value={pid} aria-label={`${row.label}使用的服务商`}
            onchange={(e) => update(row.id, 'provider', e.currentTarget.value)}>
            <option value="">默认服务商</option>
            {#each providers as p (p.id)}<option value={p.id}>{p.label}</option>{/each}
          </select>
          <select class="v-input" value={modelFor(row.id)} aria-label={`${row.label}使用的模型`}
            onchange={(e) => update(row.id, 'model', e.currentTarget.value)}>
            <option value="">服务商默认模型</option>
            {#each modelsOf(pid) as m (m)}<option value={m}>{m}</option>{/each}
          </select>
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .rows { display: flex; flex-direction: column; gap: 14px; }
  .row { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr); gap: 10px; align-items: center; }
  .row-head { display: flex; flex-direction: column; gap: 2px; }
  .row-head strong { font-size: 14px; color: var(--ink); }
  .row-head span { font-size: 12.5px; color: var(--ink-3); line-height: 1.5; }
  .ok { margin-left: 8px; color: var(--success, #1d6b48); font-weight: 600; }
  @media (max-width: 720px) { .row { grid-template-columns: minmax(0, 1fr); } }
</style>
