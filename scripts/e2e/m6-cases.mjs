import { createServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { SITE_GROUPS, SITE_LEVELS } from '../../src/components/sites.ts';
import { origin, until } from './full-browser.mjs';
import { explanation, translation } from './full-fixtures.mjs';

const letters = [...'abcdefghijklmnopqrstuvwxyz'].map((c) => c + '.json');
const dictionaryNames = ['meta.json', ...letters];
const siteData = SITE_GROUPS.flatMap(({ id, sites }) => sites.map((site) => ({ group: id, ...site })));
const settings = '#ai-section';
const testConnection = settings + ' button';

export async function controlled(p) {
  await until(() => p.eval(() => navigator.serviceWorker.controller?.state === 'activated'), '生产 service worker 接管', 14_000);
}

export async function dictionaryState(p) {
  return p.eval(async () => {
    const pointer = await caches.match(new URL('dict/.active', document.baseURI), { cacheName: 'lo-dict' });
    const name = pointer ? await pointer.text() : 'lo-dict';
    if (!await caches.has(name)) return [];
    const cache = await caches.open(name);
    return (await cache.keys()).map((request) => new URL(request.url).pathname.split('/').at(-1)).sort();
  });
}

export async function completeDictionary(p) {
  return until(async () => {
    const names = await dictionaryState(p);
    return dictionaryNames.every((name) => names.includes(name)) && names;
  }, '离线词典 27 个文件', 24_000);
}

export async function readSiteRows(p) {
  return p.eval(() => [...document.querySelectorAll('.groups .group')].map((group) => ({
    id: group.id.slice(6),
    sites: [...group.querySelectorAll('a.site')].map((link) => ({
      url: link.href, target: link.target, rel: link.rel,
      pick: !!link.querySelector('.site-top-pick'), vpn: !!link.querySelector('.site-vpn'),
      levels: link.querySelector('.site-levels').textContent.trim().split(' / ')
    }))
  })));
}

async function closedPort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise((done) => server.close(done));
  return port;
}

export function registerM6(add, { home, route, read, configureAi, beginTranslation, sampleTitle, wordDialog }) {
  add('P01', '以空配置进入生产预览并检查缓存。', '独立配置无已有缓存，SW 接管且预缓存列表全部可命中。', async ({ page: p, check }) => {
    await p.navigate(origin + '/precache.json');
    await until(() => p.eval(() => location.pathname === '/precache.json'), '预缓存清单加载');
    const initial = await p.eval(async () => ({ cache: await caches.keys(), registrations: (await navigator.serviceWorker.getRegistrations()).length }));
    check('用例配置隔离', !initial.cache.length && initial.registrations === 0, initial);
    await home(p);
    await controlled(p);
    const status = await p.eval(async () => {
      const { version, files } = await (await fetch('./precache.json', { cache: 'no-store' })).json();
      const key = 'lo-shell-' + version;
      const cache = await caches.open(key);
      const missing = [];
      for (const file of files) if (!await cache.match(new URL(file, location.href))) missing.push(file);
      return { key, count: files.length, missing, keys: await caches.keys(), controller: navigator.serviceWorker.controller.scriptURL };
    });
    check('SW 与缓存清单', status.count > 20 && !status.missing.length && status.keys.includes(status.key), status);
  });

  add('P02', '打开设置并等待自动下载离线词典。', '全部 26 个分片加 meta.json 缓存，设置显示已下载。', async ({ page: p, check }) => {
    const start = performance.now();
    await route(p, 'settings', '设置');
    await controlled(p);
    const before = await p.text('.offline-status');
    const files = await completeDictionary(p);
    const status = await p.waitText('.offline-status', '已全部下载', 4_000);
    check('自动下载和设置状态', !!status && files.length === 27, { before, status, files, ms: Math.round(performance.now() - start) });
  });

  add('P03', '预缓存完成后用 CDP 断网刷新，切换页面并离线查词。', '应用壳、发现、学习与设置页面能用，离线提示和释义可见。', async ({ page: p, check, evidence }) => {
    await home(p);
    await controlled(p);
    await completeDictionary(p);
    await p.eval(() => { window.m6OldDocument = true; });
    await p.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await p.send('Page.reload');
    await until(() => p.eval(() => !window.m6OldDocument && !!document.querySelector('.shelf')), '断网后新文档挂载', 9_000);
    const badge = await p.waitText('.offline-badge', '离线', 5_000);
    const reached = ['首页／书架'];
    for (const [hash, label] of [['words', '词本'], ['review', '复习'], ['settings', '设置'], ['sites', '发现']]) {
      await route(p, hash, label);
      reached.push(label);
    }
    await read(p, sampleTitle);
    reached.push('阅读');
    const word = await p.word('memory');
    check('离线页面、标记和查词', !await p.eval(() => navigator.onLine) && /记忆/.test(word.text), { badge, reached, headword: word.headword, excerpt: word.text.slice(0, 110) });
    await p.shot(evidence('offline'));
  });

  add('P07', '读取 Chromium 的 manifest 和可安装性诊断，检查三张图标。', 'manifest 无解析错误，图标可读并含 maskable。', async ({ page: p, check }) => {
    await home(p);
    await controlled(p);
    const manifest = await p.send('Page.getAppManifest');
    const install = await p.send('Page.getInstallabilityErrors');
    const icons = await p.eval(async () => {
      const path = document.querySelector('link[rel=manifest]').href;
      const result = await (await fetch(path)).json();
      return Promise.all(result.icons.map(async (icon) => {
        const image = await createImageBitmap(await (await fetch(new URL(icon.src, path))).blob());
        const size = image.width + 'x' + image.height;
        image.close();
        return { size, declared: icon.sizes, purpose: icon.purpose };
      }));
    });
    const installErrors = install.installabilityErrors.filter((error) => error.errorId !== 'in-incognito');
    check('manifest 可安装', !manifest.errors.length && !installErrors.length &&
      icons.length === 3 && icons.every((icon) => icon.size === icon.declared) &&
      icons.some((icon) => icon.size === '192x192') && icons.some((icon) => icon.size === '512x512' && icon.purpose === 'maskable'),
    { errors: manifest.errors, installabilityErrors: install.installabilityErrors, icons });
  }, { persistent: true });

  add('P09', '在设置切换四套配色，并两次切换系统深浅色。', '主题即时更新，八组合的 theme-color 与 --paper 相同。', async ({ page: p, check }) => {
    await route(p, 'settings', '设置');
    const sample = () => p.eval(() => ({
      theme: document.documentElement.dataset.theme, dark: matchMedia('(prefers-color-scheme: dark)').matches,
      paper: getComputedStyle(document.documentElement).getPropertyValue('--paper').trim(),
      meta: document.querySelector('meta[name="theme-color"]').content
    }));
    for (const [label, id] of [['晨雾', 'mist'], ['书房', ''], ['薄荷', 'mint'], ['晴紫', 'violet']]) {
      await p.click('.theme-btn', label);
      for (const color of ['light', 'dark']) {
        await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: color }] });
        const state = await until(async () => {
          const actual = await sample();
          return actual.theme === id && actual.dark === (color === 'dark') && actual.paper === actual.meta && actual;
        }, '主题色 ' + label + color, 1500).catch(sample);
        check(label + ' ' + color, state.theme === id && state.dark === (color === 'dark') && state.paper === state.meta, state);
      }
    }
  });

  add('Q01', '打开发现页，比对分组、首选与需梯标注。', '六组，每组第一个站首选，标注与站点数据一致。', async ({ page: p, check }) => {
    await route(p, 'sites', '发现');
    const groups = await readSiteRows(p);
    const matches = groups.length === 6 && groups.every((group, i) => group.id === SITE_GROUPS[i].id &&
      group.sites.length === SITE_GROUPS[i].sites.length && group.sites.every((site, index) =>
        site.url === new URL(SITE_GROUPS[i].sites[index].url).href && site.pick === (index === 0) && site.vpn === !!SITE_GROUPS[i].sites[index].vpn));
    check('分组、站点与标注', matches, { groups: groups.map((group) => [group.id, group.sites.length]), vpn: groups.flatMap((g) => g.sites).filter((site) => site.vpn).length });
  });

  add('Q02', '依次筛选四个水平，刷新，再恢复全部。', '仅显示对应网站和非空分组，刷新保留水平。', async ({ page: p, check }) => {
    await route(p, 'sites', '发现');
    for (const level of SITE_LEVELS) {
      await p.click('.level-bar button', level);
      const actual = await readSiteRows(p);
      const expected = siteData.filter((site) => site.levels.includes(level));
      check(level + '筛选', JSON.stringify(actual.flatMap((g) => g.sites.map((s) => s.url))) === JSON.stringify(expected.map((s) => new URL(s.url).href)) &&
        actual.every((g) => g.sites.length && g.sites.every((s) => s.levels.includes(level))), { sites: actual.flatMap((g) => g.sites).length, groups: actual.map((g) => g.id) });
    }
    await p.send('Page.reload');
    await p.wait('.level-bar .is-active');
    const persisted = await p.text('.level-bar .is-active');
    check('刷新保留最后选择', persisted === SITE_LEVELS.at(-1), persisted);
    await p.click('.level-bar button', '全部');
    check('全部恢复', (await readSiteRows(p)).flatMap((g) => g.sites).length === siteData.length, siteData.length);
  });

  add('Q03', '电脑点击分类目录跳转，再查看 375 px 分类导航。', '保留路由并滚到分组，手机目录横向滚动，整页不横溢。', async ({ page: p, check }) => {
    await route(p, 'sites', '发现');
    const desktop = await p.eval(() => {
      const nav = document.querySelector('.cat-nav');
      const groups = document.querySelector('.groups');
      return { mode: getComputedStyle(nav).flexDirection, nav: nav.getBoundingClientRect().right, groups: groups.getBoundingClientRect().left };
    });
    await p.click('.cat-link', SITE_GROUPS[2].title);
    const jump = await until(() => p.eval((id) => {
      const y = document.getElementById('group-' + id).getBoundingClientRect().top;
      return y < 140 && y > 10 && { y, hash: location.hash, scroll: scrollY };
    }, SITE_GROUPS[2].id), '滚到目标分组', 3500);
    check('电脑目录和滚动', desktop.mode === 'column' && desktop.nav <= desktop.groups && jump.hash === '#/sites' && jump.scroll > 0, { desktop, jump });
    await p.viewport(375, 812);
    const mobile = await p.eval(() => {
      const nav = document.querySelector('.cat-nav');
      return { mode: getComputedStyle(nav).flexDirection, client: nav.clientWidth, scroll: nav.scrollWidth,
        document: [document.documentElement.clientWidth, document.documentElement.scrollWidth] };
    });
    check('手机横向目录', mobile.mode === 'row' && mobile.scroll > mobile.client && mobile.document[0] === mobile.document[1], mobile);
  });

  add('Q04', '查发现页外链的目标和 rel。', '所有站点用新窗口且包含 noopener。', async ({ page: p, check }) => {
    await route(p, 'sites', '发现');
    const rows = (await readSiteRows(p)).flatMap((g) => g.sites);
    const problems = rows.filter((x) => x.target !== '_blank' || !x.rel.split(/\s+/).includes('noopener'));
    check('外链属性', rows.length === 33 && !problems.length, { sites: rows.length, problems });
  });

  add('Q05', '以 375 px 检查五个底部标签。', '五个标签同排且无重叠。', async ({ page: p, check, evidence }) => {
    await p.viewport(375, 812);
    await route(p, 'sites', '发现');
    const tabs = await p.eval(() => [...document.querySelectorAll('.bottom-tabs .tab-item')].map((item) => {
      const rect = item.getBoundingClientRect();
      return { label: item.innerText.trim(), left: rect.left, right: rect.right, y: rect.top };
    }));
    check('手机五标签', tabs.length === 5 && tabs.every((tab, i) => tab.y === tabs[0].y && tab.left >= (tabs[i - 1]?.right ?? 0) && tab.right <= 375), tabs);
    await p.shot(evidence('mobile-sites'));
  });

  add('R01', '在设置从 DeepSeek 切换至第三方并输入，来回切换。', '仅两个服务商。首次第三方清空并聚焦，回切恢复草稿。', async ({ page: p, check }) => {
    await route(p, 'settings', '设置');
    const readFields = () => p.eval(() => ({
      buttons: [...document.querySelectorAll('#ai-section .preset-chip')].map((x) => x.innerText.trim()),
      url: document.querySelector('#ai-base-url').value, model: document.querySelector('#ai-model').value, focus: document.activeElement.id
    }));
    await p.click(settings + ' .preset-chip', '第三方');
    const first = await readFields();
    await p.fill('#ai-base-url', 'https://provider.example.test/v1');
    await p.fill('#ai-model', 'custom-model');
    await p.click(settings + ' .preset-chip', 'DeepSeek');
    const official = await readFields();
    await p.click(settings + ' .preset-chip', '第三方');
    const draft = await readFields();
    check('服务商切换、聚焦和草稿', first.buttons.join() === 'DeepSeek,第三方' && !first.url && !first.model &&
      first.focus === 'ai-base-url' && official.model === 'deepseek-chat' && draft.url === 'https://provider.example.test/v1' && draft.model === 'custom-model', { first, official, draft });
  });

  add('R02', '点击填入书生·浦语配置。', '地址和模型填入，焦点在 API Key。', async ({ page: p, check }) => {
    await route(p, 'settings', '设置');
    await p.click(settings + ' button', '填入书生·浦语配置');
    const picked = await p.eval(() => ({
      url: document.querySelector('#ai-base-url').value, model: document.querySelector('#ai-model').value, focus: document.activeElement.id
    }));
    check('书生预填', picked.url === 'https://chat.intern-ai.org.cn/api/v1' && picked.model === 'intern-latest' && picked.focus === 'ai-api-key', picked);
  });

  add('R03', '无 CORS 头的假服务执行语境释义和翻译，再测试关闭的本地端口。', '经本机转发成功，端口无服务时有明确错误。', async ({ page: p, ai, check }) => {
    ai.cors = false;
    await configureAi(p);
    const paths = [];
    await p.eval(() => {
      const original = window.fetch;
      window.m6Requests = [];
      window.fetch = (...args) => {
        window.m6Requests.push(String(args[0]));
        return original.apply(window, args);
      };
    });
    await read(p, sampleTitle);
    await p.word('memory');
    await p.click(wordDialog + ' .ai-trigger');
    const gloss = await p.waitText('.ai-meaning', explanation.meaning);
    await p.key('Escape');
    await until(async () => !await p.query(wordDialog), '关闭词卡');
    await beginTranslation(p);
    const translated = await p.waitText('.translated-text', translation.translation);
    paths.push(...(await p.eval(() => window.m6Requests)).filter((url) => url.includes('completions')));
    const types = ai.requests.map((req) => req.type);
    check('无 CORS 的语境和翻译', types.join() === 'context,translation' && paths.length === 2 &&
      paths.every((url) => url === origin + '/local-ai/5182/v1/chat/completions'), { paths, types, gloss, translated });
    const port = await closedPort();
    await route(p, 'settings', '设置');
    await p.fill('#ai-base-url', 'http://127.0.0.1:' + port + '/v1');
    await p.click(testConnection, '测试连接');
    const message = await p.waitText(settings + ' [role=alert]', '本机端口 ' + port + ' 上没有运行的 AI 服务', 6000);
    check('无服务端口反馈', !!message, message);
  });

  add('R04', '对本机代理请求一个保留的非白名单测试域名。', '由本机路由处理，未发生上游转发。', async ({ check }) => {
    const response = await fetch(origin + '/ai-proxy/provider.example.test/v1/chat/completions', {
      method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000)
    });
    check('非白名单回落', response.status === 404 || (response.status === 200 && (response.headers.get('content-type') ?? '').includes('text/html')),
      { status: response.status, type: response.headers.get('content-type') });
    await response.body?.cancel();
  }, { noTab: true });

  add('R05', '使用公开书生接口和固定假密钥执行应用的连接测试。', '提示密钥无效，并呈现服务端认证错误。', async ({ page: p, check }) => {
    await route(p, 'settings', '设置');
    await p.click(settings + ' button', '填入书生·浦语配置');
    await p.fill('#ai-api-key', 'invalid-test-key');
    await p.click(testConnection, '测试连接');
    const message = await until(() => p.text(settings + ' [role=alert]'), '书生连通性反馈', 35_000).catch(() => '');
    check('书生假密钥反馈', message.includes('密钥无效') && message.toLowerCase().includes('user authenticate failed'), message);
  });

  add('R06', '在本机测试请求携带三个合成敏感头，假服务记录收到的头。', '转发删去 Cookie、Origin、Referer 并改写 Host。', async ({ ai, check }) => {
    const response = await fetch(origin + '/local-ai/5182/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-key',
        Cookie: 'fixture=1', Origin: 'https://fixture.example.test', Referer: 'https://fixture.example.test/' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'OK' }] }), signal: AbortSignal.timeout(5000)
    });
    await response.text();
    const observed = ai.requests[0]?.received;
    check('敏感头剥离与 Host', response.ok && observed?.host === '127.0.0.1:5182' && !observed.cookie && !observed.origin && !observed.referer,
      { status: response.status, observed });
  }, { noTab: true });
}
