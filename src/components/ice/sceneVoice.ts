import { iceVoiceClipForId, isIceVoiceMuted, speakIceClip, stopIceSpeech, iceSpeechActive } from './iceVoice';

type Entry = { id: string; at: number };
const key = 'lo.ice.voice.history.v1';
const minute = 60000;
const group = (id: string) => id.split('_')[0];

export function chooseCue(ids: string[], log: Entry[], now: number, roll: number) {
  const hour = new Date(now).getHours();
  const candidates = ids.filter(id => iceVoiceClipForId(id) && !id.startsWith('onboarding_'));
  if (!candidates.length) return;
  const family = group(candidates[0]);
  const direct = ['pet', 'look', 'intro', 'start'].includes(family);
  const notice = ['safe', 'task'].includes(family);
  if (!direct && (hour < 8 || hour >= 22)) return;
  const recent = log.filter(e => e.at <= now && now - e.at < 60 * minute);
  if (recent.length >= 4 || recent.some(e => now - e.at < (direct ? 1 : notice ? 2 : 5) * minute)) return;
  const same = recent.filter(e => group(e.id) === family);
  if (same.some(e => now - e.at < (direct ? 3 : notice ? 8 : 15) * minute)) return;
  if (roll >= (direct ? 1 : notice ? .65 : .25)) return;
  const fresh = candidates.filter(id => !same.some(e => e.id === id));
  const pool = fresh.length ? fresh : candidates;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function listenForScenes() {
  const busy = new Set<string>();
  function cue(event: Event) {
    const ids = (event as CustomEvent<string[]>).detail;
    if (!Array.isArray(ids) || busy.size || document.hidden || isIceVoiceMuted() ||
        iceSpeechActive() || window.speechSynthesis?.speaking ||
        Array.from(document.querySelectorAll('audio,video')).some(el => !(el as HTMLMediaElement).paused)) return;
    try {
      const now = Date.now();
      const log: Entry[] = JSON.parse(localStorage.getItem(key) ?? '[]');
      const id = chooseCue(ids, log, now, Math.random());
      if (!id) return;
      localStorage.setItem(key, JSON.stringify([...log.filter(e => e.at <= now && now - e.at < 3600000), {id, at: now}]));
      speakIceClip(id, { clipOnly: true });
    } catch { /* With no persistent budget, stay silent. */ }
  }
  function quiet(event: Event) {
    const {source, busy: active} = (event as CustomEvent).detail;
    if (active) { busy.add(source); if (iceSpeechActive()) stopIceSpeech(); }
    else busy.delete(source);
  }
  function mute(event: StorageEvent) {
    if (event.key === 'lo.ice.voice.muted' && isIceVoiceMuted() && iceSpeechActive()) stopIceSpeech();
  }
  window.addEventListener('lo:ice-cue', cue);
  window.addEventListener('lo:ice-quiet', quiet);
  window.addEventListener('storage', mute);
  return () => {
    window.removeEventListener('lo:ice-cue', cue);
    window.removeEventListener('lo:ice-quiet', quiet);
    window.removeEventListener('storage', mute);
  };
}
