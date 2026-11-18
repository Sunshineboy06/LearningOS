import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { request, type IncomingMessage, type ServerResponse } from 'node:http';
import { join, relative } from 'node:path';
import { defineConfig, type Connect, type Plugin } from 'vite';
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

// Local AI services (e.g. wb2api on 127.0.0.1:7863) often do not answer the browser's CORS
// preflight, so the browser refuses to call them. When the app is served by this machine's dev or
// preview server, `<app>/local-ai/<port>/v1/...` is forwarded to `http://127.0.0.1:<port>/v1/...`:
// same-origin for the browser, so no CORS is involved. Only loopback targets are reachable, and
// no CORS headers are added, so other websites cannot use the forwarder.
const LOCAL_AI = /^\/local-ai\/(\d{2,5})(\/.*)?$/;

function localAiForwarder(): Plugin {
  const handle: Connect.NextHandleFunction = (req: IncomingMessage, res: ServerResponse, next) => {
    const match = LOCAL_AI.exec(req.url ?? '');
    if (!match) return next();
    const port = Number(match[1]);
    if (port < 1 || port > 65535) return next();
    const headers = { ...req.headers, host: `127.0.0.1:${port}` };
    delete headers.origin;
    delete headers.referer;
    const upstream = request(
      { host: '127.0.0.1', port, method: req.method, path: match[2] || '/', headers },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      }
    );
    upstream.on('error', () => {
      if (res.headersSent) return res.destroy();
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: { message: `本机端口 ${port} 上没有运行的 AI 服务` } }));
    });
    req.pipe(upstream);
  };
  return {
    name: 'learningos-local-ai',
    configureServer: (server) => void server.middlewares.use(handle),
    configurePreviewServer: (server) => void server.middlewares.use(handle)
  };
}

// Relative base so the static build works from any sub-path or a plain folder.
export default defineConfig({
  base: './',
  plugins: [svelte(), precacheManifest(), localAiForwarder()],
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
