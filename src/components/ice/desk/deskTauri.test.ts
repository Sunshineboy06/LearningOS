import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IceDeskPatch } from '../../../lib';

const listen = vi.fn();
const getCurrentWindow = vi.fn(() => ({ label: 'ice-panel' }));

vi.mock('@tauri-apps/api/event', () => ({ listen }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow }));

import { listenDeskIntent, listenDeskPatch } from './deskTauri';

describe('deskTauri event subscriptions', () => {
  beforeEach(() => {
    listen.mockReset();
    listen.mockResolvedValue(() => {});
  });

  it('binds patch and intent listeners to the current WebviewWindow', async () => {
    const onPatch = vi.fn();
    await listenDeskPatch(onPatch);
    expect(listen).toHaveBeenLastCalledWith(
      'ice-desk:patch',
      expect.any(Function),
      { target: { kind: 'WebviewWindow', label: 'ice-panel' } }
    );

    const patch: IceDeskPatch = {
      epoch: 1,
      seq: 2,
      kind: 'snapshot',
      snapshot: { epoch: 1, seq: 2, surface: 'float', panelOpen: true, motion: 'idle' }
    };
    const patchHandler = listen.mock.calls[0]?.[1] as (event: { payload: IceDeskPatch }) => void;
    patchHandler({ payload: patch });
    expect(onPatch).toHaveBeenCalledWith(patch);

    const onIntent = vi.fn();
    await listenDeskIntent(onIntent);
    expect(listen).toHaveBeenLastCalledWith(
      'ice-desk:intent',
      expect.any(Function),
      { target: { kind: 'WebviewWindow', label: 'ice-panel' } }
    );
    const intentHandler = listen.mock.calls[1]?.[1] as (event: { payload: unknown }) => void;
    intentHandler({ payload: { type: 'open_panel' } });
    expect(onIntent).toHaveBeenCalledWith({ type: 'open_panel' });
  });
});
