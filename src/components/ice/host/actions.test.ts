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
