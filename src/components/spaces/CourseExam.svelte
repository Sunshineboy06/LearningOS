<script lang="ts">
  import Guide from '../Guide.svelte';
  import {
    createExamPlan, updateExamPlan, listLessons, previewSpaceExamMigration, migrateSpaceExamDates,
    type ExamPlan, type Lesson
  } from '../../lib';

  let { spaceId, name, plans, selected, choose }: {
    spaceId:string; name:string; plans:ExamPlan[]; selected?:ExamPlan; choose:(id:string) => void;
  } = $props();
  const kinds = {quiz:'小测', midterm:'期中', final:'期末', other:'其他'};
  let candidates = $state<Awaited<ReturnType<typeof previewSpaceExamMigration>>>([]);
  let lessons = $state<Lesson[]>([]);
  let editing = $state(false);
  let editingId = $state('');
  let title = $state('');
  let kind = $state<ExamPlan['kind']>('final');
  let date = $state('');
  let time = $state('');
  let scopeText = $state('');
  let lessonIds = $state<string[]>([]);
  let busy = $state(false);
  let error = $state('');
  let notice = $state('');
  let courses = $derived(selected?.spaceIds ?? [spaceId]);
  let scope = $derived(lessons.filter(l => !selected?.lessonIds.length || selected.lessonIds.includes(l.id)));

  $effect(() => {
    let active = true;
    const ids = courses;
    void plans;
    void Promise.all([listLessons(), previewSpaceExamMigration()]).then(([rows, preview]) => {
      if (!active) return;
      lessons = rows.filter(l => ids.includes(l.spaceId));
      candidates = preview;
    }).catch(() => { if (active) error = '课堂或迁移预览读取失败，请重新打开考试冲刺。'; });
    return () => { active = false; };
  });

  async function migrate() {
    if (busy || !candidates.length) return;
    busy = true;
    error = '';
    try {
      const current = await previewSpaceExamMigration();
      if (JSON.stringify(current) !== JSON.stringify(candidates)) {
        candidates = current;
        notice = '课程日期有变化，请重新核对后确认。';
        return;
      }
      const {created} = await migrateSpaceExamDates();
      candidates = await previewSpaceExamMigration();
      notice = `已迁移 ${created.length} 场考试，原课程日期已保留。`;
    } catch (e) { error = e instanceof Error ? e.message : '迁移失败，请重试。'; }
    finally { busy = false; }
  }

  function edit(plan?: ExamPlan) {
    editing = true;
    error = '';
    editingId = plan?.id ?? '';
    kind = plan?.kind ?? 'final';
    title = plan?.title ?? '';
    date = plan?.date ?? '';
    time = plan?.time ?? '';
    scopeText = plan?.scopeText ?? '';
    lessonIds = [...(plan?.lessonIds ?? [])];
  }

  async function save() {
    if (busy) return;
    busy = true;
    error = '';
    try {
      const data = {title:title.trim() || name + ' ' + kinds[kind], kind, date, time:time || undefined, scopeText:scopeText.trim(), lessonIds:[...lessonIds]};
      const plan = editingId ? await updateExamPlan(editingId, data) : await createExamPlan({...data,spaceIds:[spaceId]});
      if (!plan) throw new Error('这场考试已被删除。');
      choose(plan.id);
      editing = false;
    } catch (e) { error = e instanceof Error ? e.message : '保存失败，请重试。'; }
    finally { busy = false; }
  }
</script>

<section class="tile-card course-exam" aria-label="考试设置">
  {#if candidates.length && !editing}
    <aside>
      <strong>将以下课程的旧日期转为期末考试？</strong>
      <p>确认后会在备考中创建考试，原日期和目标分数会保留。</p>
      <ul>{#each candidates as c}<li>{c.spaceName} · {c.examDate}{c.targetScore != null ? ' · 目标 ' + c.targetScore + ' 分' : ''}</li>{/each}</ul>
      <button class="btn btn-sm" disabled={busy} onclick={migrate}>确认迁移全部 {candidates.length} 门课程</button>
    </aside>
  {/if}
  {#if notice}<p role="status">{notice}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
  {#if editing}
    <form onsubmit={e => { e.preventDefault(); void save(); }}>
      <h3>{editingId ? '编辑考试' : '设置考试'}</h3>
      <div class="row">
        <label>名称<input bind:value={title} placeholder={name + ' ' + kinds[kind]}/></label>
        <label>类型<select bind:value={kind}>{#each Object.entries(kinds) as [k,v]}<option value={k}>{v}</option>{/each}</select></label>
        <label>日期<input type="date" required bind:value={date}/></label>
        <label>时间<input type="time" bind:value={time}/></label>
      </div>
      <label>范围说明<textarea bind:value={scopeText} rows="2" placeholder="例如第 1–6 章，不考 4.3"></textarea></label>
      <fieldset>
        <legend>范围内的课堂 · 不勾选表示全部课堂</legend>
        {#each lessons.filter(l => editingId || l.spaceId === spaceId) as l}
          <label><input type="checkbox" bind:group={lessonIds} value={l.id}/> {l.date} · {l.title}</label>
        {:else}<p>还没有课堂，可以先填写范围说明。</p>{/each}
      </fieldset>
      <div class="row">
        <button class="btn btn-primary" disabled={busy}>保存考试</button>
        <button type="button" class="btn" disabled={busy} onclick={() => editing = false}>取消</button>
      </div>
    </form>
  {:else}
    <div class="row">
      <Guide id="sprint"/>
      {#if selected}
        <select aria-label="切换考试" value={selected.id} onchange={e => choose(e.currentTarget.value)}>
          {#each plans as p}<option value={p.id}>{p.title}{p.title.endsWith(kinds[p.kind]) ? '' : ' · ' + kinds[p.kind]} · {p.date} {p.time ?? ''}</option>{/each}
        </select>
        <button class="btn btn-sm" onclick={() => edit(selected)}>改范围</button>
        <a class="btn btn-sm btn-primary" href={'#/exam/' + encodeURIComponent(selected.id)}>进入备考</a>
      {/if}
      <button class="btn btn-sm" onclick={() => edit()}>设置考试</button>
    </div>
    {#if selected}
      <p>{selected.scopeText || '未填写范围说明'} · {selected.lessonIds.length ? '指定 ' + selected.lessonIds.length + ' 节课堂' : '全部课堂'}</p>
      {#if scope.length}<p>{scope.map(l => l.title).join('、')}</p>{/if}
    {/if}
  {/if}
</section>
<style>
  .course-exam { padding:18px; display:grid; gap:12px; min-width:0; overflow-wrap:anywhere; }
  aside { background:var(--green-wash); padding:16px; border-radius:12px; }
  p,ul,legend { font-size:14px; color:var(--ink-2); line-height:1.7; }
  ul { padding-left:18px; margin:8px 0; }
  .row { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
  form,label { display:grid; gap:8px; font-size:14px; }
  fieldset { border:1px solid var(--rule); border-radius:12px; max-height:200px; overflow:auto; min-width:0; }
  fieldset label { display:block; padding:4px; }
  select,input,textarea { max-width:100%; min-width:0; background:var(--card); color:inherit; padding:8px; border-radius:8px; border:1px solid var(--rule); }
</style>
