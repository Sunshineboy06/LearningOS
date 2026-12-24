import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { IceDeskIntent, IceDeskPatch, IceDeskSnapshot } from '../../../lib';

const mocks = vi.hoisted(() => ({
  snapshot: null as IceDeskSnapshot | null,
  sent: [] as IceDeskIntent[],
  hitRects: [] as Array<Array<{ x: number; y: number; width: number; height: number }>>,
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
  setIceDeskHitRects: async (rects: Array<{ x: number; y: number; width: number; height: number }>) => {
    mocks.hitRects.push(rects);
  },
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
  mocks.hitRects = [];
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

  it('reports only the interactive pet, bubble and hide regions', async () => {
    const rectsByClass: Record<string, DOMRect> = {
      'pet-button': new DOMRect(40, 54, 84, 160),
      'pet-hide': new DOMRect(114, 60, 20, 20),
      'pet-bubble': new DOMRect(20, 18, 120, 28)
    };
    const original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      const classList = (this as Element).classList;
      for (const [name, rect] of Object.entries(rectsByClass)) {
        if (classList.contains(name)) return rect;
      }
      return new DOMRect(0, 0, 0, 0);
    };
    try {
      app = mount(IcePet, { target: document.body });
      await settle(40);
      const latest = () => mocks.hitRects.at(-1) ?? [];
      expect(latest()).toEqual([
        { x: 40, y: 54, width: 84, height: 160 },
        { x: 114, y: 60, width: 20, height: 20 }
      ]);

      mocks.patchHandler?.({
        epoch: 1,
        seq: 2,
        kind: 'snapshot',
        snapshot: { ...snapshot(false), seq: 2, notice: 'done' }
      });
      await settle(40);
      expect(latest()).toContainEqual({ x: 20, y: 18, width: 120, height: 28 });

      const bubble = document.querySelector<HTMLElement>('.pet-bubble')!;
      bubble.click();
      await settle();
      expect(mocks.sent).toEqual([{ type: 'open_panel' }]);
    } finally {
      Element.prototype.getBoundingClientRect = original;
    }
  });
});
