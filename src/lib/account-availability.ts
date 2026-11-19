export const SESSION_HINT = 'lo.accountUser';
let availability: Promise<boolean> | undefined;

export function isFakeAccount(): boolean {
  try {
    return localStorage.getItem('lo.dev.fakeAccount') === '1';
  } catch {
    return false;
  }
}

export function readSessionHint(): string | null {
  try {
    return localStorage.getItem(SESSION_HINT);
  } catch {
    return null;
  }
}

async function checkHealth(): Promise<boolean> {
  try {
    const response = await fetch('./api/health', {
      credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3000)
    });
    if (!response.ok) return false;
    const { ok, data } = await response.json();
    return ok === true && typeof data?.version === 'string' && Number.isFinite(data.time);
  } catch {
    return false;
  }
}

export async function accountAvailable(): Promise<boolean> {
  if (isFakeAccount()) return true;
  return availability ??= checkHealth();
}
