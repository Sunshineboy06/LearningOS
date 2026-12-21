<script lang="ts">
  import { createStudyTask, formatLocalDate, listStudyTasks } from '../lib';
  let { spaceId, title }: { spaceId: string; title: string } = $props();
  let busy = $state(false);
  let saved = $state(false);
  let error = $state('');
  async function save() {
    if (busy || saved) return;
    busy = true;
    error = '';
    const dueDate = formatLocalDate(new Date());
    const input = { spaceId, title, dueDate, sourceType: 'ai' as const };
    try {
      const existing = await listStudyTasks(input.spaceId);
      if (!existing.some(t => t.dueDate === dueDate && t.title === input.title)) await createStudyTask(input);
      saved = true;
    } catch { error = '未能加入计划，请重试。'; }
    finally { busy = false; }
  }
</script>

<button type="button" class="btn btn-sm" disabled={busy || saved} onclick={save}>
  {saved ? '已在今日计划中' : busy ? '正在加入…' : '加入今日计划'} · {title}
</button>
{#if error}<span role="alert">{error}</span>{/if}

<style>
  button { white-space:normal; overflow-wrap:anywhere; height:auto; max-width:100%; }
</style>
