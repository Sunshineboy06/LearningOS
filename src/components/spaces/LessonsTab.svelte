<script lang="ts">
  import { iceCue } from '../../iceVoiceEvents';
  import {
    createLesson,
    getCurrentLesson,
    listLessonMarks,
    listLessons,
    onLessonsChanged,
    type Lesson,
    type LessonStatus
  } from '../../lib';
  import Icon from '../Icon.svelte';

  interface Props {
    spaceId: string;
    spaceName: string;
    onOpenLesson: (lessonId: string) => void;
  }

  let { spaceId, spaceName, onOpenLesson }: Props = $props();

  const STATUS: Record<LessonStatus, { label: string; tone: string }> = {
    live: { label: '上课中', tone: 'is-accent' },
    pending: { label: '待整理', tone: 'is-warn' },
    organized: { label: '已整理', tone: 'is-ok' }
  };

  let lessons = $state<Lesson[]>([]);
  let current = $state<Lesson | null>(null);
  let openMarks = $state<Record<string, number>>({});
  let loading = $state(true);
  let starting = $state(false);
  let error = $state('');

  async function refresh() {
    const id = spaceId;
    try {
      const [list, live, marks] = await Promise.all([
        listLessons(id),
        getCurrentLesson(id),
        listLessonMarks({ spaceId: id, resolved: false })
      ]);
      if (id !== spaceId) return;
      lessons = list;
      current = live ?? null;
      const counts: Record<string, number> = {};
      for (const m of marks) counts[m.lessonId] = (counts[m.lessonId] ?? 0) + 1;
      openMarks = counts;
    } catch (e) {
      error = e instanceof Error ? e.message : '课堂列表加载失败';
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void spaceId;
    loading = true;
    void refresh();
    return onLessonsChanged(() => void refresh());
  });

  async function startLesson() {
    if (current) {
      onOpenLesson(current.id);
      return;
    }
    starting = true;
    error = '';
    try {
      const lesson = await createLesson({ spaceId, status: 'live' });
      iceCue('course_06');
      onOpenLesson(lesson.id);
    } catch (e) {
      error = e instanceof Error ? e.message : '没能开始这一讲';
    } finally {
      starting = false;
    }
  }

  async function addPastLesson() {
    starting = true;
    error = '';
    try {
      const lesson = await createLesson({ spaceId, status: 'pending' });
      onOpenLesson(lesson.id);
    } catch (e) {
      error = e instanceof Error ? e.message : '没能新建课堂';
    } finally {
      starting = false;
    }
  }

  function formatDate(date: string): string {
    const [, m, d] = date.split('-');
    return m && d ? `${Number(m)} 月 ${Number(d)} 日` : date;
  }
</script>

<div class="lessons" data-tour="space-lessons">
  <div class="lead" data-tour="space-lessons-lead">
    <div>
      <h2 class="lead-title">{spaceName}的课堂</h2>
      <p class="v-hint">
        每节课是一个单元。上课时开着它随手追问、标记「回头再看」；下课后把板书照片、录音转写和课件拖进去，整理成可检索的电子笔记。
      </p>
    </div>
    <div class="lead-actions">
      <button type="button" class="btn btn-primary" disabled={starting} onclick={startLesson}>
        <Icon name="lesson" size={16} />
        {current ? `回到${current.title}` : '开始今天这一讲'}
      </button>
      <button type="button" class="btn btn-ghost btn-sm" disabled={starting} onclick={addPastLesson}>
        <Icon name="upload" size={14} />补录一节课
      </button>
    </div>
  </div>

  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

  {#if loading}
    <p class="v-empty" role="status">正在加载课堂…</p>
  {:else if lessons.length === 0}
    <div class="v-empty">
      <strong>还没有课堂记录</strong>
      上课时点「开始今天这一讲」，或者下课后用「补录一节课」把板书照片拖进来。哪怕一学期只认真听了三五次，考前也能把这些串起来。
    </div>
  {:else}
    <ul class="v-list" data-tour="space-lessons-list">
      {#each lessons as lesson (lesson.id)}
        <li>
          <button type="button" class="v-row" onclick={() => { iceCue('course_11'); onOpenLesson(lesson.id); }}>
            <span class="index" aria-hidden="true">{lesson.index}</span>
            <span class="v-row-main">
              <span class="v-row-title">{lesson.title}</span>
              <span class="v-row-meta">
                <span>{formatDate(lesson.date)}</span>
                {#if lesson.articleIds.length > 0}<span>{lesson.articleIds.length} 份课件</span>{/if}
                {#if openMarks[lesson.id]}<span>{openMarks[lesson.id]} 处待回看</span>{/if}
              </span>
            </span>
            <span class="v-chip {STATUS[lesson.status].tone}">{STATUS[lesson.status].label}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .lessons { display: flex; flex-direction: column; gap: 18px; padding-top: 6px; }
  .lead { display: flex; justify-content: space-between; align-items: flex-end; gap: 18px; flex-wrap: wrap; }
  .lead-title { margin: 0 0 6px; font-size: 18px; font-weight: 700; color: var(--ink); }
  .lead .v-hint { margin: 0; max-width: 60ch; }
  .lead-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .index {
    flex: none; width: 34px; height: 34px; display: grid; place-items: center; border-radius: 9px;
    font-family: var(--font-display); font-size: 16px; font-weight: 700; color: var(--green-700);
    background: var(--primary-wash, #eaf2ff);
  }
  .v-row { align-items: center; }
</style>
