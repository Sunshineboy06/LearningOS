<script lang="ts">
  import { AI_PRESETS, listAiProviders, saveAiProvider } from '../../lib';
  import GatewayAccountCard from '../GatewayAccountCard.svelte';
  import Icon from '../Icon.svelte';
  let {onSaved}: {onSaved?:()=>void} = $props();
  let baseUrl = $state(AI_PRESETS[0].baseUrl);
  let model = $state(AI_PRESETS[0].model);
  let apiKey = $state('');
  let message = $state('');
  // B5/C2 mockups: the account services stay folded behind one button until the user asks.
  let accountsOpen = $state(false);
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
</style>
