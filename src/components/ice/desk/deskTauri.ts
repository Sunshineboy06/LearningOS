import type { IceDeskIntent, IceDeskPatch, IceDeskSnapshot } from '../../../lib';

export interface IceDeskStateView {
  hidden: boolean;
  petX?: number;
  petY?: number;
  petScale?: number;
  panelOpen: boolean;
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
  await invokeDeskTauri<void>('ice_desk_publish', { patch });
}

export async function sendDeskIntent(intent: IceDeskIntent): Promise<void> {
  await invokeDeskTauri<void>('ice_desk_intent', { intent });
}

export async function getIceDeskState(): Promise<IceDeskStateView> {
  return invokeDeskTauri<IceDeskStateView>('ice_desk_get_state');
}

export async function setIceDeskHidden(hidden: boolean): Promise<IceDeskStateView> {
  return invokeDeskTauri<IceDeskStateView>('ice_desk_set_hidden', { hidden });
}

export async function setIceDeskPetScale(scale: number): Promise<IceDeskStateView> {
  return invokeDeskTauri<IceDeskStateView>('ice_desk_set_pet_scale', { scale });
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

export async function listenDeskIntent(
  handler: (intent: IceDeskIntent) => void
): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  const target = await currentDeskTarget();
  return listen<IceDeskIntent>('ice-desk:intent', (event) => handler(event.payload), { target });
}

export async function startDeskWindowDrag(): Promise<void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().startDragging();
}

export async function startDeskWindowResize(
  direction: 'East' | 'North' | 'NorthEast' | 'NorthWest' | 'South' | 'SouthEast' | 'SouthWest' | 'West' = 'SouthEast'
): Promise<void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().startResizeDragging(direction);
}

export async function onDeskWindowFocus(cb: (focused: boolean) => void): Promise<() => void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow().onFocusChanged((event) => cb(event.payload));
}