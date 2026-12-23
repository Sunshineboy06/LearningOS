<script lang="ts">
  import {
    autoModelContextWindow,
    getModelContextWindowOverrides,
    getModelTiers,
    listAiProviders,
    onModelContextWindowChanged,
    onModelTiersChanged,
    onProvidersChanged,
    setModelContextWindowOverride,
    setModelTiers,
    type AiProviderConfig,
    type ModelTier,
    type ModelTierConfig
  } from '../../lib';
  import GlassSelect from '../GlassSelect.svelte';

  let tiers = $state<ModelTierConfig>(getModelTiers());
  let providers = $state<AiProviderConfig[]>(listAiProviders().filter((p) => p.enabled));
  let overrides = $state<Record<string, number>>(getModelContextWindowOverrides());
  let contextMessage = $state('');
  let saved = $state(false);

  $effect(() => {
    const offTiers = onModelTiersChanged(() => {
      tiers = getModelTiers();
    });
    const offContext = onModelContextWindowChanged(() => {
      overrides = getModelContextWindowOverrides();
    });
    // Adding, enabling or removing a provider elsewhere on this page must show up here at once.
    const offProviders = onProvidersChanged(refreshProviders);
    return () => {
      offTiers();
      offContext();
      offProviders();
    };
  });

  const contextModels = $derived.by(() => {
    const names = new Set<string>();
    for (const p of providers) {
      if (p.model) names.add(p.model);
      for (const m of p.models ?? []) if (m) names.add(m);
    }
    for (const m of [tiers.lightModel, tiers.strongModel]) if (m) names.add(m);
    return [...names].sort((a, b) => a.localeCompare(b));
  });

  function overrideFor(model: string): string {
    const value = overrides[model.trim().toLowerCase()];
    return value === undefined ? '' : String(value);
  }

  function saveContextWindow(model: string, input: HTMLInputElement) {
    const text = input.value.trim();
    try {
      if (!text) {
        overrides = setModelContextWindowOverride(model, null);
        contextMessage = `${model} 已恢复自动估算`;
      } else {
        const value = Number(text);
        if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) throw new Error('请输入正整数 tokens');
        overrides = setModelContextWindowOverride(model, value);
        contextMessage = `${model} 已保存为 ${value} tokens`;
      }
    } catch (err) {
      contextMessage = err instanceof Error ? err.message : '保存失败';
    } finally {
      input.value = overrideFor(model);
    }
  }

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
        {@const providerOptions = [{ value: '', label: '默认服务商' }, ...providers.map((p) => ({ value: p.id, label: p.label }))]}
        {@const modelOptions = [{ value: '', label: '服务商默认模型' }, ...modelsOf(pid).map((m) => ({ value: m, label: m }))]}
        <div class="row">
          <div class="row-head">
            <strong>{row.label}</strong>
            <span>{row.hint}</span>
          </div>
          <GlassSelect
            label={`${row.label}使用的服务商`}
            title={`${row.label}使用的服务商`}
            value={pid}
            display={providers.find((p) => p.id === pid)?.label ?? '默认服务商'}
            variant="field"
            placement="down"
            options={providerOptions}
            onChange={(value) => update(row.id, 'provider', value)}
          />
          <GlassSelect
            label={`${row.label}使用的模型`}
            title={`${row.label}使用的模型`}
            value={modelFor(row.id)}
            display={modelFor(row.id) || '服务商默认模型'}
            variant="field"
            placement="down"
            options={modelOptions}
            onChange={(value) => update(row.id, 'model', value)}
          />
        </div>
      {/each}
    </div>
    <div class="context-block">
      <div class="row-head">
        <strong>上下文窗口</strong>
        <span>按模型填写真实上限（tokens），留空使用内置估算；聊天在窗口一半时压缩较早对话，Ice 在长任务中途折叠较早的工具结果。</span>
      </div>
      {#if contextModels.length > 0}
        <div class="context-list">
          {#each contextModels as model (model)}
            <label class="context-row">
              <span class="context-model" title={model}>{model}</span>
              <input
                class="field-input context-input"
                type="number"
                min="1024"
                max="10000000"
                step="1024"
                aria-label={`${model} 的上下文窗口（tokens）`}
                value={overrideFor(model)}
                placeholder={`自动 ${autoModelContextWindow(model)}`}
                onchange={(event) => saveContextWindow(model, event.currentTarget)}
              />
              <span class="context-unit">tokens</span>
            </label>
          {/each}
        </div>
        {#if contextMessage}<p class="context-msg" role="status">{contextMessage}</p>{/if}
      {/if}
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
  .context-block { display: flex; flex-direction: column; gap: 10px; margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--rule); }
  .context-list { display: flex; flex-direction: column; gap: 10px; }
  .context-row { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) auto; gap: 10px; align-items: center; }
  .context-model { font-size: 13.5px; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .context-input { width: 100%; min-width: 0; }
  .context-unit { font-size: 12.5px; color: var(--ink-3); }
  .context-msg { margin: 0; font-size: 12.5px; color: var(--ink-3); }
  @media (max-width: 720px) { .row, .context-row { grid-template-columns: minmax(0, 1fr); } }
</style>
