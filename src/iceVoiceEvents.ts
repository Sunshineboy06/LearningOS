// Only clip ids cross this boundary. No user text or tool arguments.
export function iceCue(...ids: string[]) {
  if (typeof window !== 'undefined' && ids.length)
    window.dispatchEvent(new CustomEvent('lo:ice-cue', { detail: ids }));
}

export function quietIce(source: string, busy: boolean) {
  if (typeof window !== 'undefined')
    window.dispatchEvent(new CustomEvent('lo:ice-quiet', { detail: { source, busy } }));
}

export function approvalCue(name: string, rejected = false) {
  if (name.startsWith('memory.')) return iceCue(rejected ? 'trace_07' : 'trace_06');
  if (rejected) return iceCue('safe_03');
  if (name.endsWith('.delete')) return iceCue('safe_14');
  if (name.endsWith('.send')) return iceCue('safe_15');
  iceCue(/edit|patch|update|write|format/.test(name) ? 'safe_02' : 'safe_01');
}
