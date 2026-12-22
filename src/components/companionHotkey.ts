// Global "summon the AI companion" shortcut (vision §4.1: 快捷键呼出，不需时彻底收起).
// Pages that own a companion panel register a toggle; App's keydown handler calls the most
// recently registered one. Pages without a companion get a short hint instead.

export const COMPANION_SHORTCUT_LABEL = 'Ctrl + J';

type Toggle = () => boolean | void;
const toggles: Toggle[] = [];

/** Register the current page's companion toggle. Returns an unregister function. */
export function registerCompanionToggle(toggle: Toggle): () => void {
  toggles.push(toggle);
  return () => {
    const i = toggles.lastIndexOf(toggle);
    if (i >= 0) toggles.splice(i, 1);
  };
}

/** True when the page on screen registered its own companion panel toggle. */
export function hasCompanionToggle(): boolean {
  return toggles.length > 0;
}

/** Toggle the companion of the page on screen; false when no page offers one. */
export function toggleCompanion(): boolean {
  const toggle = toggles.at(-1);
  if (!toggle) return false;
  const opened = toggle();
  if (opened !== false) focusCompanionInput();
  return true;
}

/** Open (never close) the companion of the page on screen; false when no page offers one. */
export function openCompanion(): boolean {
  const toggle = toggles.at(-1);
  if (!toggle) return false;
  // A toggle returns false when it just closed the panel: toggle once more to reopen it.
  if (toggle() === false) toggle();
  focusCompanionInput();
  return true;
}

/** Ctrl+J (Cmd+J on macOS), without Alt or Shift. */
export function isCompanionShortcut(e: KeyboardEvent): boolean {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'j';
}

/** Focus the composer of the companion that just opened (after Svelte has rendered it). */
export function focusCompanionInput(): void {
  if (typeof window === 'undefined') return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLTextAreaElement>('[data-companion-input]:not([disabled])');
      input?.focus();
    })
  );
}
