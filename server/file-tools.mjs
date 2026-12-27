import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { requireValid, inside } from './files.mjs';

const MAX_HTML_CHARS = 12 * 1024 * 1024;
const PDF_TIMEOUT_MS = 60000;
const MAX_READ_BYTES = 32 * 1024 * 1024;
const MAX_WRITE_CHARS = 4_000_000;
const MAX_WRITE_BYTES = 25 * 1024 * 1024;
const META_DIR = 'file-tools-meta';
const MIME_BY_EXT = { pdf: 'application/pdf' };
const MAX_EXTRACT_FILE_BYTES = 64 * 1024 * 1024;
const MAX_SEARCH_FILE_BYTES = 8 * 1024 * 1024;
const MAX_SEARCH_FILES = 2000;
const MAX_LIST_ENTRIES = 5000;
const MAX_COPY_ENTRIES = 2000;
const MAX_ZIP_ENTRIES = 2000;
const MAX_ZIP_ENTRY = 32 * 1024 * 1024;
const MAX_ZIP_TOTAL = 64 * 1024 * 1024;
const MAX_CONCURRENT = 4;
const MAX_QUEUE = 64;
const FILE_TIMEOUT_MS = 30000;

const TEXT_EXTS = new Set([
  'md', 'markdown', 'txt', 'text', 'html', 'htm', 'xhtml', 'json', 'csv', 'tsv', 'tex', 'xml', 'yaml', 'yml',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'css', 'scss', 'less', 'vue', 'svelte', 'py', 'java', 'c', 'h', 'cpp',
  'hpp', 'go', 'rs', 'sql', 'sh', 'ps1', 'bat', 'cmd', 'log', 'toml', 'ini', 'cfg', 'conf', 'rst', 'srt', 'vtt'
]);
const BINARY_EXTS = new Set([
  'pdf', 'docx', 'pptx', 'xlsx', 'doc', 'ppt', 'xls', 'zip', 'rar', '7z', 'tar', 'gz', 'png', 'jpg', 'jpeg', 'gif',
  'webp', 'bmp', 'ico', 'mp3', 'wav', 'flac', 'm4a', 'mp4', 'mov', 'avi', 'mkv', 'wasm', 'bin', 'exe', 'dll'
]);

function candidateBrowsers() {
  const out = [];
  if (process.env.LO_PDF_BROWSER) out.push(process.env.LO_PDF_BROWSER);
  if (process.platform === 'win32') {
    const bases = [
      process.env['PROGRAMFILES(X86)'], process.env.PROGRAMFILES, process.env.LOCALAPPDATA
    ].filter(Boolean);
    for (const base of bases) {
      out.push(path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
      out.push(path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      out.push(path.join(base, 'Chromium', 'Application', 'chrome.exe'));
    }
  } else if (process.platform === 'darwin') {
    out.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    out.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    out.push('/Applications/Chromium.app/Contents/MacOS/Chromium');
  } else {
    out.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
  }
  return [...new Set(out)];
}

function findBrowser() {
  return candidateBrowsers().find((file) => {
    try { return fs.statSync(file).isFile(); } catch { return false; }
  }) ?? null;
}

function runBrowser(browser, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(browser, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(Object.assign(new Error('PDF 生成超时'), { status: 504, apiCode: 'PDF_TIMEOUT' }));
    }, timeoutMs);
    child.stderr.on('data', (chunk) => { if (stderr.length < 4000) stderr += chunk.toString('utf8'); });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stderr });
    });
  });
}

export async function renderPdf({ root, html, title }) {
  requireValid(typeof html === 'string' && html.trim() && html.length <= MAX_HTML_CHARS, '打印内容无效或过大');
  const browser = findBrowser();
  requireValid(!!browser, '未找到可用的系统浏览器内核（Edge/Chrome），无法直接生成 PDF', 501, 'PDF_ENGINE');
  const tempRoot = inside(root, 'cache/temporary', true);
  const workDir = path.join(tempRoot, 'pdf-' + randomUUID());
  fs.mkdirSync(workDir, { recursive: true });
  const htmlFile = path.join(workDir, 'doc.html');
  const pdfFile = path.join(workDir, 'doc.pdf');
  const profileDir = path.join(workDir, 'profile');
  fs.mkdirSync(profileDir, { recursive: true });
  try {
    fs.writeFileSync(htmlFile, html, 'utf8');
    const fileUrl = pathToFileURL(htmlFile).href;
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--disable-default-apps',
      '--metrics-recording-only',
      '--no-pings',
      '--disable-features=Translate,MediaRouter,OptimizationHints',
      '--host-resolver-rules=MAP * 0.0.0.0',
      '--allow-file-access-from-files',
      '--no-pdf-header-footer',
      '--user-data-dir=' + profileDir,
      '--print-to-pdf=' + pdfFile,
      fileUrl
    ];
    const { code, stderr } = await runBrowser(browser, args, Math.min(PDF_TIMEOUT_MS, 25000 + Math.ceil(html.length / 1500)));
    const stderrHint = String(stderr || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => /error|fail|cannot|denied|crash|timeout|invalid/i.test(line))
      ?.replace(/[A-Za-z]:\\[^\s"']+/g, '[path]')
      .slice(0, 120);
    const detail = [code ? `浏览器退出码 ${code}` : '', stderrHint || ''].filter(Boolean).join('，');
    requireValid(fs.existsSync(pdfFile), 'PDF 生成失败' + (detail ? `（${detail}）` : ''), 500, 'PDF_FAILED');
    const bytes = fs.readFileSync(pdfFile);
    requireValid(bytes.length > 5 && bytes.subarray(0, 5).toString('latin1') === '%PDF-', 'PDF 生成结果无效', 500, 'PDF_FAILED');
    return { bytes, engine: path.basename(browser) };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

let active = 0;
const queue = [];
function limited(task, timeoutMs = FILE_TIMEOUT_MS) {
  if (active >= MAX_CONCURRENT && queue.length >= MAX_QUEUE) {
    return Promise.reject(Object.assign(new Error('文件工具繁忙，请稍后重试'), { status: 429, apiCode: 'FILE_BUSY' }));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      active--;
      const next = queue.shift();
      if (next) next();
      if (error) reject(error);
      else resolve(value);
    };
    const start = () => {
      active++;
      timer = setTimeout(() => finish(Object.assign(new Error('文件操作超时'), { status: 504, apiCode: 'FILE_TIMEOUT' })), timeoutMs);
      Promise.resolve().then(task).then((value) => finish(null, value), (error) => finish(error));
    };
    if (active < MAX_CONCURRENT) start();
    else queue.push(start);
  });
}

function extOf(name) {
  const base = String(name).split('/').pop() ?? '';
  const idx = base.lastIndexOf('.');
  return idx > 0 ? base.slice(idx + 1).toLowerCase() : '';
}

function safeRel(input, allowEmpty = false) {
  requireValid(typeof input === 'string', '路径无效');
  const raw = input.trim().replace(/\\/g, '/');
  requireValid(raw.length <= 500 && !raw.includes('\0'), '路径无效');
  const parts = raw === '' ? [] : raw.split('/');
  requireValid(parts.length <= 16, '路径层级过深');
  for (const part of parts) {
    requireValid(
      part && part !== '.' && part !== '..' && part !== '.trash' &&
      !/[. ]$|[<>:"\\|?*\x00-\x1f]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part), '路径无效'
    );
  }
  if (!parts.length) requireValid(allowEmpty, '路径无效');
  return parts.join('/');
}

function workspaceBase(root) {
  const base = path.join(root, 'files');
  fs.mkdirSync(base, { recursive: true });
  requireValid(!fs.lstatSync(base, { throwIfNoEntry: false })?.isSymbolicLink(), '不支持链接路径');
  return base;
}

function metaFile(root, rel) {
  return path.join(root, META_DIR, createHash('sha256').update(rel).digest('hex') + '.json');
}

function writeMeta(root, rel, meta) {
  const base = path.join(root, META_DIR);
  fs.mkdirSync(base, { recursive: true });
  requireValid(!fs.lstatSync(base, { throwIfNoEntry: false })?.isSymbolicLink(), '不支持链接路径');
  fs.writeFileSync(metaFile(root, rel), JSON.stringify({ ...meta, path: rel }));
}

function readMeta(root, rel) {
  try {
    const parsed = JSON.parse(fs.readFileSync(metaFile(root, rel), 'utf8'));
    return parsed && parsed.path === rel ? parsed : null;
  } catch {
    return null;
  }
}

function removeMeta(root, rel) {
  fs.rmSync(metaFile(root, rel), { force: true });
}

function isBinaryPath(rel) {
  return BINARY_EXTS.has(extOf(rel));
}

function defaultMime(rel) {
  return MIME_BY_EXT[extOf(rel)];
}

function validMime(value) {
  return value === undefined || value === null || value === '' ||
    (typeof value === 'string' && value.length <= 100 && /^[\w.+-]+\/[\w.+-]+$/.test(value));
}

function metaFields(root, rel, meta = readMeta(root, rel)) {
  const mime = meta?.mime || defaultMime(rel);
  return {
    kind: isBinaryPath(rel) ? 'binary' : 'text',
    ...(mime ? { mime } : {}),
    source: meta?.source === 'upload' ? 'upload' : 'generated'
  };
}

function resolvePath(root, rel, opts = {}) {
  const clean = safeRel(rel, opts.allowRoot === true);
  const base = workspaceBase(root);
  let target = base;
  if (clean) {
    const parts = clean.split('/');
    for (let i = 0; i < parts.length; i++) {
      const next = path.join(target, parts[i]);
      const info = fs.lstatSync(next, { throwIfNoEntry: false });
      requireValid(!info?.isSymbolicLink(), '不支持链接路径');
      const last = i === parts.length - 1;
      if (!last) {
        requireValid(!info || info.isDirectory(), '路径无效');
        if (opts.createParent && !info) fs.mkdirSync(next);
      }
      target = next;
    }
  }
  const info = fs.lstatSync(target, { throwIfNoEntry: false });
  requireValid(!info?.isSymbolicLink(), '不支持链接路径');
  if (opts.expect === 'file') requireValid(info && info.isFile(), '目标不存在或不是文件', 404, 'NOT_FOUND');
  if (opts.expect === 'dir') requireValid(info && info.isDirectory(), '目标不存在或不是目录', 404, 'NOT_FOUND');
  if (opts.expect === 'any') requireValid(info, '目标不存在', 404, 'NOT_FOUND');
  return { base, clean, target, info };
}

function clampNumber(value, fallback, min, max, label) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = typeof value === 'number' ? value : Number(value);
  requireValid(Number.isFinite(n), `${label} 参数无效`);
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function normalizeExtFilter(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const list = Array.isArray(raw) ? raw : String(raw).split(/[\s,]+/);
  const set = new Set(list.map((item) => String(item).trim().replace(/^\./, '').toLowerCase()).filter(Boolean));
  return set.size ? set : null;
}

function decodeTextBuffer(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(buffer.subarray(3));
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buffer.subarray(2));
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buffer.subarray(2));
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { /* try legacy encodings */ }
  try { return new TextDecoder('gb18030').decode(buffer); } catch { /* fall back to latin1 */ }
  return buffer.toString('latin1');
}

function looksBinary(buffer) {
  const len = Math.min(buffer.length, 8192);
  for (let i = 0; i < len; i++) if (buffer[i] === 0) return true;
  return false;
}

function decodeEntities(text) {
  const named = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–',
    ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', copy: '©', reg: '®', times: '×', divide: '÷'
  };
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, body) => {
    const lower = body.toLowerCase();
    if (lower.startsWith('#')) {
      const code = lower[1] === 'x' ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return named[lower] ?? match;
  });
}

function normalizeText(text) {
  return text.replace(/\r\n?/g, '\n').split('\n')
    .map((line) => line.replace(/[ \f\v\u00a0]+/g, ' ').replace(/ *\t */g, '\t').trim())
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function htmlToText(html) {
  let text = html.replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  text = text.replace(/<\/(p|div|section|article|li|h[1-6]|tr|blockquote|pre|table|ul|ol|header|footer|details|summary)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<hr\s*\/?>/gi, '\n')
    .replace(/<\/(td|th)>/gi, '\t').replace(/<[^>]+>/g, ' ');
  return normalizeText(decodeEntities(text));
}

function readZip(buffer) {
  requireValid(buffer.length >= 22, '压缩文件无效，无法读取');
  let eocd = -1;
  const stop = Math.max(0, buffer.length - 22 - 65535);
  for (let i = buffer.length - 22; i >= stop; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  requireValid(eocd >= 0, '压缩文件目录损坏');
  const count = buffer.readUInt16LE(eocd + 10);
  const cdOffset = buffer.readUInt32LE(eocd + 16);
  requireValid(count <= MAX_ZIP_ENTRIES, '压缩文件条目过多', 413, 'TOO_LARGE');
  const entries = new Map();
  let p = cdOffset;
  let total = 0;
  for (let i = 0; i < count; i++) {
    requireValid(p + 46 <= buffer.length && buffer.readUInt32LE(p) === 0x02014b50, '压缩文件目录损坏');
    const method = buffer.readUInt16LE(p + 10);
    const compSize = buffer.readUInt32LE(p + 20);
    const uncompSize = buffer.readUInt32LE(p + 24);
    const nameLen = buffer.readUInt16LE(p + 28);
    const extraLen = buffer.readUInt16LE(p + 30);
    const commentLen = buffer.readUInt16LE(p + 32);
    const localOffset = buffer.readUInt32LE(p + 42);
    const name = buffer.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (!/^(word\/document\.xml|ppt\/slides\/slide\d+\.xml|xl\/sharedStrings\.xml|xl\/worksheets\/sheet\d+\.xml|xl\/workbook\.xml)$/.test(name)) continue;
    requireValid(uncompSize <= MAX_ZIP_ENTRY, '压缩文件内单个文件过大', 413, 'TOO_LARGE');
    total += uncompSize;
    requireValid(total <= MAX_ZIP_TOTAL, '压缩文件解压后过大', 413, 'TOO_LARGE');
    requireValid(localOffset + 30 <= buffer.length && buffer.readUInt32LE(localOffset) === 0x04034b50, '压缩文件条目损坏');
    const localName = buffer.readUInt16LE(localOffset + 26);
    const localExtra = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localName + localExtra;
    requireValid(dataStart + compSize <= buffer.length, '压缩文件条目损坏');
    const data = buffer.subarray(dataStart, dataStart + compSize);
    let out;
    if (method === 0) out = Buffer.from(data);
    else if (method === 8) {
      try { out = zlib.inflateRawSync(data, { maxOutputLength: MAX_ZIP_ENTRY }); }
      catch { requireValid(false, '压缩文件解压失败'); }
    } else requireValid(false, '不支持的压缩格式');
    requireValid(out.length <= MAX_ZIP_ENTRY, '压缩文件内单个文件过大', 413, 'TOO_LARGE');
    entries.set(name, out);
  }
  return entries;
}

function extractDocx(buffer) {
  const zip = readZip(buffer);
  const doc = zip.get('word/document.xml');
  requireValid(doc, 'DOCX 缺少正文文件');
  const xml = doc.toString('utf8');
  const paragraphs = [...xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((match) => {
    const inner = match[1]
      .replace(/<w:tab\b[^>]*\/>/g, '\t')
      .replace(/<w:br\b[^>]*\/>/g, '\n');
    return [...inner.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((t) => decodeEntities(t[1])).join('');
  });
  if (paragraphs.some((line) => line.trim())) return normalizeText(paragraphs.join('\n'));
  return '';
}

function extractPptx(buffer) {
  const zip = readZip(buffer);
  const slides = [...zip.keys()].filter((key) => /^ppt\/slides\/slide\d+\.xml$/.test(key))
    .sort((a, b) => Number(a.match(/slide(\d+)\.xml/)?.[1]) - Number(b.match(/slide(\d+)\.xml/)?.[1]));
  requireValid(slides.length > 0, 'PPTX 中没有幻灯片');
  const parts = slides.map((key, index) => {
    const xml = zip.get(key).toString('utf8');
    const paragraphs = [...xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)].map((match) =>
      [...match[1].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((t) => decodeEntities(t[1])).join('')
    );
    if (!paragraphs.some((line) => line.trim())) {
      paragraphs.push(...[...xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((t) => decodeEntities(t[1])));
    }
    return `--- 幻灯片 ${index + 1} ---\n` + paragraphs.filter((line) => line.trim()).join('\n');
  });
  return normalizeText(parts.join('\n\n'));
}

function extractXlsx(buffer) {
  const zip = readZip(buffer);
  const sharedXml = zip.get('xl/sharedStrings.xml')?.toString('utf8') ?? '';
  const shared = [...sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((item) =>
    [...item[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => decodeEntities(t[1])).join('')
  );
  const workbook = zip.get('xl/workbook.xml')?.toString('utf8') ?? '';
  const sheetNames = [...workbook.matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((match) => decodeEntities(match[1]));
  const sheets = [...zip.keys()].filter((key) => /^xl\/worksheets\/sheet\d+\.xml$/.test(key))
    .sort((a, b) => Number(a.match(/sheet(\d+)\.xml/)?.[1]) - Number(b.match(/sheet(\d+)\.xml/)?.[1]));
  requireValid(sheets.length > 0, 'XLSX 中没有工作表');
  const parts = sheets.map((key, index) => {
    const xml = zip.get(key).toString('utf8');
    const rows = [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
      const cells = [...row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)].map((cell) => {
        const attrs = cell[1];
        const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? '';
        const body = cell[2];
        if (type === 'inlineStr') {
          return [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => decodeEntities(t[1])).join('');
        }
        const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '';
        const value = decodeEntities(raw);
        if (type === 's') return shared[Number(value)] ?? '';
        return value;
      });
      return cells.join('\t');
    }).filter((line) => line.trim());
    return `--- ${sheetNames[index] ?? `工作表 ${index + 1}`} ---\n` + rows.join('\n');
  });
  return normalizeText(parts.join('\n\n'));
}

function pdfHexToUnicode(hex) {
  const clean = hex.replace(/[^0-9a-f]/gi, '');
  const bytes = [];
  for (let i = 0; i + 3 < clean.length; i += 4) {
    bytes.push(parseInt(clean.slice(i, i + 4), 16));
  }
  if (!bytes.length) return '';
  if (bytes.length === 1) return String.fromCharCode(bytes[0]);
  const buf = Buffer.from(bytes);
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buf.subarray(2));
  }
  try { return new TextDecoder('utf-16be').decode(buf); } catch { return buf.toString('latin1'); }
}

function parsePdfCmap(text) {
  const map = new Map();
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      map.set(pair[1].toUpperCase(), pdfHexToUnicode(pair[2]));
    }
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const line of block[1].split(/\r?\n/)) {
      const array = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]*)\]/.exec(line);
      if (array) {
        const start = parseInt(array[1], 16);
        const width = array[1].length;
        const targets = [...array[3].matchAll(/<([0-9a-fA-F]+)>/g)].map((m) => pdfHexToUnicode(m[1]));
        targets.forEach((value, i) => {
          if (map.size > 200000) return;
          map.set((start + i).toString(16).toUpperCase().padStart(width, '0'), value);
        });
        continue;
      }
      const range = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/.exec(line);
      if (!range) continue;
      const start = parseInt(range[1], 16);
      const end = parseInt(range[2], 16);
      const width = range[1].length;
      const base = parseInt(range[3], 16);
      const dstWidth = range[3].length;
      if (end < start || end - start > 65535) continue;
      for (let code = start; code <= end && map.size <= 200000; code++) {
        map.set(code.toString(16).toUpperCase().padStart(width, '0'),
          pdfHexToUnicode((base + code - start).toString(16).padStart(dstWidth, '0')));
      }
    }
  }
  return map;
}

function pdfUnescapeLiteral(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') { out += ch; continue; }
    const next = raw[++i];
    if (next === undefined) break;
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\r';
    else if (next === 't') out += '\t';
    else if (next === 'b') out += '\b';
    else if (next === 'f') out += '\f';
    else if (next === '(' || next === ')' || next === '\\') out += next;
    else if (next === '\r' || next === '\n') {
      if (next === '\r' && raw[i + 1] === '\n') i++;
    } else if (/[0-7]/.test(next)) {
      let oct = next;
      for (let j = 0; j < 2 && /[0-7]/.test(raw[i + 1] ?? ''); j++) oct += raw[++i];
      out += String.fromCharCode(parseInt(oct, 8) & 0xff);
    } else out += next;
  }
  return out;
}

function decodePdfHex(hex, cmap, codeWidths) {
  const clean = hex.replace(/[^0-9a-f]/gi, '').toUpperCase();
  if (!clean) return '';
  if (cmap.size && codeWidths.length) {
    let out = '';
    let i = 0;
    while (i < clean.length) {
      let matched = false;
      for (const width of codeWidths) {
        if (i + width > clean.length) continue;
        const key = clean.slice(i, i + width);
        if (cmap.has(key)) {
          out += cmap.get(key);
          i += width;
          matched = true;
          break;
        }
      }
      if (matched) continue;
      const width = Math.min(codeWidths[codeWidths.length - 1], clean.length - i);
      const code = parseInt(clean.slice(i, i + width), 16);
      if (code >= 32 && code < 0x7f) out += String.fromCharCode(code);
      i += width;
    }
    return out;
  }
  const bytes = [];
  for (let i = 0; i + 1 < clean.length; i += 2) bytes.push(parseInt(clean.slice(i, i + 2), 16));
  const buf = Buffer.from(bytes);
  return decodeTextBuffer(buf);
}

function extractPdf(buffer) {
  requireValid(buffer.subarray(0, 5).toString('latin1') === '%PDF-', '不是有效的 PDF 文件');
  const raw = buffer.toString('latin1');
  const streams = [];
  const cmap = new Map();
  const content = [];
  const streamRe = /stream\r?\n/g;
  let match;
  while ((match = streamRe.exec(raw))) {
    const start = match.index + match[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    const dict = raw.slice(Math.max(0, match.index - 1200), match.index);
    const slice = buffer.subarray(start, end);
    let bytes = slice;
    if (/\/FlateDecode\b/.test(dict)) {
      try { bytes = zlib.inflateSync(slice); } catch { bytes = slice; }
    } else if (/\/Filter\b/.test(dict) && !/\/FlateDecode\b/.test(dict)) {
      streamRe.lastIndex = end + 9;
      continue;
    }
    const text = bytes.toString('latin1');
    if (text.includes('begincmap')) {
      for (const [key, value] of parsePdfCmap(text)) if (!cmap.has(key)) cmap.set(key, value);
    } else if (/\b(?:Tj|TJ|Td|TD|Tm|T\*)\b/.test(text)) {
      content.push(text);
      streams.push(bytes.length);
    }
    streamRe.lastIndex = end + 9;
  }
  const widths = [...new Set([...cmap.keys()].map((key) => key.length))].sort((a, b) => b - a);
  const chunks = [];
  const tokenRe = /\/([^\s/<>\[\]()]+)\s+[-\d.]+\s+Tf|\(((?:\\.|[^\\)])*)\)\s*Tj|(<[0-9A-Fa-f\s]+>)\s*Tj|\[((?:\\.|[^\]])*)\]\s*TJ|(T\*|ET)|(?:Td|TD|Tm)/g;
  for (const stream of content) {
    for (const token of stream.matchAll(tokenRe)) {
      if (token[5]) { chunks.push('\n'); continue; }
      if (token[2] !== undefined) {
        chunks.push(pdfUnescapeLiteral(token[2]));
        continue;
      }
      if (token[3] !== undefined) {
        chunks.push(decodePdfHex(token[3], cmap, widths));
        continue;
      }
      if (token[4] !== undefined) {
        let piece = '';
        for (const part of token[4].matchAll(/\(((?:\\.|[^\\)])*)\)|(<[0-9A-Fa-f\s]+>)|(-?\d+(?:\.\d+)?)/g)) {
          if (part[1] !== undefined) piece += pdfUnescapeLiteral(part[1]);
          else if (part[2] !== undefined) piece += decodePdfHex(part[2], cmap, widths);
          else if (Number(part[3]) <= -180) piece += ' ';
        }
        chunks.push(piece);
      }
    }
    chunks.push('\n');
  }
  return normalizeText(chunks.join('').slice(0, 2_000_000));
}

function listSync({ root, path: rel = '', recursive = false, ext, sort = 'name', order = 'asc', limit, offset }) {
  const start = resolvePath(root, rel, { expect: 'dir', allowRoot: true });
  const extFilter = normalizeExtFilter(ext);
  const entries = [];
  const state = { count: 0, truncated: false };
  const walk = (dir, currentRel, depth) => {
    if (state.truncated || depth > 12) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (state.count >= MAX_LIST_ENTRIES) { state.truncated = true; return; }
      if (entry.name === '.trash' || entry.name.startsWith('.tmp-')) continue;
      const full = path.join(dir, entry.name);
      const info = fs.lstatSync(full);
      if (info.isSymbolicLink()) continue;
      const childRel = currentRel ? `${currentRel}/${entry.name}` : entry.name;
      const isDir = info.isDirectory();
      if (!isDir && extFilter && !extFilter.has(extOf(entry.name))) continue;
      if (isDir && extFilter) {
        if (recursive) walk(full, childRel, depth + 1);
        continue;
      }
      const mtimeMs = Math.round(info.mtimeMs);
      const ext = isDir ? '' : extOf(entry.name);
      entries.push({
        path: childRel, name: entry.name, type: isDir ? 'dir' : 'file',
        size: isDir ? 0 : info.size, mtimeMs, updatedAt: mtimeMs, ext,
        ...(isDir ? {} : metaFields(root, childRel))
      });
      state.count++;
      if (recursive && isDir) walk(full, childRel, depth + 1);
    }
  };
  walk(start.target, start.clean, 0);
  if (!Array.isArray(ext) && extFilter && !recursive) {
    // non-recursive filtering already applied above
  }
  const sortKey = ['name', 'mtime', 'size'].includes(String(sort)) ? String(sort) : 'name';
  const dir = String(order) === 'desc' ? -1 : 1;
  entries.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    if (sortKey === 'mtime') return (a.mtimeMs - b.mtimeMs) * dir;
    if (sortKey === 'size') return (a.size - b.size) * dir;
    return a.name.localeCompare(b.name) * dir;
  });
  const off = clampNumber(offset, 0, 0, 1_000_000, 'offset');
  const lim = clampNumber(limit, 200, 1, 1000, 'limit');
  return {
    path: start.clean, entries: entries.slice(off, off + lim), total: entries.length,
    offset: off, limit: lim, hasMore: off + lim < entries.length, truncated: state.truncated
  };
}

function statSync({ root, path: rel }) {
  const { target, clean, info } = resolvePath(root, rel, { expect: 'any' });
  if (info.isDirectory()) return { path: clean, type: 'dir', size: 0, mtimeMs: Math.round(info.mtimeMs) };
  requireValid(info.isFile(), '不支持的文件类型');
  requireValid(info.size <= MAX_EXTRACT_FILE_BYTES, '文件超过 64 MB，暂不支持统计哈希', 413, 'TOO_LARGE');
  const buffer = fs.readFileSync(target);
  const ext = extOf(clean);
  const text = (TEXT_EXTS.has(ext) || ['pdf', 'docx', 'pptx', 'xlsx'].includes(ext)) && !looksBinary(buffer)
    ? decodeTextBuffer(buffer) : null;
  return {
    path: clean, type: 'file', size: info.size, mtimeMs: Math.round(info.mtimeMs),
    updatedAt: Math.round(info.mtimeMs), ext, ...metaFields(root, clean),
    sha256: createHash('sha256').update(buffer).digest('hex'),
    ...(text !== null ? { lines: text.replace(/\r\n?/g, '\n').split('\n').length, chars: text.length } : {})
  };
}

function hashSync({ root, path: rel }) {
  const { target, clean, info } = resolvePath(root, rel, { expect: 'file' });
  requireValid(info.size <= MAX_EXTRACT_FILE_BYTES, '文件超过 64 MB，暂不支持计算哈希', 413, 'TOO_LARGE');
  const buffer = fs.readFileSync(target);
  return { path: clean, bytes: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex') };
}

function readSync({ root, path: rel, offset, limit, startLine, endLine, encoding: rawEncoding }) {
  const { target, clean, info } = resolvePath(root, rel, { expect: 'file' });
  requireValid(rawEncoding === undefined || rawEncoding === null || rawEncoding === '' || rawEncoding === 'base64',
    'encoding 只能是 base64');
  if (rawEncoding === 'base64') {
    requireValid(info.size <= MAX_READ_BYTES, '文件超过 32 MB，请使用 extract 提取或分块读取', 413, 'TOO_LARGE');
    const buffer = fs.readFileSync(target);
    const meta = readMeta(root, clean);
    return {
      path: clean, encoding: 'base64', base64: buffer.toString('base64'), bytes: buffer.length,
      mime: meta?.mime || defaultMime(clean) || 'application/octet-stream',
      ...metaFields(root, clean, meta)
    };
  }
  const ext = extOf(clean);
  requireValid(!BINARY_EXTS.has(ext), '该文件类型请使用 extract 提取文本');
  requireValid(info.size <= MAX_READ_BYTES, '文件超过 32 MB，请使用 extract 提取或分块读取', 413, 'TOO_LARGE');
  const buffer = fs.readFileSync(target);
  requireValid(!looksBinary(buffer), '该文件不是纯文本，请使用 extract 提取文本');
  const text = decodeTextBuffer(buffer).replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const totalLines = lines.length;
  const totalChars = text.length;
  if (startLine !== undefined || endLine !== undefined) {
    const start = clampNumber(startLine, 1, 1, totalLines, 'startLine');
    const end = clampNumber(endLine, Math.min(totalLines, start + 4999), start, totalLines, 'endLine');
    const content = lines.slice(start - 1, end).join('\n');
    const charOffset = lines.slice(0, start - 1).reduce((n, line) => n + line.length + 1, 0);
    const hasMore = end < totalLines;
    return {
      path: clean, content, startLine: start, endLine: end, totalLines, totalChars,
      offset: charOffset, nextOffset: charOffset + content.length, hasMore, nextStartLine: hasMore ? end + 1 : undefined, truncated: hasMore
    };
  }
  const off = clampNumber(offset, 0, 0, totalChars, 'offset');
  const lim = clampNumber(limit, 20000, 1, 200000, 'limit');
  const content = text.slice(off, off + lim);
  const before = text.slice(0, off);
  const start = before.split('\n').length;
  const end = (off + content.length ? text.slice(0, off + content.length) : before).split('\n').length;
  const hasMore = off + content.length < totalChars;
  return {
    path: clean, content, startLine: start, endLine: end, totalLines, totalChars,
    offset: off, nextOffset: off + content.length, hasMore, truncated: hasMore
  };
}

function searchSync({ root, query, path: rel = '', regex = false, caseSensitive = false, ext, limit, offset }) {
  requireValid(typeof query === 'string' && query.trim() && query.length <= 200, '请输入 1–200 字的搜索关键词');
  const start = resolvePath(root, rel, { expect: 'dir', allowRoot: true });
  const extFilter = normalizeExtFilter(ext);
  let matcher;
  if (regex === true) {
    let pattern;
    try { pattern = new RegExp(query, caseSensitive === true ? '' : 'i'); }
    catch { requireValid(false, '正则表达式无效'); }
    matcher = (line) => {
      const hit = pattern.exec(line);
      return hit ? hit.index : -1;
    };
  } else {
    const needle = caseSensitive === true ? query : query.toLowerCase();
    matcher = (line) => {
      const haystack = caseSensitive === true ? line : line.toLowerCase();
      return haystack.indexOf(needle);
    };
  }
  const off = clampNumber(offset, 0, 0, 100000, 'offset');
  const lim = clampNumber(limit, 20, 1, 100, 'limit');
  const hits = [];
  let scannedFiles = 0;
  let truncated = false;
  const visit = (dir, currentRel) => {
    if (truncated) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (truncated) return;
      if (entry.name === '.trash' || entry.name.startsWith('.tmp-')) continue;
      const full = path.join(dir, entry.name);
      const info = fs.lstatSync(full);
      if (info.isSymbolicLink()) continue;
      const childRel = currentRel ? `${currentRel}/${entry.name}` : entry.name;
      if (info.isDirectory()) { visit(full, childRel); continue; }
      if (!info.isFile()) continue;
      const extName = extOf(entry.name);
      if (extFilter && !extFilter.has(extName)) continue;
      if (scannedFiles >= MAX_SEARCH_FILES) { truncated = true; return; }
      if (BINARY_EXTS.has(extName) || info.size > MAX_SEARCH_FILE_BYTES) continue;
      scannedFiles++;
      const buffer = fs.readFileSync(full);
      if (looksBinary(buffer)) continue;
      const text = decodeTextBuffer(buffer).replace(/\r\n?/g, '\n');
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const index = matcher(lines[i]);
        if (index < 0) continue;
        if (hits.length === off + lim) { truncated = true; return; }
        hits.push({
          path: childRel, line: i + 1, column: index + 1,
          text: lines[i].trim().slice(0, 240)
        });
      }
    }
  };
  visit(start.target, start.clean);
  const page = hits.slice(off, off + lim);
  return {
    query, path: start.clean, hits: page, total: hits.length, offset: off, limit: lim,
    hasMore: hits.length > off + lim || truncated, scannedFiles, truncated
  };
}

function writeSync({ root, path: rel, content, encoding, mode: rawMode, overwrite, source: rawSource, mime: rawMime }) {
  requireValid(typeof content === 'string', '缺少写入内容');
  const enc = encoding === undefined || encoding === null || encoding === '' ? 'utf8' : String(encoding);
  requireValid(enc === 'utf8' || enc === 'base64', 'encoding 只能是 utf8 或 base64');
  requireValid(rawSource === undefined || rawSource === null || rawSource === '' ||
    rawSource === 'upload' || rawSource === 'generated', 'source 只能是 upload 或 generated');
  requireValid(validMime(rawMime), 'mime 无效');
  const isBase64 = enc === 'base64';
  requireValid(isBase64 || content.length <= MAX_WRITE_CHARS, '写入内容过大', 413, 'TOO_LARGE');
  const data = isBase64 ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
  requireValid(data.length <= MAX_WRITE_BYTES, '写入内容过大', 413, 'TOO_LARGE');
  const mode = rawMode === undefined || rawMode === null || rawMode === ''
    ? (overwrite === true ? 'overwrite' : 'create')
    : String(rawMode);
  requireValid(['create', 'overwrite', 'append'].includes(mode), 'mode 只能是 create、overwrite 或 append');
  const { target, clean, info } = resolvePath(root, rel, { createParent: true });
  requireValid(!info || info.isFile(), '目标不是文件');
  if (mode === 'create' && info) requireValid(false, '文件已存在，如需覆盖请使用 overwrite 或 mode=overwrite', 409, 'EXISTS');
  const previous = readMeta(root, clean);
  if (mode === 'append') {
    fs.appendFileSync(target, data);
  } else if (mode === 'overwrite' && info) {
    const tmp = path.join(path.dirname(target), '.tmp-' + randomUUID());
    try {
      fs.writeFileSync(tmp, data);
      fs.renameSync(tmp, target);
    } catch (error) {
      try { fs.rmSync(tmp, { force: true }); } catch { /* ignore cleanup failure */ }
      throw error;
    }
  } else {
    fs.writeFileSync(target, data, { flag: 'wx' });
  }
  const final = fs.statSync(target);
  const source = rawSource === 'upload' || rawSource === 'generated'
    ? rawSource : previous?.source === 'upload' ? 'upload' : 'generated';
  const mime = typeof rawMime === 'string' && rawMime
    ? rawMime : typeof previous?.mime === 'string' && previous.mime ? previous.mime : defaultMime(clean);
  writeMeta(root, clean, { source, ...(mime ? { mime } : {}), updatedAt: Math.round(final.mtimeMs) });
  return {
    path: clean, bytes: final.size, ...(isBase64 ? {} : { chars: content.length }),
    encoding: enc, mode, created: !info, updatedAt: Math.round(final.mtimeMs),
    ...metaFields(root, clean, { source, ...(mime ? { mime } : {}) })
  };
}

function copyTree(src, dest, overwrite, state) {
  const info = fs.lstatSync(src);
  requireValid(!info.isSymbolicLink(), '不支持链接路径');
  const existing = fs.lstatSync(dest, { throwIfNoEntry: false });
  requireValid(!existing?.isSymbolicLink(), '不支持链接路径');
  if (info.isFile()) {
    requireValid(!existing || existing.isFile(), '目标已存在且不是文件', 409, 'EXISTS');
    if (existing) requireValid(overwrite === true, '目标已存在，如需覆盖请传 overwrite: true', 409, 'EXISTS');
    fs.copyFileSync(src, dest);
    return;
  }
  requireValid(info.isDirectory(), '不支持的文件类型');
  requireValid(!existing || existing.isDirectory(), '目标已存在且不是目录', 409, 'EXISTS');
  if (existing) requireValid(overwrite === true, '目标目录已存在，如需合并请传 overwrite: true', 409, 'EXISTS');
  else fs.mkdirSync(dest);
  for (const name of fs.readdirSync(src)) {
    state.count++;
    requireValid(state.count <= MAX_COPY_ENTRIES, '文件数量过多', 413, 'TOO_LARGE');
    copyTree(path.join(src, name), path.join(dest, name), overwrite, state);
  }
}

function copySync({ root, path: rel, destination, overwrite }) {
  const src = resolvePath(root, rel, { expect: 'any' });
  requireValid(destination !== undefined, '缺少目标路径');
  const dest = resolvePath(root, destination, { createParent: true });
  requireValid(src.clean !== dest.clean, '源路径和目标路径不能相同');
  if (src.info.isDirectory()) requireValid(!dest.clean.startsWith(src.clean + '/'), '不能复制到自身子目录');
  copyTree(src.target, dest.target, overwrite === true, { count: 0 });
  if (src.info.isFile()) {
    const meta = readMeta(root, src.clean);
    if (meta) writeMeta(root, dest.clean, {
      source: meta.source === 'upload' ? 'upload' : 'generated',
      ...(meta.mime ? { mime: meta.mime } : {}), updatedAt: Date.now()
    });
  }
  return { from: src.clean, to: dest.clean, copied: true };
}

function moveSync({ root, path: rel, destination, overwrite }) {
  const src = resolvePath(root, rel, { expect: 'any' });
  requireValid(destination !== undefined, '缺少目标路径');
  const dest = resolvePath(root, destination, { createParent: true });
  requireValid(src.clean !== dest.clean, '源路径和目标路径不能相同');
  if (src.info.isDirectory()) {
    requireValid(!dest.clean.startsWith(src.clean + '/'), '不能移动到自身子目录');
    requireValid(!dest.info, '目标已存在，请换一个名称', 409, 'EXISTS');
  } else {
    requireValid(src.info.isFile(), '不支持的文件类型');
    requireValid(!dest.info || dest.info.isFile(), '目标已存在且不是文件', 409, 'EXISTS');
    if (dest.info) requireValid(overwrite === true, '目标已存在，如需覆盖请传 overwrite: true', 409, 'EXISTS');
  }
  try {
    fs.renameSync(src.target, dest.target);
  } catch (error) {
    if (error?.code !== 'EXDEV') throw error;
    copyTree(src.target, dest.target, overwrite === true, { count: 0 });
    fs.rmSync(src.target, { recursive: true, force: true });
  }
  if (src.info.isFile()) {
    const meta = readMeta(root, src.clean);
    if (meta) {
      writeMeta(root, dest.clean, {
        source: meta.source === 'upload' ? 'upload' : 'generated',
        ...(meta.mime ? { mime: meta.mime } : {}), updatedAt: Date.now()
      });
      removeMeta(root, src.clean);
    }
  }
  return { from: src.clean, to: dest.clean, moved: true };
}

function deleteSync({ root, path: rel }) {
  const { target, clean, base, info } = resolvePath(root, rel, { expect: 'any' });
  requireValid(clean, '不能删除根目录');
  const trashDir = path.join(base, '.trash');
  fs.mkdirSync(trashDir, { recursive: true });
  const trashName = Date.now() + '-' + randomUUID().slice(0, 8) + '-' + clean.split('/').pop();
  fs.renameSync(target, path.join(trashDir, trashName));
  if (info.isFile()) removeMeta(root, clean);
  const rows = fs.readdirSync(trashDir).sort();
  for (const old of rows.slice(0, Math.max(0, rows.length - 100))) {
    fs.rmSync(path.join(trashDir, old), { recursive: true, force: true });
  }
  return { path: clean, deleted: true, trash: '.trash/' + trashName };
}

function extractSync({ root, path: rel, offset, limit }) {
  const { target, clean, info } = resolvePath(root, rel, { expect: 'file' });
  requireValid(info.size <= MAX_EXTRACT_FILE_BYTES, '文件超过 64 MB，暂不支持提取', 413, 'TOO_LARGE');
  const format = extOf(clean);
  let text = '';
  if (format === 'pdf') {
    text = extractPdf(fs.readFileSync(target));
  } else if (format === 'docx') {
    text = extractDocx(fs.readFileSync(target));
  } else if (format === 'pptx') {
    text = extractPptx(fs.readFileSync(target));
  } else if (format === 'xlsx') {
    text = extractXlsx(fs.readFileSync(target));
  } else if (['html', 'htm', 'xhtml'].includes(format)) {
    const buffer = fs.readFileSync(target);
    requireValid(!looksBinary(buffer), '该网页文件不是纯文本');
    text = htmlToText(decodeTextBuffer(buffer));
  } else if (['csv', 'tsv', 'txt', 'text', 'md', 'markdown', 'json', 'xml', 'tex'].includes(format) || TEXT_EXTS.has(format)) {
    const buffer = fs.readFileSync(target);
    requireValid(!looksBinary(buffer), '该文件不是纯文本');
    text = decodeTextBuffer(buffer).replace(/\r\n?/g, '\n');
  } else {
    requireValid(false, '暂不支持提取该文件类型', 400, 'UNSUPPORTED');
  }
  text = text.trim();
  requireValid(text, format === 'pdf'
    ? 'PDF 未提取到可读文本（可能是扫描件或字体编码不支持）'
    : '未提取到可读文本', 422, 'NO_TEXT');
  const totalChars = text.length;
  const off = clampNumber(offset, 0, 0, totalChars, 'offset');
  const lim = clampNumber(limit, 40000, 1, 200000, 'limit');
  const content = text.slice(off, off + lim);
  const hasMore = off + content.length < totalChars;
  return {
    path: clean, format, text: content, content, totalChars,
    offset: off, nextOffset: off + content.length, hasMore, truncated: hasMore
  };
}

export const listWorkspace = (args = {}) => limited(() => listSync(args));
export const statWorkspace = (args = {}) => limited(() => statSync(args));
export const hashWorkspace = (args = {}) => limited(() => hashSync(args));
export const readWorkspace = (args = {}) => limited(() => {
  if (args.optional !== true) return readSync(args);
  try {
    return readSync(args);
  } catch (error) {
    if (error?.status === 404) return null;
    throw error;
  }
});
export const searchWorkspace = (args = {}) => limited(() => searchSync(args));
export const writeWorkspace = (args = {}) => limited(() => writeSync(args));
export const copyWorkspace = (args = {}) => limited(() => copySync(args));
export const moveWorkspace = (args = {}) => limited(() => moveSync(args));
export const deleteWorkspace = (args = {}) => limited(() => {
  if (args.optional !== true) return deleteSync(args);
  try {
    return deleteSync(args);
  } catch (error) {
    if (error?.status === 404) return { path: typeof args.path === 'string' ? args.path : '', deleted: false };
    throw error;
  }
});
export const extractWorkspace = (args = {}) => limited(() => extractSync(args));

export const fileToolsInfo = {
  name: 'file-tools',
  version: 2,
  capabilities: ['pdf', 'list', 'stat', 'hash', 'read', 'search', 'write', 'copy', 'move', 'delete', 'extract', 'binary', 'metadata'],
  workspace: 'files',
  encodings: ['utf8', 'base64'],
  metadata: ['source', 'mime', 'kind', 'updatedAt'],
  limits: {
    readBytes: MAX_READ_BYTES,
    writeChars: MAX_WRITE_CHARS,
    writeBytes: MAX_WRITE_BYTES,
    extractBytes: MAX_EXTRACT_FILE_BYTES,
    concurrency: MAX_CONCURRENT,
    timeoutMs: FILE_TIMEOUT_MS
  },
  platform: os.platform()
};