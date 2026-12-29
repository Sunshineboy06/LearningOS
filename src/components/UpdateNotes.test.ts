import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import UpdateNotes from './UpdateNotes.svelte';
import { APP_VERSION, RELEASE_NOTES } from './settings/releaseNotes';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('UpdateNotes', () => {
  it('keeps APP_VERSION aligned with the latest release notes entry', () => {
    expect(RELEASE_NOTES[0]?.version).toBe(APP_VERSION);
  });

  it('shows the grouped latest release notes and closes on confirmation', () => {
    const onClose = vi.fn();
    app = mount(UpdateNotes, { target: document.body, props: { onClose } });
    flushSync();

    const latest = RELEASE_NOTES[0];
    const text = document.body.textContent ?? '';
    expect(text).toContain(`更新说明 · ${APP_VERSION}`);
    expect(text).toContain(latest.title);
    for (const section of latest.sections ?? []) {
      expect(text).toContain(section.title);
    }
    expect(document.querySelectorAll('.wn-sections .wn-section')).toHaveLength(latest.sections?.length ?? 0);
    // The full list stays collapsed so the summary and confirmation button fit without scrolling.
    const details = document.querySelector<HTMLDetailsElement>('details.wn-details');
    expect(details).toBeTruthy();
    expect(details?.open).toBe(false);
    expect(details?.querySelector('summary')?.textContent).toContain('查看完整更新内容');

    document.querySelector<HTMLButtonElement>('.wn-foot [data-autofocus]')!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});