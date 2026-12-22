import { describe, expect, it } from 'vitest';
import {
  auditMathMarkdown,
  latexToMathNodes,
  markdownToBlocks,
  normalizeMathMarkdown,
  parseInline,
  parseMarkdown,
  sanitizeUrl,
  type MathNode,
  type MdBlock,
  type MdInline
} from './markdown';
import { parseCsv } from './ooxml';

function flattenMathText(nodes: MathNode[]): string {
  return nodes
    .map((n) => {
      switch (n.kind) {
        case 'mi':
        case 'mn':
        case 'mo':
        case 'mtext':
          return n.text;
        case 'mspace':
          return ' ';
        case 'mrow':
          return flattenMathText(n.children);
        case 'mfrac':
          return `(${flattenMathText(n.numerator)}/${flattenMathText(n.denominator)})`;
        case 'msqrt':
          return `√(${flattenMathText(n.content)})`;
        case 'mroot':
          return `√[${flattenMathText(n.index)}](${flattenMathText(n.content)})`;
        case 'msup':
          return `${flattenMathText(n.base)}^${flattenMathText(n.sup)}`;
        case 'msub':
          return `${flattenMathText(n.base)}_${flattenMathText(n.sub)}`;
        case 'msubsup':
          return `${flattenMathText(n.base)}_${flattenMathText(n.sub)}^${flattenMathText(n.sup)}`;
        case 'mover':
          return `over(${flattenMathText(n.base)},${flattenMathText(n.over)})`;
        case 'munder':
          return `under(${flattenMathText(n.base)},${flattenMathText(n.under)})`;
        case 'munderover':
          return `underover(${flattenMathText(n.base)},${flattenMathText(n.under)},${flattenMathText(n.over)})`;
        case 'mtable':
          return `${n.open ?? ''}[${n.rows.map((r) => r.map(flattenMathText).join(',')).join(';')}]${n.close ?? ''}`;
      }
    })
    .join('');
}

function collectLinks(nodes: MdInline[]): string[] {
  const hrefs: string[] = [];
  for (const n of nodes) {
    if (n.type === 'link') {
      hrefs.push(n.href);
      hrefs.push(...collectLinks(n.children));
    } else if (n.type === 'strong' || n.type === 'em' || n.type === 'del') {
      hrefs.push(...collectLinks(n.children));
    }
  }
  return hrefs;
}

describe('sanitizeUrl & XSS protocol blocking', () => {
  it('permits only http://, https://, and mailto: URLs', () => {
    expect(sanitizeUrl('https://example.com/path?a=1&b=2#top')).toBe('https://example.com/path?a=1&b=2#top');
    expect(sanitizeUrl('http://localhost:5180/test')).toBe('http://localhost:5180/test');
    expect(sanitizeUrl('mailto:study@example.com')).toBe('mailto:study@example.com');
    expect(sanitizeUrl('  https://en.wikipedia.org/wiki/Function_(mathematics)  ')).toBe(
      'https://en.wikipedia.org/wiki/Function_(mathematics)'
    );
  });

  it('rejects javascript:, data:, vbscript:, control-char obfuscation, and protocol-relative URLs', () => {
    const malicious = [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      '  javascript:void(0)',
      'java\tscript:alert(1)',
      'java\nscript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'blob:https://example.com/uuid',
      '//evil.example.com/phish',
      'mailto:',
      'https://'
    ];
    for (const url of malicious) {
      expect(sanitizeUrl(url), `should reject ${JSON.stringify(url)}`).toBeNull();
    }
  });

  it('strips dangerous links to safe plain children and keeps raw HTML tags as plain text', () => {
    const md = [
      'Try [XSS](javascript:alert(1)) and [Data](data:text/html,<b>x</b>) and [**Safe**](https://example.com/a_(b) "Info").',
      '',
      '<script>alert("xss")</script> <img src=x onerror=alert(1)>'
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].type).toBe('paragraph');
    if (blocks[0].type === 'paragraph') {
      expect(collectLinks(blocks[0].children)).toEqual(['https://example.com/a_(b)']);
      // Label text of rejected link is preserved safely as text
      const firstText = blocks[0].children[0];
      expect(firstText).toEqual({ type: 'text', text: 'Try XSS and Data and ' });
    }

    expect(blocks[1]).toEqual({
      type: 'paragraph',
      children: [{ type: 'text', text: '<script>alert("xss")</script> <img src=x onerror=alert(1)>' }]
    });
  });
});

describe('parseMarkdown blocks & inline nodes', () => {
  it('parses headings h1-h6, preserves trailing C#, and ignores #hashtag', () => {
    const md = [
      '# Learning C#',
      '## Section 2 ###',
      '###### Deep Heading',
      '#not-a-heading'
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks).toEqual([
      { type: 'heading', level: 1, children: [{ type: 'text', text: 'Learning C#' }] },
      { type: 'heading', level: 2, children: [{ type: 'text', text: 'Section 2' }] },
      { type: 'heading', level: 6, children: [{ type: 'text', text: 'Deep Heading' }] },
      { type: 'paragraph', children: [{ type: 'text', text: '#not-a-heading' }] }
    ]);
  });

  it('parses GFM tables with alignments, escaped pipes, and backticked pipes', () => {
    const md = [
      '| Left | Center | Right | Default |',
      '| :--- | :---: | ---: | --- |',
      '| `a | b` | **bold** | a \\| b | $x^2$ |',
      '| short | row |'
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks).toHaveLength(1);
    const table = blocks[0];
    expect(table.type).toBe('table');
    if (table.type === 'table') {
      expect(table.alignments).toEqual(['left', 'center', 'right', null]);
      expect(table.headers).toHaveLength(4);
      expect(table.rows).toHaveLength(2);
      expect(table.rows[0][0]).toEqual([{ type: 'code', code: 'a | b' }]);
      expect(table.rows[0][1]).toEqual([{ type: 'strong', children: [{ type: 'text', text: 'bold' }] }]);
      expect(table.rows[0][2]).toEqual([{ type: 'text', text: 'a | b' }]);
      expect(table.rows[0][3][0].type).toBe('math');
      // Short row is normalized to 4 columns
      expect(table.rows[1]).toHaveLength(4);
      expect(table.rows[1][2]).toEqual([]);
      expect(table.rows[1][3]).toEqual([]);
    }
  });

  it('keeps table columns intact when math contains literal pipes (determinants / absolute values)', () => {
    const md = [
      '| 考点 | 必须掌握的要求 | 资料中的题型/例题 | 易错提醒 |',
      '| --- | --- | --- | --- |',
      '| 矩阵乘法与逆矩阵 | 能说明可逆的充要条件 $|A| \\neq 0$ | 与 $|B|$ 比较 | 先看 $\\left|A\\right|$ 与 \\(|C|\\) |'
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks).toHaveLength(1);
    const table = blocks[0];
    expect(table.type).toBe('table');
    if (table.type === 'table') {
      expect(table.rows[0]).toHaveLength(4);
      expect(table.rows[0][1].some((node) => node.type === 'math' && node.raw === '|A| \\neq 0')).toBe(true);
      expect(table.rows[0][2].some((node) => node.type === 'math' && node.raw === '|B|')).toBe(true);
      const pitfall = table.rows[0][3];
      expect(pitfall.some((node) => node.type === 'math' && node.raw === '\\left|A\\right|')).toBe(true);
      expect(pitfall.some((node) => node.type === 'math' && node.raw === '|C|')).toBe(true);
      const text = JSON.stringify(table.rows[0]);
      expect(text).not.toContain('\\neq 0$ |');
    }
  });

  it('parses fenced code blocks (backtick & tilde) without interpreting inner syntax', () => {
    const md = [
      '```typescript',
      'const s = "**not bold** $x^2$ <script>";',
      '```',
      '',
      '~~~python',
      'def f(x):',
      '    return x * 2',
      '~~~'
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks).toEqual([
      { type: 'code', lang: 'typescript', code: 'const s = "**not bold** $x^2$ <script>";' },
      { type: 'code', lang: 'python', code: 'def f(x):\n    return x * 2' }
    ]);
  });

  it('parses blockquotes, horizontal rules, nested lists, and task lists', () => {
    const md = [
      '> Top quote',
      '> > Nested quote',
      '',
      '---',
      '',
      '- [x] Done item',
      '- [ ] Pending item',
      '  - Nested child',
      '',
      '3. Third',
      '4. Fourth'
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks.map((b) => b.type)).toEqual(['blockquote', 'hr', 'list', 'list']);

    const quote = blocks[0];
    if (quote.type === 'blockquote') {
      expect(quote.blocks).toHaveLength(2);
      expect(quote.blocks[1].type).toBe('blockquote');
    }

    const ul = blocks[2];
    if (ul.type === 'list') {
      expect(ul.ordered).toBe(false);
      expect(ul.items[0].checked).toBe(true);
      expect(ul.items[1].checked).toBe(false);
      expect(ul.items[1].blocks?.[0].type).toBe('list');
    }

    const ol = blocks[3];
    if (ol.type === 'list') {
      expect(ol.ordered).toBe(true);
      expect(ol.start).toBe(3);
      expect(ol.items).toHaveLength(2);
    }
  });

  it('handles inline formatting nesting, intraword underscores, inline code, and currency vs inline math', () => {
    const nodes = parseInline(
      '**bold *italic*** and *italic **bold*** and ~~strike~~ and snake_case_var and ``a ` b``'
    );
    expect(nodes[0]).toEqual({
      type: 'strong',
      children: [
        { type: 'text', text: 'bold ' },
        { type: 'em', children: [{ type: 'text', text: 'italic' }] }
      ]
    });
    expect(nodes[2]).toEqual({
      type: 'em',
      children: [
        { type: 'text', text: 'italic ' },
        { type: 'strong', children: [{ type: 'text', text: 'bold' }] }
      ]
    });
    expect(nodes[4]).toEqual({ type: 'del', children: [{ type: 'text', text: 'strike' }] });
    expect(nodes[5]).toEqual({ type: 'text', text: ' and snake_case_var and ' });
    expect(nodes[6]).toEqual({ type: 'code', code: 'a ` b' });

    // Currency should NOT become math; real $...$ and \(...\) SHOULD become math.
    const mixed = parseInline('Costs $5 and $10, while $a^2 + b^2$ and \\(\\alpha + \\beta\\) are math.');
    const mathNodes = mixed.filter((n) => n.type === 'math');
    expect(mathNodes).toHaveLength(2);
    if (mathNodes[0].type === 'math' && mathNodes[1].type === 'math') {
      expect(mathNodes[0].raw).toBe('a^2 + b^2');
      expect(mathNodes[1].raw).toBe('\\alpha + \\beta');
    }
    expect(mixed[0]).toEqual({ type: 'text', text: 'Costs $5 and $10, while ' });
  });

  it('parses block math in both $$...$$ and \\[...\\] single-line and multi-line forms', () => {
    const md = [
      '$$E = mc^2$$',
      '',
      '$$',
      '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}',
      '$$',
      '',
      '\\[',
      '\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}',
      '\\]'
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks.every((b) => b.type === 'math')).toBe(true);
    expect(blocks).toHaveLength(3);
    if (blocks[0].type === 'math' && blocks[1].type === 'math' && blocks[2].type === 'math') {
      expect(blocks[0].raw).toBe('E = mc^2');
      expect(blocks[1].nodes[0].kind).toBe('munderover');
      expect(flattenMathText(blocks[2].nodes)).toContain('∇·E=(ρ/ε_0)');
    }
  });

  it('interoperates with parseCsv GFM output and markdownToBlocks helper', () => {
    const csvDoc = parseCsv('Name,Formula\nEuler,$e^{i\\pi} + 1 = 0$');
    const ast: MdBlock[] = parseMarkdown(csvDoc.markdown);
    expect(ast).toHaveLength(1);
    expect(ast[0].type).toBe('table');

    const flat = markdownToBlocks('# Title\n\nParagraph text\n\n- List item\n\n> Quote text');
    expect(flat).toEqual([
      { type: 'h1', text: 'Title' },
      { type: 'p', text: 'Paragraph text' },
      { type: 'li', text: 'List item' },
      { type: 'quote', text: 'Quote text' }
    ]);
  });
});

describe('latexToMathNodes', () => {
  it('parses fractions, roots, scripts, primes, Greek letters, and operators', () => {
    const quadratic = latexToMathNodes('x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}');
    expect(quadratic[0]).toEqual({ kind: 'mi', text: 'x' });
    expect(quadratic[1]).toEqual({ kind: 'mo', text: '=' });
    expect(quadratic[2].kind).toBe('mfrac');
    expect(flattenMathText(quadratic)).toBe('x=(−b±√(b^2−4ac)/2a)');

    const nthRoot = latexToMathNodes('\\sqrt[3]{x_i^{n+1}}');
    expect(nthRoot[0].kind).toBe('mroot');
    if (nthRoot[0].kind === 'mroot') {
      expect(nthRoot[0].index).toEqual([{ kind: 'mn', text: '3' }]);
      expect(nthRoot[0].content[0].kind).toBe('msubsup');
    }

    const symbols = latexToMathNodes(
      '\\alpha \\le \\beta \\ge \\gamma \\neq \\Omega \\approx \\infty \\to \\Rightarrow \\in \\subset \\partial \\nabla \\times \\cdot'
    );
    expect(flattenMathText(symbols)).toBe('α≤β≥γ≠Ω≈∞→⇒∈⊂∂∇×·');

    const prime = latexToMathNodes("f'(x) + y''_0");
    expect(prime[0]).toEqual({
      kind: 'msup',
      base: [{ kind: 'mi', text: 'f' }],
      sup: [{ kind: 'mo', text: '′' }]
    });
  });

  it('parses big operators (sum, prod, lim, int) with proper MathML containers', () => {
    const sum = latexToMathNodes('\\sum_{k=1}^{n} \\frac{1}{k^2}');
    expect(sum[0].kind).toBe('munderover');

    const prod = latexToMathNodes('\\prod_{i=1}^{m} a_i');
    expect(prod[0].kind).toBe('munderover');

    const lim = latexToMathNodes('\\lim_{x \\to 0} \\frac{\\sin x}{x}');
    expect(lim[0].kind).toBe('munder');

    const integral = latexToMathNodes('\\int_0^\\infty e^{-x^2}\\,dx');
    expect(integral[0].kind).toBe('msubsup');
    expect(flattenMathText(integral)).toContain('∫_0^∞e^−x^2 dx');
  });

  it('parses accents, font variants, text commands, and stretchy delimiters', () => {
    const decorated = latexToMathNodes('\\hat{x} + \\bar{y} + \\vec{v} + \\mathbf{A} + \\text{if } x > 0');
    expect(decorated[0]).toEqual({
      kind: 'mover',
      base: [{ kind: 'mi', text: 'x' }],
      over: [{ kind: 'mo', text: '^', stretchy: true }],
      accent: true
    });
    expect(decorated[2]).toEqual({
      kind: 'mover',
      base: [{ kind: 'mi', text: 'y' }],
      over: [{ kind: 'mo', text: '¯', stretchy: true }],
      accent: true
    });
    expect(decorated[4]).toEqual({
      kind: 'mover',
      base: [{ kind: 'mi', text: 'v' }],
      over: [{ kind: 'mo', text: '→', stretchy: true }],
      accent: true
    });
    expect(decorated[6]).toEqual({ kind: 'mi', text: 'A', variant: 'bold' });
    expect(decorated[8]).toEqual({ kind: 'mtext', text: 'if ' });

    const leftRight = latexToMathNodes('\\left( \\frac{a}{b} \\right)');
    expect(leftRight[0].kind).toBe('mrow');
    if (leftRight[0].kind === 'mrow') {
      expect(leftRight[0].children[0]).toEqual({ kind: 'mo', text: '(', stretchy: true, fence: true });
      expect(leftRight[0].children[1].kind).toBe('mfrac');
      expect(leftRight[0].children[2]).toEqual({ kind: 'mo', text: ')', stretchy: true, fence: true });
    }
  });

  it('parses matrices and cases environments including nested matrices', () => {
    const mat = latexToMathNodes('\\begin{pmatrix} 1 & 2 \\\\ 3 & \\begin{bmatrix} 4 & 5 \\end{bmatrix} \\end{pmatrix}');
    expect(mat).toHaveLength(1);
    expect(mat[0].kind).toBe('mtable');
    if (mat[0].kind === 'mtable') {
      expect(mat[0].open).toBe('(');
      expect(mat[0].close).toBe(')');
      expect(mat[0].rows).toHaveLength(2);
      expect(mat[0].rows[0]).toHaveLength(2);
      expect(mat[0].rows[1][1][0].kind).toBe('mtable');
    }

    const cases = latexToMathNodes('f(x) = \\begin{cases} x & x \\ge 0 \\\\ -x & x < 0 \\end{cases}');
    const table = cases.find((n) => n.kind === 'mtable');
    expect(table?.kind).toBe('mtable');
    if (table?.kind === 'mtable') {
      expect(table.open).toBe('{');
      expect(table.close).toBeUndefined();
      expect(table.rows).toHaveLength(2);
    }
  });

  it('parses extended LaTeX commands without leaking raw backslash commands', () => {
    const decorated = latexToMathNodes(
      '\\boxed{x+1} + \\overset{a}{=} + \\underset{b}{\\le} + \\xrightarrow[below]{above} + \\overrightarrow{AB}'
    );
    expect(flattenMathText(decorated)).toContain('x+1');
    expect(decorated.some((n) => n.kind === 'mover')).toBe(true);
    expect(decorated.some((n) => n.kind === 'munder')).toBe(true);
    expect(decorated.some((n) => n.kind === 'munderover')).toBe(true);
    expect(flattenMathText(decorated)).not.toContain('\\');

    const relations = latexToMathNodes('a \\leqslant b \\gtrsim c \\not= d \\pmod{n} \\lvert x \\rvert');
    const text = flattenMathText(relations);
    expect(text).toContain('≤');
    expect(text).toContain('≳');
    expect(text).toContain('≠');
    expect(text).toContain('mod');
    expect(text).toContain('|');
    expect(text).not.toContain('\\');

    const operator = latexToMathNodes('\\operatorname*{argmax}_{x} f(x)');
    expect(flattenMathText(operator)).toContain('argmax');
    expect(flattenMathText(operator)).toContain('x');

    const substack = latexToMathNodes('\\sum_{\\substack{i=1 \\\\ j=2}} a_{ij}');
    expect(flattenMathText(substack)).toContain('∑');
    expect(flattenMathText(substack)).toContain('i=1');
    expect(flattenMathText(substack)).toContain('j=2');

    const unknown = latexToMathNodes('\\unknownCommand{abc}');
    expect(flattenMathText(unknown)).not.toContain('\\');
    expect(flattenMathText(unknown)).toContain('unknownCommand');
  });

  it('parses inline \\[...\\], inline $$...$$ and double-escaped delimiters, and keeps trailing text after block math', () => {
    const inline = parseInline('A \\[x^2\\] B $$y+1$$ C \\\\(z\\\\) D');
    const math = inline.filter((n) => n.type === 'math');
    expect(math).toHaveLength(3);
    if (math[0].type === 'math' && math[1].type === 'math' && math[2].type === 'math') {
      expect(math[0].raw).toBe('x^2');
      expect(math[1].raw).toBe('y+1');
      expect(math[2].raw).toBe('z');
    }
    const blocks = parseMarkdown('\\[a+b\\] 后面的正文\n\n$$c+d$$ 继续正文');
    expect(blocks.map((b) => b.type)).toEqual(['math', 'paragraph', 'math', 'paragraph']);
    if (blocks[1].type === 'paragraph') {
      expect(blocks[1].children).toEqual([{ type: 'text', text: '后面的正文' }]);
    }
    if (blocks[3].type === 'paragraph') {
      expect(blocks[3].children).toEqual([{ type: 'text', text: '继续正文' }]);
    }
  });

  it('audits clean math, normalizes bare LaTeX blocks, and flags unclosed or unknown formulas', () => {
    const clean = ('# 标题\n\n' +
      '行内 $\\frac{1}{2}$ 与 \\\\(\\alpha\\\\)，块级：\n\n' +
      '$$\n\\begin{aligned} a &= b \\\\[4pt] c &= d \\end{aligned}\n$$\n\n' +
      '```latex\n\\notACommand{raw}\n```').trim();
    const audit = auditMathMarkdown(clean);
    expect(audit.ok).toBe(true);
    expect(audit.issues).toEqual([]);

    const bare = '# 标题\n\n\\frac{a}{b}\n\n\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}';
    const normalized = normalizeMathMarkdown(bare);
    expect(normalized).toContain('$$\n\\frac{a}{b}\n$$');
    expect(normalized).toContain('$$\n\\begin{pmatrix}');
    expect(auditMathMarkdown(bare)).toMatchObject({ ok: true, issues: [] });

    expect(auditMathMarkdown('未闭合公式 $x^2 + 1').fatal).toContain('unclosed-math');
    expect(auditMathMarkdown('未闭合 $$x+1').fatal).toContain('unclosed-math');
    expect(auditMathMarkdown('公式 \\(x+1').fatal).toContain('unclosed-math');
    const bareInline = auditMathMarkdown('正文里的 \\frac{1}{2} 与 \\alpha');
    expect(bareInline.ok).toBe(true);
    expect(bareInline.normalized).toContain('$\\frac{1}{2}$');
    expect(bareInline.normalized).toContain('$\\alpha$');
    expect(auditMathMarkdown('正文里的 \\begin{pmatrix} 1').fatal).toContain('raw-latex:\\begin');
    expect(auditMathMarkdown('$\\begin{pmatrix} 1 & 2$').fatal).toContain('unclosed-environment');
    expect(auditMathMarkdown('$\\foo{x}$').warnings).toContain('unknown-command:\\foo');
    expect(auditMathMarkdown('$\\frac{1}{2$').fatal).toContain('unbalanced-braces');
  });

  it('never throws and degrades gracefully on malformed, truncated, or deeply nested inputs', () => {
    const pathological = [
      '',
      '   ',
      '\\',
      '^',
      '^^__^',
      '\\frac{1',
      '\\sqrt[3]{',
      '\\begin{pmatrix} 1 & 2 \\\\ 3',
      '}}}}}}}',
      '\\unknownCommand{abc}',
      '{'.repeat(80) + 'x' + '}'.repeat(80),
      '\\frac{'.repeat(50) + '1' + '}{2}'.repeat(50)
    ];

    for (const input of pathological) {
      expect(() => latexToMathNodes(input)).not.toThrow();
      const result = latexToMathNodes(input);
      expect(Array.isArray(result)).toBe(true);
      if (input.trim()) {
        expect(result.length).toBeGreaterThan(0);
      }
    }

    // Deeply nested input degrades cleanly to mtext fallback
    const deep = '{'.repeat(80) + 'x' + '}'.repeat(80);
    expect(latexToMathNodes(deep)).toEqual([{ kind: 'mtext', text: deep }]);
  });
});
