import { describe, expect, it, vi } from 'vitest';
import '../study-fixture';
import * as lib from '../index';

describe('Ice document skills', () => {
  it('exposes built-in skills covering study document types with templates and a default HTML format', () => {
    const skills = lib.listDocumentSkills();
    expect(skills.map((skill) => skill.id).sort()).toEqual([
      'cheatsheet', 'exam', 'exam-analysis', 'general', 'handout', 'notes', 'pack',
      'popular', 'report', 'review', 'tech', 'textbook', 'wrongs'
    ]);
    for (const skill of skills) {
      expect(skill.defaultFormat).toBe('html');
      expect(skill.outline.length).toBeGreaterThanOrEqual(5);
      expect(skill.checklist.length).toBeGreaterThanOrEqual(4);
      expect(skill.htmlTemplate).toContain('class="lo-doc"');
      expect(skill.markdownTemplate).toContain('# ');
    }
    expect(lib.getDocumentSkill('handout')?.htmlTemplate).toContain('lo-toc');
    expect(lib.getDocumentSkill('handout')?.markdownTemplate).toContain('[!NOTE]');
    expect(lib.getDocumentSkill('missing')).toBeUndefined();
  });

  it('matches the right skill from the request and keeps it across follow-ups', () => {
    expect(lib.matchDocumentSkill('读取第四次测试并生成完整讲义').id).toBe('handout');
    expect(lib.matchDocumentSkill('帮我整理一份期末复习提纲').id).toBe('review');
    expect(lib.matchDocumentSkill('出一套10道题的模拟试卷，附参考答案').id).toBe('exam');
    expect(lib.matchDocumentSkill('写一份学习总结报告').id).toBe('report');
    expect(lib.matchDocumentSkill('把这段整理成一份使用手册').id).toBe('general');
    expect(lib.matchDocumentSkill('帮我整理课堂笔记').id).toBe('notes');
    expect(lib.matchDocumentSkill('整理一本高数错题本并分析错因').id).toBe('wrongs');
    expect(lib.matchDocumentSkill('帮我做一张期末公式速查表').id).toBe('cheatsheet');
    expect(lib.matchDocumentSkill('把大学物理整成系统教材').id).toBe('textbook');
    expect(lib.matchDocumentSkill('写一份接口文档').id).toBe('tech');
    expect(lib.matchDocumentSkill('写一篇面向大众的科普文章').id).toBe('popular');
    expect(lib.matchDocumentSkill('为这套试卷做完整试卷解析').id).toBe('exam-analysis');
    expect(lib.matchDocumentSkill('生成一套完整试卷资料包').id).toBe('pack');
    // A terse follow-up inherits the earlier request in history.
    expect(lib.matchDocumentSkill('继续写完剩下的章节', ['生成一份完整讲义']).id).toBe('handout');
  });

  it('chooses HTML by default and switches to Markdown only when requested', () => {
    const handout = lib.getDocumentSkill('handout')!;
    expect(lib.chooseDocumentFormat('生成一份完整讲义', handout)).toBe('html');
    expect(lib.chooseDocumentFormat('用 Markdown 写一份可以继续编辑的讲义', handout)).toBe('markdown');
    expect(lib.chooseDocumentFormat('出一份网页版、排版精美的讲义', handout)).toBe('html');
    const summary = lib.documentSkillPromptSummary(handout, 'html');
    expect(summary).toContain('lo-doc');
    expect(summary).toContain('lo-callout');
    expect(summary).toContain('is-definition');
    expect(summary).toContain('各节要求');
    expect(summary).toContain('收尾自检');
    expect(summary).toContain('AI 原创模拟题');
    expect(summary).toContain('独立可读');
    expect(lib.documentSkillPromptSummary(handout, 'markdown')).toContain('[!NOTE]');
    const full = lib.documentSkillFullPrompt(handout, 'html');
    expect(full).toContain('知识型文档通用原则');
    expect(full).toContain('数学类文档额外原则');
    expect(full).toContain('【HTML 模板】');
  });

  it('detects broader document requests, English ones and continuation follow-ups without hijacking short Q&A', () => {
    expect(lib.isArtifactRequest('帮我写一份课程使用指南')).toBe(true);
    expect(lib.isArtifactRequest('整理成一个完整的 HTML 文档')).toBe(true);
    expect(lib.isArtifactRequest('write a complete study guide for calculus')).toBe(true);
    expect(lib.isDocumentRequest('继续补全', ['帮我生成一份复习提纲'])).toBe(true);
    expect(lib.isDocumentRequest('继续补全', ['这个题怎么做？'])).toBe(false);
    expect(lib.isArtifactRequest('写个函数计算阶乘')).toBe(false);
    expect(lib.isArtifactRequest('简单总结一下这段话')).toBe(false);
    expect(lib.isDocumentRequest('这两个概念有什么区别？', ['帮我生成一份复习提纲'])).toBe(false);
  });

  it('does not mistake references to existing generated documents for a generation request', () => {
    expect(lib.isDocumentRequest('帮我删除今天生成的数学分析文档')).toBe(false);
    expect(lib.isDocumentRequest('帮我把今天生成的讲义删掉')).toBe(false);
    expect(lib.isArtifactRequest('清理昨天生成的文档')).toBe(false);
    expect(lib.isArtifactRequest('删除我写的讲义')).toBe(false);
    expect(lib.isArtifactRequest('删除之前导出的 PDF')).toBe(false);
    expect(lib.isDocumentRequest('把剩下的文档删除', ['帮我生成一份复习提纲'])).toBe(false);
    expect(lib.isDocumentRequest('继续删除今天生成的文档', ['帮我生成一份复习提纲'])).toBe(false);
    expect(lib.isDocumentRequest('继续写完剩下的章节', ['帮我生成一份复习提纲'])).toBe(true);
    expect(lib.isDocumentRequest('重新生成讲义，工作区有旧 PDF 就删掉')).toBe(true);
    expect(lib.isDocumentRequest('清理旧版 PDF 后生成讲义')).toBe(true);
  });

  it('exposes ice.list_skills and ice.read_skill tools', async () => {
    const ui = vi.fn(async () => ({ ok: true }));
    const listed = await lib.executeIceTool({ name: 'ice.list_skills', args: {} }, { sessionId: 's-skills', ui });
    expect(listed.ok).toBe(true);
    if (!listed.ok) throw new Error(listed.message);
    expect((listed.data as Array<{ id: string }>).map((item) => item.id)).toContain('handout');

    const read = await lib.executeIceTool({ name: 'ice.read_skill', args: { id: 'exam' } }, { sessionId: 's-skills', ui });
    expect(read.ok).toBe(true);
    if (!read.ok) throw new Error(read.message);
    expect(read.data).toMatchObject({ id: 'exam', title: '试卷 / 模拟题' });
    expect((read.data as { prompt: string }).prompt).toContain('文档技能');
    expect((read.data as { prompt: string }).prompt).toContain('知识型文档通用原则');

    const missing = await lib.executeIceTool({ name: 'ice.read_skill', args: { id: 'nope' } }, { sessionId: 's-skills', ui });
    expect(missing).toMatchObject({ ok: false, code: 'not_found' });
    expect(ui).not.toHaveBeenCalled();
  });

  it('detects explicit output formats and ignores old-file or negated mentions', () => {
    expect(lib.explicitDocumentFormats('生成一份 HTML 讲义')).toEqual(['html']);
    expect(lib.explicitDocumentFormats('用 Markdown 写一份可以继续编辑的讲义')).toEqual(['markdown']);
    expect(lib.explicitDocumentFormats('导出成 PDF')).toEqual(['pdf']);
    expect(lib.explicitDocumentFormats('生成 HTML 和 PDF 两个版本')).toEqual(['html', 'pdf']);
    expect(lib.explicitDocumentFormats('帮我生成一份复习总结.md')).toEqual(['markdown']);
    expect(lib.explicitDocumentFormats('重新生成讲义，工作区有旧 PDF 就删掉')).toEqual([]);
    expect(lib.explicitDocumentFormats('清理旧版 PDF 后生成讲义')).toEqual([]);
    expect(lib.explicitDocumentFormats('不要 PDF，用 Markdown 写讲义')).toEqual(['markdown']);
    expect(lib.explicitDocumentFormats('帮我生成一份完整讲义')).toEqual([]);
  });

  it('recommends the best output format from request cues with a reason', () => {
    const handout = lib.getDocumentSkill('handout')!;
    expect(lib.recommendDocumentFormat('帮我生成一份完整讲义', handout).format).toBe('html');
    const html = lib.recommendDocumentFormat('生成一份包含公式和图示、排版精美的讲义', handout);
    expect(html.format).toBe('html');
    expect(html.reason).toContain('HTML');
    const md = lib.recommendDocumentFormat('整理一份方便我继续修改的课堂笔记', handout);
    expect(md.format).toBe('markdown');
    expect(md.reason).toContain('Markdown');
    expect(md.scores.markdown).toBeGreaterThan(md.scores.html);
    const pdf = lib.recommendDocumentFormat('帮我生成一份要打印出来交给老师的复习提纲', handout);
    expect(pdf.format).toBe('pdf');
    expect(pdf.reason).toContain('PDF');
    expect(pdf.scores.pdf).toBeGreaterThan(pdf.scores.html);
    expect(lib.recommendDocumentFormat('把这份总结发给同学看', handout).format).toBe('pdf');
  });

  it('states a single confirmed format in the prompt summary and supports PDF and multi-format delivery rules', () => {
    const handout = lib.getDocumentSkill('handout')!;
    const html = lib.documentSkillPromptSummary(handout, 'html');
    expect(html).toContain('输出格式：受控 HTML（.html）');
    expect(html).toContain('只交付');
    expect(html).not.toContain('files.export_pdf');
    const pdf = lib.documentSkillPromptSummary(handout, 'pdf');
    expect(pdf).toContain('输出格式：PDF（.pdf）');
    expect(pdf).toContain('files.export_pdf');
    expect(pdf).toContain('不要另外写');
    expect(pdf).not.toContain('受控 HTML');
    const both = lib.documentSkillPromptSummary(handout, ['html', 'pdf']);
    expect(both).toContain('受控 HTML（.html） + PDF（.pdf）');
    expect(both).toContain('lo-doc');
    expect(both).toContain('files.export_pdf');
  });
});
