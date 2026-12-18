/**
 * Ctrl+V in a dictation-enabled input starts (or stops) its voice-to-text button instead of pasting.
 * Only intercepts when the matching mic button exists and is enabled, so normal paste still works
 * when dictation is unavailable; Ctrl+Shift+V always stays with the browser as paste.
 */
export function triggerVoiceShortcut(event: KeyboardEvent, input?: Element | null): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return false;
  if (event.isComposing) return false;
  if (event.key.toLowerCase() !== 'v') return false;
  const target = (event.target as Element | null) ?? input ?? null;
  const scope =
    target?.closest('[data-voice-scope]') ??
    input?.closest('[data-voice-scope]') ??
    target?.parentElement ??
    input?.parentElement ??
    null;
  const button = scope?.querySelector<HTMLButtonElement>('button[data-voice-mic]');
  if (!button || button.disabled) return false;
  event.preventDefault();
  button.click();
  return true;
}
