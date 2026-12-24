export default {
  test: {
    environment: 'happy-dom',
    include: ['docs/reports/personal-agent-234-DeepSeek-rework-r4/scripts/r4-k6-probe.test.ts'],
    setupFiles: ['src/test-setup.ts']
  }
};
