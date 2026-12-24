<script lang="ts">
  import {
    createQuestion,
    generateExamQuestions,
    generateSpaceQuestions,
    importFile,
    ImportError,
    type BankQuestion,
    type BankQuestionType,
    type ExamPlan,
    type StudySpace
  } from '../../lib';
  import Icon from '../Icon.svelte';

  interface Props {
    plan: ExamPlan;
    spaces: StudySpace[];
    spaceName: Record<string, string>;
    aiReady: boolean;
    canAutoGenerate: boolean;
    hasStudyMaterial: boolean;
    onOpenArticle: (id: string) => void;
    onOpenSpace: (id: string, tab?: string) => void;
    onGoSettings: (focus?: 'ai') => void;
    onQuestionSaved: (question: BankQuestion, spaceId: string) => Promise<void> | void;
  }

  let {
    plan,
    spaces,
    spaceName,
    aiReady,
    canAutoGenerate,
    hasStudyMaterial,
    onOpenArticle,
    onOpenSpace,
    onGoSettings,
    onQuestionSaved
  }: Props = $props();

  const LETTERS = 'ABCD';
  const TYPE_OPTIONS: { id: BankQuestionType; label: string }[] = [
    { id: 'choice', label: '单选' },
    { id: 'true_false', label: '判断' },
    { id: 'fill_blank', label: '填空' },
    { id: 'short_answer', label: '简答' }
  ];
  const ACCEPT = '.pdf,.docx,.pptx,.ppt,.xlsx,.csv,.txt,.md,.html,.htm';

  let courses = $derived(spaces.filter((s) => plan.spaceIds.includes(s.id)));

  // ---- manual add ----
  let showForm = $state(false);
  let qType = $state<BankQuestionType>('choice');
  let qPrompt = $state('');
  let qOptA = $state('');
  let qOptB = $state('');
  let qOptC = $state('');
  let qOptD = $state('');
  let qAnswer = $state('A');
  let qExplanation = $state('');
  let qSpaceId = $state('');
  let saving = $state(false);
  let formError = $state('');

  $effect(() => {
    if (courses.length === 0) {
      if (qSpaceId) qSpaceId = '';
      return;
    }
    if (!courses.some((c) => c.id === qSpaceId)) qSpaceId = courses[0].id;
  });

  let filledChoiceCount = $derived.by(() => {
    const raw = [qOptA, qOptB, qOptC, qOptD].map((v) => v.trim());
    let n = 0;
    while (n < raw.length && raw[n]) n++;
    return n;
  });
  let choiceAnswerOptions = $derived(
    Array.from({ length: Math.max(2, filledChoiceCount) }, (_, i) => LETTERS[i])
  );

  $effect(() => {
    if (qType === 'choice' && !choiceAnswerOptions.includes(qAnswer)) qAnswer = 'A';
  });

  function selectType(next: BankQuestionType) {
    qType = next;
    formError = '';
    if (next === 'choice') qAnswer = 'A';
    else if (next === 'true_false') qAnswer = 'true';
    else qAnswer = '';
  }

  function clearForm() {
    qPrompt = '';
    qOptA = '';
    qOptB = '';
    qOptC = '';
    qOptD = '';
    qExplanation = '';
    qAnswer = qType === 'choice' ? 'A' : qType === 'true_false' ? 'true' : '';
    formError = '';
  }

  async function saveQuestion() {
    if (saving) return;
    formError = '';
    if (courses.length === 0 || !courses.some((c) => c.id === qSpaceId)) {
      formError = '这场考试还没关联课程。先在「改范围」里选上课程，题目才能存进课程题库。';
      return;
    }
    const prompt = qPrompt.trim();
    if (!prompt) {
      formError = '先填写题目题干。';
      return;
    }
    let answer = qAnswer.trim();
    let options: string[] | undefined;
    if (qType === 'choice') {
      const raw = [qOptA, qOptB, qOptC, qOptD].map((v) => v.trim());
      const firstEmpty = raw.findIndex((v) => !v);
      const filled = firstEmpty === -1 ? raw : raw.slice(0, firstEmpty);
      if (firstEmpty !== -1 && raw.slice(firstEmpty).some(Boolean)) {
        formError = '请按 A、B、C、D 的顺序填写选项，不要跳过。';
        return;
      }
      if (filled.length < 2) {
        formError = '单选题至少填写 A、B 两个选项。';
        return;
      }
      const idx = LETTERS.indexOf(answer);
      if (idx < 0 || idx >= filled.length) {
        formError = '正确选项要对应已经填写的选项。';
        return;
      }
      options = filled.map(
        (text, i) => `${LETTERS[i]}. ${text.replace(/^[A-Ha-h][.)、:：]\s*/, '')}`
      );
      answer = LETTERS[idx];
    } else if (qType === 'true_false') {
      answer = qAnswer === 'false' ? 'false' : 'true';
    } else if (!answer) {
      formError = '先填写标准答案。';
      return;
    }

    saving = true;
    try {
      const question = await createQuestion({
        spaceId: qSpaceId,
        type: qType,
        prompt,
        options,
        answer,
        explanation: qExplanation.trim() || undefined,
        difficulty: 3,
        sourceType: 'manual'
      });
      clearForm();
      showForm = false;
      await onQuestionSaved(question, qSpaceId);
    } catch (err) {
      formError = err instanceof Error ? err.message : '保存题目失败，请重试。';
    } finally {
      saving = false;
    }
  }

  // ---- past papers ----
  interface ImportedPaper {
    id: string;
    title: string;
    spaceId: string;
    aiBusy: boolean;
    aiMsg: string;
  }

  let fileInputEl = $state<HTMLInputElement | null>(null);
  let importing = $state(false);
  let importNotice = $state('');
  let importError = $state('');
  let imported = $state<ImportedPaper[]>([]);
  let aiGenerating = $state(false);
  let aiMsg = $state('');
  let aiError = $state('');

  function onFileChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    if (input.files && input.files.length > 0) void importPastPapers(input.files);
  }

  async function importPastPapers(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0 || importing) return;
    importing = true;
    importError = '';
    importNotice = '';
    const added: ImportedPaper[] = [];
    const errors: string[] = [];
    try {
      for (const file of list) {
        try {
          const article = await importFile(file, {
            ...(qSpaceId ? { spaceId: qSpaceId } : {}),
            sourceType: 'exercise'
          });
          added.push({ id: article.id, title: article.title, spaceId: qSpaceId, aiBusy: false, aiMsg: '' });
        } catch (err) {
          const msg =
            err instanceof ImportError
              ? err.message
              : err instanceof Error
                ? err.message
                : '导入失败';
          errors.push(`${file.name}：${msg}`);
        }
      }
      if (added.length > 0) {
        imported = [...imported, ...added];
        importNotice = `已导入 ${added.length} 份往年卷${qSpaceId ? `到「${spaceName[qSpaceId] ?? '课程'}」资料` : '到书架'}，可以直接打开阅读。`;
      }
      if (errors.length > 0) importError = errors.join('；');
    } finally {
      importing = false;
      if (fileInputEl) fileInputEl.value = '';
    }
  }

  function setItemAi(id: string, patch: Partial<ImportedPaper>) {
    imported = imported.map((item) => (item.id === id ? { ...item, ...patch } : item));
  }

  async function generateFromPaper(item: ImportedPaper) {
    if (!aiReady || !item.spaceId || item.aiBusy) return;
    setItemAi(item.id, { aiBusy: true, aiMsg: '' });
    try {
      const res = await generateSpaceQuestions(item.spaceId, { articleId: item.id, count: 5 });
      const msg = res.questions.length
        ? `已根据这份往年卷生成 ${res.questions.length} 道题，存入「${spaceName[item.spaceId] ?? '课程'}」题库。`
        : (res.fallbackReason ?? '这次没有出题。');
      setItemAi(item.id, { aiBusy: false, aiMsg: msg });
    } catch (err) {
      setItemAi(item.id, {
        aiBusy: false,
        aiMsg: err instanceof Error ? err.message : '生成题目失败，请重试。'
      });
    }
  }

  async function autoGenerate() {
    if (aiGenerating) return;
    if (!aiReady) {
      onGoSettings('ai');
      return;
    }
    aiGenerating = true;
    aiError = '';
    aiMsg = '';
    try {
      const res = await generateExamQuestions(plan.id, { count: 8 });
      if (res.questions.length > 0) {
        aiMsg = `新出了 ${res.questions.length} 道题，已放进题库。`;
      } else {
        aiMsg = res.fallbackReason ?? '这次没有出题。';
      }
    } catch (err) {
      aiError = err instanceof Error ? err.message : '自动出题失败，请重试。';
    } finally {
      aiGenerating = false;
    }
  }
</script>

<section class="exam-start" aria-label="开始准备这场考试">
  <div class="es-head">
    <div>
      <strong>这场考试还没有可用的题</strong>
      <p>先准备好第一道题，诊断、专项训练和模考才有内容可用。</p>
    </div>
  </div>

  {#if courses.length === 0}
    <p class="es-note">这场考试还没关联课程。先在右上角「改范围」里选一门课程，题目就能保存进课程题库；现在也可以先把往年卷导入书架阅读。</p>
  {/if}

  <div class="es-actions">
    <button
      type="button"
      class="btn btn-primary"
      disabled={courses.length === 0 || saving}
      aria-expanded={showForm}
      onclick={() => {
        formError = '';
        showForm = !showForm;
      }}
    >
      <Icon name="plus" size={15} />{showForm ? '收起添加' : '添加第一道题'}
    </button>
    <label class="btn es-file-btn" class:is-disabled={importing}>
      <Icon name="upload" size={15} />{importing ? '正在导入…' : '导入往年卷'}
      <input
        bind:this={fileInputEl}
        class="es-file-input"
        type="file"
        multiple
        accept={ACCEPT}
        disabled={importing}
        aria-label="导入往年卷"
        onchange={onFileChange}
      />
    </label>
    {#if courses.length > 0}
      <button type="button" class="btn btn-sm btn-ghost" onclick={() => onOpenSpace(courses[0].id, 'materials')}>
        <Icon name="library" size={15} />去课程导入资料
      </button>
    {/if}
    {#if canAutoGenerate}
      <button type="button" class="btn btn-sm" disabled={aiGenerating} onclick={autoGenerate}>
        <Icon name="sparkles" size={15} />{aiGenerating ? '正在根据材料出题…' : '根据材料自动出题'}
      </button>
    {:else if hasStudyMaterial && !aiReady}
      <button type="button" class="btn btn-sm btn-ghost" onclick={() => onGoSettings('ai')}>
        配置 AI 后可按材料出题
      </button>
    {/if}
  </div>
  {#if !aiReady && hasStudyMaterial}
    <p class="es-note">还没配置 AI：可以先手动加题或导入往年卷，AI 出题只在你需要时使用。</p>
  {/if}
  {#if aiMsg}<p class="es-msg" role="status">{aiMsg}</p>{/if}
  {#if aiError}<p class="alert alert-error" role="alert">{aiError}</p>{/if}

  {#if showForm}
    <form
      class="es-form"
      novalidate
      onsubmit={(event) => {
        event.preventDefault();
        void saveQuestion();
      }}
    >
      <div class="es-form-head">
        <strong>添加第一道题</strong>
        <span>保存后直接开始诊断</span>
      </div>

      <div class="es-types" role="group" aria-label="题型">
        {#each TYPE_OPTIONS as opt (opt.id)}
          <button
            type="button"
            class="v-chip"
            aria-pressed={qType === opt.id}
            onclick={() => selectType(opt.id)}
          >
            {opt.label}
          </button>
        {/each}
      </div>

      <label class="es-field is-wide">题干
        <textarea
          rows="3"
          bind:value={qPrompt}
          placeholder="比如：一枚硬币掷两次，至少出现一次正面的概率是多少？"
        ></textarea>
      </label>

      {#if qType === 'choice'}
        <div class="es-opts">
          <label class="es-field">选项 A *<input bind:value={qOptA} placeholder="选项 A 内容" /></label>
          <label class="es-field">选项 B *<input bind:value={qOptB} placeholder="选项 B 内容" /></label>
          <label class="es-field">选项 C（可选）<input bind:value={qOptC} placeholder="选项 C 内容" /></label>
          <label class="es-field">选项 D（可选）<input bind:value={qOptD} placeholder="选项 D 内容" /></label>
        </div>
        <label class="es-field">正确答案
          <select bind:value={qAnswer}>
            {#each choiceAnswerOptions as letter (letter)}<option value={letter}>{letter}</option>{/each}
          </select>
        </label>
      {:else if qType === 'true_false'}
        <label class="es-field">正确答案
          <select bind:value={qAnswer}>
            <option value="true">正确</option>
            <option value="false">错误</option>
          </select>
        </label>
      {:else}
        <label class="es-field is-wide">标准答案
          {#if qType === 'fill_blank'}
            <input bind:value={qAnswer} placeholder="填写标准答案" />
          {:else}
            <textarea rows="2" bind:value={qAnswer} placeholder="写下参考答案与得分要点"></textarea>
          {/if}
        </label>
      {/if}

      <label class="es-field is-wide">解析（可选）
        <input bind:value={qExplanation} placeholder="一句话说明思路即可" />
      </label>

      {#if courses.length > 1}
        <label class="es-field">保存到哪门课的题库
          <select bind:value={qSpaceId}>
            {#each courses as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
          </select>
        </label>
      {:else if courses.length === 1}
        <p class="es-note">会保存到「{courses[0].name}」题库。</p>
      {/if}
      {#if plan.lessonIds.length > 0}
        <p class="es-note">这场考试限定了课堂；手动加的题没有课堂归属，保存后会一并算进诊断范围。</p>
      {/if}

      {#if formError}<p class="alert alert-error" role="alert">{formError}</p>{/if}

      <div class="v-actions">
        <button type="submit" class="btn btn-primary" disabled={saving || courses.length === 0}>
          <Icon name="check" size={15} />{saving ? '保存中…' : '保存并开始诊断'}
        </button>
        <button type="button" class="btn btn-ghost" disabled={saving} onclick={() => (showForm = false)}>取消</button>
      </div>
    </form>
  {/if}

  {#if importing}<p class="es-msg" role="status">正在导入往年卷…</p>{/if}
  {#if importNotice}<p class="es-msg" role="status">{importNotice}</p>{/if}
  {#if importError}<p class="alert alert-error" role="alert">{importError}</p>{/if}

  {#if imported.length > 0}
    <ul class="es-imported" aria-label="已导入的往年卷">
      {#each imported as item (item.id)}
        <li>
          <span class="es-imported-title">《{item.title}》</span>
          <button type="button" class="btn btn-sm" onclick={() => onOpenArticle(item.id)}>
            <Icon name="eye" size={14} />打开阅读
          </button>
          {#if aiReady && item.spaceId}
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              disabled={item.aiBusy}
              onclick={() => void generateFromPaper(item)}
            >
              <Icon name="sparkles" size={14} />{item.aiBusy ? '正在出题…' : 'AI 按这份卷出题'}
            </button>
          {:else if item.spaceId}
            <button type="button" class="btn btn-sm btn-ghost" onclick={() => onGoSettings('ai')}>
              配置 AI 出题
            </button>
          {/if}
          {#if item.aiMsg}<span class="es-msg">{item.aiMsg}</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .exam-start {
    margin: 14px 0 18px;
    padding: 16px 18px;
    border-radius: 14px;
    border: 1px solid color-mix(in srgb, var(--green-700) 22%, var(--rule));
    background: color-mix(in srgb, var(--primary-wash, var(--green-wash)) 62%, var(--card));
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .es-head strong { display: block; font-size: 15px; color: var(--ink); }
  .es-head p { margin: 4px 0 0; font-size: 12.5px; line-height: 1.55; color: var(--ink-2); }
  .es-note { margin: 0; font-size: 12.5px; line-height: 1.55; color: var(--ink-2); }
  .es-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .es-file-btn { position: relative; overflow: hidden; cursor: pointer; }
  .es-file-btn.is-disabled { opacity: 0.65; cursor: default; }
  .es-file-input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
  .es-msg { margin: 0; font-size: 12.5px; line-height: 1.55; color: var(--ink-2); }
  .es-form {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }
  .es-form-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; }
  .es-form-head strong { font-size: 14px; color: var(--ink); }
  .es-form-head span { font-size: 12px; color: var(--ink-3); }
  .es-types { display: flex; flex-wrap: wrap; gap: 6px; }
  .es-opts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 12px; }
  .es-field { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; font-weight: 600; color: var(--ink-2); min-width: 0; }
  .es-field.is-wide { grid-column: 1 / -1; }
  .es-field input, .es-field textarea, .es-field select {
    width: 100%;
    box-sizing: border-box;
    padding: 8px 10px;
    border-radius: 9px;
    border: 1px solid var(--rule);
    background: var(--paper);
    color: var(--ink);
    font: inherit;
    font-size: 13.5px;
    font-weight: 400;
    line-height: 1.55;
    resize: vertical;
  }
  .es-field input:focus, .es-field textarea:focus, .es-field select:focus {
    outline: 2px solid var(--focus, #6b8cff);
    outline-offset: 1px;
  }
  .es-imported { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .es-imported li { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 8px 10px; border-radius: 10px; background: var(--paper-2); border: 1px solid var(--rule); }
  .es-imported-title { font-size: 13.5px; font-weight: 600; color: var(--ink); }
  @media (max-width: 640px) {
    .es-opts { grid-template-columns: minmax(0, 1fr); }
  }
</style>
