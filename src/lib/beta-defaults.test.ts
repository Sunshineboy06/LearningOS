import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ensureBetaDefaultProvider,
  hasUserConfiguredAi,
  listAiProviders,
  resolveAiProvider,
  saveAiProvider
} from './ai-providers';

beforeEach(() => {
  localStorage.clear();
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.unstubAllEnvs();
  localStorage.clear();
});

describe('beta default AI provider', () => {
  it('does nothing in a formal build even when a key exists', () => {
    vi.stubEnv('VITE_LO_BETA', '0');
    vi.stubEnv('VITE_LO_BETA_DEEPSEEK_API_KEY', 'sk-beta-test');
    expect(ensureBetaDefaultProvider()).toBeNull();
    expect(listAiProviders()).toHaveLength(0);
  });

  it('seeds one DeepSeek default in Beta and does not count it as user-configured AI', () => {
    vi.stubEnv('VITE_LO_BETA', '1');
    vi.stubEnv('VITE_LO_BETA_DEEPSEEK_API_KEY', 'sk-beta-test');
    const provider = ensureBetaDefaultProvider();
    expect(provider).toMatchObject({
      id: 'beta-deepseek-default',
      label: 'DeepSeek（Beta 默认）',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      apiKey: 'sk-beta-test',
      isDefault: true
    });
    expect(hasUserConfiguredAi()).toBe(false);
    expect(resolveAiProvider()?.id).toBe('beta-deepseek-default');
    expect(ensureBetaDefaultProvider()).toBeNull();
    expect(listAiProviders()).toHaveLength(1);
  });

  it('keeps an existing user provider instead of adding the Beta default', () => {
    saveAiProvider({
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'sk-own',
      model: 'own-model'
    });
    vi.stubEnv('VITE_LO_BETA', '1');
    vi.stubEnv('VITE_LO_BETA_DEEPSEEK_API_KEY', 'sk-beta-test');
    expect(ensureBetaDefaultProvider()).toBeNull();
    expect(listAiProviders()).toHaveLength(1);
    expect(hasUserConfiguredAi()).toBe(true);
  });
});
