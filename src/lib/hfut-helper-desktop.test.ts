import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HFUT_HELPER_PROVIDER_ID,
  HFUT_HELPER_PROVIDER_LABEL,
  listAiProviders,
  resetHfutHelperSyncState,
  syncHfutAi4sHelper
} from './ai-providers';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

beforeEach(() => {
  localStorage.clear();
  resetHfutHelperSyncState();
  invoke.mockReset();
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  resetHfutHelperSyncState();
});

describe('HFUT AI4S helper desktop probe', () => {
  it('invokes the Rust probe command and syncs the helper provider', async () => {
    invoke.mockResolvedValue({
      app: 'hfut-ai4s-helper',
      name: '合肥工业大学AI4S使用助手',
      version: '1.1.0',
      ready: true,
      sessionState: 'connected',
      baseUrl: 'http://127.0.0.1:8790/v1',
      apiKey: 'sk-from-helper',
      hasApiKey: true,
      defaultModel: 'GLM-5.3',
      models: ['GLM-5.3', 'Qwen3.8-Flash'],
      updatedAt: '20:00:00',
      port: 8790
    });

    const result = await syncHfutAi4sHelper({ force: true });
    expect(invoke).toHaveBeenCalledWith('probe_hfut_ai4s_helper');
    expect(result).toMatchObject({ action: 'created', changed: true });
    expect(listAiProviders().find((p) => p.id === HFUT_HELPER_PROVIDER_ID)).toMatchObject({
      label: HFUT_HELPER_PROVIDER_LABEL,
      baseUrl: 'http://127.0.0.1:8790/v1',
      apiKey: 'sk-from-helper',
      model: 'GLM-5.3',
      models: ['GLM-5.3', 'Qwen3.8-Flash'],
      isDefault: true
    });
  });

  it('stays silent when the helper is not running', async () => {
    invoke.mockResolvedValue(null);
    const result = await syncHfutAi4sHelper({ force: true });
    expect(result.state.online).toBe(false);
    expect(result.action).toBe('skipped');
    expect(listAiProviders()).toHaveLength(0);
  });
});
