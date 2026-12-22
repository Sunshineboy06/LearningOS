import { describe, expect, it } from 'vitest';
import { splitStreamingMarkdown } from './streamingMarkdown';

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
});