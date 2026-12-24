import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    environment: 'happy-dom',
    setupFiles: ['src/test-setup.ts'],
    include: ['docs/reports/personal-agent-234-Antigravity-rework-r2/scripts/r2-probes.test.ts']
  }
});
