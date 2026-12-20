<script lang="ts">
  import Icon from '../Icon.svelte';
  import Guide from '../Guide.svelte';
  import { setVoiceProofreadEnabled, voiceProofreadEnabled } from '../dictation';
  import {
    BUNDLED_PIPER_VOICE_AVAILABLE,
    getModelDownloadSource,
    getSemanticIndexStatus,
    installLocalModel,
    listLocalModels,
    onLocalModelsChanged,
    onSemanticIndexChanged,
    rebuildSemanticIndex,
    removeLocalModel,
    setModelDownloadSource,
    type LocalModelPack,
    type LocalModelStatus,
    type ModelDownloadSource,
    type ModelInstallProgress,
    type SemanticIndexStatus
  } from '../../lib';

  // Speech figures come from docs/reports/core-V3c-quality.md (10-minute lecture, 16 GB laptop).
  const INFO: Record<
    LocalModelPack,
    { title: string; hint: string; badge?: string; need?: string; source?: string }
  > = {
    embedding: { title: '语义检索', hint: '按意思找笔记、板书、转写和资料，边读边问引用的出处更准。' },
    'asr-base': {
      title: '语音转写 · 标准',
      badge: '推荐',
      hint: '把课堂录音转成带时间点的文字，转得快、省内存。同音错字较多，配置了 AI 时可以用 AI 校对一遍，错字会少很多。',
      need: '内存 8 GB 即可 · 10 分钟录音约 2 分钟转完'
    },
    'asr-small': {
      title: '语音转写 · 高精度',
      hint: '不用 AI 也更准，专业术语很少出错，适合想完全离线的时候。两个都装时转写默认用它。',
      need: '建议内存 16 GB · 转写较慢，10 分钟录音约 6 分钟'
    },
    'pronunciation-en': {
      title: '英语发音评分',
      badge: '新',
      hint: '跟读录音在本机评分，给出句子、单词和音素反馈；只在本机计算，不上传录音。',
      need: '约 76 MB · 需麦克风；安装后仅在跟读时加载',
      source: 'CNB Release（learningos-release）'
    },
    'tts-std-female': {
      title: '英语标准女声',
      badge: '可选',
      hint: 'LJSpeech 标准女声（22 kHz，美音，公有领域），响应快、占用低，适合日常朗读与背单词；发布版不内置，安装后在「阅读与语音 › 朗读语音」里切换，只在本机合成。',
      need: '约 64 MB · 仅桌面版；Beta 版已内置',
      source: 'CNB Release（learningos-release）'
    },
    'tts-std-male': {
      title: '英语标准男声',
      badge: '可选',
      hint: 'Joe 标准男声（22 kHz，美音，CC0），适合英语对话或更偏好男声的朗读；发布版不内置，安装后在「阅读与语音 › 朗读语音」里切换，只在本机合成。',
      need: '约 63 MB · 仅桌面版；Beta 版已内置',
      source: 'CNB Release（learningos-release）'
    },
    'tts-std-gb-female': {
      title: '英语标准英音女声',
      badge: '英音',
      hint: 'Cori 标准英音女声（22 kHz，英音，CC BY 4.0 · NVIDIA Hi-Fi TTS），适合四六级、雅思听力与英音模仿；发布版不内置，安装后在「阅读与语音 › 朗读语音」里切换，只在本机合成。',
      need: '约 63 MB · 仅桌面版',
      source: 'CNB Release（learningos-release）'
    }
  };
  const VOICE_PACKS = new Set<LocalModelPack>(['tts-std-female', 'tts-std-male', 'tts-std-gb-female']);
  const BUNDLED_VOICE_PACKS = new Set<LocalModelPack>(['tts-std-female', 'tts-std-male']);

  function isBundledPack(pack: LocalModelPack): boolean {
    return BUNDLED_PIPER_VOICE_AVAILABLE && BUNDLED_VOICE_PACKS.has(pack);
  }

  let packs = $state<LocalModelStatus[]>([]);
  let source = $state<ModelDownloadSource>(getModelDownloadSource());
  let aiProofread = $state(voiceProofreadEnabled());
  let progress = $state<Partial<Record<LocalModelPack, ModelInstallProgress>>>({});
  let errors = $state<Partial<Record<LocalModelPack, string>>>({});
  let confirmRemove = $state<LocalModelPack | null>(null);
  let index = $state<SemanticIndexStatus | null>(null);
  let rebuilding = $state(false);
  const controllers = new Map<LocalModelPack, AbortController>();

  let corePacks = $derived(packs.filter((p) => !VOICE_PACKS.has(p.pack)));
  let voicePacks = $derived(packs.filter((p) => VOICE_PACKS.has(p.pack)));
  let voiceInstalledCount = $derived(
    voicePacks.filter((p) => p.state === 'installed' || isBundledPack(p.pack)).length
  );
  let voiceFullBytes = $derived(voicePacks.reduce((sum, p) => sum + p.sizeBytes, 0));
  let voiceInstalledBytes = $derived(
    voicePacks.reduce((sum, p) => {
      if (!(p.state === 'installed' || isBundledPack(p.pack))) return sum;
      return sum + (p.state === 'installed' && p.installedBytes ? p.installedBytes : p.sizeBytes);
    }, 0)
  );

  async function refresh() {
    packs = await listLocalModels();
    index = await getSemanticIndexStatus();
  }

  $effect(() => {
    void refresh();
    const offModels = onLocalModelsChanged(() => void refresh());
    const offIndex = onSemanticIndexChanged(async () => {
      index = await getSemanticIndexStatus();
    });
    return () => {
      offModels();
      offIndex();
      for (const c of controllers.values()) c.abort();
    };
  });

  function mb(bytes: number): string {
    return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
  }

  function pct(p: ModelInstallProgress): number {
    return p.totalBytes > 0 ? Math.min(100, Math.round((p.loadedBytes / p.totalBytes) * 100)) : 0;
  }

  function stateLabel(p: LocalModelStatus): string {
    if (isBundledPack(p.pack)) return '已内置';
    if (progress[p.pack] !== undefined || p.state === 'downloading') return '下载中';
    if (p.state === 'installed') return p.location === 'browser' ? '已安装（存在浏览器里）' : '已安装';
    if (p.state === 'failed') return '安装失败';
    if (p.state === 'unsupported') return '当前环境不支持';
    return '未安装';
  }

  async function install(pack: LocalModelPack) {
    if (controllers.has(pack)) return;
    const controller = new AbortController();
    controllers.set(pack, controller);
    errors = { ...errors, [pack]: undefined };
    progress = { ...progress, [pack]: { pack, loadedBytes: 0, totalBytes: 0 } };
    try {
      await installLocalModel(pack, {
        signal: controller.signal,
        onProgress: (p) => {
          progress = { ...progress, [pack]: p };
        }
      });
    } catch (err) {
      if (!controller.signal.aborted) {
        errors = { ...errors, [pack]: err instanceof Error ? err.message : '安装失败，请稍后再试。' };
      }
    } finally {
      controllers.delete(pack);
      progress = { ...progress, [pack]: undefined };
      await refresh();
    }
  }

  function cancel(pack: LocalModelPack) {
    controllers.get(pack)?.abort();
  }

  async function remove(pack: LocalModelPack) {
    if (confirmRemove !== pack) {
      confirmRemove = pack;
      return;
    }
    confirmRemove = null;
    try {
      await removeLocalModel(pack);
    } catch (err) {
      errors = { ...errors, [pack]: err instanceof Error ? err.message : '删除失败，请重试。' };
    }
    await refresh();
  }

  function changeSource(value: string) {
    source = value === 'official' ? 'official' : 'mirror';
    setModelDownloadSource(source);
  }

  function changeProofread(checked: boolean) {
    aiProofread = checked;
    setVoiceProofreadEnabled(checked);
  }

  async function rebuild() {
    rebuilding = true;
    try {
      index = await rebuildSemanticIndex();
    } finally {
      rebuilding = false;
    }
  }

  const busy = (pack: LocalModelPack) => progress[pack] !== undefined;
</script>

<section class="tile-card settings-card" aria-labelledby="local-models-heading">
  <div class="section-head">
    <h2 id="local-models-heading" class="section-title">本地功能包 <Guide id="localModels"/></h2>
    <p class="section-desc">
      装在本机的小模型。装好以后断网也能用，笔记和录音都不会发给任何服务器。只有你点「安装」时才会下载模型文件。
    </p>
  </div>

  <label class="source">
    <span>下载来源</span>
    <select class="v-input" value={source} onchange={(e) => changeSource(e.currentTarget.value)}>
      <option value="mirror">国内镜像 hf-mirror.com（推荐）</option>
      <option value="official">官方 huggingface.co</option>
    </select>
  </label>
  <p class="source-note v-hint">
    语义检索与语音转写使用上面的下载来源；发音评分包与英语语音包从 learningos-release 仓库获取。发布版不内置语音包，由你选择后再下载。
  </p>

  <label class="proofread">
    <input
      type="checkbox"
      checked={aiProofread}
      onchange={(e) => changeProofread(e.currentTarget.checked)}
    />
    <span>
      语音输入后用 AI 校对
      <small>把识别出的文字发给当前 AI 服务改正同音错字（约多 0.3 秒，未配置 AI 时自动跳过）；关闭后只在本机转写。</small>
    </span>
  </label>

  {#snippet packCard(p: LocalModelStatus)}
    {@const prog = progress[p.pack]}
    {@const err = errors[p.pack] ?? (p.state === 'failed' || p.state === 'unsupported' ? p.error : undefined)}
    <li class="pack">
      <div class="pack-head">
        <div class="pack-text">
          <strong>{INFO[p.pack].title}{#if INFO[p.pack].badge}<em class="badge">{INFO[p.pack].badge}</em>{/if}</strong>
          <span>{INFO[p.pack].hint}</span>
          {#if INFO[p.pack].need}<span class="need">{INFO[p.pack].need}</span>{/if}
        </div>
        <span class="state" class:on={p.state === 'installed' || isBundledPack(p.pack)}>{stateLabel(p)}</span>
      </div>

      <div class="pack-meta">
        <span>约 {mb(p.state === 'installed' && p.installedBytes ? p.installedBytes : p.sizeBytes)}</span>
        {#if INFO[p.pack].source}<span>来源：{INFO[p.pack].source}</span>{/if}
        <span class="model-id">{p.modelId}</span>
      </div>

      {#if prog}
        <div class="bar" role="progressbar" aria-label={`${INFO[p.pack].title}下载进度`}
          aria-valuemin="0" aria-valuemax="100" aria-valuenow={pct(prog)}>
          <i style:width="{pct(prog)}%"></i>
        </div>
        <p class="prog-line">
          {prog.totalBytes > 0 ? `${mb(prog.loadedBytes)} / ${mb(prog.totalBytes)}（${pct(prog)}%）` : '正在连接下载来源…'}
        </p>
      {/if}

      {#if err}<p class="err" role="alert">{err}</p>{/if}

      <div class="actions">
        {#if isBundledPack(p.pack)}
          <p class="bundled-note">Beta 测试版已内置该语音，无需下载；正式发布版会改为由用户按需选择下载。</p>
        {:else if busy(p.pack)}
          <button type="button" class="btn btn-sm" onclick={() => cancel(p.pack)}><Icon name="close" size={16} />取消下载</button>
        {:else if p.state === 'installed'}
          <button type="button" class="btn btn-sm" class:btn-danger={confirmRemove === p.pack}
            onclick={() => void remove(p.pack)}>
            {confirmRemove === p.pack ? '确认删除' : '删除'}
          </button>
          {#if confirmRemove === p.pack}
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => (confirmRemove = null)}><Icon name="close" size={16} />不删了</button>
          {/if}
        {:else if p.state !== 'unsupported'}
          <button type="button" class="btn btn-primary btn-sm" onclick={() => void install(p.pack)}>
            {p.state === 'failed' ? '重新安装' : '安装'}
          </button>
        {/if}
      </div>

      {#if p.pack === 'embedding' && p.state === 'installed' && index}
        <div class="index-line">
          <span>
            {#if !index.available}
              模型没有加载成功，搜索和问答暂时只按关键词匹配。
            {:else if index.running}
              正在建立索引：已完成 {index.indexed} 条，还剩 {index.pending} 条（只在空闲时进行）
            {:else}
              已索引 {index.indexed} 条{index.pending ? `，还有 ${index.pending} 条等空闲时处理` : ''}
            {/if}
          </span>
          <button type="button" class="btn btn-ghost btn-sm" disabled={rebuilding || index.running} onclick={() => void rebuild()}><Icon name="rotate" size={16} />
            {rebuilding ? '正在重建…' : '重建索引'}
          </button>
        </div>
        {#if index.error}<p class="err" role="alert">{index.error}</p>{/if}
      {/if}
    </li>
  {/snippet}

  <ul class="packs">
    {#each corePacks as p (p.pack)}
      {@render packCard(p)}
    {/each}
  </ul>

  {#if voicePacks.length > 0}
    <div class="voice-group" aria-labelledby="voice-pack-group-heading">
      <div class="voice-group-head">
        <div class="voice-group-text">
          <h3 id="voice-pack-group-heading" class="voice-group-title">英语离线语音包</h3>
          <p class="voice-group-summary">
            {#if voiceInstalledCount === 0}
              已安装 0 / {voicePacks.length} · 全套约 {mb(voiceFullBytes)}
            {:else}
              已安装 {voiceInstalledCount} / {voicePacks.length} · 已占 {mb(voiceInstalledBytes)}（全套约 {mb(voiceFullBytes)}）
            {/if}
          </p>
        </div>
        <a class="voice-group-link" href="#/settings?tab=reading">前往阅读与语音试听或切换</a>
      </div>
      <details class="voice-group-details">
        <summary>管理语音包（下载 / 取消 / 删除）</summary>
        <ul class="packs voice-packs">
          {#each voicePacks as p (p.pack)}
            {@render packCard(p)}
          {/each}
        </ul>
      </details>
    </div>
  {/if}
</section>

<style>
  .source { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; font-size: 13.5px; color: var(--ink-2); }
  .source select { max-width: 300px; }
  .source-note { margin: 0 0 14px; }
  .proofread { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 14px; font-size: 13.5px; color: var(--ink-2); line-height: 1.55; cursor: pointer; }
  .proofread input { margin-top: 3px; accent-color: var(--accent); }
  .proofread small { display: block; color: var(--ink-3); font-size: 12px; }
  .packs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
  .pack { border: 1px solid var(--rule); border-radius: 14px; padding: 14px 16px; background: var(--card); }
  .pack-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  .pack-text { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .pack-text strong { font-size: 14.5px; color: var(--ink); }
  .pack-text span { font-size: 12.5px; color: var(--ink-3); line-height: 1.6; }
  .pack-text .need { color: var(--ink-2); }
  .badge { margin-left: 8px; padding: 1px 8px; border-radius: 999px; font-size: 11.5px; font-style: normal; font-weight: 600;
    vertical-align: 1px; color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
  .state { flex: none; font-size: 12px; padding: 2px 10px; border-radius: 999px; background: var(--rule); color: var(--ink-2); white-space: nowrap; }
  .state.on { background: color-mix(in srgb, var(--success, #1d6b48) 14%, transparent); color: var(--success, #1d6b48); }
  .pack-meta { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 8px; font-size: 12px; color: var(--ink-3); }
  .model-id { font-family: ui-monospace, monospace; overflow-wrap: anywhere; }
  .bar { height: 4px; border-radius: 2px; overflow: hidden; margin-top: 10px; background: var(--rule); }
  .bar i { display: block; height: 100%; background: var(--accent); transition: width 0.3s ease; }
  .prog-line { margin: 6px 0 0; font-size: 12px; color: var(--ink-3); }
  .err { margin: 8px 0 0; font-size: 12.5px; color: var(--danger, #b42318); line-height: 1.6; }
  .actions { display: flex; gap: 8px; margin-top: 10px; }
  .bundled-note { margin: 0; font-size: 12.5px; color: var(--ink-3); line-height: 1.55; }
  .index-line { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px;
    margin-top: 12px; padding-top: 10px; border-top: 1px dashed var(--rule); font-size: 12.5px; color: var(--ink-2); }
  .voice-group { margin-top: 14px; border: 1px solid var(--rule); border-radius: 14px; padding: 14px 16px; background: var(--paper-2); }
  .voice-group-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px 14px; flex-wrap: wrap; }
  .voice-group-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .voice-group-title { margin: 0; font-size: 14.5px; font-weight: 700; color: var(--ink); }
  .voice-group-summary { margin: 0; font-size: 12.5px; color: var(--ink-3); }
  .voice-group-link { font-size: 12.5px; font-weight: 600; color: var(--green-700); text-decoration: none; }
  .voice-group-link:hover { text-decoration: underline; }
  .voice-group-details { margin-top: 10px; border-top: 1px dashed var(--rule); padding-top: 10px; }
  .voice-group-details > summary { cursor: pointer; font-size: 12.5px; font-weight: 600; color: var(--ink-2); }
  .voice-group-details > summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
  .voice-packs { margin-top: 10px; }
  @media (prefers-reduced-motion: reduce) { .bar i { transition: none; } }
</style>
