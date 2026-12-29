import { afterEach, describe, expect, it, vi } from 'vitest';
import { performElementEffect, readingHomeActions } from './actions';

afterEach(() => {
  document.body.innerHTML = '';
  (document.activeElement as HTMLElement | null)?.blur?.();
  vi.restoreAllMocks();
});

describe('performElementEffect focus verification', () => {
  it('succeeds only when document.activeElement really becomes the target or a descendant', () => {
    document.body.innerHTML = `
      <button id="real" type="button">真实按钮</button>
      <div id="host"><input id="inner" /></div>
      <button id="noop" type="button">无法聚焦</button>
    `;
    const real = document.querySelector<HTMLButtonElement>('#real')!;
    expect(performElementEffect('focus', real, document)).toMatchObject({ ok: true, visible: true });
    expect(document.activeElement).toBe(real);

    // A host element whose focus delegates to a descendant still counts as focused.
    const host = document.querySelector<HTMLElement>('#host')!;
    const inner = document.querySelector<HTMLInputElement>('#inner')!;
    host.focus = () => inner.focus();
    expect(performElementEffect('focus', host, document)).toMatchObject({ ok: true, visible: true });
    expect(document.activeElement).toBe(inner);

    const noop = document.querySelector<HTMLButtonElement>('#noop')!;
    noop.focus = () => {};
    (document.activeElement as HTMLElement | null)?.blur?.();
    expect(performElementEffect('focus', noop, document)).toMatchObject({
      ok: false,
      message: '目标无法聚焦'
    });
  });

  it('reports invisible or detached focus targets as failures', () => {
    const detached = document.createElement('button');
    expect(performElementEffect('focus', detached, document)).toMatchObject({
      ok: false,
      visible: false,
      message: '目标不可见'
    });
  });

  it('fills inputs, textareas, selects and checkboxes with real DOM events', () => {
    document.body.innerHTML = `
      <input id="title" aria-label="标题" />
      <textarea id="body" aria-label="正文"></textarea>
      <select id="sort" aria-label="排序">
        <option value="new">最新</option>
        <option value="old">最早</option>
      </select>
      <input id="fav" type="checkbox" aria-label="收藏" />
      <input id="locked" aria-label="只读" readonly />
      <button id="disabled" type="button" disabled>提交</button>
    `;
    const input = document.querySelector<HTMLInputElement>('#title')!;
    const textarea = document.querySelector<HTMLTextAreaElement>('#body')!;
    const select = document.querySelector<HTMLSelectElement>('#sort')!;
    const fav = document.querySelector<HTMLInputElement>('#fav')!;
    const events: string[] = [];
    input.addEventListener('input', () => events.push('input'));
    textarea.addEventListener('input', () => events.push('textarea'));
    select.addEventListener('change', () => events.push('change'));
    fav.addEventListener('change', () => events.push('checkbox'));

    expect(performElementEffect('fill', input, document, { text: '极限' })).toMatchObject({ ok: true });
    expect(input.value).toBe('极限');
    expect(document.activeElement).toBe(input);
    expect(performElementEffect('fill', textarea, document, { text: '第一段' })).toMatchObject({ ok: true });
    expect(textarea.value).toBe('第一段');
    expect(performElementEffect('fill', select, document, { text: '最早' })).toMatchObject({ ok: true });
    expect(select.value).toBe('old');
    expect(performElementEffect('fill', fav, document, { text: 'true' })).toMatchObject({ ok: true });
    expect(fav.checked).toBe(true);
    expect(events).toEqual(['input', 'textarea', 'change', 'checkbox']);
    expect(performElementEffect('fill', select, document, { text: '不存在' })).toMatchObject({
      ok: false,
      message: '没有这个选项'
    });
    expect(performElementEffect('fill', document.querySelector('#locked')!, document, { text: 'x' })).toMatchObject({
      ok: false,
      message: '输入框已锁定'
    });
    expect(performElementEffect('fill', document.querySelector('#disabled')!, document, { text: 'x' })).toMatchObject({
      ok: false,
      message: '目标已禁用'
    });
  });

  it('validates and clamps numeric values when filling range sliders', () => {
    document.body.innerHTML = '<input id="zoom" type="range" min="50" max="200" step="5" value="100" aria-label="缩放" />';
    const slider = document.querySelector<HTMLInputElement>('#zoom')!;
    const events: string[] = [];
    slider.addEventListener('input', () => events.push(`input:${slider.value}`));
    slider.addEventListener('change', () => events.push(`change:${slider.value}`));

    expect(performElementEffect('fill', slider, document, { text: 'abc' })).toMatchObject({
      ok: false,
      message: '请提供有效数值'
    });
    expect(slider.value).toBe('100');

    expect(performElementEffect('fill', slider, document, { text: '260' })).toMatchObject({ ok: true });
    expect(slider.value).toBe('200');
    expect(performElementEffect('fill', slider, document, { text: '10' })).toMatchObject({ ok: true });
    expect(slider.value).toBe('50');
    expect(performElementEffect('fill', slider, document, { text: '135' })).toMatchObject({ ok: true });
    expect(slider.value).toBe('135');
    expect(events).toEqual(['input:200', 'change:200', 'input:50', 'change:50', 'input:135', 'change:135']);
  });
});

describe('readingHomeActions DOM receipts', () => {
  function buildDom() {
    document.body.innerHTML = `
      <div class="main-area">
        <div role="tablist">
          <button role="tab" data-tab="daily" aria-selected="true">今日推送</button>
          <button role="tab" data-tab="shelf" aria-selected="false">书架</button>
        </div>
        <section data-panel="daily">今日面板</section>
        <section data-panel="shelf" style="display: none">书架面板</section>
      </div>
    `;
    return {
      dailyTab: document.querySelector<HTMLButtonElement>('[role="tab"][data-tab="daily"]')!,
      shelfTab: document.querySelector<HTMLButtonElement>('[role="tab"][data-tab="shelf"]')!,
      dailyPanel: document.querySelector<HTMLElement>('[data-panel="daily"]')!,
      shelfPanel: document.querySelector<HTMLElement>('[data-panel="shelf"]')!
    };
  }

  it('fails when the click does not actually select the tab and show its panel', async () => {
    const { shelfTab } = buildDom();
    shelfTab.onclick = () => {
      // Simulates a stale component that ignores the click.
    };
    const actions = readingHomeActions(document);
    expect(await actions.open_shelf.run()).toMatchObject({
      ok: false,
      visible: false,
      message: '书架未切换'
    });
  });

  it('fails when the tab is selected but the panel stays invisible', async () => {
    const { dailyTab, shelfTab } = buildDom();
    shelfTab.onclick = () => {
      dailyTab.setAttribute('aria-selected', 'false');
      shelfTab.setAttribute('aria-selected', 'true');
    };
    const actions = readingHomeActions(document);
    expect(await actions.open_shelf.run()).toMatchObject({
      ok: false,
      visible: false,
      message: '书架不可见'
    });
  });

  it('succeeds only when aria-selected and panel visibility both change', async () => {
    const { dailyTab, shelfTab, dailyPanel, shelfPanel } = buildDom();
    shelfTab.onclick = () => {
      dailyTab.setAttribute('aria-selected', 'false');
      shelfTab.setAttribute('aria-selected', 'true');
      dailyPanel.style.display = 'none';
      shelfPanel.style.display = '';
    };
    const actions = readingHomeActions(document);
    expect(await actions.open_shelf.run()).toMatchObject({ ok: true, visible: true });
    expect(shelfTab.getAttribute('aria-selected')).toBe('true');
    expect(shelfPanel.getAttribute('style') ?? '').not.toContain('display: none');
  });
});
