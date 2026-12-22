import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { inside, requireValid } from './files.mjs';

const NPM_PACKAGE = /^(?:@[a-z0-9][a-z0-9._-]{0,40}\/)?[a-z0-9][a-z0-9._-]{0,60}(?:@(?:[\^~]?\d[\w.-]{0,20}|latest|next))?$/;
const PIP_PACKAGE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}(?:==[A-Za-z0-9._+-]{1,30})?$/;
const active = new Set();

function packageValid(manager, pkg) {
  if (typeof pkg !== 'string' || !pkg || pkg.length > 100 || pkg.includes('..') || pkg.startsWith('-')) return false;
  return manager === 'npm' ? NPM_PACKAGE.test(pkg) : PIP_PACKAGE.test(pkg);
}

export async function installDependency({ root, manager, package: pkg }, options = {}) {
  requireValid(manager === 'npm' || manager === 'pip', '仅支持 npm 或 pip', 400, 'DEPENDENCY');
  requireValid(packageValid(manager, pkg), '依赖包名称不允许', 400, 'DEPENDENCY');
  const targetDir = inside(root, 'ice-deps');
  requireValid(!active.has(targetDir), '已有依赖安装任务正在运行，请稍候', 409, 'DEPENDENCY_BUSY');
  fs.mkdirSync(targetDir, { recursive: true });
  const run = options.spawn ?? spawn;
  const shell = manager === 'npm' && process.platform === 'win32';
  const command = manager === 'npm'
    ? (process.platform === 'win32' ? (process.env.ComSpec || 'cmd.exe') : 'npm')
    : (process.platform === 'win32' ? 'python' : 'python3');
  const args = manager === 'npm'
    ? (process.platform === 'win32'
      ? ['/d', '/s', '/c', `npm install --prefix "${targetDir}" --ignore-scripts --no-audit --no-fund ${pkg}`]
      : ['install', '--prefix', targetDir, '--ignore-scripts', '--no-audit', '--no-fund', pkg])
    : ['-m', 'pip', 'install', '--target', targetDir, '--disable-pip-version-check', '--no-input', pkg];
  active.add(targetDir);
  try {
    const output = await new Promise((resolve, reject) => {
      let child;
      try {
        child = run(command, args, {
          cwd: targetDir,
          env: process.env,
          windowsHide: true,
          shell: false,
          stdio: ['ignore', 'pipe', 'pipe']
        });
      } catch (error) {
        reject(error);
        return;
      }
      let text = '';
      let settled = false;
      const append = (chunk) => {
        text = (text + String(chunk)).slice(-20_000);
      };
      const finish = (error, code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error);
        else if (code !== 0) reject(Object.assign(new Error(`依赖安装失败，退出码 ${code}`), { detail: text.slice(-1500) }));
        else resolve(text.slice(-4000));
      };
      const timer = setTimeout(() => {
        try { child?.kill(); } catch { /* ignore */ }
        finish(new Error('依赖安装超时，已停止'));
      }, 120_000);
      child?.stdout?.on('data', append);
      child?.stderr?.on('data', append);
      child?.on('error', (error) => finish(Object.assign(new Error(
        manager === 'npm' ? '未找到 npm，请确认本机已安装 Node.js' : '未找到 Python，请确认本机已安装 Python'
      ), { detail: error.message })));
      child?.on('close', (code) => finish(null, code));
    });
    return { ok: true, manager, package: pkg, targetDir, output };
  } finally {
    active.delete(targetDir);
  }
}