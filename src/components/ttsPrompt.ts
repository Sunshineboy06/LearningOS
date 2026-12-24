// Gentle one-time hint shown when the desktop release has no offline English voice pack yet:
// playback still falls back to the system voice, and the hint only points to Settings.
import {
  BUNDLED_PIPER_FEMALE_VOICE_AVAILABLE,
  BUNDLED_PIPER_VOICE_AVAILABLE,
  KOKORO_GB_FEMALE_VOICE_ID,
  KOKORO_GB_MALE_VOICE_ID,
  KOKORO_US_FEMALE_VOICE_ID,
  PIPER_FEMALE_VOICE_ID,
  PIPER_MALE_VOICE_ID,
  getVoiceId,
  isDesktopShell,
  listLocalModels,
  type LocalModelPack
} from '../lib';

/** localStorage key: '1' once the user closes the hint; it will not show again. */
export const TTS_PACK_PROMPT_DISMISSED_KEY = 'lo.tts.packPromptDismissed';

/** All offline English voice packs; none installed is the condition for showing the hint. */
export const TTS_VOICE_PACKS: readonly LocalModelPack[] = [
  'tts-std-female',
  'tts-std-male',
  'tts-natural'
];

const OFFLINE_VOICE_IDS = new Set<string>([
  PIPER_FEMALE_VOICE_ID,
  PIPER_MALE_VOICE_ID,
  KOKORO_US_FEMALE_VOICE_ID,
  KOKORO_GB_FEMALE_VOICE_ID,
  KOKORO_GB_MALE_VOICE_ID
]);

export interface TtsPackPromptState {
  /** Running inside the desktop shell. */
  desktop: boolean;
  /** Beta/dev build with bundled voices. */
  bundled: boolean;
  /** Value saved in `lo.voice`; a non-empty id outside OFFLINE_VOICE_IDS is an explicit system voice. */
  voiceId: string | null;
  /** Installed offline voice packs (all three absent means none installed). */
  installedPacks: readonly string[];
  /** The user already closed the hint. */
  dismissed: boolean;
}

export function isTtsPackPromptDismissed(): boolean {
  try {
    return localStorage.getItem(TTS_PACK_PROMPT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissTtsPackPrompt(): void {
  try {
    localStorage.setItem(TTS_PACK_PROMPT_DISMISSED_KEY, '1');
  } catch {
    // Storage unavailable: the hint stays dismissible for this session only.
  }
}

export function resetTtsPackPromptDismissal(): void {
  try {
    localStorage.removeItem(TTS_PACK_PROMPT_DISMISSED_KEY);
  } catch {
    // ignore
  }
}

export function isOfflineVoiceId(id: string | null | undefined): boolean {
  return Boolean(id && OFFLINE_VOICE_IDS.has(id));
}

/** Pure state check: desktop release, no bundled or installed voice pack, no explicit system voice, not dismissed. */
export function shouldShowTtsPackPrompt(state: TtsPackPromptState): boolean {
  // LJSpeech is bundled in every build, so an offline English voice is always ready.
  if (BUNDLED_PIPER_FEMALE_VOICE_AVAILABLE || BUNDLED_PIPER_VOICE_AVAILABLE || state.dismissed || !state.desktop || state.bundled) return false;
  if (state.installedPacks.some((pack) => (TTS_VOICE_PACKS as readonly string[]).includes(pack))) {
    return false;
  }
  // A saved non-Piper voice id means the user explicitly picked a system voice; respect it.
  if (state.voiceId && !isOfflineVoiceId(state.voiceId)) return false;
  return true;
}

/** Read live state (storage + installed local packs) and decide whether to show the hint. */
export async function shouldShowTtsPackPromptNow(): Promise<boolean> {
  if (!isDesktopShell() || BUNDLED_PIPER_FEMALE_VOICE_AVAILABLE || BUNDLED_PIPER_VOICE_AVAILABLE || isTtsPackPromptDismissed()) {
    return false;
  }
  const voiceId = getVoiceId();
  if (voiceId && !isOfflineVoiceId(voiceId)) return false;
  try {
    const models = await listLocalModels();
    const installedPacks = models
      .filter((model) => model.state === 'installed' && (TTS_VOICE_PACKS as readonly string[]).includes(model.pack))
      .map((model) => model.pack);
    return shouldShowTtsPackPrompt({
      desktop: true,
      bundled: false,
      voiceId,
      installedPacks,
      dismissed: false
    });
  } catch {
    // Unknown pack state: stay quiet rather than showing a hint that may be wrong.
    return false;
  }
}
