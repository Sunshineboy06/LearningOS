import { tick } from 'svelte';

const VOICE_PROOFREAD_KEY = 'lo.voice.aiProofread';

/** Whether voice dictation asks the configured AI to fix homophone errors after local transcription. */
export function voiceProofreadEnabled(): boolean {
  try {
    return localStorage.getItem(VOICE_PROOFREAD_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setVoiceProofreadEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(VOICE_PROOFREAD_KEY, enabled ? '1' : '0');
  } catch {
    // Storage unavailable: keep the default.
  }
}

/**
 * Insert dictated text at the textarea's current selection (or append when there is no
 * selection / element). The parent state is updated through `apply` so `bind:value` stays in sync.
 */
export async function insertDictatedText(
  el: HTMLTextAreaElement | null,
  current: string,
  apply: (value: string) => void,
  raw: string
): Promise<void> {
  const clean = raw.trim();
  if (!clean) return;
  if (!el) {
    apply(current.trim() ? `${current.trim()} ${clean}` : clean);
    return;
  }
  const start = el.selectionStart ?? current.length;
  const end = el.selectionEnd ?? start;
  const before = current.slice(0, start);
  const after = current.slice(end);
  const needsSpace = before.length > 0 && !/\s$/.test(before);
  const inserted = `${needsSpace ? ' ' : ''}${clean}`;
  apply(`${before}${inserted}${after}`);
  await tick();
  const pos = before.length + inserted.length;
  el.focus();
  el.setSelectionRange(pos, pos);
}
