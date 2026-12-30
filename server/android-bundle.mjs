import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import packs from './packs.json' with { type: 'json' };

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.sig': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.pdf': 'application/pdf',
  '.onnx': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.data': 'application/octet-stream',
  '.gz': 'application/gzip',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json; charset=utf-8'
};

const TTS_JOE_FILES = new Set([
  'en_US-joe-medium.onnx',
  'en_US-joe-medium.onnx.json',
  'MODEL_CARD-joe.txt'
]);
const PRONUNCIATION_FILES = new Set(
  (packs['pronunciation-en']?.files ?? []).map((file) => file.name)
);
const SENSEVOICE_FILES = new Set(
  (packs['asr-sensevoice']?.files ?? []).map((file) => file.name)
);

const etagCache = new Map();

function sendError(res, status, error) {
  if (res.destroyed || res.writableEnded) return;
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ ok: false, error }));
}

function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function validateRelativePath(raw, { allowNested = true } = {}) {
  if (typeof raw !== 'string' || !raw || raw.length > 2048) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (
    !decoded ||
    decoded.startsWith('/') ||
    decoded.includes('\\') ||
    decoded.includes('\0') ||
    /[<>:"|?*\x00-\x1f]/.test(decoded)
  ) {
    return null;
  }
  const parts = decoded.split('/');
  if (!allowNested && parts.length !== 1) return null;
  for (const part of parts) {
    if (!part || part === '.' || part === '..') return null;
    if (/[. ]$/.test(part)) return null;
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)) return null;
  }
  return { decoded, parts };
}

/**
 * Resolve a file strictly inside `root`:
 * - rejects symlinks at every path component,
 * - verifies the resolved real path stays inside the real root,
 * - returns `missing`/`forbidden` flags instead of leaking absolute paths.
 */
function resolveContainedFile(root, parts) {
  if (!isDirectory(root)) return { missing: true };
  let rootReal;
  try {
    rootReal = fs.realpathSync(root);
  } catch {
    return { missing: true };
  }
  let current = rootReal;
  for (const part of parts) {
    current = path.join(current, part);
    let stat;
    try {
      stat = fs.lstatSync(current);
    } catch {
      return { missing: true };
    }
    if (stat.isSymbolicLink()) return { forbidden: true };
  }
  let real;
  try {
    real = fs.realpathSync(current);
  } catch {
    return { missing: true };
  }
  const relative = path.relative(rootReal, real);
  if (!relative || relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) {
    return { forbidden: true };
  }
  try {
    if (!fs.statSync(real).isFile()) return { missing: true };
  } catch {
    return { missing: true };
  }
  return { file: real };
}

async function etagFor(file, stat) {
  const key = `${file}:${stat.size}:${stat.mtimeMs}`;
  const cached = etagCache.get(key);
  if (cached) return cached;
  const digest = createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => digest.update(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  const etag = `"${digest.digest('hex')}"`;
  if (etagCache.size > 512) etagCache.clear();
  etagCache.set(key, etag);
  return etag;
}

function etagMatches(header, etag) {
  if (typeof header !== 'string' || !header.trim()) return false;
  return header
    .split(',')
    .map((part) => part.trim())
    .some((part) => part === '*' || part === etag || part.replace(/^W\//, '') === etag);
}

function parseRange(header, size) {
  if (typeof header !== 'string' || !header.trim()) return null;
  if (size <= 0) return false;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return false;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return false;
  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return false;
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(rawStart);
  if (!Number.isSafeInteger(start) || start < 0 || start >= size) return false;
  const end = rawEnd === '' ? size - 1 : Math.min(size - 1, Number(rawEnd));
  if (!Number.isSafeInteger(end) || end < start) return false;
  return { start, end };
}

async function sendFile(req, res, file, { cacheControl }) {
  let stat;
  try {
    stat = await fs.promises.stat(file);
  } catch {
    return sendError(res, 404, 'NOT_FOUND');
  }
  if (!stat.isFile()) return sendError(res, 404, 'NOT_FOUND');
  const etag = await etagFor(file, stat);
  res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Vary', 'Authorization');
  if (etagMatches(req.headers['if-none-match'], etag)) {
    res.statusCode = 304;
    return res.end();
  }
  const range = parseRange(req.headers.range, stat.size);
  if (range === false) {
    res.statusCode = 416;
    res.setHeader('Content-Range', `bytes */${stat.size}`);
    return res.end();
  }
  if (range) {
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${stat.size}`);
    res.setHeader('Content-Length', String(range.end - range.start + 1));
    const stream = fs.createReadStream(file, { start: range.start, end: range.end });
    res.on('close', () => stream.destroy());
    return stream.on('error', () => res.destroy()).pipe(res);
  }
  res.statusCode = 200;
  res.setHeader('Content-Length', String(stat.size));
  const stream = fs.createReadStream(file);
  res.on('close', () => stream.destroy());
  return stream.on('error', () => res.destroy()).pipe(res);
}

export function createAndroidBundle({ dataRoot, appRoot, baseDir } = {}) {
  const resolvedDataRoot = path.resolve(dataRoot ?? process.cwd());
  const resolvedAppRoot = appRoot ? path.resolve(appRoot) : null;
  const resolvedModuleDir = baseDir ? path.resolve(baseDir) : moduleDir;

  // Resolution order: explicit env override > dataDir/android-bundle > repo dist-android (direct or Tauri Dev sidecar).
  function resolveBundleRoot() {
    const envDir = process.env.LO_ANDROID_BUNDLE_DIR;
    if (typeof envDir === 'string' && envDir.trim()) return path.resolve(envDir.trim());
    const dataCandidate = path.join(resolvedDataRoot, 'android-bundle');
    if (isDirectory(dataCandidate)) return dataCandidate;
    const repoCandidates = [
      path.resolve(resolvedModuleDir, '..', 'dist-android'),
      path.resolve(resolvedModuleDir, '..', '..', '..', 'dist-android'),
      path.resolve(resolvedModuleDir, '..', '..', '..', '..', 'dist-android'),
      path.resolve(process.cwd(), 'dist-android'),
      path.resolve(process.cwd(), '..', 'dist-android')
    ];
    for (const dir of repoCandidates) {
      if (isDirectory(dir)) return dir;
    }
    return repoCandidates[0];
  }

  function readyBundleRoot() {
    const root = resolveBundleRoot();
    if (!isDirectory(root)) return null;
    const manifest = resolveContainedFile(root, ['manifest.json']);
    return manifest.file ? root : null;
  }

  function ttsJoeDirs() {
    const dirs = [];
    const envPublic = process.env.LO_PUBLIC_DIR;
    if (typeof envPublic === 'string' && envPublic.trim()) {
      dirs.push(path.resolve(envPublic.trim(), 'tts'));
    }
    if (resolvedAppRoot) dirs.push(path.join(resolvedAppRoot, 'tts'));
    dirs.push(path.join(resolvedDataRoot, 'public', 'tts'));
    dirs.push(path.resolve(moduleDir, '..', 'public', 'tts'));
    dirs.push(path.resolve(moduleDir, '..', 'dist', 'tts'));
    dirs.push(path.resolve(process.cwd(), 'public', 'tts'));
    dirs.push(path.resolve(process.cwd(), 'dist', 'tts'));
    return [...new Set(dirs)];
  }

  const packConfigs = {
    'tts-joe': {
      files: TTS_JOE_FILES,
      dirs: ttsJoeDirs,
      cacheControl: 'private, max-age=3600'
    },
    'pronunciation-en': {
      files: PRONUNCIATION_FILES,
      dirs: () => [path.join(resolvedDataRoot, 'models', 'pronunciation-en')],
      cacheControl: 'private, max-age=3600'
    },
    'sensevoice-small-int8': {
      files: SENSEVOICE_FILES,
      dirs: () => [
        path.join(resolvedDataRoot, 'models', 'sensevoice-small-int8'),
        path.join(resolvedDataRoot, 'models', 'asr-sensevoice')
      ],
      cacheControl: 'private, max-age=3600'
    }
  };

  async function handleBundle(req, res, rest) {
    if (rest === 'manifest.json') {
      const root = readyBundleRoot();
      if (!root) return sendError(res, 404, 'BUNDLE_NOT_READY');
      const resolved = resolveContainedFile(root, ['manifest.json']);
      if (!resolved.file) {
        return sendError(res, 404, resolved.forbidden ? 'FORBIDDEN' : 'BUNDLE_NOT_READY');
      }
      // 没有签名文件的清单无法通过安卓端验签，不下发半成品更新（例如本地未签名重建）。
      const signature = resolveContainedFile(root, ['manifest.sig']);
      if (!signature.file) return sendError(res, 404, 'BUNDLE_UNSIGNED');
      return sendFile(req, res, resolved.file, { cacheControl: 'private, no-cache' });
    }
    if (rest === 'manifest.sig') {
      const root = readyBundleRoot();
      if (!root) return sendError(res, 404, 'BUNDLE_NOT_READY');
      const resolved = resolveContainedFile(root, ['manifest.sig']);
      if (resolved.file) {
        return sendFile(req, res, resolved.file, { cacheControl: 'private, no-cache' });
      }
      return sendError(res, resolved.forbidden ? 403 : 404, resolved.forbidden ? 'FORBIDDEN' : 'NOT_FOUND');
    }
    if (rest.startsWith('files/')) {
      const validated = validateRelativePath(rest.slice('files/'.length), { allowNested: true });
      if (!validated) return sendError(res, 400, 'INVALID_PATH');
      const root = readyBundleRoot();
      if (!root) return sendError(res, 404, 'BUNDLE_NOT_READY');
      const resolved = resolveContainedFile(root, validated.parts);
      if (resolved.file) {
        return sendFile(req, res, resolved.file, { cacheControl: 'private, max-age=300' });
      }
      return sendError(res, resolved.forbidden ? 403 : 404, resolved.forbidden ? 'FORBIDDEN' : 'NOT_FOUND');
    }
    return sendError(res, 404, 'NOT_FOUND');
  }

  async function handlePack(req, res, rest) {
    const slash = rest.indexOf('/');
    if (slash <= 0 || slash !== rest.lastIndexOf('/')) {
      return sendError(res, 400, 'INVALID_PATH');
    }
    let packId;
    let file;
    try {
      packId = decodeURIComponent(rest.slice(0, slash));
      file = decodeURIComponent(rest.slice(slash + 1));
    } catch {
      return sendError(res, 400, 'INVALID_PATH');
    }
    const config = Object.hasOwn(packConfigs, packId) ? packConfigs[packId] : null;
    if (!config) return sendError(res, 403, 'FORBIDDEN');
    const validated = validateRelativePath(rest.slice(slash + 1), { allowNested: false });
    if (!validated) return sendError(res, 400, 'INVALID_PATH');
    if (!config.files.has(file)) return sendError(res, 404, 'NOT_FOUND');

    for (const dir of config.dirs()) {
      const resolved = resolveContainedFile(dir, validated.parts);
      if (resolved.file) {
        return sendFile(req, res, resolved.file, { cacheControl: config.cacheControl });
      }
      if (resolved.forbidden) return sendError(res, 403, 'FORBIDDEN');
    }
    return sendError(res, 404, 'NOT_FOUND');
  }

  async function handle(req, res, endpoint) {
    try {
      if (req.method !== 'GET') return sendError(res, 405, 'METHOD_NOT_ALLOWED');
      if (endpoint.startsWith('/companion/android-bundle/')) {
        return await handleBundle(req, res, endpoint.slice('/companion/android-bundle/'.length));
      }
      if (endpoint.startsWith('/companion/packs/')) {
        return await handlePack(req, res, endpoint.slice('/companion/packs/'.length));
      }
      return sendError(res, 404, 'NOT_FOUND');
    } catch {
      return sendError(res, 500, 'INTERNAL');
    }
  }

  return { handle, resolveBundleRoot };
}
