// Lazy liquid-glass action for the Ice orb / Coach chip. Mirrors App.svelte's lazyLiquid so the
// glass module stays out of the first-load bundle.

import type { LiquidOptions } from '../../glass/liquid';

export function lazyLiquidAction(node: HTMLElement, options: LiquidOptions = {}) {
  let current = options;
  let instance: { update?: (next: LiquidOptions) => void; destroy?: () => void } | null = null;
  let destroyed = false;
  void import('../../glass/liquid')
    .then(({ liquid }) => {
      if (destroyed) return;
      instance = liquid(node, current);
    })
    .catch(() => {
      // Glass is a visual enhancement only.
    });
  return {
    update(next: LiquidOptions) {
      current = next;
      instance?.update?.(next);
    },
    destroy() {
      destroyed = true;
      instance?.destroy?.();
    }
  };
}
