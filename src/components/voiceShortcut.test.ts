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

describe('Ctrl+V voice shortcut', () => {
  it('starts the voice button inside the same voice scope without pasting', () => {
    const { textarea, clicks } = setup();
    const event = new KeyboardEvent('keydown', {
      key: 'v',
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    });
    textarea.dispatchEvent(event);
    expect(triggerVoiceShortcut(event, textarea)).toBe(true);
    expect(clicks()).toBe(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('keeps Ctrl+Shift+V and plain V for normal typing / paste, and ignores disabled buttons', () => {
    const { textarea } = setup();
    const shiftPaste = new KeyboardEvent('keydown', {
      key: 'V',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true
    });
    textarea.dispatchEvent(shiftPaste);
    expect(triggerVoiceShortcut(shiftPaste, textarea)).toBe(false);
    expect(shiftPaste.defaultPrevented).toBe(false);

    const plain = new KeyboardEvent('keydown', { key: 'v', bubbles: true, cancelable: true });
    textarea.dispatchEvent(plain);
    expect(triggerVoiceShortcut(plain, textarea)).toBe(false);
    expect(plain.defaultPrevented).toBe(false);

    const disabled = setup(true);
    const event = new KeyboardEvent('keydown', {
      key: 'v',
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    });
    disabled.textarea.dispatchEvent(event);
    expect(triggerVoiceShortcut(event, disabled.textarea)).toBe(false);
    expect(disabled.clicks()).toBe(0);
    expect(event.defaultPrevented).toBe(false);
  });
});
