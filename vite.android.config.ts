import { createReadStream, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { defineConfig, type Plugin, type ProxyOptions } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

/**
 * Learning OS Android v2 独立前端构建配置。
 *
 * 与桌面端 vite.config.ts 的三条硬隔离：
 * 1. publicDir: false —— 绝不把桌面端 180 MB 的 public/（原画、衣橱、204 条情景语音、TTS 模型、
 *    桌面 .woff2 / PDF 全量 CMap / ort-wasm 等）拷进安卓包；安卓轻资产由
 *    scripts/prepare-android-assets.mjs 按白名单单独准备。
 * 2. 唯一入口 android.html，产物输出到 dist-android/（与桌面 dist/ 物理分离）。
 * 3. 构建期资产守卫：即使有依赖误引入字体/音频/ort，也会在产物中剔除，保证 T18 体量红线。
 */

const ANDROID_DEV_PORT = 5475;
const ANDROID_PREVIEW_PORT = 5476;

/** 允许进入 dist-android/ 的产物白名单之外的桌面重资产判定（供守卫与单测共用）。 */
export function isForbiddenAndroidAsset(fileName: string): boolean {
  const normalized = fileName.replaceAll('\\', '/').replace(/^\.?\//, '');
  if (!normalized) return false;
  if (/\.(woff2?|ttf|otf|eot)$/i.test(normalized)) return true;
  if (/\.ogg$/i.test(normalized)) return true;
  if (/(^|\/)voice\//i.test(normalized)) return true;
  if (/(^|\/)ort([-/]|$)/i.test(normalized) || /ort-wasm/i.test(normalized)) return true;
  if (/(^|\/)transformers\.min/i.test(normalized)) return true;
  if (/^assets\/.+\.pdf$/i.test(normalized)) return true;
  return false;
}

// AndroidBundleManifest 契约要求入口为 index.html；源码入口叫 android.html（与桌面 index.html 隔离），
// 构建完成后统一重命名为 dist-android/index.html，供原生壳 BundleAssetLoader 直接加载。
function androidIndexHtml(): Plugin {
  let outDir = '';
  return {
    name: 'learningos-android-index-html',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const from = join(outDir, 'android.html');
      const to = join(outDir, 'index.html');
      if (!existsSync(from)) return;
      rmSync(to, { force: true });
      renameSync(from, to);
    }
  };
}

function androidAssetGuard(): Plugin {
  return {
    name: 'learningos-android-asset-guard',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (!isForbiddenAndroidAsset(fileName)) continue;
        delete bundle[fileName];
        this.warn(`Android bundle guard removed desktop-only asset: ${fileName}`);
      }
    }
  };
}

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

function localGatewayProxy(): Record<string, ProxyOptions> {
  const port = Number(process.env.LO_GATEWAY_PORT ?? (process.env.LO_DATA_DIR ? 5180 : 5181));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('LO_GATEWAY_PORT must be a port number');
  const target = 'http://127.0.0.1:' + port;
  return {
    '^/gw/': {
      target,
      changeOrigin: true,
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
    }
  };
}

const DEV_ASSET_PREFIXES = ['/sky/', '/ice/', '/dict-pack/', '/pdfjs/', '/favicon.svg'];
const DEV_ASSET_MIME: Record<string, string> = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.bcmap': 'application/octet-stream',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm'
};

/** 仅在电脑端开发预览（vite dev）生效：直接从 dist-android/ 托管轻资产，并将 / 重定向到 /android.html。 */
function androidDevAssets(): Plugin {
  const distRoot = resolve('dist-android');
  return {
    name: 'learningos-android-dev-assets',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url ?? '/';
        const pathname = rawUrl.split('?')[0] ?? '/';
        if (pathname === '/' || pathname === '/index.html') {
          res.statusCode = 302;
          res.setHeader('Location', '/android.html');
          res.end();
          return;
        }
        if (!DEV_ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
          next();
          return;
        }
        let decoded = '';
        try {
          decoded = decodeURIComponent(pathname).replace(/^\/+/, '');
        } catch {
          next();
          return;
        }
        const target = resolve(distRoot, decoded);
        if (!target.startsWith(distRoot) || !existsSync(target)) {
          next();
          return;
        }
        try {
          const st = statSync(target);
          if (!st.isFile()) {
            next();
            return;
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', DEV_ASSET_MIME[extname(target).toLowerCase()] ?? 'application/octet-stream');
          res.setHeader('Content-Length', String(st.size));
          res.setHeader('Cache-Control', 'no-cache');
          createReadStream(target).pipe(res);
        } catch {
          next();
        }
      });
    }
  };
}

const devProxy: Record<string, ProxyOptions> = { ...localGatewayProxy(), ...localDataProxy() };

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [svelte(), androidDevAssets(), androidAssetGuard(), androidIndexHtml()],
  resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
  server: {
    host: false,
    port: ANDROID_DEV_PORT,
    strictPort: true,
    proxy: devProxy,
    watch: { ignored: ['**/src-tauri/**', '**/android-shell/**', '**/dist-android/**'] }
  },
  preview: {
    port: ANDROID_PREVIEW_PORT,
    strictPort: true,
    proxy: devProxy
  },
  build: {
    target: 'es2022',
    outDir: 'dist-android',
    emptyOutDir: true,
    assetsDir: 'assets',
    sourcemap: false,
    rollupOptions: {
      input: {
        index: resolve('android.html')
      },
      treeshake: {
        // 与桌面端一致：src/lib 模块视为无副作用，只保留移动端实际用到的纯函数与数据结构。
        moduleSideEffects(id) {
          return !/[\\/]src[\\/]lib[\\/]/.test(id);
        }
      }
    },
    chunkSizeWarningLimit: 400
  }
});
