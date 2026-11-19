import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { CORS_PROXY_HOSTS } from './src/lib/ai-hosts';
import { aiForwarder } from './scripts/ai-forwarder.mjs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin, type ProxyOptions } from 'vite';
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
      const version = randomBytes(12).toString('hex');
      this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify({ version, files }) });
      const worker = readFileSync(join(publicDir, 'sw.js'), 'utf8').replace(
        '/* BUILD_MANIFEST */ null', JSON.stringify({ version, files })
      );
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: worker });
    }
  };
}

function localAiForwarder(): Plugin {
  const handle = aiForwarder(CORS_PROXY_HOSTS);
  return {
    name: 'learningos-local-ai',
    configureServer: (server) => void server.middlewares.use(handle),
    configurePreviewServer: (server) => void server.middlewares.use(handle)
  };
}

function localAccountProxy(): Record<string, ProxyOptions> | undefined {
  if (!process.env.LO_API) return undefined;
  const upstream = new URL(process.env.LO_API);
  if (upstream.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(upstream.hostname) ||
    upstream.username || upstream.password || upstream.pathname !== '/' || upstream.search || upstream.hash) {
    throw new Error('LO_API must be an HTTP loopback origin');
  }
  return {
    '^/api/': {
      target: upstream.origin,
      changeOrigin: true,
      cookiePathRewrite: { '/app/': '/' },
      rewrite: (path) => '/app' + path
    },
    '^/app/api/': { target: upstream.origin, changeOrigin: true }
  };
}

const accountProxy = localAccountProxy();
// Relative base so the static build works from any sub-path or a plain folder.
export default defineConfig({
  base: './',
  plugins: [svelte(), precacheManifest(), localAiForwarder()],
  server: { proxy: accountProxy },
  preview: { proxy: accountProxy },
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
