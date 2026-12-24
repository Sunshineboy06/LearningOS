import { defineConfig } from 'vite';

export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['docs/reports/personal-agent-234-DeepSeek-rework-r3/scripts/runtime-exports.test.ts'],
    setupFiles: ['src/test-setup.ts']
  }
});