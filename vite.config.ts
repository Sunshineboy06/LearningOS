import { createHash, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { CORS_PROXY_HOSTS } from './src/lib/ai-hosts';
import { aiForwarder } from './scripts/ai-forwarder.mjs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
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
        const built = Object.keys(bundle).filter((f) => !f.endsWith('.map') && !f.startsWith('pdfjs/'));
        const fromPublic = publicDir
          ? listPublic(publicDir).filter(
              (f) =>
                !f.startsWith('dict/') &&
                !f.startsWith('pdfjs/') &&
                !f.startsWith('tts/') &&
                f !== 'sw.js'
            )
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

const PDFJS_ASSET_MIME: Record<string, string> = {
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

// Serve PDF.js CMap and standard font assets on demand during dev/preview, and copy them
// into dist/pdfjs/ after bundling so they stay out of the PWA precache manifest.
function pdfjsStaticAssets(): Plugin {
  let rootDir = process.cwd();
  let outDir = '';
  let isBuild = false;

  const sourceDirs = () => ({
    cmaps: resolve(rootDir, 'node_modules/pdfjs-dist/cmaps'),
    standard_fonts: resolve(rootDir, 'node_modules/pdfjs-dist/standard_fonts')
  });

  const handleRequest = (
    req: { method?: string; url?: string },
    res: {
      statusCode: number;
      setHeader(name: string, value: string | number): void;
      end(chunk?: Uint8Array | Buffer): void;
    },
    next: () => void
  ) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const rawPath = (req.url ?? '').split('?', 1)[0];
    const match = /^\/pdfjs\/(cmaps|standard_fonts)\/(.+)$/.exec(rawPath);
    if (!match) return next();

    let relPath: string;
    try {
      relPath = decodeURIComponent(match[2]);
    } catch {
      res.statusCode = 400;
      res.end();
      return;
    }
    const baseDir = sourceDirs()[match[1] as 'cmaps' | 'standard_fonts'];
    const target = resolve(baseDir, relPath);
    const rel = relative(baseDir, target);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      res.statusCode = 403;
      res.end();
      return;
    }
    if (!existsSync(target)) return next();

    const stat = statSync(target);
    if (!stat.isFile()) return next();

    const ext = extname(target).toLowerCase();
    res.statusCode = 200;
    res.setHeader('Content-Type', PDFJS_ASSET_MIME[ext] ?? 'application/octet-stream');
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(readFileSync(target));
  };

  return {
    name: 'learningos-pdfjs-assets',
    configResolved(config) {
      rootDir = config.root;
      outDir = resolve(config.root, config.build.outDir);
      isBuild = config.command === 'build';
    },
    configureServer(server) {
      server.middlewares.use(handleRequest);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleRequest);
    },
    writeBundle() {
      if (!isBuild || !outDir) return;
      const dirs = sourceDirs();
      for (const [sub, src] of Object.entries(dirs)) {
        if (!existsSync(src)) continue;
        const dest = resolve(outDir, 'pdfjs', sub);
        mkdirSync(dest, { recursive: true });
        cpSync(src, dest, { recursive: true });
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
  plugins: [svelte(), precacheManifest(), pdfjsStaticAssets(), localAiForwarder()],
  // Component tests mount Svelte in happy-dom, so resolve Svelte's client build instead of its server build.
  resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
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
