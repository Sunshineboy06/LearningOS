<script lang="ts">
  import Icon from './Icon.svelte';
  import GlassSelect from './GlassSelect.svelte';
  import { onMount } from 'svelte';
  import {
    listGatewayAccounts, startGatewayLogin, pollGatewayLogin, logoutGateway,
    getGatewayCredits, claimGatewayCheckin, listGatewayModels, chooseGatewayModel,
    getGatewayModel, listGatewayRewards, takeGatewayReward, testAiConnection, resolveAiProvider,
    type GatewayAccount, type GatewayCredits, type GatewayModel, type GatewayProvider, type GatewayReward
  } from '../lib';

  interface Props {
    id: GatewayProvider;
    name: string;
    loginLabel: string;
    growth?: boolean;
    checkin?: boolean;
  }
  let { id, name, loginLabel, growth = false, checkin = true }: Props = $props();

  let account = $state<GatewayAccount>();
  let credits = $state<GatewayCredits>();
  let models = $state<GatewayModel[]>([]);
  let model = $state('');
  let tasks = $state<GatewayReward[]>();
  let busy = $state('');
  let notice = $state('');
  let error = $state('');
  let authUrl = $state('');
  let online = $state(false);
  let timer: ReturnType<typeof setTimeout>;
  let alive = true;
  const message = (e: unknown) => e instanceof Error ? e.message : '操作失败，请稍后重试';
  let total = $derived(credits?.wallets.reduce((n,w) => n + Math.max(0,w.total),0) ?? 0);
  let modelOptions = $derived(models.map((entry) => ({ value: entry.id, label: entry.name })));
  let modelLabel = $derived(models.find((entry) => entry.id === model)?.name ?? model);

  async function run(label: string, job: () => Promise<void>) {
    if (busy) return;
    busy = label;
    error = notice = '';
    try { await job(); }
    catch (e) { error = message(e); }
    finally { busy = ''; }
  }
  async function refresh() {
    tasks = credits = undefined;
    models = [];
    account = undefined;
    online = false;
    account = (await listGatewayAccounts()).find(a => a.provider === id);
    online = !!account;
    if (!account?.loggedIn) return;
    models = await listGatewayModels(id);
    model = getGatewayModel(id) ?? '';
    credits = await getGatewayCredits(id);
  }
  async function poll() {
    if (!alive || !authUrl) return;
    try {
      const result = await pollGatewayLogin(id);
      if (!alive || !authUrl) return;
      if (result.pending) { timer = setTimeout(poll, 3000); return; }
      authUrl = '';
      await run('正在同步账号', refresh);
      // First login of the day: claim the daily points immediately instead of waiting for the next launch.
      if (alive && checkin && !account?.enterprise) {
        try {
          const claimed = await claimGatewayCheckin(id);
          if (claimed.ok && !claimed.already) {
            notice = claimed.message + (claimed.points ? '，获得 ' + claimed.points + ' 积分' : '');
          } else if (claimed.already) {
            notice = claimed.message || '今天已签到';
          }
          credits = await getGatewayCredits(id);
        } catch {
          // Manual check-in stays available in the card.
        }
      }
    } catch (e) { authUrl = ''; error = message(e); }
  }
  async function login() {
    const popup = window.open('about:blank', '_blank');
    if (popup) popup.opener = null;
    try {
      const result = await startGatewayLogin(id);
      if (!alive) { popup?.close(); return; }
      authUrl = result.authUrl ?? 'pending';
      if (result.authUrl && popup) popup.location.replace(result.authUrl);
      else popup?.close();
      timer = setTimeout(poll, 3000);
    } catch (e) { popup?.close(); throw e; }
  }
  async function logout() {
    clearTimeout(timer);
    authUrl = '';
    await logoutGateway(id);
    await refresh();
  }
  async function doCheckin() {
    const result = await claimGatewayCheckin(id);
    notice = result.message + (result.points ? '，获得 ' + result.points + ' 积分' : '');
    credits = await getGatewayCredits(id);
  }
  async function rewards() {
    tasks = await listGatewayRewards(id);
    if (!tasks.length) notice = '当前没有可显示的成长任务';
  }
  async function test() {
    const provider = resolveAiProvider('gateway:' + id);
    if (provider?.gateway !== id) throw new Error('请重新登录并选择模型');
    await testAiConnection(provider);
    notice = '模型连接成功';
  }
  onMount(() => {
    void run('正在检测本机网关', refresh);
    const onAutoCheckin = (event: Event) => {
      const results = (event as CustomEvent).detail as
        | Array<{ provider: string; ok: boolean; already?: boolean; points?: number; message?: string }>
        | undefined;
      const mine = results?.find((r) => r.provider === id && r.ok);
      if (!mine) return;
      if (!mine.already && mine.message) {
        notice = `${mine.message}${mine.points ? '，获得 ' + mine.points + ' 积分' : ''}`;
      }
      void getGatewayCredits(id).then((value) => (credits = value)).catch(() => {});
    };
    window.addEventListener('lo:gateway-checkin', onAutoCheckin);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener('lo:gateway-checkin', onAutoCheckin);
    };
  });
</script>

<div class="panel">
  <div class="row">
    <strong>{name}</strong>
    {#if account?.loggedIn}
      <span class="active">{account.nickname || '已登录'} · {account.enterprise ? '企业版' : '个人版'}</span>
      <button type="button" class="btn btn-sm" disabled={!!busy} onclick={() => run('正在退出', logout)}><Icon name="user" size={16} />退出登录</button>
    {:else if authUrl}
      <span role="status">等待浏览器授权，10 分钟内有效</span>
      {#if authUrl !== 'pending'}<a href={authUrl} target="_blank" rel="noopener noreferrer">重新打开授权页</a>{/if}
      <button type="button" class="btn btn-sm" onclick={() => run('正在取消', logout)}>取消</button>
    {:else if online}
      <span>通过浏览器授权，无需填写 API Key</span>
      <button type="button" class="btn btn-sm btn-primary" disabled={!!busy}
        onclick={() => run('正在打开授权页', login)}><Icon name="user" size={16} />{loginLabel}</button>
    {:else if !busy}
      <span>请启动新版 LearningOS.exe，返回这里刷新。</span>
    {/if}
  </div>
  {#if account?.loggedIn}
    {#if models.length}
      <div class="row">
        <span>对话模型</span>
        <div class="model-pick">
          <GlassSelect
            id={'gateway-model-' + id}
            label="对话模型"
            title="选择对话模型"
            value={model}
            display={modelLabel}
            icon="sparkles"
            variant="field"
            placement="down"
            options={modelOptions}
            disabled={!!busy}
            onChange={(value) => { model = value; chooseGatewayModel(id, value); }}
          />
        </div>
        <button type="button" class="btn btn-sm" disabled={!!busy} onclick={() => run('正在测试',test)}><Icon name="sparkles" size={16} />测试模型</button>
      </div>
      {#if models[0].fallback}<p>实时目录不可用，暂列候选模型，实际权限以平台为准。</p>{/if}
    {/if}
    <div class="row">
      <span>剩余积分　{credits?.unlimited ? '不限' : credits?.available ?? '未知'}</span>
      {#if total > 0 && credits?.available != null && !credits.unlimited}
        <progress aria-label="剩余积分" value={credits.available} max={total}></progress>
      {/if}
      {#if !account.enterprise && (checkin || growth)}
        {#if checkin}
          <button type="button" class="btn btn-sm" disabled={!!busy} onclick={() => run('正在签到',doCheckin)}>签到</button>
        {/if}
        {#if growth}
          <button type="button" class="btn btn-sm" disabled={!!busy} onclick={() => run('正在获取任务',rewards)}><Icon name="footprints" size={16} />成长任务</button>
        {/if}
      {/if}
    </div>
    {#if growth}
      {#each tasks ?? [] as task}
        <div class="row">
          <span>{task.name}</span>
          <button type="button" class="btn btn-sm" disabled={!!busy} onclick={() => run('正在处理',async () => {
            await takeGatewayReward(id,task.code,task.claimable ? 'claim' : 'accept');
            notice = task.claimable ? '已领取奖励' : '已接受任务';
            await rewards();
            credits = await getGatewayCredits(id);
          })}><Icon name="check" size={16} />{task.claimable ? '领取奖励' : '接受任务'}</button>
        </div>
      {/each}
    {/if}
  {/if}
  {#if busy || notice}<p role="status">{busy || notice}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
</div>

<style>
  .row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .row > :last-child { margin-left: auto; }
  .panel { padding: 14px 16px; border: 1px solid var(--rule); border-radius: 12px; }
  .panel > * + .row, .panel p { margin-top: 10px; }
  span, p { color: var(--ink-2); font-size: 13px; line-height: 1.65; overflow-wrap: anywhere; }
  .active, progress { color: var(--green-700); accent-color: var(--green-700); }
  .model-pick { flex: 1 1 180px; min-width: 0; }
  [role="alert"] { color: var(--danger, #b42318); }
</style>
