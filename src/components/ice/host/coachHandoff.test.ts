import { afterEach, describe, expect, it } from 'vitest';
import {
  isEnglishCoachWorkspaceVisible,
  waitForEnglishCoachWorkspace
} from './coachHandoff';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('English Coach handoff workspace verification', () => {
  it('requires the real coach workspace, not the loading placeholder', () => {
    document.body.innerHTML = `
      <div class="main-area">
        <div class="v-page english-coach-page">
          <p class="coach-loading" role="status">正在准备英语练…</p>
        </div>
      </div>
    `;
    expect(isEnglishCoachWorkspaceVisible(document)).toBe(false);

    const page = document.querySelector('.english-coach-page')!;
    page.innerHTML = '<div class="coach-workspace">workspace</div>';
    expect(isEnglishCoachWorkspaceVisible(document)).toBe(true);

    document.querySelector('.main-area')!.innerHTML = '<div class="v-page other">其他页面</div>';
    expect(isEnglishCoachWorkspaceVisible(document)).toBe(false);
  });

  it('waits until the workspace renders and fails on timeout, abort or route change', async () => {
    document.body.innerHTML = `
      <div class="main-area">
        <div class="v-page english-coach-page">
          <p class="coach-loading" role="status">loading</p>
        </div>
      </div>
    `;
    const page = document.querySelector('.english-coach-page')!;
    const pending = waitForEnglishCoachWorkspace({ doc: document, timeoutMs: 600 });
    setTimeout(() => {
      page.innerHTML = '<div class="coach-workspace">workspace</div>';
    }, 25);
    expect(await pending).toBe(true);

    page.innerHTML = '<div class="coach-loading">still loading</div>';
    expect(
      await waitForEnglishCoachWorkspace({ doc: document, timeoutMs: 45 })
    ).toBe(false);

    expect(
      await waitForEnglishCoachWorkspace({
        doc: document,
        timeoutMs: 500,
        isCoachRoute: () => false
      })
    ).toBe(false);

    const controller = new AbortController();
    const aborted = waitForEnglishCoachWorkspace({
      doc: document,
      timeoutMs: 500,
      signal: controller.signal
    });
    controller.abort();
    expect(await aborted).toBe(false);
  });
});
