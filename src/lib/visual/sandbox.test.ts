import { describe, expect, it } from 'vitest';
import {
  VISUAL_FENCE,
  VISUAL_PROMPT_GUIDE,
  buildVisualSandboxDoc,
  parseVisualSpec,
  renderVisualStaticHtml
} from './sandbox';

describe('lo-visual sandbox parser & document builder', () => {
  it('parses clean SVG + HTML + JS interactive fragments and extracts metadata', () => {
    const raw = `<!-- title: 一端固定一端自由的驻波 -->
<!-- caption: 切换谐波观察波节与波腹 -->
<div class="stage"><canvas id="wave"></canvas></div>
<div class="controls">
  <div class="seg"><button class="active" data-n="1">n=1</button><button data-n="3">n=3</button></div>
</div>
<script>
const ctx = LO.hiDpi(document.getElementById('wave'), 600, 260);
ctx.strokeStyle = LO.color('accent');
</script>`;
    const parsed = parseVisualSpec(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.spec.title).toBe('一端固定一端自由的驻波');
    expect(parsed.spec.caption).toBe('切换谐波观察波节与波腹');
    expect(parsed.spec.hasCanvas).toBe(true);
    expect(parsed.spec.interactive).toBe(true);
    expect(parsed.spec.bodyHtml).not.toContain('<script');
    expect(parsed.spec.scripts).toContain('LO.hiDpi');

    const doc = buildVisualSandboxDoc(parsed.spec, { instanceId: 'vis-1', theme: 'dark' });
    expect(doc).toContain('data-theme="dark"');
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain('window.LO');
    expect(doc).toContain('LO.hiDpi');
  });

  it('unwraps full HTML documents if the model emits a complete page', () => {
    const raw = `<!doctype html>
<html><head><title>PN 结</title><style>.box{fill:var(--blue);}</style></head>
<body><svg viewBox="0 0 400 200"><rect class="box" width="100" height="80"/></svg></body></html>`;
    const parsed = parseVisualSpec(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.spec.title).toBe('PN 结');
    expect(parsed.spec.hasSvg).toBe(true);
    expect(parsed.spec.styles).toContain('.box{fill:var(--blue);}');
    expect(parsed.spec.bodyHtml).toContain('<svg');
    expect(parsed.spec.bodyHtml).not.toContain('<html');
  });

  it('strictly rejects external URLs, network APIs, and nested frames', () => {
    expect(parseVisualSpec('<svg><image href="https://evil.example/a.png"/></svg>').ok).toBe(false);
    expect(parseVisualSpec('<div style="background:url(http://cdn.test/bg.png)">x</div>').ok).toBe(false);
    expect(parseVisualSpec('<canvas></canvas><script>fetch("https://api.test")</script>').ok).toBe(false);
    expect(parseVisualSpec('<iframe srcdoc="<p>hi</p>"></iframe>').ok).toBe(false);
    expect(parseVisualSpec('<meta http-equiv="refresh" content="0;url=https://x.com"><svg></svg>').ok).toBe(false);
    expect(parseVisualSpec('   ').ok).toBe(false);
  });

  it('keeps the prompt guide concise and compatible with existing fence conventions', () => {
    expect(VISUAL_FENCE).toBe('lo-visual');
    expect(VISUAL_PROMPT_GUIDE).toContain('```lo-visual');
    expect(VISUAL_PROMPT_GUIDE).toContain('lo-diagram');
    expect(VISUAL_PROMPT_GUIDE).toContain('图文邻近');
    expect(VISUAL_PROMPT_GUIDE).toContain('LO.plot');
    expect(VISUAL_PROMPT_GUIDE.length).toBeLessThan(1000);
  });

  it('injects LO.plot plotting helper, .on active state styling, and exports static SVG cleanly', () => {
    const raw = '<!-- title: 斜抛运动 --><svg viewBox="0 0 200 100"><path d="M0 90 Q100 10 200 90"/></svg>';
    const parsed = parseVisualSpec(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const doc = buildVisualSandboxDoc(parsed.spec, { instanceId: 'p1', theme: 'light' });
    expect(doc).toContain('plot: createPlot');
    expect(doc).toContain('paintAllRanges');
    expect(doc).toContain('.seg button.on');
    const staticHtml = renderVisualStaticHtml(raw);
    expect(staticHtml).toContain('<svg');
    expect(staticHtml).toContain('斜抛运动');
  });
});
