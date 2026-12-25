import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import HfutHelperStatus from './HfutHelperStatus.svelte';
import { applyHfutHelperProbe, resetHfutHelperSyncState } from '../../lib/ai-providers';

let app: ReturnType<typeof mount> | null = null;

const readyProbe = {
  app: 'hfut-ai4s-helper',
  name: '合肥工业大学AI4S使用助手',
  version: '1.1.0',
  ready: true,
  sessionState: 'connected',
  baseUrl: 'http://127.0.0.1:8787/v1',
  apiKey: 'sk-helper-test',
  hasApiKey: true,
  defaultModel: 'DeepSeek-V4.1-Flash',
  models: ['DeepSeek-V4.1-Flash', 'GLM-5.3'],
  port: 8787
};

beforeEach(() => {
  localStorage.clear();
  resetHfutHelperSyncState();
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  resetHfutHelperSyncState();
});

describe('HfutHelperStatus', () => {
  it('stays invisible when no helper was detected', () => {
    app = mount(HfutHelperStatus, { target: document.body });
    flushSync();
    expect(document.querySelector('.helper-status')).toBeNull();
  });

  it('shows the off-campus alumni guide inside the HFUT preset area when no helper is running', async () => {
    app = mount(HfutHelperStatus, { target: document.body, props: { compact: true, showOfflineHint: true } });
    flushSync();
    const text = document.body.textContent ?? '';
    expect(text).toContain('校外使用请先启动「合肥工业大学AI4S使用助手」');
    expect(text).toContain('校友在校外使用时');
    expect(text).toContain('重新检测助手');

    document.querySelector<HTMLButtonElement>('.helper-actions button')?.click();
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(document.body.textContent ?? '').toContain('未检测到「合肥工业大学AI4S使用助手」');
  });

  it('shows the synced port and model when the helper is ready', () => {
    applyHfutHelperProbe(readyProbe, 1000);
    app = mount(HfutHelperStatus, { target: document.body });
    flushSync();
    const text = document.body.textContent ?? '';
    expect(text).toContain('已自动同步校外助手');
    expect(text).toContain('127.0.0.1:8787');
    expect(text).toContain('DeepSeek-V4.1-Flash');
    expect(text).toContain('立即重新同步');
  });

  it('guides the user to finish WebVPN login or key verification when not ready', () => {
    applyHfutHelperProbe({
      ...readyProbe,
      ready: false,
      sessionState: 'logged_out',
      apiKey: '',
      hasApiKey: false,
      defaultModel: ''
    });
    app = mount(HfutHelperStatus, { target: document.body });
    flushSync();
    const text = document.body.textContent ?? '';
    expect(text).toContain('已检测到「合肥工业大学AI4S使用助手」');
    expect(text).toContain('WebVPN');
    expect(text).toContain('立即重新同步');
  });
});
