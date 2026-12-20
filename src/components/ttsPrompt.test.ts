import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TTS_PACK_PROMPT_DISMISSED_KEY } from './ttsPrompt';
import type { LocalModelStatus } from '../lib';

const api = vi.hoisted(() => ({
  BUNDLED_PIPER_VOICE_AVAILABLE: false,
  PIPER_FEMALE_VOICE_ID: 'piper:female',
  PIPER_MALE_VOICE_ID: 'piper:male',
  PIPER_GB_FEMALE_VOICE_ID: 'piper:gb-female',
  isDesktopShell: vi.fn(() => true),
  getVoiceId: vi.fn<() => string | null>(() => null),
  listLocalModels: vi.fn()
}));
vi.mock('../lib', () => api);

import {
  dismissTtsPackPrompt,
  isOfflineVoiceId,
  isTtsPackPromptDismissed,
  resetTtsPackPromptDismissal,
  shouldShowTtsPackPrompt,
  shouldShowTtsPackPromptNow
} from './ttsPrompt';

function models(installed: string[] = []): LocalModelStatus[] {
  return [
    'tts-std-female',
    'tts-std-male',
    'tts-std-gb-female'
  ].map((pack) => ({
    pack,
    state: installed.includes(pack) ? 'installed' : 'not-installed',
    modelId: `learningos-release/${pack}`,
    sizeBytes: 63e6
  })) as LocalModelStatus[];
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.BUNDLED_PIPER_VOICE_AVAILABLE = false;
  api.isDesktopShell.mockReturnValue(true);
  api.getVoiceId.mockReturnValue(null);
  api.listLocalModels.mockResolvedValue(models());
});

afterEach(() => {
  localStorage.clear();
});

describe('ttsPrompt helpers', () => {
  it('shows the hint only for the desktop release with no offline pack, no system voice choice, and not dismissed', () => {
    const base = {
      desktop: true,
      bundled: false,
      voiceId: null as string | null,
      installedPacks: [] as string[],
      dismissed: false
    };
    expect(shouldShowTtsPackPrompt(base)).toBe(true);
    expect(shouldShowTtsPackPrompt({ ...base, desktop: false })).toBe(false);
    expect(shouldShowTtsPackPrompt({ ...base, bundled: true })).toBe(false);
    expect(shouldShowTtsPackPrompt({ ...base, dismissed: true })).toBe(false);
    expect(shouldShowTtsPackPrompt({ ...base, installedPacks: ['tts-std-gb-female'] })).toBe(false);
    expect(shouldShowTtsPackPrompt({ ...base, voiceId: 'piper:female' })).toBe(true);
    expect(shouldShowTtsPackPrompt({ ...base, voiceId: 'system:zira' })).toBe(false);
  });

  it('reads and writes the dismissal key', () => {
    expect(isTtsPackPromptDismissed()).toBe(false);
    dismissTtsPackPrompt();
    expect(localStorage.getItem(TTS_PACK_PROMPT_DISMISSED_KEY)).toBe('1');
    expect(isTtsPackPromptDismissed()).toBe(true);
    resetTtsPackPromptDismissal();
    expect(isTtsPackPromptDismissed()).toBe(false);
  });

  it('recognises the three offline voice ids', () => {
    expect(isOfflineVoiceId('piper:female')).toBe(true);
    expect(isOfflineVoiceId('piper:male')).toBe(true);
    expect(isOfflineVoiceId('piper:gb-female')).toBe(true);
    expect(isOfflineVoiceId('sys-en-us')).toBe(false);
    expect(isOfflineVoiceId(null)).toBe(false);
  });

  it('checks live state: desktop release without installed packs shows, with any pack or dismissal it stays hidden', async () => {
    expect(await shouldShowTtsPackPromptNow()).toBe(true);
    expect(api.listLocalModels).toHaveBeenCalled();

    api.listLocalModels.mockResolvedValue(models(['tts-std-female']));
    expect(await shouldShowTtsPackPromptNow()).toBe(false);

    api.listLocalModels.mockResolvedValue(models());
    api.getVoiceId.mockReturnValue('sys-en-us');
    expect(await shouldShowTtsPackPromptNow()).toBe(false);

    api.getVoiceId.mockReturnValue(null);
    api.isDesktopShell.mockReturnValue(false);
    expect(await shouldShowTtsPackPromptNow()).toBe(false);

    api.isDesktopShell.mockReturnValue(true);
    api.BUNDLED_PIPER_VOICE_AVAILABLE = true;
    expect(await shouldShowTtsPackPromptNow()).toBe(false);
  });

  it('never shows after dismissal or when the pack list cannot be read', async () => {
    dismissTtsPackPrompt();
    expect(await shouldShowTtsPackPromptNow()).toBe(false);
    resetTtsPackPromptDismissal();

    api.listLocalModels.mockRejectedValue(new Error('offline'));
    expect(await shouldShowTtsPackPromptNow()).toBe(false);
  });
});
