import { svelte } from '@sveltejs/vite-plugin-svelte'
import { resolve } from 'node:path'

// Run from the project root. Keep these observations out of the normal regression suite.
export default {
  plugins: [svelte()],
  resolve: {
    conditions: ['browser'],
    alias: { '@lib': resolve('src/lib'), '@src': resolve('src') }
  },
  test: {
    environment: 'happy-dom',
    include: ['docs/reports/core-V1-review/observations.test.mjs'],
    setupFiles: ['src/test-setup.ts']
  }
}
