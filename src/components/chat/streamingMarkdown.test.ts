import { describe, expect, it } from 'vitest';
import {
  createStreamingMarkdownSplitter,
  splitStreamingMarkdown,
  splitStreamingTail
} from './streamingMarkdown';

describe('splitStreamingMarkdown', () => {
  it('keeps the settled prefix stable and only reparses the growing tail', () => {
    const first = splitStreamingMarkdown('第一段。\n\n第二段正在写');
    expect(first.stable).toBe('第一段。\n\n');
    expect(first.tail).toBe('第二段正在写');

    const next = splitStreamingMarkdown('第一段。\n\n第二段正在写，继续补充');
    expect(next.stable).toBe(first.stable);
    expect(next.tail).toBe('第二段正在写，继续补充');
  });

  it('never splits inside an open fenced code block or display math block', () => {
    const code = '开头\n\n```ts\nconst a = 1;\n\nconst b = 2;';
    const openCode = splitStreamingMarkdown(code);
    expect(openCode.stable).toBe('开头\n\n');
    expect(openCode.tail).toBe('```ts\nconst a = 1;\n\nconst b = 2;');
    const closed = splitStreamingMarkdown('开头\n\n```ts\nconst a = 1;\n```\n\n结尾');
    expect(closed.stable).toBe('开头\n\n```ts\nconst a = 1;\n```\n\n');
    expect(closed.tail).toBe('结尾');

    const math = '开头\n\n$$\na=b\n\nc=d';
    const openMath = splitStreamingMarkdown(math);
    expect(openMath.stable).toBe('开头\n\n');
    expect(openMath.tail).toBe('$$\na=b\n\nc=d');
    const closedMath = splitStreamingMarkdown('开头\n\n$$\na=b\n\nc=d\n$$\n\n结尾');
    expect(closedMath.stable).toBe('开头\n\n$$\na=b\n\nc=d\n$$\n\n');
    expect(closedMath.tail).toBe('结尾');
  });

  it('does not split a loose ordered list or blockquote before its continuation', () => {
    const list = '说明：\n\n1. 第一步\n\n2. 第二步';
    expect(splitStreamingMarkdown(list).tail).toBe(list);
    const quote = '> 第一段\n\n> 第二段';
    expect(splitStreamingMarkdown(quote).tail).toBe(quote);
  });

  it('splits settled content into block chunks without whitespace-only pieces', () => {
    const split = splitStreamingMarkdown('第一段。\n\n第二段。\n\n\n第三段正在写');
    expect(split.stable).toBe('第一段。\n\n第二段。\n\n\n');
    expect(split.blocks).toEqual(['第一段。\n\n', '第二段。\n\n\n']);
    expect(split.tail).toBe('第三段正在写');
    expect(splitStreamingMarkdown('只有一段。').blocks).toEqual([]);
  });
});

describe('createStreamingMarkdownSplitter', () => {
  it('keeps earlier settled blocks stable while later chunks arrive', () => {
    const splitter = createStreamingMarkdownSplitter();
    const first = splitter.split('第一段。\n\n第二段正在写');
    expect(first.blocks).toEqual(['第一段。\n\n']);
    expect(first.tail).toBe('第二段正在写');

    const second = splitter.split('第一段。\n\n第二段正在写，继续补充');
    expect(second.blocks).toEqual(['第一段。\n\n']);
    expect(second.blocks[0]).toBe(first.blocks[0]);
    expect(second.stable).toBe(first.stable);
    expect(second.tail).toBe('第二段正在写，继续补充');

    const third = splitter.split('第一段。\n\n第二段正在写，继续补充。\n\n第三段');
    expect(third.blocks).toEqual(['第一段。\n\n', '第二段正在写，继续补充。\n\n']);
    expect(third.blocks[0]).toBe(first.blocks[0]);
    expect(third.tail).toBe('第三段');
  });

  it('matches a full split after incremental appends and only lags on partial lines', () => {
    const doc = '说明：\n\n- 第一项\n- 第二项\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n$$\nx=1\n$$\n\n结尾。';
    const splitter = createStreamingMarkdownSplitter();
    for (let end = 1; end <= doc.length; end++) {
      const part = doc.slice(0, end);
      const incremental = splitter.split(part);
      const full = splitStreamingMarkdown(part);
      // The incremental scanner may defer a boundary while the next line is incomplete,
      // but it never settles more than a full scan would.
      expect(full.stable.startsWith(incremental.stable), `stable@${end}`).toBe(true);
      expect(part.startsWith(incremental.blocks.join('')), `blocks@${end}`).toBe(true);
      if (part.endsWith('\n')) {
        expect(incremental.stable, `stable@${end}`).toBe(full.stable);
        expect(incremental.tail, `tail@${end}`).toBe(full.tail);
        expect(incremental.blocks, `blocks@${end}`).toEqual(full.blocks);
      }
    }
  });

  it('does not settle a blank line while the next line could still become a continuation', () => {
    const splitter = createStreamingMarkdownSplitter();
    expect(splitter.split('步骤：\n\n1').blocks).toEqual([]);
    expect(splitter.split('步骤：\n\n1.').blocks).toEqual([]);
    expect(splitter.split('步骤：\n\n1. 第一步').blocks).toEqual([]);
    const settled = splitter.split('步骤：\n\n说明文字');
    expect(settled.blocks).toEqual(['步骤：\n\n']);
    expect(settled.tail).toBe('说明文字');
  });

  it('restarts cleanly when the source is replaced instead of appended', () => {
    const splitter = createStreamingMarkdownSplitter();
    splitter.split('旧的一段。\n\n旧的第二段');
    const replaced = splitter.split('全新内容。\n\n后续');
    expect(replaced).toEqual(splitStreamingMarkdown('全新内容。\n\n后续'));
    expect(replaced.blocks).toEqual(['全新内容。\n\n']);
  });
});

describe('splitStreamingTail', () => {
  it('returns the whole tail as lead when no block is open', () => {
    expect(splitStreamingTail('一段普通文本')).toEqual({ lead: '一段普通文本', pending: null });
    expect(splitStreamingTail('```ts\nconst a = 1;\n```\n\n后续')).toEqual({
      lead: '```ts\nconst a = 1;\n```\n\n后续',
      pending: null
    });
  });

  it('separates an unclosed code fence from the settled lead', () => {
    expect(splitStreamingTail('前言\n```ts\nconst a = 1;')).toEqual({
      lead: '前言\n',
      pending: { kind: 'code', lang: 'ts', code: 'const a = 1;' }
    });
    expect(splitStreamingTail('```\nplain')).toEqual({
      lead: '',
      pending: { kind: 'code', lang: '', code: 'plain' }
    });
  });

  it('separates an unclosed display math block from the settled lead', () => {
    expect(splitStreamingTail('结论：\n$$\na=b\nc=d')).toEqual({
      lead: '结论：\n',
      pending: { kind: 'math', raw: 'a=b\nc=d', delimiter: 'dollar' }
    });
    expect(splitStreamingTail('\\[\nx^2')).toEqual({
      lead: '',
      pending: { kind: 'math', raw: 'x^2', delimiter: 'bracket' }
    });
    expect(splitStreamingTail('$$x^2$$ 结束').pending).toBeNull();
  });
});