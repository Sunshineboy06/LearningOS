import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { betaDefaultDeepSeekKey, isBetaBuild } from './beta-env';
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
  it('does nothing in a formal build even when a key env var exists', () => {
    vi.stubEnv('VITE_LO_BETA', '0');
    vi.stubEnv('VITE_LO_BETA_DEEPSEEK_API_KEY', 'sk-dummy-formal-test-key-000000000000');
    expect(ensureBetaDefaultProvider()).toBeNull();
    expect(listAiProviders()).toHaveLength(0);
  });

  it('never seeds a shared default in Beta even when a build-time key exists', () => {
    vi.stubEnv('VITE_LO_BETA', '1');
    vi.stubEnv('VITE_LO_BETA_DEEPSEEK_API_KEY', 'sk-dummy-beta-test-key-000000000000000');
    expect(isBetaBuild()).toBe(true);
    expect(betaDefaultDeepSeekKey()).toBe('');
    expect(ensureBetaDefaultProvider()).toBeNull();
    expect(listAiProviders()).toHaveLength(0);
    expect(resolveAiProvider()).toBeNull();
    expect(hasUserConfiguredAi()).toBe(false);
  });

  it('keeps a user-configured provider and counts it as user-configured AI in Beta', () => {
    saveAiProvider({
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'sk-own',
      model: 'own-model'
    });
    vi.stubEnv('VITE_LO_BETA', '1');
    vi.stubEnv('VITE_LO_BETA_DEEPSEEK_API_KEY', 'sk-dummy-beta-test-key-000000000000000');
    expect(ensureBetaDefaultProvider()).toBeNull();
    expect(listAiProviders()).toHaveLength(1);
    expect(hasUserConfiguredAi()).toBe(true);
  });

  it('does not reference the Beta key env var in beta-env source', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/lib/beta-env.ts'), 'utf8');
    expect(source).not.toMatch(/VITE_LO_BETA_[A-Z_]*KEY/);
    expect(source).not.toMatch(/import\.meta\.env\.[A-Z_]*API_KEY/);
  });
});