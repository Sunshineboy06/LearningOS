// Client bridge to the local data service's optional Kokoro natural-voice engine.
import { desktopServiceOrigin, getDesktopConfig, isDesktopDevOrigin, isDesktopShell } from './desktop-env';
import { token } from './storage/api';

export type KokoroVoice = 'af_heart' | 'bf_emma' | 'bm_fable';

export interface KokoroAudio {
  wav: ArrayBuffer;
  duration: number;
}

function wavDuration(wav: ArrayBuffer): number {
  try {
    if (wav.byteLength >= 44) {
      const view = new DataView(wav);
      const byteRate = view.getUint32(28, true);
      const dataBytes = view.getUint32(40, true);
      if (byteRate > 0 && dataBytes > 0) return Math.min(dataBytes, wav.byteLength - 44) / byteRate;
    }
  } catch {
    // fall through to the fixed 24 kHz mono estimate
  }
  return Math.max(0, wav.byteLength - 44) / 48000;
}

export async function synthesizeKokoro(text: string, rate: number, voice: KokoroVoice): Promise<KokoroAudio> {
  if (!isDesktopShell()) throw new Error('自然语音需要在桌面版使用');
  await getDesktopConfig();
  const origin = desktopServiceOrigin();
  // Dev desktop serves the WebView from Vite; its proxy forwards /api to the local service.
  const base = origin || (isDesktopDevOrigin() ? '' : null);
  const key = token();
  if (base === null || !key) throw new Error('自然语音服务不可用');
  const response = await fetch(`${base}/api/v1/tts/kokoro`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    credentials: 'omit',
    redirect: 'error',
    body: JSON.stringify({ text, voice, rate })
  });
  if (!response.ok) {
    let message = '';
    try {
      const data = await response.json();
      message = typeof data?.error?.message === 'string' ? data.error.message : '';
    } catch {
      // ignore malformed error bodies
    }
    throw new Error(message || '自然语音合成失败');
  }
  const wav = await response.arrayBuffer();
  return { wav, duration: wavDuration(wav) };
}