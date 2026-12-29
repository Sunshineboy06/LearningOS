<script lang="ts">
  import {
    applyNoteProposal,
    createNote,
    deleteNote,
    dismissNoteProposal,
    exportKnowledgeMarkdown,
    generateDigest,
    getNote,
    linkNotes,
    listNoteProposals,
    listNotes,
    listSpaces,
    onNotesChanged,
    proposeFromDigest,
    saveNote,
    suggestNoteLinks,
    unlinkNotes,
    type KnowledgeNote,
    type NoteLayer,
    type NoteLinkSuggestion,
    type NoteProposal,
    type StudySpace
  } from '../../lib';
  import { aiReady } from '../aiReady';
  import { iceCue } from '../../iceVoiceEvents';
  import Icon from '../Icon.svelte';
  import Guide from '../Guide.svelte';
  import SafeMarkdown from '../SafeMarkdown.svelte';
  import VoiceInputButton from '../VoiceInputButton.svelte';
  import { triggerVoiceShortcut } from '../voiceShortcut';
  import { insertDictatedText } from '../dictation';
  import { shortDate } from './labels';

  interface Props {
    atlas?: boolean;
    noteId?: string;
    onNavigate: (hash: string) => void;
    /** Optional in-app path the note was opened from (e.g. /exam/<id>). */
    returnTo?: string;
  }

  let { atlas = false, noteId, onNavigate, returnTo }: Props = $props();

  const LAYER_LABEL: Record<NoteLayer, string> = { raw: '待整理', digest: '小结', knowledge: '知识' };

  let notes = $state<KnowledgeNote[]>([]);
  let proposals = $state<NoteProposal[]>([]);
  let spaces = $state<StudySpace[]>([]);
  let layer = $state<NoteLayer | ''>('');
  let spaceFilter = $state('');
  let query = $state('');
  let busy = $state('');
  let error = $state('');
  let notice = $state('');

  let current = $state<KnowledgeNote | null>(null);
  let loaded = $state(false);
  let editing = $state(false);
  let draftTitle = $state('');
  let draftBody = $state('');
  let bodyEl = $state<HTMLTextAreaElement | null>(null);
  let linkSuggestions = $state<NoteLinkSuggestion[]>([]);

  async function refresh() {
    const [n, p, s] = await Promise.all([listNotes({ layer: ['raw', 'digest', 'knowledge'] }), listNoteProposals('pending'), listSpaces()]);
    notes = n;
    proposals = p;
    spaces = s;
    if (noteId) {
      current = (await getNote(noteId)) ?? null;
      linkSuggestions = current ? await suggestNoteLinks(current.id) : [];
    } else {
      current = null;
    }
    loaded = true;
  }

  $effect(() => {
    void noteId;
    editing = false;
    void refresh();
    return onNotesChanged(() => void refresh());
  });

  let spaceName = $derived(Object.fromEntries(spaces.map((s) => [s.id, s.name])) as Record<string, string>);
  let titleOf = $derived(Object.fromEntries(notes.map((n) => [n.id, n.title])) as Record<string, string>);
  let hasRaw = $derived(notes.some((n) => n.layer === 'raw'));

  $effect(() => {
    if (!hasRaw && layer === 'raw') layer = '';
  });

  let filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return notes.filter((n) =>
      (!layer || n.layer === layer) &&
      (!spaceFilter || n.spaceId === spaceFilter) &&
      (!q || n.title.toLowerCase().includes(q) || n.markdown.toLowerCase().includes(q))
    );
  });

  const backTarget = $derived(returnTo || '/footprints?tab=notes');
  const backLabel = $derived(returnTo ? '返回考点梳理' : '知识库');

  function noteHref(id: string): string {
    const base = `/footprints/notes/${encodeURIComponent(id)}`;
    return returnTo ? `${base}?return=${encodeURIComponent(returnTo)}` : base;
  }

  function openNote(id: string) {
    onNavigate(noteHref(id));
  }

  async function newNote() {
    const note = await createNote({ layer: 'knowledge', title: '新知识点', markdown: '', spaceId: spaceFilter || undefined });
    openNote(note.id);
    draftTitle = note.title;
    draftBody = '';
    editing = true;
  }

  function startEdit() {
    if (!current) return;
    draftTitle = current.title;
    draftBody = current.markdown;
    editing = true;
  }

  async function save() {
    if (!current) return;
    await saveNote(current.id, { title: draftTitle.trim() || current.title, markdown: draftBody });
    iceCue('trace_08');
    editing = false;
  }

  async function run(label: string, task: () => Promise<void>) {
    busy = label;
    error = '';
    try {
      await task();
    } catch (e) {
      error = e instanceof Error ? e.message : '操作失败';
    } finally {
      busy = '';
    }
  }

  function digestToday() {
    return run('digest', async () => {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const note = await generateDigest({ from: start.getTime(), to: Date.now(), useAi: aiReady() });
      openNote(note.id);
    });
  }

  function propose(digest: KnowledgeNote) {
    return run('propose', async () => {
      const list = await proposeFromDigest(digest.id);
      notice = list.length ? `有 ${list.length} 条可以补进知识库的内容，在下面确认。` : '这份小结里没有需要沉淀的新内容。';
    });
  }

  function promote(note: KnowledgeNote) {
    return run('promote', async () => {
      const saved = await saveNote(note.id, { layer: 'knowledge' });
      if (!saved) throw new Error('这条笔记已经不存在了');
      current = saved;
      notice = '已整理为知识，可以在「知识」里找到了。';
    });
  }

  async function exportAll() {
    await run('export', async () => {
      const files = await exportKnowledgeMarkdown();
      if (files.length === 0) {
        notice = '还没有可以导出的笔记。';
        return;
      }
      const picker = (window as Window & { showDirectoryPicker?: (o?: object) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
      if (picker) {
        const root = await picker({ mode: 'readwrite' });
        for (const file of files) {
          const parts = file.path.split('/');
          let dir = root;
          for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
          const handle = await dir.getFileHandle(parts[parts.length - 1], { create: true });
          const writable = await handle.createWritable();
          await writable.write(file.content);
          await writable.close();
        }
        notice = `已导出 ${files.length} 篇 Markdown，可以直接用 Obsidian 打开这个文件夹。`;
      } else {
        const bundle = files.map((f) => `<!-- ${f.path} -->\n${f.content}`).join('\n\n');
        const url = URL.createObjectURL(new Blob([bundle], { type: 'text/markdown;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'learningos-knowledge.md';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        notice = '当前浏览器不支持选文件夹，已合并成一个 Markdown 文件下载。';
      }
    }).catch(() => {});
  }
</script>

{#if current}
  <div class="note-view" data-voice-scope>
    <button type="button" class="back" onclick={() => onNavigate(backTarget)}><Icon name="back" size={14} />{backLabel}</button>
    {#if editing}
      <input class="v-input title-input" bind:value={draftTitle} aria-label="标题" />
      <div class="v-split" class:note-columns={atlas}>
        {#if atlas}<span class="column-heading">正文 · Markdown / LaTeX</span>{/if}
        <textarea bind:this={bodyEl} onkeydown={(e) => triggerVoiceShortcut(e, bodyEl)} class="v-input body-input" bind:value={draftBody} aria-label="正文（Markdown + LaTeX）" placeholder="支持 Markdown 和 $LaTeX$ 公式"></textarea>
        {#if atlas}<span class="column-heading">排版预览</span>{/if}
        <div class="preview"><SafeMarkdown source={draftBody} diagrams={true} /></div>
      </div>
      <div class="v-actions">
        <VoiceInputButton
          language="zh"
          title="语音输入正文"
          onText={(t) => void insertDictatedText(bodyEl, draftBody, (v) => (draftBody = v), t)}
        />
        <button type="button" class="btn btn-primary btn-sm" onclick={save}>保存</button>
        <button type="button" class="btn btn-sm btn-ghost" onclick={() => (editing = false)}>取消</button>
      </div>
    {:else}
      <header class="note-head" data-tour="note-editor-head">
        <h2>{current.title} <Guide id="noteEditor"/></h2>
        <div class="v-row-meta">
          <span class="v-chip">{LAYER_LABEL[current.layer]}</span>
          {#if current.spaceId && spaceName[current.spaceId]}<span>{spaceName[current.spaceId]}</span>{/if}
          <span>更新于 {shortDate(current.updatedAt)}</span>
          <span class="path" title="导出时的文件路径">{current.path}</span>
        </div>
        <div class="v-actions">
          <button type="button" class="btn btn-sm" onclick={startEdit}><Icon name="pen" size={13} />编辑</button>
          {#if current.layer === 'raw'}
            <button type="button" class="btn btn-sm" disabled={busy === 'promote'} onclick={() => promote(current!)}>
              <Icon name="check" size={13} />{busy === 'promote' ? '整理中…' : '整理为知识'}
            </button>
          {/if}
          {#if current.layer === 'digest'}
            <button type="button" class="btn btn-sm" disabled={busy === 'propose'} onclick={() => propose(current!)}>
              <Icon name="sparkles" size={13} />{busy === 'propose' ? '提炼中…' : '提炼进知识库'}
            </button>
          {/if}
          <button type="button" class="btn btn-sm btn-ghost" onclick={async () => { await deleteNote(current!.id); onNavigate(backTarget); }}>
            <Icon name="trash" size={13} />删除
          </button>
        </div>
      </header>
      {#if current.layer === 'raw'}
        <details class="v-hint promote-hint"><summary>怎么整理问答笔记？</summary>从问答存进知识库的内容先放在「待整理」；确认有用后再整理为知识。</details>
      {/if}
      {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}
      {#if notice}<p class="v-hint" role="status">{notice}</p>{/if}
      <article class="note-body" data-tour="note-editor-body">
        {#if current.markdown.trim()}<SafeMarkdown source={current.markdown} diagrams={true} />{:else}<p class="v-hint">还是空的，点「编辑」开始写。</p>{/if}
      </article>

      {#if current.sources.length > 0}
        <h3 class="v-section-title">来源</h3>
        <ul class="plain">
          {#each current.sources as s (s.type + s.id)}
            <li>
              {#if s.type === 'lesson'}<a href={`#/lessons/${encodeURIComponent(s.id)}`}>{s.label}</a>
              {:else if s.type === 'article'}<a href={`#/read/${encodeURIComponent(s.id)}${s.page ? `?page=${s.page}` : ''}`}>{s.label}</a>
              {:else if s.type === 'inquiry'}<a href={`#/footprints?inquiry=${encodeURIComponent(s.id)}`}>{s.label}</a>
              {:else if s.type === 'note'}<a href={`#${noteHref(s.id)}`}>{s.label}</a>
              {:else}{s.label}{/if}
            </li>
          {/each}
        </ul>
      {/if}

      <h3 class="v-section-title">相关笔记</h3>
      {#if current.links.length === 0 && linkSuggestions.length === 0}
        <p class="v-hint">暂时没有相关笔记。</p>
      {/if}
      <ul class="plain">
        {#each current.links as id (id)}
          <li>
            <a href={`#${noteHref(id)}`}>{titleOf[id] ?? '笔记'}</a>
            <button type="button" class="link-btn" onclick={() => unlinkNotes(current!.id, id)}>取消关联</button>
          </li>
        {/each}
        {#each linkSuggestions as s (s.noteId)}
          <li class="suggest">
            <span>{s.title}</span><span class="v-hint">{s.reason}</span>
            <button type="button" class="link-btn" onclick={() => linkNotes(current!.id, s.noteId)}>关联</button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{:else}
  {#if noteId && loaded}
    <p class="alert alert-error" role="status">要打开的笔记已经不存在了（可能已删除或移进回收站）。</p>
  {/if}
  {#if !atlas}
  <p class="v-hint lead">
    只收沉淀下来的东西：原始对话自动留存；「小结」由你按需生成；正式的「知识」要经你确认，AI 只能在后面追加，不会改你写的内容。
    全部是开放的 Markdown + LaTeX，可以导出到 Obsidian。
  </p>
  <details class="v-hint promote-hint"><summary>怎么整理问答笔记？</summary>从问答存进知识库的内容先放在「待整理」；确认有用后再整理为知识。</details>
  {/if}
  {#if atlas}
    <details class="v-hint promote-hint notes-help">
      <summary>怎么整理问答笔记？</summary>
      <p>问答笔记先放在「待整理」。你可以生成小结，确认后再整理为知识。AI 只能追加内容，不会改写你的原文。笔记支持 Markdown 和 LaTeX，可导出到 Obsidian。</p>
    </details>
  {/if}
  <div class="toolbar" data-tour="notes-toolbar">
    <input class="v-input search" type="search" bind:value={query} placeholder="搜笔记" aria-label="搜索笔记" />
    <select class="v-input narrow" bind:value={spaceFilter} aria-label="按课程筛选">
      <option value="">全部课程</option>
      {#each spaces as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
    </select>
    <div class="chips" role="group" aria-label="按层级筛选">
      <button type="button" class="v-chip" aria-pressed={layer === ''} onclick={() => (layer = '')}>全部</button>
      {#if hasRaw}
        <button type="button" class="v-chip" aria-pressed={layer === 'raw'} onclick={() => (layer = 'raw')}>{LAYER_LABEL.raw}</button>
      {/if}
      <button type="button" class="v-chip" aria-pressed={layer === 'knowledge'} onclick={() => (layer = 'knowledge')}>知识</button>
      <button type="button" class="v-chip" aria-pressed={layer === 'digest'} onclick={() => (layer = 'digest')}>小结</button>
    </div>
    <span class="spacer"></span>
    <button type="button" class="btn btn-sm" disabled={busy === 'digest'} onclick={digestToday}>
      <Icon name="sparkles" size={13} />{busy === 'digest' ? '正在小结…' : '小结今天'}
    </button>
    <button type="button" class="btn btn-sm" onclick={newNote}><Icon name="plus" size={13} />新笔记</button>
    <button type="button" class="btn btn-sm btn-ghost" disabled={busy === 'export'} onclick={exportAll}>
      <Icon name="external" size={13} />导出 Markdown
    </button>
  </div>
  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}
  {#if notice}<p class="v-hint" role="status">{notice}</p>{/if}

  {#if proposals.length > 0}
    <section class="v-section proposals" data-tour="notes-proposals">
      <h2 class="v-section-title">待你确认的补充 <small>确认后追加到笔记末尾，不覆盖原文</small></h2>
      <ul class="v-list">
        {#each proposals as p (p.id)}
          <li class="proposal">
            <div class="proposal-trail" role="group" aria-label="待确认补充">
            <div class="proposal-head">
              <strong>{p.noteId ? `补充到《${titleOf[p.noteId] ?? p.title}》` : `新建《${p.title}》`}</strong>
              <span class="spacer"></span>
              <button type="button" class="btn btn-sm btn-primary" onclick={() => applyNoteProposal(p.id)}><Icon name="check" size={16} />确认补充</button>
              <button type="button" class="btn btn-sm btn-ghost" onclick={() => dismissNoteProposal(p.id)}>不要</button>
            </div>
            <div class="preview small"><SafeMarkdown source={p.appendMarkdown} compact={true} diagrams={true} /></div>
            </div>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if notes.length === 0}
    <div class="v-empty">
      <strong>知识库还是空的</strong>
      课堂笔记确认后会自动出现在这里；也可以点「小结今天」，或者自己新建一篇。
    </div>
  {:else}
    <ul class="v-list">
      {#each filtered as n (n.id)}
        <li>
          <button type="button" class="v-row" onclick={() => openNote(n.id)}>
            <Icon name="note" size={16} />
            <span class="v-row-main">
              <span class="v-row-title">{n.title}</span>
              <span class="v-row-meta">
                <span>{LAYER_LABEL[n.layer]}</span>
                {#if n.spaceId && spaceName[n.spaceId]}<span>{spaceName[n.spaceId]}</span>{/if}
                {#if n.userEdited}<span>手写过</span>{/if}
              </span>
            </span>
            <span class="v-row-aside">{shortDate(n.updatedAt)}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
{/if}

<style>
  .lead { margin: 0 0 16px; max-width: 70ch; }
  .promote-hint { max-width: 70ch; }
  .lead + .promote-hint { margin: -8px 0 16px; }
  .toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 16px; }
  .search { flex: 1 1 200px; max-width: 280px; }
  .narrow { width: auto; min-width: 120px; }
  .chips { display: flex; gap: 6px; }
  .spacer { flex: 1; }
  .proposals { margin-top: 8px; margin-bottom: 26px; }
  .proposal { padding: 12px 2px; display: flex; flex-direction: column; gap: 8px; }
  :global(.proposal-trail) { border-radius: 12px; padding: 8px 10px; }
  .proposal :global(.motion-trail-content) { display: flex; flex-direction: column; gap: 8px; }
  .proposal-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .preview { padding: 12px 14px; border-radius: 8px; background: var(--paper-2); border: 1px solid var(--rule); min-height: 120px; overflow: auto; }
  .preview.small { min-height: 0; font-size: 13.5px; }
  .note-view { display: flex; flex-direction: column; gap: 12px; }
  .back { align-self: flex-start; display: inline-flex; align-items: center; gap: 4px; border: 0; background: none; color: var(--ink-2); font: inherit; font-size: 13px; cursor: pointer; padding: 4px 6px; border-radius: 6px; }
  .back:hover { background: var(--nav-hover); }
  .note-head h2 { margin: 0 0 6px; font-family: var(--font-display); font-size: 28px; }
  .path { font-family: var(--mono, ui-monospace, monospace); font-size: 11.5px; }
  .note-body { padding: 22px 26px; border-radius: 12px; background: var(--paper-2); border: 1px solid var(--rule); font-size: 15.5px; line-height: 1.75; }
  .title-input { font-size: 20px; font-weight: 700; }
  .body-input { min-height: 420px !important; font-family: var(--mono, ui-monospace, monospace); font-size: 13px; }
  .plain { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; font-size: 14px; }
  .plain li { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
  .link-btn { border: 0; background: none; color: var(--green-700); font: inherit; font-size: 12.5px; cursor: pointer; text-decoration: underline; }
</style>
