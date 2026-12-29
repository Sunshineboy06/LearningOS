import { appRouteSection, type AppRoute } from '../host/routes';

export type SceneSkin = 'reading' | 'coach';
export type Scene = SceneSkin | null;

export function sceneForPage(route: AppRoute): Scene {
  if (route.name === 'english') return 'coach';
  const section = appRouteSection(route);
  return section === 'spaces' || section === 'reading' ? 'reading' : null;
}

// Keep the temporary outfit out of preferences. Either WebView can mount first.
const channel = 'lo.ice.pet.outfit';
export function publishScene(scene: Scene) {
  if (typeof BroadcastChannel === 'undefined') return;
  const bus = new BroadcastChannel(channel);
  bus.onmessage = ({ data }) => { if (data === 'request') bus.postMessage(scene); };
  bus.postMessage(scene);
  return () => bus.close();
}

export function watchScene(update: (scene: Scene) => void) {
  if (typeof BroadcastChannel === 'undefined') return;
  const bus = new BroadcastChannel(channel);
  bus.onmessage = ({ data }) => {
    if (data === null || data === 'reading' || data === 'coach') update(data);
  };
  bus.postMessage('request');
  return () => bus.close();
}
