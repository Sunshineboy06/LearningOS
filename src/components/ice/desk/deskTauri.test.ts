import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IceDeskPatch } from '../../../lib';

const listen = vi.fn();
const invoke = vi.fn();
const getCurrentWindow = vi.fn(() => ({ label: 'ice-panel' }));

vi.mock('@tauri-apps/api/event', () => ({ listen }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow }));

import { prepareDeskPatch, listenDeskIntent, listenDeskPatch, listenDeskState, listenPetDragEnd, startPetDrag, toggleMainWindow } from './deskTauri';

describe('deskTauri event subscriptions', () => {
  beforeEach(() => {
    listen.mockReset();
    listen.mockResolvedValue(() => {});
    invoke.mockReset();
    invoke.mockResolvedValue(undefined);
  });

  it('toggles the main window through the desktop command', async () => {
    await toggleMainWindow();
    expect(invoke).toHaveBeenCalledWith('ice_desk_toggle_main', undefined);
  });

  it('starts native pet drag and subscribes to drag-end on the current window', async () => {
    invoke.mockResolvedValueOnce(true);
    const started = await startPetDrag();
    expect(started).toBe(true);
    expect(invoke).toHaveBeenCalledWith('ice_desk_start_pet_drag', undefined);

    const onEnd = vi.fn();
    await listenPetDragEnd(onEnd);
    expect(listen).toHaveBeenLastCalledWith(
      'ice-desk:pet-drag-end',
      expect.any(Function),
      { target: { kind: 'WebviewWindow', label: 'ice-panel' } }
    );
    const endHandler = listen.mock.calls.at(-1)?.[1] as () => void;
    endHandler();
    expect(onEnd).toHaveBeenCalledTimes(1);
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

    const onState = vi.fn();
    await listenDeskState(onState);
    expect(listen).toHaveBeenLastCalledWith(
      'ice-desk:state',
      expect.any(Function),
      { target: { kind: 'WebviewWindow', label: 'ice-panel' } }
    );
    const stateHandler = listen.mock.calls[2]?.[1] as (event: { payload: unknown }) => void;
    stateHandler({ payload: { hidden: false, petScale: 1.25, panelOpen: false } });
    expect(onState).toHaveBeenCalledWith({ hidden: false, petScale: 1.25, panelOpen: false });
  });
});

it('keeps the final answer and status when tool details exceed the native byte limit', () => {
  const patch: IceDeskPatch = {
    kind: 'snapshot', epoch: 1, seq: 4,
    snapshot: {
      epoch: 1, seq: 4, panelOpen: true, surface: 'float', motion: 'done',
      activeTurn: {
        sessionId: 's', turnId: 't', userText: '读资料', assistantText: '完成📚', phase: 'done',
        reasoning: '📚'.slice(1),
        steps: [{ id: '1', name: 'library.read_article', title: '读取', status: 'done',
          args: { nested: Array(500).fill('测'.repeat(1500)) } }]
      }
    }
  };
  const safe = prepareDeskPatch(patch);
  expect(new TextEncoder().encode(JSON.stringify(safe)).length).toBeLessThan(2 * 1024 * 1024);
  expect(safe).toMatchObject({ snapshot: { activeTurn: {
    assistantText: '完成📚', phase: 'done', reasoning: '�', steps: [{ id: '1', status: 'done' }]
  } } });
  expect(patch.snapshot.activeTurn?.steps?.[0].args).toBeDefined();
});

it('fits oversized messages and reasoning while keeping the final answer', () => {
  const patch: IceDeskPatch = {
    kind: 'snapshot', epoch: 1, seq: 5,
    snapshot: {
      epoch: 1, seq: 5, panelOpen: true, surface: 'float', motion: 'done',
      activeTurn: {
        sessionId: 's', turnId: 't', userText: '总结', assistantText: '最终回答', phase: 'done',
        reasoning: '思考'.repeat(500_000)
      },
      messages: Array.from({ length: 20 }, (_, i) => ({
        id: String(i), role: 'assistant' as const, content: '旧内容'.repeat(100_000), createdAt: i
      }))
    }
  };
  const safe = prepareDeskPatch(patch);
  expect(new TextEncoder().encode(JSON.stringify(safe)).length).toBeLessThan(2 * 1024 * 1024);
  expect(safe).toMatchObject({ snapshot: {
    activeTurn: { phase: 'done', assistantText: '最终回答' }
  } });
  if (safe.kind === 'snapshot') {
    expect(safe.snapshot.activeTurn?.reasoning?.length).toBeLessThan(5000);
    expect(safe.snapshot.messages?.length).toBeLessThanOrEqual(40);
  }
});

it('trims oversized prior messages even when there is no active turn', () => {
  const patch: IceDeskPatch = {
    kind: 'snapshot', epoch: 1, seq: 6,
    snapshot: {
      epoch: 1, seq: 6, panelOpen: true, surface: 'float', motion: 'idle',
      messages: Array.from({ length: 12 }, (_, i) => ({
        id: String(i), role: 'assistant' as const, content: '历史回答'.repeat(200_000), createdAt: i
      }))
    }
  };
  const safe = prepareDeskPatch(patch);
  expect(new TextEncoder().encode(JSON.stringify(safe)).length).toBeLessThan(2 * 1024 * 1024);
  if (safe.kind === 'snapshot') expect(safe.snapshot.messages?.length).toBeGreaterThan(0);
});
