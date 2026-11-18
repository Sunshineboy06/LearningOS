import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Writes precache.json: every built file plus the public files the app needs offline. The service
// worker (public/sw.js) caches this list on install, so lazy chunks and the PDF worker work offline
// too. The dictionary shards are left out on purpose: they are 6.5 MB and download separately.
function precacheManifest(): Plugin {
  let publicDir = '';
  const listPublic = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      return statSync(full).isDirectory() ? listPublic(full) : [relative(publicDir, full).replaceAll('\\', '/')];
    });

  return {
    name: 'learningos-precache',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const fromPublic = publicDir
        ? listPublic(publicDir).filter((f) => !f.startsWith('dict/') && f !== 'sw.js')
        : [];
      const files = ['./', ...[...built, ...fromPublic].sort().map((f) => `./${f}`)];
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify({ version, files }) });
    }
  };
}

// Relative base so the static build works from any sub-path or a plain folder.
export default defineConfig({
  base: './',
  plugins: [svelte(), precacheManifest()],
  build: {
    target: 'es2022',
    // Budget guard for the first-load bundle (pdf.js and readability are lazy chunks).
    chunkSizeWarningLimit: 400
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    setupFiles: ['src/test-setup.ts']
  }
});
