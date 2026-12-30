#!/usr/bin/env node
/**
 * Android v2 轻资产准备（由 scripts/build-android-bundle.mjs 调用，也可单独运行）：
 * 1. Ice 3 形象 + 6 核心动作（idle/listen/think/talk/nod/jump）裁压至 160px 宽 WebP/PNG；
 * 2. public/dict 打包为紧凑单文件 gzip（base.tsv.gz.bin / ext.json.gz.bin / ranked.txt.gz.bin；
 *    后缀不能以 .gz 结尾，否则 AAPT2 打包 APK 时会自动解压并去掉 .gz，导致前端 gzip 解压失败）；
 * 3. 仅复制中文（简/繁）与英文必要 PDF CMap，排除韩/日冷僻字库与 ort-wasm。
 *
 * 路径约定与 src/mobile/components/IceFloatingOrb.svelte 一致：
 *   ./ice/ice-avatar.png  基础形象
 *   ./ice/academy.webp    阅读/课程形象
 *   ./ice/listen.webp     英语形象
 *   ./ice/motion/<mood>.webp  6 个动作
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

export const ICE_TARGET_WIDTH = 160;
export const ICE_AVATAR_SIZE = 192;
export const SKY_TARGET_WIDTH = 960;
export const SKY_BACKDROPS = [
  { id: 'day', source: 'images/air-sky-day.jpg', output: 'sky/day.webp' },
  { id: 'dawn', source: 'images/air-sky-sunrise.jpg', output: 'sky/dawn.webp' },
  { id: 'noon', source: 'images/air-sky-noon.jpg', output: 'sky/noon.webp' },
  { id: 'sunset', source: 'images/air-sky-sunset.jpg', output: 'sky/sunset.webp' }
];
export const ICE_SKINS = [
  { id: 'base', source: 'ice/skins/cloud.webp', output: 'ice/ice-avatar.png', format: 'png', portraitCropRatio: 0.72 },
  { id: 'reading', source: 'ice/skins/academy.webp', output: 'ice/academy.webp', format: 'webp', portraitCropRatio: 0.72 },
  { id: 'english', source: 'ice/skins/listen.webp', output: 'ice/listen.webp', format: 'webp', portraitCropRatio: 0.72 }
];
export const ICE_MOTIONS = ['idle', 'listen', 'think', 'talk', 'nod', 'jump'];
export const ICE_MOTION_FILES = ICE_MOTIONS.map((mood) => ({
  id: mood,
  source: `ice/motion/${mood}.webp`,
  output: `ice/motion/${mood}.webp`,
  format: 'webp'
}));

/** 仅保留中文（简/繁）与英文基础 PDF CMap，排除韩/日冷僻编码。 */
export const PDF_CMAP_PATTERNS = [
  /^(H|V|Roman|WP-Symbol)\.bcmap$/,
  /^(GB-EUC|GB-H|GB-V|GBK-EUC|GBK2K|GBpc-EUC|GBT-EUC|GBT-H|GBT-V)-[HV]\.bcmap$/,
  /^UniGB-(UCS2|UTF16)-[HV]\.bcmap$/,
  /^B5-[HV]\.bcmap$/,
  /^UniCNS-UCS2-[HV]\.bcmap$/,
  /^LICENSE$/
];

/** 无 sharp/ffmpeg/cwebp 时可原样拷贝的最大单文件体积（超出则跳过并记录告警）。 */
const FALLBACK_COPY_LIMIT_BYTES = 200 * 1024;

export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function loadSharp() {
  try {
    const require = createRequire(import.meta.url);
    return require('sharp');
  } catch {
    return null;
  }
}

function hasCommand(command) {
  try {
    const result = spawnSync(command, ['-version'], { stdio: 'ignore', windowsHide: true });
    return !result.error;
  } catch {
    return false;
  }
}

function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
}

function cleanDir(dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
}

function walkFiles(dir, base = dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkFiles(full, base));
    else if (st.isFile()) out.push(relative(base, full).replaceAll('\\', '/'));
  }
  return out;
}

async function compressWithSharp(
  sharp,
  src,
  dest,
  { format, width, portraitCropRatio, effort = 4, quality = 78 }
) {
  ensureDir(dirname(dest));
  const meta = await sharp(src, { animated: true }).metadata();
  const animated = (meta.pages ?? 1) > 1;
  let pipeline = sharp(src, { animated });

  // 统一裁切「头部 + 上半身」到正方形透明头像画布（底部齐边、顶留呼吸），确保 3 套皮肤在圆形悬浮球内位置与比例完全一致
  if (portraitCropRatio && !animated && meta.width && meta.height) {
    const cropHeight = Math.max(1, Math.min(meta.height, Math.round(meta.height * portraitCropRatio)));
    const innerSize = ICE_AVATAR_SIZE - 8;
    const croppedBuf = await pipeline
      .extract({ left: 0, top: 0, width: meta.width, height: cropHeight })
      .resize({
        width: innerSize,
        height: innerSize,
        fit: 'contain',
        position: 'south',
        background: { r: 0, g: 0, b: 0, alpha: 0 }
      })
      .png()
      .toBuffer();

    pipeline = sharp({
      create: {
        width: ICE_AVATAR_SIZE,
        height: ICE_AVATAR_SIZE,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 }
      }
    }).composite([{ input: croppedBuf, left: 4, top: 8 }]);
  } else {
    pipeline = pipeline.resize({ width, withoutEnlargement: true });
  }

  if (format === 'png') {
    await pipeline.png({ compressionLevel: 9, palette: true, quality: 82, effort: 7 }).toFile(dest);
  } else {
    await pipeline.webp({ quality, effort, smartSubsample: true }).toFile(dest);
  }
  return { tool: 'sharp', width: meta.width ?? width, animated };
}

function compressWithFfmpeg(src, dest, format) {
  ensureDir(dirname(dest));
  const scale = `scale=${ICE_TARGET_WIDTH}:-1:flags=lanczos`;
  const args = format === 'png'
    ? ['-y', '-loglevel', 'error', '-i', src, '-vf', scale, dest]
    : ['-y', '-loglevel', 'error', '-i', src, '-vf', scale, '-c:v', 'libwebp', '-preset', 'picture', '-quality', '72', '-loop', '0', '-an', dest];
  const res = spawnSync('ffmpeg', args, { stdio: 'ignore', windowsHide: true });
  if (res.error || res.status !== 0 || !existsSync(dest)) return null;
  return { tool: 'ffmpeg' };
}

function compressWithCwebp(src, dest, format) {
  if (format !== 'webp') return null;
  ensureDir(dirname(dest));
  const res = spawnSync('cwebp', ['-quiet', '-q', '72', '-resize', String(ICE_TARGET_WIDTH), '0', src, '-o', dest], {
    stdio: 'ignore',
    windowsHide: true
  });
  if (res.error || res.status !== 0 || !existsSync(dest)) return null;
  return { tool: 'cwebp' };
}

async function prepareIceAssets({ root, outDir, log, warnings, report }) {
  const iceRoot = join(outDir, 'ice');
  cleanDir(iceRoot);
  const sharp = loadSharp();
  const hasFfmpeg = !sharp && hasCommand('ffmpeg');
  const hasCwebp = !sharp && !hasFfmpeg && hasCommand('cwebp');

  const files = [];
  for (const item of [...ICE_SKINS, ...ICE_MOTION_FILES]) {
    const src = join(root, 'public', item.source);
    const dest = join(outDir, item.output);
    if (!existsSync(src)) {
      warnings.push(`缺少 Ice 资源: public/${item.source}`);
      continue;
    }
    let result = null;
    try {
      if (sharp) {
        result = await compressWithSharp(sharp, src, dest, {
          format: item.format,
          width: ICE_TARGET_WIDTH,
          portraitCropRatio: 'portraitCropRatio' in item ? item.portraitCropRatio : undefined
        });
      }
      else if (hasFfmpeg) result = compressWithFfmpeg(src, dest, item.format);
      else if (hasCwebp) result = compressWithCwebp(src, dest, item.format);
    } catch (error) {
      warnings.push(`压缩 ${item.source} 失败（${error instanceof Error ? error.message : String(error)}）`);
      result = null;
    }
    if (!result) {
      const size = statSync(src).size;
      if (size <= FALLBACK_COPY_LIMIT_BYTES) {
        ensureDir(dirname(dest));
        copyFileSync(src, dest);
        result = { tool: 'copy' };
      } else {
        warnings.push(`未找到 sharp/ffmpeg/cwebp，跳过较大 Ice 资源 public/${item.source}（${size} B）`);
        continue;
      }
    }
    const outSize = statSync(dest).size;
    files.push({ path: item.output, bytes: outSize, source: `public/${item.source}`, tool: result.tool });
  }
  const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
  report.ice = { width: ICE_TARGET_WIDTH, files, bytes };
  log(`[android-assets] Ice: ${files.length} 文件，${(bytes / 1024).toFixed(1)} KB（工具：${sharp ? 'sharp' : hasFfmpeg ? 'ffmpeg' : hasCwebp ? 'cwebp' : 'copy'}）`);
  return report.ice;
}

function gzipFile(content) {
  return gzipSync(typeof content === 'string' ? Buffer.from(content, 'utf8') : content, { level: 9 });
}

function writePackedFile(outDir, relPath, rawBuffer, reportFiles) {
  const gz = gzipFile(rawBuffer);
  const dest = join(outDir, relPath);
  ensureDir(dirname(dest));
  writeFileSync(dest, gz);
  reportFiles.push({
    path: relPath.replaceAll('\\', '/'),
    rawBytes: rawBuffer.length,
    gzBytes: gz.length,
    rawSha256: sha256Hex(rawBuffer),
    gzSha256: sha256Hex(gz)
  });
  return gz.length;
}

function prepareDictPack({ root, outDir, log, warnings, report }) {
  const sourceDir = join(root, 'public', 'dict');
  const packDir = join(outDir, 'dict-pack');
  cleanDir(packDir);
  if (!existsSync(sourceDir)) {
    warnings.push('缺少 public/dict，跳过离线词典包');
    report.dict = { files: [], bytes: 0 };
    return report.dict;
  }

  const metaPath = join(sourceDir, 'meta.json');
  const sourceMeta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, 'utf8')) : {};

  // 1) 基础词典：合并 26 个分片，剥离大体积英文释义（enSenses）与可由折叠表还原的 extraForms，
  //    压缩为紧凑 TSV 单文件 gzip（比同内容 JSON 小约 350 KB）：
  //      第 1 行 #LO-DICT-BASE-V1
  //      第 2 行 #tags<TAB>cet4,cet6,...（考试标签位掩码顺序）
  //      第 3 行 #pos<TAB>abbr.,adj.,...（词性表）
  //      #F 之后为 `词形<TAB>原形` 折叠表；#E 之后为
  //      `词<TAB>音标<TAB>标签掩码<TAB>flags<TAB>释义组`（释义组 \x1e 分隔，词性索引与释义 \x1f 分隔）
  const entries = {};
  const folded = {};
  const tagSet = new Set();
  const posSet = new Set();
  for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
    const shardPath = join(sourceDir, `${letter}.json`);
    if (!existsSync(shardPath)) {
      warnings.push(`缺少词典分片 public/dict/${letter}.json`);
      continue;
    }
    const shard = JSON.parse(readFileSync(shardPath, 'utf8'));
    if (!shard || typeof shard !== 'object') continue;
    for (const [word, entry] of Object.entries(shard.e ?? {})) {
      entries[word] = entry;
      for (const tag of entry[2] ?? []) tagSet.add(tag);
      for (const sense of entry[1] ?? []) if (Array.isArray(sense) && sense[0]) posSet.add(sense[0]);
    }
    for (const [form, lemma] of Object.entries(shard.f ?? {})) folded[form] = lemma;
  }
  const tagList = [...tagSet].sort();
  const posList = [...posSet].sort();
  const tagIndex = new Map(tagList.map((tag, index) => [tag, index]));
  const posIndex = new Map(posList.map((pos, index) => [pos, index]));
  const baseLines = [
    '#LO-DICT-BASE-V1',
    `#tags\t${tagList.join(',')}`,
    `#pos\t${posList.join(',')}`,
    '#F'
  ];
  for (const [form, lemma] of Object.entries(folded).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    baseLines.push(`${form}\t${lemma}`);
  }
  baseLines.push('#E');
  let baseEntries = 0;
  for (const [word, entry] of Object.entries(entries).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const mask = (entry[2] ?? []).reduce((value, tag) => value | (1 << (tagIndex.get(tag) ?? 0)), 0);
    const senses = (entry[1] ?? []).map((sense) => {
      if (Array.isArray(sense)) return sense[0] ? `${posIndex.get(sense[0]) ?? sense[0]}\x1f${sense[1]}` : sense[1];
      return String(sense);
    }).join('\x1e');
    baseLines.push(`${word}\t${entry[0] ?? ''}\t${mask}\t${entry[3] ?? 0}\t${senses}`);
    baseEntries++;
  }
  const basePayload = baseLines.join('\n');
  const packed = [];
  const dictFiles = [];
  // AAPT2 会把以 .gz 结尾的 assets 自动解压并去掉后缀，因此保持 gzip 原字节需用非 .gz 后缀。
  const DICT_BASE_FILE = 'base.tsv.gz.bin';
  const DICT_EXT_FILE = 'ext.json.gz.bin';
  writePackedFile(outDir, `dict-pack/${DICT_BASE_FILE}`, Buffer.from(basePayload, 'utf8'), packed);
  dictFiles.push(`dict-pack/${DICT_BASE_FILE}`);

  // 2) 扩展词典（考研/四六级等补充词条），合并为单文件 gzip。
  const extDir = join(sourceDir, 'ext');
  let extEntries = 0;
  let extVersion = '';
  if (existsSync(extDir)) {
    const extMetaPath = join(extDir, 'meta.json');
    const extMeta = existsSync(extMetaPath) ? JSON.parse(readFileSync(extMetaPath, 'utf8')) : {};
    extVersion = typeof extMeta.version === 'string' ? extMeta.version : '';
    const merged = {};
    for (const name of readdirSync(extDir).sort()) {
      if (!/^[a-z]\.json$/.test(name)) continue;
      const shard = JSON.parse(readFileSync(join(extDir, name), 'utf8'));
      for (const [word, entry] of Object.entries(shard)) {
        merged[word] = entry;
        extEntries++;
      }
    }
    const extPayload = JSON.stringify({ version: extVersion, entries: merged });
    writePackedFile(outDir, `dict-pack/${DICT_EXT_FILE}`, Buffer.from(extPayload, 'utf8'), packed);
    dictFiles.push(`dict-pack/${DICT_EXT_FILE}`);
  }

  // 3) 排名索引（词表浏览与形近词分组）。
  const rankedPath = join(sourceDir, 'ranked.txt');
  if (existsSync(rankedPath)) {
    writePackedFile(outDir, 'dict-pack/ranked.txt.gz.bin', readFileSync(rankedPath), packed);
    dictFiles.push('dict-pack/ranked.txt.gz.bin');
  }

  // 4) 许可证与包清单。
  const licensePath = join(sourceDir, 'LICENSE-ECDICT.txt');
  if (existsSync(licensePath)) {
    copyFileSync(licensePath, join(packDir, 'LICENSE-ECDICT.txt'));
    dictFiles.push('dict-pack/LICENSE-ECDICT.txt');
  }
  const packMeta = {
    format: 'lo-dict-pack',
    version: 1,
    encoding: 'gzip',
    entryCount: baseEntries,
    extEntryCount: extEntries,
    extVersion,
    basePack: {
      path: DICT_BASE_FILE,
      encoding: 'tsv-v1',
      columns: ['word', 'phonetic', 'tagMask', 'flags', 'senses'],
      tags: tagList,
      pos: posList,
      senseGroupSeparator: '\u001e',
      posSeparator: '\u001f',
      foldedSection: '#F'
    },
    strippedFields: ['enSenses', 'extraForms'],
    source: sourceMeta.source ?? '',
    licence: sourceMeta.licence ?? 'MIT',
    licenceFile: 'LICENSE-ECDICT.txt',
    files: packed
  };
  const metaBytes = Buffer.from(JSON.stringify(packMeta, null, 2), 'utf8');
  writeFileSync(join(packDir, 'meta.json'), metaBytes);
  dictFiles.push('dict-pack/meta.json');

  const all = walkFiles(packDir, outDir);
  const bytes = all.reduce((sum, rel) => sum + statSync(join(outDir, rel)).size, 0);
  report.dict = {
    files: all.map((rel) => ({ path: rel, bytes: statSync(join(outDir, rel)).size })),
    bytes,
    entryCount: baseEntries,
    extEntryCount: extEntries
  };
  log(`[android-assets] 词典包: ${all.length} 文件，${(bytes / 1024).toFixed(0)} KB（基础 ${baseEntries} 词 / 扩展 ${extEntries} 词）`);
  return report.dict;
}

function preparePdfCmaps({ root, outDir, log, warnings, report }) {
  const candidates = [
    join(root, 'node_modules', 'pdfjs-dist', 'cmaps'),
    join(root, 'public', 'pdfjs', 'cmaps')
  ];
  const sourceDir = candidates.find((dir) => existsSync(dir));
  const destRoot = join(outDir, 'pdfjs', 'cmaps');
  cleanDir(destRoot);
  if (!sourceDir) {
    warnings.push('未找到 pdfjs-dist/cmaps，跳过 PDF CMap');
    report.pdfjs = { files: [], bytes: 0 };
    return report.pdfjs;
  }
  const files = [];
  for (const name of readdirSync(sourceDir).sort()) {
    if (!PDF_CMAP_PATTERNS.some((pattern) => pattern.test(name))) continue;
    const src = join(sourceDir, name);
    if (!statSync(src).isFile()) continue;
    const dest = join(destRoot, name);
    copyFileSync(src, dest);
    files.push({ path: `pdfjs/cmaps/${name}`, bytes: statSync(dest).size });
  }
  const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
  report.pdfjs = { files, bytes };
  log(`[android-assets] PDF CMap: ${files.length} 文件，${(bytes / 1024).toFixed(1)} KB`);
  return report.pdfjs;
}

async function prepareSkyAssets({ root, outDir, log, warnings, report }) {
  const skyDestRoot = join(outDir, 'sky');
  cleanDir(skyDestRoot);
  const sharp = loadSharp();
  const hasFfmpeg = sharp ? false : hasCommand('ffmpeg');
  const files = [];
  for (const item of SKY_BACKDROPS) {
    const src = join(root, 'public', item.source);
    const dest = join(outDir, item.output);
    if (!existsSync(src)) {
      warnings.push(`缺少晴空背景源图: public/${item.source}`);
      continue;
    }
    if (sharp) {
      ensureDir(dirname(dest));
      await sharp(src)
        .resize({ width: SKY_TARGET_WIDTH, withoutEnlargement: true })
        .webp({ quality: 72, effort: 5, smartSubsample: true })
        .toFile(dest);
    } else if (hasFfmpeg) {
      compressWithFfmpeg(src, dest, 'webp');
    } else {
      continue;
    }
    files.push({ id: item.id, path: item.output, bytes: statSync(dest).size });
  }
  const bytes = files.reduce((sum, f) => sum + f.bytes, 0);
  report.sky = { files, bytes };
  log(`[android-assets] 晴空云海背景: ${files.length} 文件，${(bytes / 1024).toFixed(1)} KB`);
  return report.sky;
}

function prepareBrandIcon({ root, outDir, log, warnings, report }) {
  const src = join(root, 'public', 'favicon.svg');
  const dest = join(outDir, 'favicon.svg');
  if (!existsSync(src)) {
    warnings.push('缺少品牌图标 public/favicon.svg');
    report.brand = { files: [], bytes: 0 };
    return report.brand;
  }
  copyFileSync(src, dest);
  const bytes = statSync(dest).size;
  report.brand = { files: [{ path: 'favicon.svg', bytes }], bytes };
  log(`[android-assets] 品牌图标: favicon.svg（${bytes} B）`);
  return report.brand;
}

export async function prepareAndroidAssets({
  root = resolve(fileURLToPath(new URL('..', import.meta.url))),
  outDir,
  log = (message) => console.log(message)
} = {}) {
  const targetOutDir = outDir ? resolve(outDir) : join(root, 'dist-android');
  if (!existsSync(targetOutDir)) ensureDir(targetOutDir);
  const warnings = [];
  const report = { outDir: targetOutDir };
  await prepareIceAssets({ root, outDir: targetOutDir, log, warnings, report });
  await prepareSkyAssets({ root, outDir: targetOutDir, log, warnings, report });
  prepareDictPack({ root, outDir: targetOutDir, log, warnings, report });
  preparePdfCmaps({ root, outDir: targetOutDir, log, warnings, report });
  prepareBrandIcon({ root, outDir: targetOutDir, log, warnings, report });
  for (const warning of warnings) log(`[android-assets] WARN ${warning}`);
  report.warnings = warnings;
  report.totalBytes =
    (report.ice?.bytes ?? 0) +
    (report.sky?.bytes ?? 0) +
    (report.dict?.bytes ?? 0) +
    (report.pdfjs?.bytes ?? 0) +
    (report.brand?.bytes ?? 0);
  return report;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf('--out');
  const outDir = outIndex >= 0 ? args[outIndex + 1] : undefined;
  prepareAndroidAssets({ outDir })
    .then((report) => {
      console.log(`[android-assets] 完成，共 ${(report.totalBytes / 1024).toFixed(1)} KB -> ${report.outDir}`);
    })
    .catch((error) => {
      console.error('[android-assets] 失败:', error);
      process.exit(1);
    });
}
