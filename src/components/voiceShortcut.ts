export const VOICE_SHORTCUT_LABEL = 'Ctrl+Alt+M';
export const VOICE_SHORTCUT_ARIA = 'Control+Alt+M';

function isEditableTarget(target: Element | null): target is HTMLElement {
  if (!target) return false;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return true;
  return (target as HTMLElement).isContentEditable === true;
}

/**
 * Ctrl+Alt+M in the focused input starts (or stops) its own voice-to-text button.
 * Paste shortcuts (Ctrl+V / Ctrl+Shift+V) and unmodified keys stay with the browser.
 */
export function triggerVoiceShortcut(event: KeyboardEvent, input?: Element | null): boolean {
  if (!event.ctrlKey || event.metaKey || event.shiftKey || !event.altKey) return false;
  if (event.repeat || event.isComposing) return false;
  if (event.key.toLowerCase() !== 'm') return false;
  const eventTarget = event.target as Element | null;
  const target = eventTarget ?? input ?? null;
  if (!isEditableTarget(target)) return false;
  if (eventTarget && !isEditableTarget(eventTarget)) return false;
  const scope = target.closest('[data-voice-scope]');
  const button = scope?.querySelector<HTMLButtonElement>('button[data-voice-mic]');
  if (!button || button.disabled) return false;
  event.preventDefault();
  button.click();
  return true;
}