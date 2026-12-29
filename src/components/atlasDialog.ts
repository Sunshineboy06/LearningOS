// Scope keyboard navigation to the active task without changing the classic skin.
export function atlasDialog(node: HTMLElement, close: () => void) {
  if (!node.closest('[data-study-page]')) return;
  const opener = document.activeElement;
  const controls = () => Array.from(node.querySelectorAll<HTMLElement>(
    'button, input:not([type="hidden"]), textarea, select, a[href], summary, [tabindex]'
  )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[hidden], [inert]') &&
    getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden');

  function handle(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') {
      const items = controls();
      const first = items[0], last = items.at(-1);
      if (!items.includes(document.activeElement as HTMLElement) ||
          document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
  }

  node.addEventListener('keydown', handle);
  queueMicrotask(() => {
    if (!node.isConnected || node.contains(document.activeElement)) return;
    const items = controls();
    (items.find(el => el.matches('input, [aria-selected="true"], select, [aria-pressed="true"]')) ??
      items[0] ?? node).focus({ preventScroll: true });
  });
  return {
    destroy() {
      node.removeEventListener('keydown', handle);
      if (opener instanceof HTMLElement && opener.isConnected &&
          (node.contains(document.activeElement) || document.activeElement === document.body)) {
        opener.focus({ preventScroll: true });
      }
    }
  };
}

// Inline editors can open below the viewport on short desktop windows.
export function revealAtlasEditor(form: HTMLFormElement) {
  if (!form.closest('[data-study-page]')) return;
  queueMicrotask(() => {
    if (!form.isConnected) return;
    const field = form.querySelector<HTMLElement>('input:not([type="hidden"]), textarea');
    field?.focus({ preventScroll: true });
    if (form.getBoundingClientRect().bottom > window.innerHeight - 16) {
      form.scrollIntoView?.({ block: 'start' });
    }
  });
}
