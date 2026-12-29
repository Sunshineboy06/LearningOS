import { createHash, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { CORS_PROXY_HOSTS } from './src/lib/ai-hosts';
import { aiForwarder } from './scripts/ai-forwarder.mjs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { defineConfig, type Plugin, type ProxyOptions } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

function ortStaticAssets(): Plugin {
  const files = ['ort-wasm-simd-threaded.jsep.wasm', 'ort-wasm-simd-threaded.jsep.mjs'];
  const source = (file: string) => resolve('node_modules/onnxruntime-web/dist', file);
  let outDir: string;
  return {
    name: 'learningos-ort-assets',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir, 'ort'); },
    configureServer(server) {
      server.middlewares.use('/ort', (req, res, next) => {
        const file = req.url?.split('?')[0].slice(1);
        if (!file || !files.includes(file)) return next();
        res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.end(readFileSync(source(file)));
      });
    },
    writeBundle() {
      mkdirSync(outDir, { recursive: true });
      for (const file of files) cpSync(source(file), join(outDir, file));
    }
  };
}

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
        const built = Object.keys(bundle).filter(
          (f) =>
            !f.endsWith('.map') &&
            !f.startsWith('ort/') &&
            !f.startsWith('pdfjs/') &&
            !f.startsWith('ice/') &&
            f !== 'pet.html'
        );
        const fromPublic = publicDir
          ? listPublic(publicDir).filter(
              (f) =>
                !f.startsWith('dict/') &&
                !f.startsWith('ort/') && !f.startsWith('pdfjs/') &&
                !f.startsWith('tts/') &&
                !f.startsWith('ice/') &&
                f !== 'sw.js' &&
                f !== 'pet.html'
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

// Release builds always bundle LJSpeech as the default fast voice (installed-size cost ~64 MB);
// other Piper models (Joe) stay on-demand downloads. Beta builds (mode "beta") keep every bundled
// model present in public/tts for local testing.
function stripBundledVoiceModels(): Plugin {
  let ttsDir = '';
  let strip = false;
  return {
    name: 'learningos-strip-bundled-voice-models',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      ttsDir = resolve(config.root, config.build.outDir, 'tts');
      strip = config.mode !== 'beta';
    },
    closeBundle() {
      if (!strip || !existsSync(ttsDir)) return;
      for (const name of readdirSync(ttsDir)) {
        if (name.endsWith('.onnx') && name !== 'en_US-ljspeech-medium.onnx') {
          rmSync(join(ttsDir, name), { force: true });
        }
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

// Local data service (core-V2, server/index.mjs). `/api/v1/` must be matched before the account
// gateway's `/api/`, so the token-bearing requests never reach the gateway. LO_DATA_PORT picks the
// service port; the browser's same-origin Origin is rewritten to the service origin it checks.
function localDataProxy(): Record<string, ProxyOptions> {
  const port = Number(process.env.LO_DATA_PORT ?? 5181);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('LO_DATA_PORT must be a port number');
  const dataOrigin = `http://127.0.0.1:${port}`;
  return {
    '^/api/v1/': {
      target: dataOrigin,
      changeOrigin: true,
      configure(proxy) {
        proxy.on('proxyReq', (out, req) => {
          if (req.method === 'GET' || req.method === 'HEAD') return;
          const host = req.headers.host ?? '';
          const sameOrigin = /^(127\.0\.0\.1|localhost):\d+$/.test(host) && req.headers.origin === `http://${host}`;
          out.setHeader('Origin', sameOrigin ? dataOrigin : 'null');
        });
      }
    }
  };
}

// Dev only, and only when LO_DATA_DIR names a data directory: put that directory's access token in
// the page so the dev app can talk to the service. Never in builds, logs or env files; the dev
// server must stay on loopback (Vite's allowedHosts also rejects foreign Host headers).
function localDataToken(): Plugin {
  let enabled = false;
  return {
    name: 'learningos-local-data-token',
    apply: 'serve',
    configResolved(config) {
      const host = config.server.host;
      enabled = Boolean(process.env.LO_DATA_DIR) &&
        (host === undefined || host === false || host === 'localhost' || host === '127.0.0.1' || host === '::1');
      if (process.env.LO_DATA_DIR && !enabled) {
        config.logger.warn('LO_DATA_DIR is ignored because the dev server is not bound to loopback.');
      }
    },
    transformIndexHtml(html) {
      if (!enabled) return html;
      let token = '';
      try {
        token = readFileSync(join(process.env.LO_DATA_DIR!, '.token'), 'utf8').trim();
      } catch {
        return html;
      }
      if (!/^[a-f0-9]{64}$/.test(token)) return html;
      return html.replace(/<head\b[^>]*>/i, `$&<meta name="lo-service-token" content="${token}">`);
    }
  };
}

const accountProxy = localAccountProxy();
function localGatewayProxy(): Record<string, ProxyOptions> {
  const port = Number(process.env.LO_GATEWAY_PORT ?? (process.env.LO_DATA_DIR ? 5180 : 5181));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('LO_GATEWAY_PORT must be a port number');
  const target = 'http://127.0.0.1:' + port;
  return { '^/gw/': {
    target, changeOrigin: true,
    configure(proxy) {
      proxy.on('proxyReq', (out, req) => {
        const host = req.headers.host ?? '';
        const local = /^(127\.0\.0\.1|localhost):\d+$/.test(host);
        const allowed = local && ((req.method === 'GET' && !req.headers.origin) || req.headers.origin === 'http://' + host);
        out.setHeader('Origin', allowed ? target : 'null');
        out.removeHeader('cookie');
        out.removeHeader('authorization');
      });
    }
  } };
}
const devProxy = { ...localGatewayProxy(), ...localDataProxy(), ...(accountProxy ?? {}) };
const tauriDevHost = process.env.TAURI_DEV_HOST;
// Relative base so the static build works from any sub-path or a plain folder.
export default defineConfig({
  base: './',
  plugins: [svelte(), precacheManifest(), pdfjsStaticAssets(), ortStaticAssets(), stripBundledVoiceModels(), localAiForwarder(), localDataToken()],
  // Component tests mount Svelte in happy-dom, so resolve Svelte's client build instead of its server build.
  resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
  // Cargo rewrites src-tauri/target constantly; watching it crashes Vite on locked Windows DLLs.
  server: {
    host: tauriDevHost || false,
    hmr: tauriDevHost ? { protocol: 'ws', host: tauriDevHost, port: 5474 } : undefined,
    proxy: devProxy,
    watch: {
      // Cargo/target and non-app trees must not trigger app HMR or crash the watcher on
      // locked files written by other tools (e.g. Android screenshots, website builds).
      ignored: [
        '**/src-tauri/**',
        '**/android-shell/**',
        '**/dist-android/**',
        '**/.team/**',
        '**/.agents/**',
        '**/website/**',
        '**/docs/**',
        '**/legacy/**',
        '**/tools/**',
        '**/dist/**',
        '**/release/**',
        '**/beta/**',
        '**/_shot-*.png'
      ]
    }
  },
  preview: { proxy: devProxy },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        main: resolve('index.html'),
        pet: resolve('pet.html'),
        panel: resolve('panel.html')
      },
      treeshake: {
        // src/lib 的模块都是纯函数/纯类/按需数据结构；把“无副作用”告诉 Rollup，首屏没用到的重模块
        // （Ice 运行时、3D/图解、Markdown、pdf 打印、ts-fsrs 等）才会被拆成懒加载 chunk，
        // 而不是因为 index.ts 的静态重导出被整块拖进首屏共享 chunk。
        moduleSideEffects(id) {
          return !/[\\/]src[\\/]lib[\\/]/.test(id);
        }
      }
    },
    // Budget guard for the first-load bundle (pdf.js and readability are lazy chunks).
    chunkSizeWarningLimit: 400
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    setupFiles: ['src/test-setup.ts']
  }
});
