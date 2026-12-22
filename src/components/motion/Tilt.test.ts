import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import Tilt from './Tilt.svelte';

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  cleanupMounted();
  vi.unstubAllGlobals();
});

function pointerEvent(type: string, props: Record<string, unknown> = {}): Event {
  const event = new Event(type, { bubbles: true });
  Object.assign(event, { pointerType: 'mouse', clientX: 0, clientY: 0, ...props });
  return event;
}

describe('Tilt', () => {
  it('tilts within 6 degrees on fine-pointer move and resets on leave', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(Tilt, { label: '词卡', children: undefined });
    const root = host.querySelector<HTMLElement>('[data-motion="tilt"]')!;
    root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect;
    root.dispatchEvent(pointerEvent('pointermove', { clientX: 200, clientY: 0 }));
    flushSync();
    expect(root.getAttribute('data-active')).toBe('true');
    const inner = root.querySelector<HTMLElement>('.motion-tilt-inner')!;
    expect(inner.getAttribute('style')).toContain('rotateY(4deg)');
    expect(inner.getAttribute('style')).toContain('rotateX(4deg)');
    root.dispatchEvent(pointerEvent('pointerleave'));
    flushSync();
    expect(root.getAttribute('data-active')).toBe('false');
    expect(inner.getAttribute('style')).toContain('rotateX(0deg)');
    expect(inner.getAttribute('style')).toContain('rotateY(0deg)');
  });

  it('disables tilt under reduced motion and touch pointers', () => {
    restoreMedia = installMatchMedia(true);
    const host = renderComponent(Tilt, {});
    const root = host.querySelector<HTMLElement>('[data-motion="tilt"]')!;
    root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect;
    root.dispatchEvent(pointerEvent('pointermove', { clientX: 200, clientY: 0 }));
    flushSync();
    expect(root.getAttribute('data-reduced')).toBe('true');
    expect(root.getAttribute('data-active')).toBe('false');

    root.dispatchEvent(pointerEvent('pointermove', { pointerType: 'touch', clientX: 200, clientY: 0 }));
    flushSync();
    expect(root.getAttribute('data-active')).toBe('false');
  });
});