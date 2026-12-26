import { afterEach, describe, expect, it, vi } from 'vitest';
import { liquid } from './liquid';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('liquid action pointer listeners', () => {
  it('binds no global pointer listeners for non-elastic elements', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const node = document.createElement('button');
    document.body.appendChild(node);
    const action = liquid(node, {});
    expect(addSpy).not.toHaveBeenCalled();
    action.destroy();
    expect(node.classList.contains('lg')).toBe(false);
  });

  it('attaches global pointer listeners only while an elastic press is active', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const node = document.createElement('button');
    document.body.appendChild(node);
    const action = liquid(node, { elastic: true });
    expect(addSpy).not.toHaveBeenCalled();

    node.dispatchEvent(new MouseEvent('pointerdown', { clientX: 20, clientY: 20, bubbles: true }));
    expect(addSpy.mock.calls.map((call) => call[0])).toEqual([
      'pointermove',
      'pointerup',
      'pointercancel',
      'blur'
    ]);
    expect(node.classList.contains('lg-pressed')).toBe(true);

    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 40, clientY: 40 }));
    expect(node.style.getPropertyValue('--lg-dx')).not.toBe('');
    window.dispatchEvent(new MouseEvent('pointerup'));
    expect(removeSpy.mock.calls.map((call) => call[0])).toEqual([
      'pointermove',
      'pointerup',
      'pointercancel',
      'blur'
    ]);
    expect(node.classList.contains('lg-pressed')).toBe(false);
    expect(node.style.getPropertyValue('--lg-dx')).toBe('');
    action.destroy();
  });
});
