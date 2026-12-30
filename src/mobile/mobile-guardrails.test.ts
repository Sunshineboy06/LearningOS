// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MOBILE_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
const ROOT = resolve(MOBILE_ROOT, '..', '..');
const DIST_ANDROID = join(ROOT, 'dist-android');

const MAX_CORE_BYTES = Math.floor(3.5 * 1024 * 1024);
const MAX_TOTAL_BYTES = Math.floor(10.0 * 1024 * 1024);
const MAX_SKY_BYTES = 120 * 1024;

it('移动界面统一五档字阶、三档字重与 8px 外边距', () => {
  const tokens = readFileSync(join(MOBILE_ROOT, 'theme/mobile-tokens.css'), 'utf8');
  const sizes = Array.from(tokens.matchAll(/--m-type-\w+:\s*([\d.]+)rem/g), m => Number(m[1])).sort((a, b) => a - b);
  expect(sizes).toHaveLength(5);
  sizes.slice(1).forEach((size, i) => expect(size / sizes[i]).toBeCloseTo(1.25));
  for (const file of walk(MOBILE_ROOT).filter(path => /\.(svelte|css)$/.test(path))) {
    const css = stripComments(readFileSync(file, 'utf8').split('<style>').at(-1)!);
    expect(css, relMobile(file)).not.toMatch(/font-size:\s*(?:\d|clamp)|font-weight:\s*(?![456]00;)\d/);
    for (const row of css.matchAll(/\bmargin(?:-[a-z-]+)?:\s*([^;]+);/g)) {
      for (const px of row[1].matchAll(/([\d.]+)px/g)) expect(Number(px[1]) % 8, relMobile(file)).toBe(0);
    }
  }
});

it('折叠屏按宽高比适配：840px 横屏布局必须同时满足宽高比 ≥ 23/20', () => {
  for (const file of walk(MOBILE_ROOT).filter((path) => /\.(svelte|css)$/.test(path) && !/\.test\./.test(path))) {
    const css = stripComments(readFileSync(file, 'utf8'));
    for (const match of css.matchAll(/@media([^{;]*min-width:\s*840px[^{]*)\{/g)) {
      expect(match[1], relMobile(file)).toMatch(/min-aspect-ratio:\s*23\/20/);
    }
  }
});

/** 仅导航胶囊 / 灵动球 / 浮层胶囊 / 沉浸阅读悬浮控条（与主 Dock 互斥）允许使用液态玻璃（m-glass-pill）。 */
const ALLOWED_GLASS_FILES = new Set([
  'components/MobileNav.svelte',
  'components/IceFloatingOrb.svelte',
  'components/MobileToast.svelte',
  'components/ice/MobileVoicePromptBar.svelte',
  'components/reader/MobileReaderShell.svelte',
  'components/reader/MobileSplitReader.svelte'
]);

/** 悬浮对话卡属于独立浮层，允许直接使用高斯模糊；滚动卡片区与列表一律禁止。 */
const ALLOWED_FLOATING_BLUR_FILES = new Set(['components/BottomSheet.svelte']);

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (st.isFile()) out.push(full);
  }
  return out;
}

function relMobile(file: string): string {
  return relative(MOBILE_ROOT, file).replaceAll('\\', '/');
}

/** 去掉注释，避免注释里的说明文字被当成真实代码判定。 */
function stripComments(source: string): string {
  return source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/** 与 scripts/build-android-bundle.mjs 保持一致的静态离线数据包判定。 */
function isStaticDataAsset(relPath: string): boolean {
  const p = relPath.replaceAll('\\', '/').toLowerCase();
  if (p.startsWith('dict-pack/') || p.startsWith('pdfjs/')) return true;
  if (/^assets\/(?:pdf\.worker|pdf-|word-index-|cet[46]-|kaoyan-|toefl-|ielts-)/.test(p)) return true;
  return false;
}

describe('移动端防耗电红线：滚动卡片区禁用 backdrop-filter', () => {
  it('src/mobile/views/** 不出现 backdrop-filter 与液态玻璃卡片，模糊仅收敛在 .m-glass-pill', () => {
    const viewFiles = walk(join(MOBILE_ROOT, 'views')).filter(
      (file) => /\.(svelte|ts|css)$/.test(file) && !/\.(test|spec)\.ts$/.test(file)
    );
    expect(viewFiles.length).toBeGreaterThan(0);
    for (const file of viewFiles) {
      const source = stripComments(readFileSync(file, 'utf8'));
      expect(/backdrop-filter|backdropFilter/i.test(source), `${relMobile(file)} 不得在滚动卡片区使用 backdrop-filter`).toBe(false);
      expect(/\bm-glass-pill\b/.test(source), `${relMobile(file)} 不得在视图卡片上套用液态玻璃胶囊`).toBe(false);
    }

    const componentSvelte = walk(join(MOBILE_ROOT, 'components')).filter((file) => file.endsWith('.svelte'));
    expect(componentSvelte.length).toBeGreaterThan(0);
    for (const file of componentSvelte) {
      if (ALLOWED_FLOATING_BLUR_FILES.has(relMobile(file))) continue;
      const source = stripComments(readFileSync(file, 'utf8'));
      expect(/backdrop-filter\s*:|backdropFilter\s*[:=]/i.test(source), `${relMobile(file)} 应复用 .m-glass-pill 而非直接写 backdrop-filter`).toBe(false);
    }

    const tokens = stripComments(readFileSync(join(MOBILE_ROOT, 'theme', 'mobile-tokens.css'), 'utf8'));
    const blurredSelectors: string[] = [];
    for (const match of tokens.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/backdrop-filter/i.test(match[2])) blurredSelectors.push(match[1].trim().replace(/\s+/g, ' '));
    }
    expect(blurredSelectors).toEqual(['.m-glass-pill']);
    expect(tokens).toContain('-webkit-backdrop-filter');

    const glassUsers = walk(MOBILE_ROOT)
      .filter((file) => /\.(svelte|ts)$/.test(file) && !/\.(test|spec)\.ts$/.test(file))
      .filter((file) => /\bm-glass-pill\b/.test(stripComments(readFileSync(file, 'utf8'))))
      .map(relMobile)
      .sort();
    expect(glassUsers).toEqual([...ALLOWED_GLASS_FILES].sort());
  });
});

describe('移动端 120fps 渲染红线：云海背景与悬浮对话卡形态', () => {
  it('MobileSkyBackdrop 不使用耗电 mask-image，且只在 today 路由渲染实景云海', () => {
    const skySource = stripComments(
      readFileSync(join(MOBILE_ROOT, 'components', 'MobileSkyBackdrop.svelte'), 'utf8')
    );
    expect(skySource, '云海背景不得使用大面积 mask-image / mask 遮罩').not.toMatch(
      /\bmask-image\b|\b-webkit-mask-image\b|\bmask\s*:/
    );
    expect(skySource).toMatch(/route\s*===\s*'today'/);

    const template = skySource.slice(
      skySource.indexOf('</script>'),
      skySource.indexOf('<style>')
    );
    const skyNodes = template.match(/m-sky-backdrop/g) ?? [];
    expect(skyNodes.length).toBe(1);
    expect(template).toMatch(
      /\{#if\s+(?:isToday|route\s*===\s*'today')\}[\s\S]*?m-sky-backdrop[\s\S]*?\{\s*\/if\s*\}/
    );
    expect(skySource).toContain('/sky/');

    const appSource = stripComments(readFileSync(join(MOBILE_ROOT, 'MobileApp.svelte'), 'utf8'));
    expect(appSource).toMatch(/<MobileSkyBackdrop\s+\{route\}/);
  });

  it('BottomSheet 必须是四周留白圆角悬浮卡，并绑定锚点形变展开与收起', () => {
    const sheetSource = stripComments(
      readFileSync(join(MOBILE_ROOT, 'components', 'BottomSheet.svelte'), 'utf8')
    );
    expect(sheetSource).toContain('data-sheet-floating="true"');

    const sheetBlock = /\.m-sheet\s*\{([\s\S]*?)\}/.exec(sheetSource)?.[1] ?? '';
    expect(sheetBlock).not.toBe('');
    expect(sheetBlock, '悬浮卡左右必须留白').toMatch(/(?:^|\n)\s*left:\s*(?!0(?:px)?\s*;)[^;]+;/);
    expect(sheetBlock, '悬浮卡左右必须留白').toMatch(/(?:^|\n)\s*right:\s*(?!0(?:px)?\s*;)[^;]+;/);
    expect(sheetBlock, '悬浮卡不得左右铺满').not.toMatch(/\bwidth:\s*(?:100%|100vw)\b/);
    expect(sheetBlock).toMatch(/\bmax-width:\s*\d+px/);
    const radius = /border-radius:\s*(\d+(?:\.\d+)?)px/.exec(sheetBlock);
    expect(Number(radius?.[1] ?? 0)).toBeGreaterThanOrEqual(20);

    expect(sheetSource, '悬浮卡底部必须保留安全区外的呼吸间距').toMatch(
      /style:bottom=\{[\s\S]*?--m-safe-bottom[\s\S]*?Math\.max\(/
    );
    expect(sheetSource).toMatch(/transform-origin:\s*center bottom/);
    expect(sheetSource).toMatch(/transform-origin:\s*left bottom/);
    expect(sheetSource).toMatch(/in:orbAnchoredOpen/);
    expect(sheetSource).toMatch(/out:orbAnchoredClose/);
  });
});

describe('移动端分段切换统一', () => {
  it('阅读、英语、足迹、设置统一复用 MobileSegmentedTabs，不再各自维护 .m-seg 样式', () => {
    for (const view of [
      'MobileReadingView',
      'MobileEnglishView',
      'MobileFootprintsView',
      'MobileSettingsView'
    ]) {
      const source = stripComments(
        readFileSync(join(MOBILE_ROOT, 'views', `${view}.svelte`), 'utf8')
      );
      expect(source, view).toMatch(
        /import MobileSegmentedTabs from '\.\.\/components\/MobileSegmentedTabs\.svelte'/
      );
      expect(source, `${view} 不应再复制 .m-seg 样式`).not.toMatch(/\.m-seg(?:-thumb|-btn|-icon|-count)?\s*\{/);
    }
  });
});

describe('安卓 WebView 页面缩放与平板语音长按约束', () => {
  it('android.html 禁止整页捏合缩放，并阻止多指触摸默认缩放', () => {
    const html = readFileSync(join(ROOT, 'android.html'), 'utf8');
    expect(html).toMatch(/name="viewport"[\s\S]*maximum-scale=1/);
    expect(html).toMatch(/name="viewport"[\s\S]*user-scalable=no/);
    expect(html).toContain("addEventListener('gesturestart'");
    expect(html).toContain('e.touches.length > 1');
  });

  it('ice 球长按不误开对话框，BottomSheet 打开动画使用线性缓动', () => {
    const orbSource = stripComments(
      readFileSync(join(MOBILE_ROOT, 'components', 'IceFloatingOrb.svelte'), 'utf8')
    );
    expect(orbSource).toContain('LONG_PRESS_IGNORE_MS');
    expect(orbSource).toContain('tapSuppressed');
    const sheetSource = stripComments(
      readFileSync(join(MOBILE_ROOT, 'components', 'BottomSheet.svelte'), 'utf8')
    );
    const openStart = sheetSource.indexOf('function orbAnchoredOpen');
    const openEnd = sheetSource.indexOf('function orbAnchoredClose');
    const openBlock = openStart >= 0 && openEnd > openStart
      ? sheetSource.slice(openStart, openEnd)
      : '';
    expect(openBlock).not.toBe('');
    expect(openBlock.match(/easing:\s*mobileSheetOpenEase/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(openBlock.match(/duration:\s*200/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(openBlock).not.toMatch(/easing:\s*\(t\)\s*=>\s*t/);
    expect(sheetSource).toContain('onpointerdown={closeSheet}');
    expect(sheetSource).not.toMatch(/m-sheet-backdrop[\s\S]{0,160}onclick=/);
  });

  it('阅读侧边球先完整露出再二次确认打开，并支持选中文字向 Ice 提问', () => {
    const dockSource = stripComments(
      readFileSync(join(MOBILE_ROOT, 'components', 'reader', 'MobileReaderIceDock.svelte'), 'utf8')
    );
    expect(dockSource).toContain('REVEAL_TIMEOUT_MS');
    expect(dockSource).toContain('data-revealed');
    const shellSource = stripComments(
      readFileSync(join(MOBILE_ROOT, 'components', 'reader', 'MobileReaderShell.svelte'), 'utf8')
    );
    expect(shellSource).toContain("document.addEventListener('selectionchange'");
    expect(shellSource).toContain('data-action="ask-ice-selection"');
    expect(shellSource).toContain('向 Ice 提问');
    expect(shellSource).toContain('edgeSelectionAsk');
    expect(shellSource).toContain('data-placement={textSelectionPosition.placement}');
    const navSource = stripComments(
      readFileSync(join(MOBILE_ROOT, 'components', 'MobileNav.svelte'), 'utf8')
    );
    expect(navSource).toContain("const railPeekEnabled = $derived(immersive && route !== 'reading');");
    expect(navSource).toContain("const railHidden = $derived(immersive && (route === 'reading' || !railPeek));");
    expect(navSource).not.toContain('railHidden = $derived(immersive && !railPeek && !iceOpen)');
  });

  it('原生安卓壳禁用 Web Speech 假录音长按，浏览器环境保持原能力', () => {
    const appSource = stripComments(readFileSync(join(MOBILE_ROOT, 'MobileApp.svelte'), 'utf8'));
    expect(appSource).toMatch(/voiceHoldEnabled\s*=\s*[\s\S]*?!isNativeAndroidShell\(\)/);
    expect(appSource).toContain('轻点圆球即可打开对话框');
  });
});

describe('主板块常驻缓存与切换流畅度约束', () => {
  it('四个主板块保持挂载，仅切换可见性并通知隐藏页暂停全局监听', () => {
    const appSource = stripComments(readFileSync(join(MOBILE_ROOT, 'MobileApp.svelte'), 'utf8'));
    expect(appSource).toContain('mountedPrimaryRoutes');
    expect(appSource).toMatch(/class:is-active=\{route === target\}/);
    expect(appSource).not.toContain('routeScrollPositions');
    expect(appSource).toMatch(/if \(route === nextRoute\) window\.scrollTo\(0, 0\)/);
    const stackSource = stripComments(
      readFileSync(join(MOBILE_ROOT, 'components', 'PageStack.svelte'), 'utf8')
    );
    expect(stackSource).not.toContain('{#key routeKey}');
    expect(stackSource).toContain('el.animate');
    for (const view of [
      'MobileTodayView',
      'MobileCoursesView',
      'MobileReadingView',
      'MobileEnglishView'
    ]) {
      const source = stripComments(
        readFileSync(join(MOBILE_ROOT, 'views', `${view}.svelte`), 'utf8')
      );
      expect(source, view).toMatch(/active\?: boolean/);
    }
  });
});

describe('移动端安全红线：严禁 {@html} 与 innerHTML', () => {
  it('src/mobile/** 生产组件与模块均不使用 {@html} / innerHTML', () => {
    const files = walk(MOBILE_ROOT).filter(
      (file) => /\.(svelte|ts)$/.test(file) && !/\.(test|spec)\.ts$/.test(file)
    );
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const source = stripComments(readFileSync(file, 'utf8'));
      expect(/\{@html\b/.test(source), `${relMobile(file)} 禁止使用 {@html}`).toBe(false);
      expect(/\binnerHTML\b/.test(source), `${relMobile(file)} 禁止使用 innerHTML`).toBe(false);
    }
  });
});

describe('移动端原生桥接边界：仅 bridge/* 直接接触 window.__LO_ANDROID__ / __LO_LAN__', () => {
  it('视图、组件与普通模块统一经由 bridge 调用原生能力', () => {
    const files = walk(MOBILE_ROOT).filter(
      (file) => /\.(svelte|ts)$/.test(file) && !/\.(test|spec)\.ts$/.test(file)
    );
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const rel = relMobile(file);
      if (rel.startsWith('bridge/')) continue;
      const source = stripComments(readFileSync(file, 'utf8'));
      expect(
        /\b__LO_ANDROID__\b|\b__LO_ANDROID_RESOLVE__\b|\b__LO_ANDROID_BACK__\b|\b__LO_LAN__\b/.test(source),
        `${rel} 不得直接访问原生全局桥，请通过 src/mobile/bridge 封装调用`
      ).toBe(false);
    }
  });
});

describe('安卓滚动条红线：全局隐藏原生滚动条，统一液态玻璃短小滑块', () => {
  it('mobile-tokens.css 隐藏页面与所有容器的原生滚动条', () => {
    const tokens = stripComments(readFileSync(join(MOBILE_ROOT, 'theme/mobile-tokens.css'), 'utf8'));
    expect(tokens).toMatch(/html\s*,\s*body\s*,\s*html\s+\*\s*\{[\s\S]*?scrollbar-width:\s*none/);
    expect(tokens).toMatch(/html\s*::-webkit-scrollbar[\s\S]*?display:\s*none/);
    expect(tokens).toMatch(/html\s+\*::-webkit-scrollbar[\s\S]*?display:\s*none/);
    expect(tokens).not.toMatch(/scrollbar-color:/);
  });

  it('MobileApp 挂载全局液态玻璃滑块，滑块不新增 backdrop-filter', () => {
    const appSource = stripComments(readFileSync(join(MOBILE_ROOT, 'MobileApp.svelte'), 'utf8'));
    expect(appSource).toContain('MobileGlassScrollSlider');
    expect(appSource).toMatch(/<MobileGlassScrollSlider\b/);
    const sliderSource = stripComments(
      readFileSync(join(MOBILE_ROOT, 'components', 'MobileGlassScrollSlider.svelte'), 'utf8')
    );
    expect(sliderSource).toContain('data-scroll-slider');
    expect(sliderSource).toContain("target.closest('.m-sheet')");
    expect(sliderSource).not.toMatch(/backdrop-filter/i);
  });
});

describe('移动端沉浸阅读与文件导入红线', () => {
  it('MobileApp 把 onImmersiveChange 接到 setImmersiveMode，并在路由切换时退出沉浸', () => {
    const appSource = stripComments(
      readFileSync(join(MOBILE_ROOT, 'MobileApp.svelte'), 'utf8')
    );
    expect(appSource).toContain('onImmersiveChange={setImmersive}');
    expect(appSource).toMatch(/function setImmersive\([^)]*\)\s*\{[\s\S]*?androidBridge\.setImmersiveMode\(/);
    expect(appSource).toMatch(/routeChanged[\s\S]{0,80}setImmersive\(false\)/);
    expect(appSource).toMatch(/<MobileNav[\s\S]*?\{immersive\}/);
  });

  it('MobileReadingView 接入本机导入、云端按需拉取与沉浸状态开合', () => {
    const readingSource = stripComments(
      readFileSync(join(MOBILE_ROOT, 'views', 'MobileReadingView.svelte'), 'utf8')
    );
    expect(readingSource).toMatch(/from '\.\.\/components\/reader\/mobileFileImporter'/);
    expect(readingSource).toContain('importLocalFiles');
    expect(readingSource).toContain('pullArticleFromCompanion');
    expect(readingSource).toContain('getMaterialBlob');
    expect(readingSource).toContain('LOCAL_IMPORT_ACCEPT');
    expect(readingSource).toMatch(/type="file"/);
    expect(readingSource).toMatch(/onImmersiveChange\??\.\(enabled\)/);
    expect(readingSource).toMatch(/setImmersiveMode\(enabled\)/);
    expect(readingSource).toMatch(/setReaderImmersive\(true\)/);
    expect(readingSource).toMatch(/setReaderImmersive\(false\)/);
  });
});

describe.skipIf(!existsSync(DIST_ANDROID))('dist-android/ 体积预算与桌面重资产隔离', () => {
  const allFiles = walk(DIST_ANDROID).map((full) => ({
    full,
    path: relative(DIST_ANDROID, full).replaceAll('\\', '/'),
    size: statSync(full).size
  }));

  it('核心包 <= 3.5 MB、全包 <= 10.0 MB 且包含 index.html', () => {
    expect(allFiles.some((file) => file.path === 'index.html')).toBe(true);
    const total = allFiles.reduce((sum, file) => sum + file.size, 0);
    const core = allFiles
      .filter((file) => !isStaticDataAsset(file.path))
      .reduce((sum, file) => sum + file.size, 0);
    expect(core).toBeLessThanOrEqual(MAX_CORE_BYTES);
    expect(total).toBeLessThanOrEqual(MAX_TOTAL_BYTES);
  });

  it('晴空云海 WebP 总计 <= 120 KB 且四时段齐全', () => {
    const skyFiles = allFiles.filter((file) => /^sky\/[^/]+\.webp$/.test(file.path));
    expect(skyFiles.map((file) => file.path).sort()).toEqual([
      'sky/dawn.webp',
      'sky/day.webp',
      'sky/noon.webp',
      'sky/sunset.webp'
    ]);
    const skyBytes = skyFiles.reduce((sum, file) => sum + file.size, 0);
    expect(skyBytes).toBeLessThanOrEqual(MAX_SKY_BYTES);
  });

  it('零桌面重资产（.ogg / .woff2 / ort-wasm / 桌面原画与语音）', () => {
    expect(allFiles.some((file) => /\.ogg$/i.test(file.path))).toBe(false);
    expect(allFiles.some((file) => /(^|\/)ice\/voice\//.test(file.path))).toBe(false);
    expect(allFiles.some((file) => /ort-wasm/i.test(file.path))).toBe(false);
    expect(allFiles.some((file) => /(^|\/)ort\//.test(file.path))).toBe(false);
    expect(allFiles.some((file) => /\.woff2?$/i.test(file.path))).toBe(false);
    expect(allFiles.some((file) => /air-sky|atlas-today/.test(file.path))).toBe(false);
  });
});
