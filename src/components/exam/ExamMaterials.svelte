<script lang="ts">
  import { attachExamMaterial, importFile, type ExamPlan } from '../../lib';
  import BookBrowser from '../BookBrowser.svelte';
  import StudyBrowserPanel from '../study-browser/StudyBrowserPanel.svelte';
  import { browserTaskIdFor } from '../study-browser/task';
  let { plan, names, empty, onOpen }: {
    plan: ExamPlan; names: Record<string, string>; empty: boolean; onOpen: (id: string) => void;
  } = $props();
  let picker: HTMLInputElement;
  let selected = $state('');
  let course = $derived(plan.spaceIds.includes(selected) ? selected : plan.spaceIds[0]);
  let busy = $state(false);
  let error = $state('');
  let added = $state<{id: string; title: string} | null>(null);
  let showBrowser = $state(false);
  $effect(() => {
    if (typeof window === 'undefined') return;
    const onBrowserCommand = (event: Event) => {
      if ((event as CustomEvent<{ action?: string }>).detail?.action === 'open') showBrowser = true;
    };
    window.addEventListener('ice-study-browser-command', onBrowserCommand);
    return () => window.removeEventListener('ice-study-browser-command', onBrowserCommand);
  });
  let spaceOptions = $derived(plan.spaceIds.map((id) => ({ id, name: names[id] ?? '课程' })));
  async function add() {
    const file = picker.files?.[0];
    if (!file || busy) return;
    const id = plan.id;
    picker.value = '';
    busy = true;
    error = '';
    added = null;
    try {
      const article = await importFile(file, course ? { spaceId: course } : {});
      await attachExamMaterial(id, article.id);
      added = { id: article.id, title: article.title };
    } catch (e) {
      error = e instanceof Error ? e.message : '导入失败，请检查文件格式。';
    } finally { busy = false; }
  }
</script>

<section class="materials" aria-label="备考资料">
  <strong>{empty ? '还没有备考资料' : '补充备考资料'}</strong>
  {#if plan.spaceIds.length > 1}
    <select class="v-input" aria-label="资料所属课程" value={course} disabled={busy} onchange={e => selected = e.currentTarget.value}>
      {#each plan.spaceIds as id}<option value={id}>{names[id] ?? '课程'}</option>{/each}
    </select>
  {/if}
  <input hidden type="file" aria-label="导入备考资料" bind:this={picker} accept=".pdf,.txt,.md,.docx,.pptx,.ppt,.xlsx,.csv,.html,.htm" onchange={add} />
  <button type="button" class="btn btn-sm" disabled={busy} onclick={() => picker.click()}>{busy ? '正在导入…' : '导入资料'}</button>
  <button type="button" class="btn btn-sm" aria-expanded={showBrowser} onclick={() => (showBrowser = !showBrowser)}>
    {showBrowser ? '收起网页资料' : '浏览网页资料'}
  </button>
  {#if empty}
    <BookBrowser />
    <span class="v-hint">下载有权使用的 PDF 后，点「导入资料」加入本次考试{course ? '和所选课程' : '和书架'}。</span>
  {/if}
  {#if added}<button type="button" class="btn btn-sm" onclick={() => added && onOpen(added.id)}>打开《{added.title}》</button>{/if}
  {#if error}<span role="alert">{error}</span>{/if}
</section>
{#if showBrowser}
  <section class="exam-browser" aria-label="备考网页资料">
    <StudyBrowserPanel
      taskId={browserTaskIdFor({ examPlanId: plan.id, spaceId: course })}
      spaceId={course ?? ''}
      spaceName={names[course ?? ''] ?? '课程'}
      {spaceOptions}
      planId={plan.id}
      planName={plan.title}
      onOpenArticle={onOpen}
      onClose={() => (showBrowser = false)}
    />
  </section>
{/if}

<style>
  .materials { display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin:12px 0; font-size:14px; }
  select { width:auto; max-width:15em; }
  .exam-browser { margin: 0 0 14px; padding: 12px; border: 1px solid var(--rule); border-radius: 12px; background: var(--paper-2); }
</style>
