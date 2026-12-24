export default {
  test: {
    environment: 'happy-dom',
    include: ['docs/reports/personal-agent-234-acceptance-r5/scripts/r4-k6-probe.test.ts'],
    setupFiles: ['src/test-setup.ts']
  }
};