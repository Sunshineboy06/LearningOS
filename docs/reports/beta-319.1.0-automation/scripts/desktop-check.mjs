// Isolated desktop check for the installed Beta 319.1.0:
// - launches the installed exe with temp APPDATA/LOCALAPPDATA/USERPROFILE/WebView2 and ports 5291/5290
// - verifies window/process, local service health, auth, file-tools workspace/PDF, Kokoro missing-pack error
// - never touches the user's running Beta (5190/5191) or official data
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const EV = path.join(process.cwd(), 'docs/reports/beta-319.1.0-automation');
const OUT = path.join(EV, 'desktop');
fs.mkdirSync(OUT, { recursive: true });
const INSTALL = path.join(process.env.LOCALAPPDATA ?? '', 'Learning OS Beta');
const EXE = path.join(INSTALL, 'learning-os.exe');
const ROOT = path.join(os.tmpdir(), `lo-beta-3191-desktop-${Date.now()}`);
const APPDATA = path.join(ROOT, 'appdata');
const LOCAL = path.join(ROOT, 'local');
const PROFILE = path.join(ROOT, 'profile');
const WEBVIEW = path.join(ROOT, 'webview2');
const DATA = path.join(ROOT, 'data');
const PORT = 5291;
const GATEWAY = 5290;
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const info = {};
function check(name, pass, detail = '') {
  checks.push({ name, pass: Boolean(pass), detail: String(detail ?? '') });
  console.log(`${pass ? 'PASS' : 'FAIL'} :: ${name} :: ${detail}`);
}
function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: '127.0.0.1' });
    const done = (v) => { s.destroy(); resolve(v); };
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
    s.setTimeout(700, () => done(false));
  });
}
async function waitHealth(timeout = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const r = await fetch(`${BASE}/api/v1/health`, { signal: AbortSignal.timeout(1500) });
      if (r.ok) return await r.json();
    } catch {}
    await sleep(250);
  }
  return null;
}
function killTree(proc) {
  return new Promise((resolve) => {
    if (!proc?.pid) return resolve();
    const k = spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    k.once('exit', () => resolve());
    k.once('error', () => resolve());
  });
}
function ps(command) {
  const r = spawnSync('powershell', ['-NoProfile', '-Command', command], { encoding: 'utf8', windowsHide: true });
  return (r.stdout || '').trim();
}

for (const d of [APPDATA, LOCAL, PROFILE, WEBVIEW, DATA,
  path.join(APPDATA, 'LearningOS-Beta'), path.join(APPDATA, 'com.learningos.desktop.beta')]) {
  fs.mkdirSync(d, { recursive: true });
}
fs.writeFileSync(path.join(APPDATA, 'LearningOS-Beta', 'config.json'), JSON.stringify({ port: PORT, dataDir: DATA }));
fs.writeFileSync(path.join(APPDATA, 'com.learningos.desktop.beta', 'ice-desk.json'), JSON.stringify({ hidden: true, petX: -20000, petY: -20000 }));

const userBetaBefore = await portOpen(5191);
info.userBetaPort5191Before = userBetaBefore;
info.installedExe = EXE;
info.installedVersion = ps(`(Get-Item -LiteralPath '${EXE.replace(/'/g, "''")}').VersionInfo | Select-Object FileVersion,ProductVersion,ProductName | ConvertTo-Json -Compress`);
check('安装目录可执行文件版本为 319.1.0 / Learning OS Beta', /319\.1\.0/.test(info.installedVersion) && /Learning OS Beta/.test(info.installedVersion), info.installedVersion);
for (const rel of ['server/index.mjs', 'server/file-tools.mjs', 'server/kokoro.mjs', 'server/kokoro-worker.mjs', 'LearningOS.exe', 'node.exe']) {
  check(`安装目录包含 ${rel}`, fs.existsSync(path.join(INSTALL, rel)), path.join(INSTALL, rel));
}

const childEnv = {
  ...process.env,
  APPDATA,
  LOCALAPPDATA: LOCAL,
  USERPROFILE: PROFILE,
  WEBVIEW2_USER_DATA_FOLDER: WEBVIEW,
  LO_GATEWAY_PORT: String(GATEWAY),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-allow-origins=*'
};
let proc;
try {
  check('测试端口 5290/5291 启动前空闲', !(await portOpen(PORT)) && !(await portOpen(GATEWAY)), 'free');
  proc = spawn(EXE, [], { cwd: INSTALL, env: childEnv, stdio: 'ignore', windowsHide: false });
  const health = await waitHealth();
  check('隔离 Beta 启动后健康接口返回 ok', Boolean(health?.ok), JSON.stringify(health));
  info.health = health;
  check('隔离实例数据端口 5291 与网关端口 5290 已监听', (await portOpen(PORT)) && (await portOpen(GATEWAY)), `5291=${await portOpen(PORT)} 5290=${await portOpen(GATEWAY)}`);
  check('用户正在使用的 Beta（5191）未被本次隔离测试停止', userBetaBefore ? await portOpen(5191) : true, `before=${userBetaBefore}`);

  await sleep(2500);
  const procInfo = ps(`Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath -like '${INSTALL.replace(/'/g, "''")}*' -and $_.CommandLine -match '5291|5290|--serve' } | Select-Object ProcessId,Name,ExecutablePath | ConvertTo-Json -Compress`);
  info.isolatedProcesses = procInfo;
  const mainInfo = ps(`Get-Process -Id ${proc.pid} -ErrorAction SilentlyContinue | Select-Object Id,MainWindowTitle,Responding | ConvertTo-Json -Compress`);
  info.mainProcess = mainInfo;
  check('隔离实例主窗口已创建且响应正常', /"Responding":\s*true/.test(mainInfo), mainInfo);

  const tokenPath = path.join(DATA, '.token');
  const token = fs.existsSync(tokenPath) ? fs.readFileSync(tokenPath, 'utf8') : '';
  check('隔离数据目录生成访问令牌', token.length > 10, `tokenLength=${token.length}`);
  const api = (url, method = 'GET', body, headers = {}) => fetch(BASE + '/api/v1' + url, {
    method,
    headers: { authorization: 'Bearer ' + token, origin: BASE, 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  const unauth = await fetch(BASE + '/api/v1/file-tools', { headers: { origin: BASE } });
  check('本地服务无令牌访问被拒绝（401）', unauth.status === 401, `status=${unauth.status}`);
  const wrongOriginResp = await fetch(BASE + '/api/v1/file-tools/stat', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, origin: 'http://evil.test', 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'auto-check/note.md' })
  });
  const wrongOriginBody = await wrongOriginResp.text();
  check('本地服务外部 Origin 的写/操作请求被拒绝（403）', wrongOriginResp.status === 403 && /ORIGIN/.test(wrongOriginBody), `status=${wrongOriginResp.status} body=${wrongOriginBody.slice(0, 120)}`);

  const toolsResp = await api('/file-tools');
  const tools = await toolsResp.json();
  check('GET /file-tools 返回工具信息', toolsResp.status === 200 && typeof tools === 'object', JSON.stringify(tools).slice(0, 220));
  info.fileTools = tools;

  const pdfResp = await api('/file-tools/pdf', 'POST', {
    html: '<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:sans-serif;padding:24px}</style></head><body><h1>Beta 319.1.0 自动检查</h1><p>PDF render through installed local service.</p></body></html>',
    title: 'Beta 319.1.0 自动检查'
  });
  const pdfBuf = Buffer.from(await pdfResp.arrayBuffer());
  const pdfEngine = pdfResp.headers.get('x-lo-pdf-engine');
  check('POST /file-tools/pdf 生成有效 PDF', pdfResp.status === 200 && pdfResp.headers.get('content-type') === 'application/pdf' && pdfBuf.subarray(0, 5).toString('latin1') === '%PDF-', `status=${pdfResp.status} bytes=${pdfBuf.length} engine=${pdfEngine}`);
  info.pdf = { status: pdfResp.status, bytes: pdfBuf.length, engine: pdfEngine, magic: pdfBuf.subarray(0, 8).toString('latin1') };

  const wsWrite = await api('/file-tools/write', 'POST', { path: 'auto-check/note.md', content: '# 319.1.0\n第一行\n第二行\n', mode: 'create' });
  check('工作区写入 note.md 成功', wsWrite.status === 200, `status=${wsWrite.status}`);
  const wsRead = await api('/file-tools/read', 'POST', { path: 'auto-check/note.md' });
  const readBody = await wsRead.json();
  check('工作区读取内容与写入一致', wsRead.status === 200 && String(readBody.content || readBody.text || '').includes('第一行'), JSON.stringify(readBody).slice(0, 180));
  const wsStat = await api('/file-tools/stat', 'POST', { path: 'auto-check/note.md' });
  const statBody = await wsStat.json();
  check('工作区 stat 返回大小与 sha256', wsStat.status === 200 && typeof statBody.sha256 === 'string' && statBody.sha256.length === 64, JSON.stringify(statBody).slice(0, 200));
  const wsSearch = await api('/file-tools/search', 'POST', { query: '第二行', path: 'auto-check' });
  const searchBody = await wsSearch.json();
  check('工作区 search 命中文件内容', wsSearch.status === 200 && JSON.stringify(searchBody).includes('note.md'), JSON.stringify(searchBody).slice(0, 200));
  const wsCopy = await api('/file-tools/copy', 'POST', { path: 'auto-check/note.md', destination: 'auto-check/copy.md' });
  check('工作区 copy 成功', wsCopy.status === 200, `status=${wsCopy.status}`);
  const wsMove = await api('/file-tools/move', 'POST', { path: 'auto-check/copy.md', destination: 'auto-check/moved.md' });
  check('工作区 move 成功', wsMove.status === 200, `status=${wsMove.status}`);
  const wsList = await api('/file-tools/list', 'POST', { path: 'auto-check' });
  const listBody = await wsList.json();
  check('工作区 list 显示移动后的文件', wsList.status === 200 && JSON.stringify(listBody).includes('moved.md'), JSON.stringify(listBody).slice(0, 220));
  const wsDelete = await api('/file-tools/delete', 'POST', { path: 'auto-check/moved.md' });
  const deleteBody = await wsDelete.json();
  check('工作区 delete 移入 .trash 并可追溯', wsDelete.status === 200 && String(deleteBody.trash || '').startsWith('.trash/'), JSON.stringify(deleteBody));

  const kokoroMissing = await api('/tts/kokoro', 'POST', { text: 'hello', voice: 'af_heart' });
  const kokoroBody = await kokoroMissing.json();
  check('未安装自然语音包时 /tts/kokoro 返回明确 409 MODEL_MISSING', kokoroMissing.status === 409 && kokoroBody?.error?.code === 'MODEL_MISSING', JSON.stringify(kokoroBody));
  const kokoroBad = await api('/tts/kokoro', 'POST', { text: 'hello', voice: 'invalid' });
  const kokoroBadBody = await kokoroBad.json();
  check('/tts/kokoro 校验未知音色（400）', kokoroBad.status === 400 && kokoroBadBody?.error?.code === 'INPUT', JSON.stringify(kokoroBadBody));
} catch (error) {
  check('桌面隔离检查执行完成', false, String(error?.stack || error));
} finally {
  await killTree(proc);
  await sleep(1200);
  const still5291 = await portOpen(PORT);
  const still5290 = await portOpen(GATEWAY);
  check('测试结束隔离实例端口释放', !still5291 && !still5290, `5291=${still5291} 5290=${still5290}`);
  try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch {}
  const report = {
    at: new Date().toISOString(),
    installedVersion: info.installedVersion,
    checks,
    info,
    pass: checks.every((c) => c.pass)
  };
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(report, null, 2));
  const failed = checks.filter((c) => !c.pass);
  console.log(`\nDESKTOP SUMMARY: ${checks.length - failed.length}/${checks.length} passed`);
  process.exit(failed.length ? 1 : 0);
}
