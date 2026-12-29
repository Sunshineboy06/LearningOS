import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const aiApi = vi.hoisted(() => {
  const state: { settings: { baseUrl: string; apiKey: string; model: string } | null } = {
    settings: null
  };
  return {
    state,
    getAiSettings: vi.fn(() => state.settings),
    setAiSettings: vi.fn((next: { baseUrl: string; apiKey: string; model: string } | null) => {
      state.settings = next;
    }),
    aiConfigured: vi.fn(() => Boolean(state.settings?.apiKey?.trim()))
  };
});

vi.mock('../../lib', () => aiApi);

import MobileSettingsView from './MobileSettingsView.svelte';

let app: ReturnType<typeof mount> | null = null;

function render() {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  const target = document.createElement('div');
  document.body.appendChild(target);
  app = mount(MobileSettingsView, { target, props: { formFactor: 'phone' } });
  flushSync();
  return target;
}

function setInput(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

async function submitAiForm(target: HTMLElement) {
  const form = target.querySelector<HTMLFormElement>('[data-settings-ai] form')!;
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(aiApi.setAiSettings).toHaveBeenCalled());
  flushSync();
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  aiApi.state.settings = null;
  aiApi.getAiSettings.mockClear();
  aiApi.setAiSettings.mockClear();
  aiApi.aiConfigured.mockClear();
});

afterEach(() => {
  if (app) {
    unmount(app);
    app = null;
  }
  delete window.__LO_ANDROID__;
});

describe('MobileSettingsView AI 接口直连配置', () => {
  it('保存合法配置写入 setAiSettings 并回显已配置状态', async () => {
    const target = render();
    await vi.waitFor(() => expect(aiApi.getAiSettings).toHaveBeenCalled());
    const section = target.querySelector('[data-settings-ai]')!;
    expect(section.textContent).toContain('AI 接口（电脑伴侣优先）');
    expect(section.querySelector('[data-ai-status]')?.textContent).toContain('未配置');

    setInput(section.querySelector<HTMLInputElement>('[data-ai-base-url]')!, 'https://api.example.com/v1');
    setInput(section.querySelector<HTMLInputElement>('[data-ai-api-key]')!, '  sk-mobile-key  ');
    setInput(section.querySelector<HTMLInputElement>('[data-ai-model]')!, '  deepseek-chat  ');

    await submitAiForm(target);

    expect(aiApi.setAiSettings).toHaveBeenCalledWith({
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-mobile-key',
      model: 'deepseek-chat'
    });
    expect(section.querySelector('[data-ai-status]')?.textContent).toContain('已配置');
    expect(section.querySelector('[data-ai-message]')?.textContent).toContain('已保存');
  });

  it('重进设置页回显已保存配置并可清除', async () => {
    aiApi.state.settings = {
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-saved',
      model: 'deepseek-chat'
    };
    const target = render();
    await vi.waitFor(() =>
      expect(
        target.querySelector<HTMLInputElement>('[data-ai-base-url]')?.value
      ).toBe('https://api.deepseek.com/v1')
    );
    flushSync();
    expect(target.querySelector<HTMLInputElement>('[data-ai-api-key]')?.value).toBe('sk-saved');
    expect(target.querySelector<HTMLInputElement>('[data-ai-model]')?.value).toBe('deepseek-chat');
    expect(target.querySelector('[data-ai-status]')?.textContent).toContain('已配置');

    const clear = target.querySelector<HTMLButtonElement>('[data-ai-clear]')!;
    expect(clear).not.toBeNull();
    clear.click();
    await vi.waitFor(() => expect(aiApi.setAiSettings).toHaveBeenCalledWith(null));
    flushSync();

    expect(target.querySelector<HTMLInputElement>('[data-ai-base-url]')?.value).toBe('');
    expect(target.querySelector<HTMLInputElement>('[data-ai-api-key]')?.value).toBe('');
    expect(target.querySelector('[data-ai-status]')?.textContent).toContain('未配置');
  });

  it('接口地址非法或缺模型/Key 时拒绝保存并提示中文错误', async () => {
    const target = render();
    const section = target.querySelector('[data-settings-ai]')!;
    const form = section.querySelector<HTMLFormElement>('form')!;

    setInput(section.querySelector<HTMLInputElement>('[data-ai-base-url]')!, 'ftp://bad.example.com');
    setInput(section.querySelector<HTMLInputElement>('[data-ai-api-key]')!, 'sk-test');
    setInput(section.querySelector<HTMLInputElement>('[data-ai-model]')!, 'deepseek-chat');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    flushSync();
    expect(aiApi.setAiSettings).not.toHaveBeenCalled();
    expect(section.querySelector('[data-ai-message]')?.textContent).toContain('http:// 或 https://');

    setInput(section.querySelector<HTMLInputElement>('[data-ai-base-url]')!, 'https://api.example.com/v1');
    setInput(section.querySelector<HTMLInputElement>('[data-ai-api-key]')!, '');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    flushSync();
    expect(aiApi.setAiSettings).not.toHaveBeenCalled();
    expect(section.querySelector('[data-ai-message]')?.textContent).toContain('API Key');

    setInput(section.querySelector<HTMLInputElement>('[data-ai-model]')!, '');
    setInput(section.querySelector<HTMLInputElement>('[data-ai-api-key]')!, 'sk-test');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    flushSync();
    expect(aiApi.setAiSettings).not.toHaveBeenCalled();
    expect(section.querySelector('[data-ai-message]')?.textContent).toContain('模型');
  });
});
