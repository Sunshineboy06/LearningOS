import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { IceDeskIntent, IceDeskPatch, IceDeskSnapshot } from '../../../lib';

const mocks = vi.hoisted(() => ({
  snapshot: null as IceDeskSnapshot | null,
  sent: [] as IceDeskIntent[],
  patchHandler: null as ((patch: IceDeskPatch) => void) | null
}));

vi.mock('./deskTauri', () => ({
  isDeskTauriWindow: () => true,
  fetchDeskSnapshot: async () => mocks.snapshot,
  getIceDeskState: async () => ({ hidden: false, petScale: 1, panelOpen: false }),
  listenDeskPatch: async (handler: (patch: IceDeskPatch) => void) => {
    mocks.patchHandler = handler;
    return () => {};
  },
  listenDeskState: async () => () => {},
  sendDeskIntent: async (intent: IceDeskIntent) => {
    mocks.sent.push(intent);
  },
  setIceDeskHidden: async () => ({ hidden: true, petScale: 1, panelOpen: false }),
  startDeskWindowDrag: async () => {}
}));

import IcePet from './IcePet.svelte';

let app: ReturnType<typeof mount> | null = null;

async function settle(ms = 20) {
  await new Promise((resolve) => setTimeout(resolve, ms));
  flushSync();
}

function snapshot(panelOpen: boolean): IceDeskSnapshot {
  return { epoch: 1, seq: 1, surface: 'page', panelOpen, motion: 'idle' };
}

beforeEach(() => {
  mocks.sent = [];
  mocks.patchHandler = null;
  mocks.snapshot = snapshot(false);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('IcePet', () => {
  it('toggles the quick panel: click opens it, clicking again collapses it', async () => {
    app = mount(IcePet, { target: document.body });
    await settle(40);
    const button = document.querySelector<HTMLButtonElement>('.pet-button')!;

    button.click();
    await settle();
    expect(mocks.sent).toEqual([{ type: 'open_panel' }]);

    mocks.patchHandler?.({
      epoch: 1,
      seq: 2,
      kind: 'snapshot',
      snapshot: { ...snapshot(true), seq: 2 }
    });
    await settle();
    expect(button.getAttribute('aria-label')).toContain('点击收起');

    button.click();
    await settle();
    expect(mocks.sent).toEqual([{ type: 'open_panel' }, { type: 'close_panel' }]);
  });
});
