<script lang="ts">
  import { onMount } from 'svelte';
  import {
    cameraScanSupport,
    describeCameraError,
    getBarcodeDetectorCtor,
    type BarcodeDetectorLike
  } from '../bridge/qrScan';

  interface Props {
    onclose: () => void;
    onresult: (raw: string) => void;
  }

  let { onclose, onresult }: Props = $props();

  type ScanStatus = 'starting' | 'scanning' | 'error' | 'unsupported';

  let status = $state<ScanStatus>('starting');
  let message = $state('');
  let videoEl = $state<HTMLVideoElement | null>(null);
  let stream: MediaStream | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let detecting = false;

  function stop() {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    const video = videoEl;
    if (video) {
      try {
        video.pause();
      } catch {
        // ignore pause failures during teardown
      }
      video.srcObject = null;
    }
  }

  async function start() {
    const support = cameraScanSupport();
    if (!support.supported) {
      status = 'unsupported';
      message = support.reason;
      return;
    }
    const Detector = getBarcodeDetectorCtor();
    if (!Detector) {
      status = 'unsupported';
      message = '当前系统 WebView 不支持应用内扫码，请用系统相机扫码后粘贴配对串。';
      return;
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      });
      if (stopped) {
        for (const track of media.getTracks()) track.stop();
        return;
      }
      stream = media;
      const video = videoEl;
      if (!video) {
        stop();
        return;
      }
      video.srcObject = media;
      video.muted = true;
      await video.play();
      if (stopped) return;
      const detector: BarcodeDetectorLike = new Detector({ formats: ['qr_code'] });
      status = 'scanning';

      const tick = async () => {
        if (stopped) return;
        const current = videoEl;
        if (current && !detecting && current.readyState >= 2) {
          detecting = true;
          try {
            const codes = await detector.detect(current);
            if (stopped) return;
            const raw = codes
              .map((item) => String(item.rawValue ?? '').trim())
              .find((value) => value.length > 0);
            if (raw) {
              stop();
              onresult(raw);
              return;
            }
          } catch {
            // transient detection failures: keep polling while the preview stays open
          } finally {
            detecting = false;
          }
        }
        if (!stopped) timer = setTimeout(() => void tick(), 140);
      };
      timer = setTimeout(() => void tick(), 120);
    } catch (err) {
      if (stopped) return;
      status = 'error';
      message = describeCameraError(err);
    }
  }

  onMount(() => {
    void start();
    return () => stop();
  });
</script>

<div class="m-qr-scan" role="dialog" aria-modal="true" aria-label="扫描电脑端配对二维码">
  <div class="m-qr-scan-card">
    <div class="m-qr-scan-head">
      <strong>扫描电脑端配对二维码</strong>
      <button type="button" class="m-qr-close m-pressable" onclick={onclose}>关闭</button>
    </div>

    <div class="m-qr-stage" class:is-live={status === 'scanning'}>
      <video
        bind:this={videoEl}
        class="m-qr-video"
        class:is-hidden={status !== 'scanning'}
        playsinline
        muted
        autoplay
      ></video>
      {#if status === 'scanning'}
        <div class="m-qr-frame" aria-hidden="true"></div>
      {:else if status === 'starting'}
        <p class="m-qr-status" role="status">正在打开相机…</p>
      {:else}
        <p class="m-qr-status is-err" role="alert">{message}</p>
      {/if}
    </div>

    {#if status === 'scanning'}
      <p class="m-qr-hint">将电脑端「设置 → 局域网伴侣」显示的二维码放入取景框，识别成功后会自动配对并连接。</p>
    {:else if status !== 'starting'}
      <p class="m-qr-hint">也可以点「关闭」后用系统相机扫码并粘贴配对串，或改用「USB 一键配对」「搜索附近的电脑」。</p>
    {/if}
  </div>
</div>

<style>
  .m-qr-scan {
    position: fixed;
    inset: 0;
    z-index: 240;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    padding-bottom: calc(16px + env(safe-area-inset-bottom, 0px));
    background: rgba(6, 12, 24, 0.92);
  }

  .m-qr-scan-card {
    width: min(100%, 420px);
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border-radius: 24px;
    background: var(--m-surface);
    color: var(--m-ink);
    box-shadow: 0 24px 60px rgba(2, 8, 23, 0.45);
  }

  .m-qr-scan-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: var(--m-type-body);
  }

  .m-qr-close {
    flex-shrink: 0;
    min-height: 36px;
    padding: 0 14px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-rule-soft);
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-qr-close:active {
    transform: scale(0.97);
  }

  .m-qr-stage {
    position: relative;
    width: 100%;
    aspect-ratio: 4 / 3;
    border-radius: 18px;
    overflow: hidden;
    background: #0b1220;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .m-qr-video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .m-qr-video.is-hidden {
    visibility: hidden;
  }

  .m-qr-frame {
    position: absolute;
    width: 62%;
    aspect-ratio: 1;
    border-radius: 16px;
    border: 2px solid rgba(255, 255, 255, 0.92);
    box-shadow:
      0 0 0 999px rgba(4, 10, 22, 0.32),
      0 0 18px rgba(56, 189, 248, 0.35);
    pointer-events: none;
  }

  .m-qr-status {
    position: relative;
    margin: 0;
    padding: 0 20px;
    text-align: center;
    font-size: var(--m-type-meta);
    line-height: 1.6;
    color: rgba(255, 255, 255, 0.9);
  }

  .m-qr-status.is-err {
    color: #fecaca;
  }

  .m-qr-hint {
    margin: 0;
    font-size: var(--m-type-meta);
    line-height: 1.6;
    color: var(--m-ink-3);
  }
</style>
