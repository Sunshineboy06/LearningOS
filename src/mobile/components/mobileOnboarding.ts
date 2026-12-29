// Android v2 精简新手引导状态，只保存在本机 localStorage（lo.mobile.onboarding.v1）。
// 不记录学习数据、不进入同步或备份；新装或升级后只展示一次。

export const MOBILE_ONBOARDING_KEY = 'lo.mobile.onboarding.v1';
export const MOBILE_ONBOARDING_VERSION = 1;

export interface MobileOnboardingState {
  version: number;
  done: true;
  at: number;
}

export function readMobileOnboarding(): MobileOnboardingState | null {
  try {
    const raw = JSON.parse(
      localStorage.getItem(MOBILE_ONBOARDING_KEY) ?? 'null'
    ) as Partial<MobileOnboardingState> | null;
    if (!raw || raw.done !== true || raw.version !== MOBILE_ONBOARDING_VERSION) return null;
    return {
      version: MOBILE_ONBOARDING_VERSION,
      done: true,
      at: typeof raw.at === 'number' ? raw.at : 0
    };
  } catch {
    return null;
  }
}

export function hasCompletedMobileOnboarding(): boolean {
  return readMobileOnboarding() !== null;
}

export function finishMobileOnboarding(): MobileOnboardingState {
  const state: MobileOnboardingState = {
    version: MOBILE_ONBOARDING_VERSION,
    done: true,
    at: Date.now()
  };
  try {
    localStorage.setItem(MOBILE_ONBOARDING_KEY, JSON.stringify(state));
  } catch {
    // 存储不可用时仅在本次会话跳过，下次启动会再次展示引导。
  }
  return state;
}

export function resetMobileOnboarding(): void {
  try {
    localStorage.removeItem(MOBILE_ONBOARDING_KEY);
  } catch {
    // ignore
  }
}
