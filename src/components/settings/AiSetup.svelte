<script lang="ts">
  import { onMount } from 'svelte';
  import { AI_PRESETS, listAiProviders, saveAiProvider, syncHfutAi4sHelper } from '../../lib';
  import GatewayAccountCard from '../GatewayAccountCard.svelte';
  import HfutHelperStatus from './HfutHelperStatus.svelte';
  import Icon from '../Icon.svelte';
  let {onSaved}: {onSaved?:()=>void} = $props();
  onMount(() => {
    void syncHfutAi4sHelper({ force: true });
  });
  let baseUrl = $state(AI_PRESETS[0].baseUrl);
  let model = $state(AI_PRESETS[0].model);
  let apiKey = $state('');
  let message = $state('');
  let activePreset = $derived(
    AI_PRESETS.find((preset) => preset.baseUrl === baseUrl.trim() && preset.model === model.trim())?.id ?? ''
  );
  // B5/C2 mockups: the account services stay folded behind one button until the user asks.
  let accountsOpen = $state(false);
  const HFUT_HELP_URL = 'http://172.31.243.207/#/research/help?doc=user-models-playground';
  const HFUT_KEYS_URL = 'http://172.31.243.207/#/research/compute?tab=keys';
  const HFUT_MODELS_URL = 'http://172.31.243.207/#/research/models';
  function applyPreset(preset: (typeof AI_PRESETS)[number]) {
    baseUrl = preset.baseUrl;
    model = preset.model;
    message = '';
  }
  function save(e:SubmitEvent) {
    e.preventDefault();
    const url = baseUrl.trim(), name = model.trim();
    if (!url || !name) { message = '请填写接口地址和模型名称。'; return; }
    try {
      const all = listAiProviders().filter(p=>!p.gateway);
      const match = all.find(p=>p.baseUrl === url && p.model === name);
      if (match) { message = '已有相同的服务商和模型，请在高级里编辑。'; return; }
      const saved = saveAiProvider({baseUrl:url,apiKey:apiKey.trim(),model:name,enabled:true,isDefault:!all.length});
      apiKey = '';
      message = '已保存 ' + saved.label;
      onSaved?.();
    } catch (err) { message = err instanceof Error ? err.message : '保存失败，请检查设置。'; }
  }
</script>

<section class="tile-card setup">
  {#if activePreset !== 'hfut-ai4s'}
    <details><summary>校内工具与连接状态</summary><HfutHelperStatus /></details>
  {/if}
  <div class="login-row">
    <div>
      <h2>用账号登录</h2>
      <p class="hint">选择已支持的账号服务，登录后就能用，不用自己找密钥。</p>
    </div>
    <button type="button" class="btn" class:btn-primary={!accountsOpen} aria-expanded={accountsOpen}
      onclick={() => (accountsOpen = !accountsOpen)}><Icon name="user" size={16} />
      {accountsOpen ? '收起' : '选择账号'}
    </button>
  </div>
  {#if accountsOpen}<GatewayAccountCard />{/if}
  <details>
    <summary>自己填 API Key</summary>
    <form onsubmit={save}>
      <div class="preset-picks" role="group" aria-label="常用平台">
        <span class="preset-label">常用平台</span>
        <div class="preset-chips">
          {#each AI_PRESETS as preset (preset.id)}
            <button
              type="button"
              class="preset-chip"
              class:is-active={activePreset === preset.id}
              onclick={() => applyPreset(preset)}
            >
              {preset.label}
            </button>
          {/each}
        </div>
      </div>
      {#if activePreset === 'hfut-ai4s'}
        <div class="preset-hint">
          <p>
            合肥工业大学 AI4S 科研平台需连接校园网（或学校 VPN）才能访问，手机流量/校外网络下页面和 API 都不可用；网页端用校园卡 CAS 登录，在「算力服务 → API 密钥」创建密钥；统一 OpenAI 兼容地址为
            <code>http://172.31.243.207/v1</code>，可填平台整页链接会自动纠正；模型 ID 可在「模型服务」查看。
          </p>
          <div class="preset-jumps">
            <a class="preset-jump is-primary" href={HFUT_KEYS_URL} target="_blank" rel="noopener noreferrer">
              前往平台获取 API Key ↗
            </a>
            <a class="preset-jump" href={HFUT_MODELS_URL} target="_blank" rel="noopener noreferrer">查看模型列表</a>
            <a class="preset-jump" href={HFUT_HELP_URL} target="_blank" rel="noopener noreferrer">接入说明</a>
          </div>
          <HfutHelperStatus compact showOfflineHint />
        </div>
      {/if}
      <label>接口地址<input class="field-input" type="url" required bind:value={baseUrl} /></label>
      <label>API Key<input class="field-input" type="password" autocomplete="off" bind:value={apiKey} /></label>
      <label>模型名称<input class="field-input" required bind:value={model} /></label>
      <button class="btn btn-primary" type="submit"><Icon name="check" size={16} />保存服务商</button>
      {#if message}<p role="status">{message}</p>{/if}
    </form>
  </details>
</section>
<style>
  .setup,form,label { display:grid; gap:14px; grid-template-columns:minmax(0,1fr); }
  .setup { padding:20px; }
  h2 { font-size:18px; margin:0; }
  .login-row { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
  .hint { margin:4px 0 0; font-size:13px; color:var(--ink-2); }
  label { gap:6px; }
  input { width:100%; }
  summary { cursor:pointer; font-weight:600; }
  details { border-top:1px solid var(--rule); padding-top:16px; }
  form { margin-top:16px; }
  .preset-picks { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
  .preset-label { font-size:12px; color:var(--ink-3); }
  .preset-chips { display:flex; flex-wrap:wrap; gap:6px; }
  .preset-chip {
    padding:4px 10px; border-radius:999px; border:1px solid var(--rule);
    background:var(--paper); color:var(--ink-2); font-size:12px; font-weight:600; cursor:pointer;
  }
  .preset-chip:hover { border-color:color-mix(in srgb,var(--green-700) 32%,var(--rule)); color:var(--ink); }
  .preset-chip.is-active {
    border-color:color-mix(in srgb,var(--green-700) 38%,var(--rule));
    background:var(--green-wash,#e9f5ef); color:var(--green-800,#14523d);
  }
  .preset-hint {
    margin:0; padding:8px 10px; border-radius:10px; border:1px solid var(--rule);
    background:var(--paper-2); color:var(--ink-2); font-size:12px; line-height:1.6;
    display:grid; gap:8px;
  }
  .preset-hint p { margin:0; }
  .preset-hint code { font-size:11.5px; color:var(--ink); }
  .preset-jumps { display:flex; flex-wrap:wrap; gap:6px; }
  .preset-jump {
    display:inline-flex; align-items:center; padding:3px 9px; border-radius:999px;
    border:1px solid var(--rule); background:var(--paper); color:var(--ink-2);
    font-size:12px; font-weight:600; text-decoration:none;
  }
  .preset-jump:hover { border-color:color-mix(in srgb,var(--green-700) 32%,var(--rule)); color:var(--ink); }
  .preset-jump.is-primary {
    border-color:color-mix(in srgb,var(--green-700) 38%,var(--rule));
    background:var(--green-wash,#e9f5ef); color:var(--green-800,#14523d);
  }
</style>
