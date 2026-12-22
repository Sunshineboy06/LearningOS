import { afterEach, describe, expect, it } from 'vitest';
import { triggerVoiceShortcut } from './voiceShortcut';

afterEach(() => {
  document.body.innerHTML = '';
});

function setup(disabled = false) {
  document.body.innerHTML = `
    <div data-voice-scope>
      <textarea id="in"></textarea>
      <button type="button" data-voice-mic ${disabled ? 'disabled' : ''}></button>
    </div>
    <textarea id="outside"></textarea>
  `;
  const textarea = document.querySelector<HTMLTextAreaElement>('#in')!;
  const button = document.querySelector<HTMLButtonElement>('button[data-voice-mic]')!;
  let clicks = 0;
  button.addEventListener('click', () => clicks++);
  return { textarea, button, clicks: () => clicks };
}

function press(
  target: Element,
  init: KeyboardEventInit,
  input?: Element | null
): { event: KeyboardEvent; handled: boolean } {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    ...init
  });
  target.dispatchEvent(event);
  return { event, handled: triggerVoiceShortcut(event, input) };
}

describe('Ctrl+Alt+M voice shortcut', () => {
  it('toggles the voice button inside the focused input scope without pasting', () => {
    const { textarea, clicks } = setup();
    const { event, handled } = press(textarea, { key: 'm', ctrlKey: true, altKey: true }, textarea);
    expect(handled).toBe(true);
    expect(clicks()).toBe(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves Ctrl+V, Ctrl+Shift+V and plain keys to normal paste and typing', () => {
    const { textarea, clicks } = setup();
    for (const init of [
      { key: 'v', ctrlKey: true },
      { key: 'V', ctrlKey: true, shiftKey: true },
      { key: 'v', ctrlKey: true, altKey: true },
      { key: 'm' },
      { key: 'm', altKey: true },
      { key: 'm', ctrlKey: true }
    ]) {
      const { event, handled } = press(textarea, init, textarea);
      expect(handled, JSON.stringify(init)).toBe(false);
      expect(event.defaultPrevented, JSON.stringify(init)).toBe(false);
    }
    expect(clicks()).toBe(0);
  });

  it('ignores disabled buttons, key repeat, IME composition and non-input targets', () => {
    const { textarea, clicks } = setup();
    const repeated = press(textarea, { key: 'm', ctrlKey: true, altKey: true, repeat: true }, textarea);
    expect(repeated.handled).toBe(false);
    expect(clicks()).toBe(0);

    const composing = press(textarea, { key: 'm', ctrlKey: true, altKey: true, isComposing: true }, textarea);
    expect(composing.handled).toBe(false);
    expect(clicks()).toBe(0);

    const outside = document.querySelector<HTMLTextAreaElement>('#outside')!;
    const outsidePress = press(outside, { key: 'm', ctrlKey: true, altKey: true }, outside);
    expect(outsidePress.handled).toBe(false);
    expect(clicks()).toBe(0);

    const focusedBeforeBlur = press(
      document.body,
      { key: 'm', ctrlKey: true, altKey: true },
      textarea
    );
    expect(focusedBeforeBlur.handled).toBe(false);
    expect(focusedBeforeBlur.event.defaultPrevented).toBe(false);
    expect(clicks()).toBe(0);

    const disabled = setup(true);
    const disabledPress = press(
      disabled.textarea,
      { key: 'm', ctrlKey: true, altKey: true },
      disabled.textarea
    );
    expect(disabledPress.handled).toBe(false);
    expect(disabledPress.event.defaultPrevented).toBe(false);
    expect(disabled.clicks()).toBe(0);
  });
});