import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { CORS_PROXY_HOSTS } from './src/lib/ai-hosts';
import { aiForwarder } from './scripts/ai-forwarder.mjs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin, type ProxyOptions } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Pin the offline shell to the bytes of this build, including lazy chunks and the PDF worker.
// Dictionary shards are versioned and downloaded separately.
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
    generateBundle: {
      // Vite rewrites dynamic-import preload lists in its own generateBundle hook.
      order: 'post',
      handler(_options, bundle) {
        const built = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
        const fromPublic = publicDir
          ? listPublic(publicDir).filter((f) => !f.startsWith('dict/') && f !== 'sw.js')
          : [];
        const paths = [...new Set([...built, ...fromPublic])].sort();
        const files = paths.map((file) => './' + file);
        const integrity = Object.fromEntries(paths.map((file) => {
          const output = bundle[file];
          const bytes = output
            ? (output.type === 'chunk' ? output.code : output.source)
            : readFileSync(join(publicDir, file));
          return ['./' + file, 'sha256-' + createHash('sha256').update(bytes).digest('base64')];
        }));
        const version = randomBytes(12).toString('hex');
        const manifest = JSON.stringify({ version, files, integrity });
        this.emitFile({ type: 'asset', fileName: 'precache.json', source: manifest });
        const worker = readFileSync(join(publicDir, 'sw.js'), 'utf8').replace(
          '/* BUILD_MANIFEST */ null', manifest
        );
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: worker });
      }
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
