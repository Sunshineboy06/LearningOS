import { devDeepSeek } from './dev-deepseek.mjs';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const dir = join(process.env.LOCALAPPDATA, 'LearningOS-Dev');
const log = join(dir, 'events.log');
const mode = process.argv[2] ?? 'desktop';
const ports = [5373, 5200, 5201];
mkdirSync(dir, { recursive: true });
const record = line => appendFileSync(log, new Date().toISOString() + ' ' + line + '\n');
const free = port => new Promise(resolve => {
  const server = createServer();
  server.once('error', () => resolve(false));
  server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
});
function run(...args) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
if (mode === 'doctor') {
  for (const port of ports) console.log(port, await free(port) ? '空闲' : '已占用');
  console.log(log);
  try { console.log(readFileSync(log, 'utf8').trim().split('\n').slice(-20).join('\n')); }
  catch { console.log('尚无 Dev 事件'); }
} else if (mode === 'desktop') {
  for (const port of ports) if (!await free(port)) {
    console.error('端口已占用，请检查已有 Dev 窗口或运行 node scripts/dev.mjs doctor', port);
    process.exit(1);
  }
  run('node_modules/@tauri-apps/cli/tauri.js', 'dev', '--config', 'src-tauri/tauri.dev.conf.json');
} else if (mode === 'serve') {
  run('scripts/prepare-tauri.mjs');
  delete process.env.LO_DATA_DIR;
  delete process.env.LO_API;
  Object.assign(process.env, { VITE_LO_BETA: '1', LO_DATA_PORT: '5201', LO_GATEWAY_PORT: '5200' });
  const { createServer: vite } = await import('vite');
  writeFileSync(log, '');
  const server = await vite({
    configLoader: 'runner',
    mode: 'development',
    server: { host: '127.0.0.1', port: 5373, strictPort: true },
    plugins: [{
      name: 'learningos-dev-events',
      transformIndexHtml() {
        return [{ tag: 'script', attrs: { type: 'module', src: '/scripts/dev-events.mjs' }, injectTo: 'head-prepend' }];
      },
      configureServer(s) {
        s.middlewares.use(devDeepSeek);
        s.ws.on('lo:event', data => {
          if (typeof data === 'string' && /^(dev-provider|ready|loaded|updated|error|rejection|vite-error|api-[0-9]{3}|perf-[a-z-]+)( [a-zA-Z0-9_.-]{1,80}:[0-9]{1,7})?$/.test(data)) record(data);
        });
      }
    }]
  });
  await server.listen();
  server.printUrls();
  record('server started');
} else if (mode === 'test') {
  run('node_modules/vitest/vitest.mjs', 'run', '--configLoader', 'runner', ...(
    process.argv.length > 3 ? process.argv.slice(3) : ['src/lib/beta-demo.test.ts', 'src/lib/beta-defaults.test.ts']));
} else throw Error('desktop | doctor | test [测试路径]');
