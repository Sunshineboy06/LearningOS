#!/usr/bin/env node
/**
 * Learning OS Android 端开发辅助入口：
 *   node scripts/android-dev.mjs doctor   检查 JDK / SDK / NDK / ADB 设备连接与 USB 反向转发状态
 *   node scripts/android-dev.mjs reverse  一键补建 adb reverse（电脑伴侣 5202、Vite 5473/5474、数据服务 5182）
 *   node scripts/android-dev.mjs dev      在已连平板/手机上启动 Tauri Android 热更新 Dev（端口 5473）
 *   node scripts/android-dev.mjs apk      构建 aarch64 Debug APK（供真机安装验收）
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const COMPANION_PORT = 5202;
export const DEFAULT_REVERSE_PORTS = [5202, 5473, 5474, 5182];

function detectJavaHome() {
  if (process.env.JAVA_HOME && existsSync(join(process.env.JAVA_HOME, 'bin', 'java.exe'))) {
    return process.env.JAVA_HOME;
  }
  const adoptiumDir = 'C:\\Program Files\\Eclipse Adoptium';
  if (existsSync(adoptiumDir)) {
    const first = readdirSync(adoptiumDir).find((name) => name.startsWith('jdk-17'));
    if (first) return join(adoptiumDir, first);
  }
  return '';
}

function detectAndroidHome() {
  if (process.env.ANDROID_HOME && existsSync(process.env.ANDROID_HOME)) {
    return process.env.ANDROID_HOME;
  }
  const fallback = join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk');
  return existsSync(fallback) ? fallback : '';
}

function detectNdkHome(androidHome) {
  if (process.env.NDK_HOME && existsSync(process.env.NDK_HOME)) return process.env.NDK_HOME;
  const ndkRoot = join(androidHome, 'ndk');
  if (!existsSync(ndkRoot)) return '';
  const versions = readdirSync(ndkRoot).sort().reverse();
  return versions[0] ? join(ndkRoot, versions[0]) : '';
}

function buildEnv({ javaHome, androidHome }) {
  return {
    ...process.env,
    ...(javaHome ? { JAVA_HOME: javaHome } : {}),
    ...(androidHome ? { ANDROID_HOME: androidHome } : {}),
    PATH: [
      javaHome ? join(javaHome, 'bin') : '',
      androidHome ? join(androidHome, 'platform-tools') : '',
      process.env.PATH ?? ''
    ]
      .filter(Boolean)
      .join(';')
  };
}

function adbErrorMessage(error) {
  if (!error) return '';
  if (error.code === 'ENOENT') {
    return '未找到 adb，请安装 Android platform-tools（设置 ANDROID_HOME 或将其加入 PATH）';
  }
  return String(error.message || error);
}

export function runAdb(env, args, serial = '') {
  const fullArgs = serial ? ['-s', serial, ...args] : args;
  return spawnSync('adb', fullArgs, { env, encoding: 'utf8', windowsHide: true });
}

export function parseAdbDevices(raw) {
  const lines = String(raw ?? '').split(/\r?\n/);
  const devices = [];
  let inTable = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^List of devices attached/i.test(line)) {
      inTable = true;
      continue;
    }
    if (!inTable || line.startsWith('*')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    devices.push({ serial: parts[0], state: parts[1], line });
  }
  return devices;
}

export function listAdbDevices(env) {
  const res = runAdb(env, ['devices', '-l']);
  if (res.error) {
    return { ok: false, error: adbErrorMessage(res.error), devices: [], raw: '' };
  }
  const stdout = res.stdout || '';
  const stderr = (res.stderr || '').trim();
  if (res.status !== 0) {
    return { ok: false, error: stderr || stdout.trim() || `adb devices 退出码 ${res.status}`, devices: [], raw: stdout };
  }
  return { ok: true, error: '', devices: parseAdbDevices(stdout), raw: stdout };
}

export function parseAdbReverseList(output) {
  const entries = [];
  const ports = new Set();
  for (const rawLine of String(output ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /(tcp|localabstract|localreserved|localfilesystem):(\S*)\s+(tcp|localabstract|localreserved|localfilesystem):(\S*)/i.exec(
      line
    );
    if (!match) continue;
    const localTransport = match[1].toLowerCase();
    const local = match[2];
    const remoteTransport = match[3].toLowerCase();
    const remote = match[4];
    entries.push({ line, localTransport, local, remoteTransport, remote });
    if (localTransport === 'tcp' && remoteTransport === 'tcp' && local === remote && /^\d+$/.test(local)) {
      ports.add(Number(local));
    }
  }
  return { entries, ports };
}

export function queryAdbReverses(env, serial = '') {
  const res = runAdb(env, ['reverse', '--list'], serial);
  if (res.error) {
    return { ok: false, error: adbErrorMessage(res.error), entries: [], ports: new Set() };
  }
  const stdout = res.stdout || '';
  const stderr = (res.stderr || '').trim();
  if (res.status !== 0) {
    return {
      ok: false,
      error: stderr || stdout.trim() || `adb reverse --list 退出码 ${res.status}`,
      entries: [],
      ports: new Set()
    };
  }
  const parsed = parseAdbReverseList(stdout);
  return { ok: true, error: '', entries: parsed.entries, ports: parsed.ports };
}

export function ensureAdbReverse(env, ports = DEFAULT_REVERSE_PORTS, opts = {}) {
  const dev = listAdbDevices(env);
  if (!dev.ok) {
    return { ok: false, error: dev.error, serial: '', results: [] };
  }
  const usable = dev.devices.filter((d) => d.state === 'device');
  if (usable.length === 0) {
    const unauthorized = dev.devices.find((d) => d.state === 'unauthorized');
    return {
      ok: false,
      error: unauthorized
        ? `检测到设备 ${unauthorized.serial} 但尚未授权 USB 调试，请在手机/平板上点击「允许 USB 调试」后重试`
        : '未检测到已连接 USB 的安卓设备（请开启 USB 调试并连接数据线）',
      serial: '',
      results: []
    };
  }
  const serial = opts.serial || usable[0].serial;
  const existing = queryAdbReverses(env, serial);
  const existingPorts = existing.ok ? existing.ports : new Set();
  const results = [];
  for (const port of ports) {
    const target = `tcp:${port}`;
    if (existingPorts.has(port)) {
      results.push({ port, ok: true, status: 'exists', message: `已存在转发 ${serial} ${target} -> ${target}` });
      continue;
    }
    const res = runAdb(env, ['reverse', target, target], serial);
    if (res.error || res.status !== 0) {
      const msg = res.error
        ? adbErrorMessage(res.error)
        : (res.stderr || res.stdout || '').trim() || `adb reverse 退出码 ${res.status}`;
      results.push({ port, ok: false, status: 'failed', message: msg });
    } else {
      results.push({ port, ok: true, status: 'created', message: `已建立转发 ${serial} ${target} -> ${target}` });
    }
  }
  const failed = results.filter((r) => !r.ok);
  return {
    ok: failed.length === 0,
    serial,
    results,
    error: failed.length ? `${failed.length} 个端口转发失败` : ''
  };
}

export function parseReversePorts(args = []) {
  const values = [];
  for (const arg of args) {
    if (arg.startsWith('--ports=')) {
      values.push(...arg.slice('--ports='.length).split(','));
    } else if (arg.startsWith('--')) {
      continue;
    } else {
      values.push(...arg.split(','));
    }
  }
  const cleaned = values.map((v) => v.trim()).filter(Boolean);
  if (cleaned.length === 0) return { ports: DEFAULT_REVERSE_PORTS, error: '' };
  const ports = [];
  for (const item of cleaned) {
    if (!/^\d+$/.test(item) || Number(item) < 1 || Number(item) > 65535) {
      return { ports: [], error: `端口无效：${item}（应为 1–65535）` };
    }
    ports.push(Number(item));
  }
  return { ports: [...new Set(ports)], error: '' };
}

function printUsage() {
  console.error('用法: node scripts/android-dev.mjs [doctor | reverse | dev | apk]');
  console.error('  doctor   检查工具链、ADB 设备与 adb reverse 状态');
  console.error('  reverse  一键建立 USB 反向转发（默认 5202,5473,5474,5182，可传 --ports=5202）');
  console.error('  dev      启动 Tauri Android 热更新 Dev（端口 5473）');
  console.error('  apk      构建 aarch64 Debug APK');
}

function printDoctor(env, { javaHome, androidHome, ndkHome }) {
  console.log('JAVA_HOME   :', javaHome || '未检测到');
  console.log('ANDROID_HOME:', androidHome || '未检测到');
  console.log('NDK_HOME    :', ndkHome || '未检测到');

  const dev = listAdbDevices(env);
  if (!dev.ok) {
    console.log('\nADB 设备列表:\n' + dev.error);
    return;
  }
  console.log('\nADB 设备列表:\n' + (dev.raw || '（无）').trimEnd());

  const usable = dev.devices.filter((d) => d.state === 'device');
  if (usable.length === 0) {
    const unauthorized = dev.devices.find((d) => d.state === 'unauthorized');
    console.log(
      '\nUSB 反向转发: ' +
        (unauthorized
          ? `检测到设备 ${unauthorized.serial} 尚未授权 USB 调试，请在设备上点击「允许 USB 调试」`
          : '未检测到在线设备，连接 USB 并授权后运行 node scripts/android-dev.mjs reverse')
    );
    return;
  }

  const serial = usable[0].serial;
  const rev = queryAdbReverses(env, serial);
  if (!rev.ok) {
    console.log(`\nUSB 反向转发 (${serial}): 查询失败 — ${rev.error}`);
    console.log('  可运行 node scripts/android-dev.mjs reverse 重试');
    return;
  }
  console.log(`\nUSB 反向转发 (${serial}):`);
  for (const port of DEFAULT_REVERSE_PORTS) {
    console.log(`  tcp:${port} -> ${rev.ports.has(port) ? '已转发' : '未转发'}`);
  }
  const missing = DEFAULT_REVERSE_PORTS.filter((port) => !rev.ports.has(port));
  if (missing.length > 0) {
    console.log(
      `  提示: 运行 node scripts/android-dev.mjs reverse 一键补建转发（缺 ${missing
        .map((port) => `tcp:${port}`)
        .join(', ')}）`
    );
  } else {
    console.log('  全部端口已转发，USB 直连地址 http://127.0.0.1:5202 可用');
  }
}

function runReverseMode(env, modeArgs) {
  const parsedPorts = parseReversePorts(modeArgs);
  if (parsedPorts.error) {
    console.error(parsedPorts.error);
    process.exit(1);
  }
  const res = ensureAdbReverse(env, parsedPorts.ports);
  if (!res.ok && res.results.length === 0) {
    console.error('USB 反向转发失败：' + res.error);
    process.exit(1);
  }
  console.log(`USB 反向转发目标设备: ${res.serial}`);
  for (const item of res.results) {
    if (item.status === 'exists') {
      console.log(`  [已存在] tcp:${item.port} -> tcp:${item.port}`);
    } else if (item.ok) {
      console.log(`  [已建立] tcp:${item.port} -> tcp:${item.port}`);
    } else {
      console.error(`  [失败]   tcp:${item.port} -> tcp:${item.port}：${item.message}`);
    }
  }
  if (res.results.some((r) => r.port === COMPANION_PORT && r.ok)) {
    console.log(
      `\n手机端 USB 直连地址: http://127.0.0.1:${COMPANION_PORT}（请确认电脑端 Learning OS 与「局域网伴侣」开关已开启）`
    );
  }
  process.exit(res.ok ? 0 : 1);
}

function main() {
  process.chdir(fileURLToPath(new URL('../', import.meta.url)));

  const javaHome = detectJavaHome();
  const androidHome = detectAndroidHome();
  const ndkHome = detectNdkHome(androidHome);
  const env = buildEnv({ javaHome, androidHome });
  const mode = process.argv[2] ?? 'doctor';
  const modeArgs = process.argv.slice(3);

  if (mode === 'help' || mode === '--help' || mode === '-h') {
    printUsage();
    process.exit(0);
  }

  if (mode === 'doctor') {
    printDoctor(env, { javaHome, androidHome, ndkHome });
    process.exit(0);
  }

  if (mode === 'reverse' || mode === 'usb' || mode === 'forward') {
    runReverseMode(env, modeArgs);
    return;
  }

  if (mode !== 'dev' && mode !== 'apk') {
    printUsage();
    process.exit(1);
  }

  if (!javaHome || !androidHome || !ndkHome) {
    console.error('Android 工具链不完整，请先运行 node scripts/android-dev.mjs doctor 检查。');
    process.exit(1);
  }

  const tauriBin = join(process.cwd(), 'node_modules', '@tauri-apps', 'cli', 'tauri.js');

  if (mode === 'dev') {
    // Forward Vite HTTP (5473), HMR WebSocket (5474), desktop companion (5202) and local data
    // service (5182) over USB so connected tablets work regardless of campus Wi-Fi isolation.
    const rev = ensureAdbReverse(env, DEFAULT_REVERSE_PORTS);
    if (rev.results.length > 0) {
      console.log(`USB 反向转发目标设备: ${rev.serial}`);
      for (const item of rev.results) {
        const label = item.status === 'exists' ? '已存在' : item.ok ? '已建立' : '失败';
        console.log(`  [${label}] tcp:${item.port} -> tcp:${item.port}${item.ok ? '' : `：${item.message}`}`);
      }
    }
    if (!rev.ok) {
      console.warn(`[android-dev] USB 反向转发未完成：${rev.error}（设备仍可尝试局域网连接）`);
    }
    const r = spawnSync(
      process.execPath,
      [tauriBin, 'android', 'dev', '--host', '127.0.0.1'],
      { env, stdio: 'inherit' }
    );
    process.exit(r.status ?? 1);
  }

  const r = spawnSync(
    process.execPath,
    [tauriBin, 'android', 'build', '--apk', '--debug', '--target', 'aarch64', '--ci'],
    { env, stdio: 'inherit' }
  );
  process.exit(r.status ?? 1);
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  main();
}
