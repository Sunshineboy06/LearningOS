import { androidBridge } from '../bridge';

export type MobileToastKind = 'info' | 'success' | 'warning' | 'error';

export interface MobileToastItem {
  id: number;
  kind: MobileToastKind;
  message: string;
  detail?: string;
  durationMs: number;
}

class MobileToastStore {
  items = $state<MobileToastItem[]>([]);
  private seq = 0;
  private timers = new Map<number, ReturnType<typeof setTimeout>>();

  push(message: string, opts: { kind?: MobileToastKind; detail?: string; durationMs?: number } = {}): number {
    const id = ++this.seq;
    const kind = opts.kind ?? 'info';
    const durationMs = opts.durationMs ?? (kind === 'error' ? 3800 : 2400);
    const next: MobileToastItem = { id, kind, message, detail: opts.detail, durationMs };

    // Keep at most 3 stacked Sonner-style toasts
    this.items = [...this.items.slice(-2), next];
    androidBridge.haptic(kind === 'error' ? 'error' : 'toast');

    const timer = setTimeout(() => this.dismiss(id), durationMs);
    this.timers.set(id, timer);
    return id;
  }

  info(message: string, detail?: string) {
    return this.push(message, { kind: 'info', detail });
  }

  success(message: string, detail?: string) {
    return this.push(message, { kind: 'success', detail });
  }

  warning(message: string, detail?: string) {
    return this.push(message, { kind: 'warning', detail });
  }

  error(message: string, detail?: string) {
    return this.push(message, { kind: 'error', detail });
  }

  dismiss(id: number) {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    this.items = this.items.filter((item) => item.id !== id);
  }
}

export const mobileToast = new MobileToastStore();
