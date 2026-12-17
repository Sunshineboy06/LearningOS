<script module lang="ts">
  const tours = {
    writing: ['写作批改', ['换一题','选四六级难度，用内置题练习，也可以贴入自己的题目。'],['我的作文','按题目要求写完英文作文，留意建议词数。'],['批改','配置 AI 后提交，查看修改建议，把好表达存到表达库。']],
    translate: ['汉译英',['换一题','选择四级或六级，换题时会自动填入中文原文。'],['我的译文','先独立翻译整段，留意时态和句间衔接。'],['批改','配置 AI 后提交，对照反馈找出遗漏和不自然的表达。']],
    listening: ['精听',['来一篇短文','选书架文章，或把一篇原创短文加入书架。'],['播放','先听大意，再逐句回放，不急着看原文。'],['核对','对照原文，标出没听清的句子，再听一次。']],
    speaking: ['口语',['选素材','选择读过的文章或内置短文，设置话题和时长。'],['生成提示词','复制提示词，粘贴到语音对话工具中，开口练习。'],['保存复盘','贴回对话文字，记录这次练习，再回看容易卡住的地方。']],
    expressions: ['表达库',['添加表达','记录词组、释义和例句，也可以收藏批改中的表达。'],['回看例句','回忆它在上下文里表达的意思。'],['尝试使用','在下一次写作或口语练习中主动用一次，再看掌握记录。']],
    vocab: ['背单词',['今日复习','先回忆到期的生词和卡片，再看答案。'],['学新词','选择考试词库和每日新词数量，保存计划。'],['查看释义','听发音，想一想词义，再按记忆难度评分。新词会进入复习。']],
    focus: ['专注阅读',['专注','暂时收起目录、双语栏和阅读工具，只留正文和问答。'],['找回问答','关掉问答后，靠近右侧边缘，点半圆按钮就能找回。'],['退出专注','移动鼠标，在左上角退出或按 Esc。文字视图还可以切换段落调淡。']],
    translation: ['译文',['译文','从顶栏打开译文，或按 B。需要生成译文时会使用已配置的翻译服务。'],['对照原文','普通文章可逐段对照，分页材料可逐页查看对齐结果。'],['返回原文','再次点译文或按 B，回到原文。']],
    bilingual: ['双语栏',['学习工具','在学习工具里打开实时双语栏。'],['并排阅读','滚动正文，对照当前段落或页面的翻译。'],['调整宽度','拖动分隔线调整宽度，再次点击实时双语栏可关闭。']],
    chat: ['边读边问',['问答','点击顶部问答按钮，或按 Ctrl + J 开关问答。'],['发送','输入读到这里的疑问，配置 AI 后点击发送。'],['回看','在足迹中回看提问和回答，标记仍未解决的知识卡点。']],
    sprint: ['考试冲刺',['设置考试','填写考试类型和日期。旧课程日期需单独确认后才会迁移。'],['改范围','写下考试范围，勾选要考的课堂。不选表示全部课堂。'],['进入备考','切换考试，查看倒计时，再进入备考完成诊断、模考与考前检查。']],
    inquiry: ['我的问题',['筛选','选择课程或一般提问，快速找到以前的问题。'],['回看回答','展开问题查看回答。分类不合适时，可以手动更改问题类型。'],['验证卡点','只有知识卡点需要标记理解情况，能独立做对后再确认。']],
    lesson: ['课堂',['课中','边听边开着这一讲。跟不上时打一句或贴一张板书追问，也可以标「回头再看」「没听懂」「老师强调」。'],['课后素材','下课后把板书照片、录音、转写文本和课件拖进「课后素材」，重复的文件只存一份。'],['板书对照','识别公式后，在「板书对照」里对着原图校对，黄色是没看清的地方。'],['课堂笔记','点「合流整理成笔记」，把素材和课上提问整理成草稿，核对后再确认。']],
    exam: ['备考',['新建考试','填写名称、类型、日期和课程，写下老师划的范围，勾选要考的课堂。'],['一步步推进','按考点梳理、诊断测试、专项训练、限时模考、考前冲刺的顺序往下走。'],['考前材料','考前冲刺阶段可以生成考前一晚清单、当天早晨速记和完整复习讲义。']],
    words: ['词本',['我标记的生词','阅读时收藏的词带着出处原句排在最上面，最近标记的在前。'],['词库','在下方词库里按考试标签浏览自带词典，点「收藏」加入生词。'],['复习','收藏的词会在之后的文章里自动标出，并进入背单词的复习。']],
    search: ['全局检索',['输入','输入关键词，或用一句话描述想找的知识点、错题或资料。'],['选模式','混合检索最常用；只想找原词时用关键词，按意思找时用语义检索。'],['筛选','按课程和数据类型缩小范围，点结果直接回到原处。']],
    localModels: ['本地功能包',['下载来源','默认用国内镜像。只有点「安装」时才会下载，可以随时取消。'],['语义检索','装好后会在空闲时建立索引，搜索和边读边问会按意思找相关内容。'],['语音转写','装好后，在课堂「课后素材」里的录音旁点「本地转写」，在本机把录音转成文字。配了 AI 的话，转写稿旁点「AI 校对」能改掉大部分同音错字。']]
  } as const;
  export type Feature = keyof typeof tours;
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  let {id, close, abandon}: {id:Feature; close:()=>void; abandon?:()=>void} = $props();
  let dialog: HTMLDialogElement;
  let step = $state(0);
  let steps = $derived(tours[id].slice(1) as readonly (readonly [string,string])[]);
  onMount(() => {
    dialog.showModal();
    // Safety net: a modal dialog that cannot be seen still makes the whole page inert.
    // If it has no box (e.g. it sits inside a hidden container), close it at once.
    if (dialog.getClientRects().length === 0 || getComputedStyle(dialog).display === 'none') {
      dialog.close();
      (abandon ?? close)();
    }
    return () => dialog.close();
  });
</script>

<dialog aria-labelledby="guide-title" bind:this={dialog} oncancel={close} onkeydown={e => e.stopPropagation()}>
  <header>
    <h2 id="guide-title">{tours[id][0]} · 怎么用</h2>
    <button class="btn btn-sm btn-ghost" onclick={close}>跳过</button>
  </header>
  <div class="preview" aria-hidden="true">
    <div class="screen">
      <i></i><i></i>
      {#key step}<strong>{steps[step][0]}<span>↖</span></strong>{/key}
      <i></i>
    </div>
  </div>
  <ol>
    {#each steps as item,i}
      <li class:current={i === step}>
        <button aria-current={i === step ? 'step' : undefined} onclick={() => step = i}>
          <b>{i + 1}</b><span><strong>{item[0]}</strong>{item[1]}</span>
        </button>
      </li>
    {/each}
  </ol>
  <footer>
    <span>{step+1} / {steps.length}</span>
    <button class="btn btn-primary" onclick={() => step < steps.length - 1 ? step++ : close()}>{step === steps.length - 1 ? '知道了' : '下一步'}</button>
  </footer>
</dialog>

<style>
  dialog { margin:auto; color:var(--ink); background:var(--card); padding:22px; width:min(440px,94vw); max-height:88dvh; border:1px solid var(--rule); border-radius:20px; box-shadow:var(--shadow-card); }
  dialog::backdrop { background:#10252150; }
  header,footer { display:flex; justify-content:space-between; align-items:center; gap:10px; }
  h2 { font-size:19px; }
  .preview { display:grid; place-items:center; background:var(--green-wash); padding:16px; border-radius:14px; margin:12px 0; }
  .screen { display:grid; gap:8px; width:80%; padding:14px; background:var(--card); border-radius:10px; box-shadow:var(--shadow-soft); }
  i { height:5px; width:86%; background:var(--rule); border-radius:5px; }
  i:nth-child(2) {width:62%;}
  .screen strong { position:relative; justify-self:start; background:var(--green-800); color:var(--paper); font-size:13px; padding:6px 12px; border-radius:8px; }
  .screen span { position:absolute; right:-9px; bottom:-13px; color:var(--ink); font-size:22px; }
  ol { list-style:none; padding:0; margin:10px 0; }
  li button { width:100%; display:flex; text-align:left; gap:10px; padding:9px; font-size:14px; line-height:1.6; color:var(--ink-2); border-radius:10px; }
  li.current button { background:var(--green-wash); }
  li strong { display:block; color:var(--ink); }
  b { border:1px solid var(--rule); border-radius:50%; flex:0 0 24px; text-align:center; height:24px; }
  footer span { font-size:13px; color:var(--ink-3); }
  @media (prefers-reduced-motion:no-preference) {
    .screen span { animation:point 1s ease both; }
    .screen strong { animation:press .4s .9s ease; }
    @keyframes point { from { transform:translate(55px,-24px); } }
    @keyframes press { 50% { transform:scale(.92); } }
  }
  @media (prefers-reduced-motion:reduce), (max-height:650px) { .preview { display:none; } }
</style>
