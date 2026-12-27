import type { IceDeskIntent, IceDeskPatch, IceDeskSnapshot } from '../../../lib';

export interface IceDeskStateView {
  hidden: boolean;
  petX?: number;
  petY?: number;
  petScale?: number;
  petWindowScale?: number;
  petAnchorOffsetX?: number;
  petAnchorOffsetY?: number;
  panelOpen: boolean;
}

export interface SetIceDeskPetScaleOptions {
  windowScale?: number;
  persist?: boolean;
}

export interface IceDeskHitRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function isDeskTauriWindow(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function invokeDeskTauri<T>(
  command: string,
  args?: Record<string, unknown>
): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, args);
}

async function currentDeskTarget(): Promise<{ kind: 'WebviewWindow'; label: string }> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return { kind: 'WebviewWindow', label: getCurrentWindow().label };
}

export async function fetchDeskSnapshot(): Promise<IceDeskSnapshot | null> {
  return invokeDeskTauri<IceDeskSnapshot | null>('ice_desk_snapshot');
}

export async function publishDeskPatch(patch: IceDeskPatch): Promise<void> {
  await invokeDeskTauri<void>('ice_desk_publish', { patch: prepareDeskPatch(patch) });
}

export async function sendDeskIntent(intent: IceDeskIntent): Promise<void> {
  await invokeDeskTauri<void>('ice_desk_intent', { intent });
}

/** Toggles the main Learning OS window: hides it when visible, otherwise restores and focuses it. */
export async function toggleMainWindow(): Promise<void> {
  await invokeDeskTauri<void>('ice_desk_toggle_main');
}

export async function getIceDeskState(): Promise<IceDeskStateView> {
  return invokeDeskTauri<IceDeskStateView>('ice_desk_get_state');
}

export async function setIceDeskHidden(hidden: boolean): Promise<IceDeskStateView> {
  return invokeDeskTauri<IceDeskStateView>('ice_desk_set_hidden', { hidden });
}

export async function setIceDeskPetScale(
  scale: number,
  options?: SetIceDeskPetScaleOptions
): Promise<IceDeskStateView> {
  const args: Record<string, unknown> = { scale };
  if (typeof options?.windowScale === 'number' && Number.isFinite(options.windowScale)) {
    args.windowScale = options.windowScale;
  }
  if (typeof options?.persist === 'boolean') {
    args.persist = options.persist;
  }
  return invokeDeskTauri<IceDeskStateView>('ice_desk_set_pet_scale', args);
}

export async function setIceDeskHitRects(rects: IceDeskHitRect[]): Promise<void> {
  await invokeDeskTauri<void>('ice_desk_set_hit_rects', { rects });
}

export async function listenDeskState(
  handler: (state: IceDeskStateView) => void
): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  const target = await currentDeskTarget();
  return listen<IceDeskStateView>('ice-desk:state', (event) => handler(event.payload), { target });
}

export async function listenDeskPatch(
  handler: (patch: IceDeskPatch) => void
): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  const target = await currentDeskTarget();
  return listen<IceDeskPatch>('ice-desk:patch', (event) => handler(event.payload), { target });
}

/** Native cursor hit-test result for the pet window, so hover hints match the click-through rects. */
export async function listenPetHover(
  handler: (hovered: boolean) => void
): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  const target = await currentDeskTarget();
  return listen<boolean>('ice-desk:pet-hover', (event) => handler(event.payload), { target });
}

export async function listenDeskIntent(
  handler: (intent: IceDeskIntent) => void
): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  const target = await currentDeskTarget();
  return listen<IceDeskIntent>('ice-desk:intent', (event) => handler(event.payload), { target });
}

export async function listenPetMove(handler: (x: number, y: number) => void): Promise<() => void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow().onMoved(({ payload }) => handler(payload.x, payload.y));
}

/**
 * Starts the native cursor-following drag loop for the desktop pet window.
 * Returns false if the primary mouse button was already released before IPC arrived.
 */
export async function startPetDrag(): Promise<boolean> {
  return invokeDeskTauri<boolean>('ice_desk_start_pet_drag');
}

export async function listenPetDragEnd(handler: () => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  const target = await currentDeskTarget();
  return listen<void>('ice-desk:pet-drag-end', () => handler(), { target });
}

export async function startDeskWindowDrag(): Promise<void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().startDragging();
}

export type DeskResizeDirection =
  | 'East'
  | 'North'
  | 'NorthEast'
  | 'NorthWest'
  | 'South'
  | 'SouthEast'
  | 'SouthWest'
  | 'West';

export async function startDeskWindowResize(
  direction: DeskResizeDirection = 'SouthEast'
): Promise<void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().startResizeDragging(direction);
}

export async function onDeskWindowFocus(cb: (focused: boolean) => void): Promise<() => void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow().onFocusChanged((event) => cb(event.payload));
}

const DESK_SNAPSHOT_LIMIT_BYTES = 2 * 1024 * 1024 - 4096;
const SURROGATE_ESCAPE = /\\u[dD][89a-fA-F][0-9a-fA-F]{2}/;

function jsonBytes(value: unknown): number {
  const json = JSON.stringify(value);
  return json.length > 600_000 ? new TextEncoder().encode(json).length : json.length;
}

function normalizeSurrogates<T>(value: T): T {
  const json = JSON.stringify(value);
  if (!SURROGATE_ESCAPE.test(json)) return value;
  // UTF-16 clipping can leave half an emoji, which serde_json cannot parse.
  return JSON.parse(json, (_, item) =>
    typeof item === 'string' ? item.replace(/[\uD800-\uDFFF]/gu, '\uFFFD') : item) as T;
}

// Rust rejects snapshots above 2 MiB. Nested tool results and long conversation
// payloads can exceed that limit even though the panel only needs the current turn.
export function prepareDeskPatch(patch: IceDeskPatch): IceDeskPatch {
  const next = normalizeSurrogates(patch);
  if (next.kind !== 'snapshot') return next;
  if (jsonBytes(next) <= DESK_SNAPSHOT_LIMIT_BYTES) return next;

  let snapshot = next.snapshot;
  const fits = () => jsonBytes({ ...next, snapshot }) <= DESK_SNAPSHOT_LIMIT_BYTES;
  const done = () => normalizeSurrogates({ ...next, snapshot });

  if (snapshot.activeTurn) {
    snapshot = {
      ...snapshot,
      activeTurn: {
        ...snapshot.activeTurn,
        steps: snapshot.activeTurn.steps?.map(({ id, name, title, status, durationMs }) =>
          ({ id, name, title, status, durationMs }))
      }
    };
    if (fits()) return done();
  }
  if (snapshot.messages?.length) {
    snapshot = {
      ...snapshot,
      messages: snapshot.messages.slice(-40).map((message) => message.content.length > 4000
        ? { ...message, content: `${message.content.slice(0, 4000)}…` }
        : message)
    };
    if (fits()) return done();
  }
  if (snapshot.activeTurn?.reasoning && snapshot.activeTurn.reasoning.length > 4000) {
    snapshot = {
      ...snapshot,
      activeTurn: {
        ...snapshot.activeTurn,
        reasoning: `${snapshot.activeTurn.reasoning.slice(0, 4000)}…`
      }
    };
    if (fits()) return done();
  }
  if (snapshot.history?.length) {
    snapshot = {
      ...snapshot,
      history: snapshot.history.slice(-30).map((item) => ({
        ...item,
        title: item.title.length > 120 ? `${item.title.slice(0, 120)}…` : item.title
      }))
    };
    if (fits()) return done();
  }
  if (snapshot.activeTurn && snapshot.activeTurn.assistantText.length > 120_000) {
    snapshot = {
      ...snapshot,
      activeTurn: {
        ...snapshot.activeTurn,
        assistantText: `${snapshot.activeTurn.assistantText.slice(0, 120_000)}…`
      }
    };
    if (fits()) return done();
  }
  if (snapshot.messages?.length) {
    snapshot = {
      ...snapshot,
      messages: snapshot.messages.slice(-8).map((message) => ({
        ...message,
        content: `${message.content.slice(0, 1000)}…`
      }))
    };
    if (fits()) return done();
  }
  if (!fits()) {
    snapshot = {
      ...snapshot,
      messages: undefined,
      history: undefined,
      ...(snapshot.activeTurn
        ? {
            activeTurn: {
              sessionId: snapshot.activeTurn.sessionId,
              turnId: snapshot.activeTurn.turnId,
              userText: snapshot.activeTurn.userText.slice(0, 12_000),
              assistantText: snapshot.activeTurn.assistantText.slice(0, 120_000),
              phase: snapshot.activeTurn.phase,
              ...(snapshot.activeTurn.statusText !== undefined
                ? { statusText: snapshot.activeTurn.statusText.slice(0, 200) }
                : {}),
              ...(snapshot.activeTurn.startedAt !== undefined
                ? { startedAt: snapshot.activeTurn.startedAt }
                : {})
            }
          }
        : {})
    };
  }
  return done();
}
