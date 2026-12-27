if (import.meta.hot) {
  const send = value => import.meta.hot.send('lo:event', value);
  send('loaded');
  document.addEventListener('lo:app-ready', () => {
    document.title = 'Learning OS Dev';
    const badge = document.createElement('span');
    badge.textContent = 'DEV';
    badge.style.cssText = 'position:fixed;bottom:5px;left:5px;z-index:2147483647;pointer-events:none;font:700 10px/16px system-ui;color:white;background:#06795e;padding:0 5px;border-radius:4px;letter-spacing:1px';
    document.body.append(badge);
    send('ready');
    if (location.origin === 'http://127.0.0.1:5373' && '__TAURI_INTERNALS__' in window) {
      void import('/src/lib/ai-providers.ts').then(({ listAiProviders, saveAiProvider, hasUserConfiguredAi }) => {
        const id = 'dev-deepseek-local';
        const marker = 'lo.dev.deepseek.initialized';
        if (!localStorage.getItem(marker) && !listAiProviders().some(p => p.id === id)) {
          saveAiProvider({
            id, label: 'DeepSeek (Dev)', model: 'deepseek-flash', models: ['deepseek-flash', 'deepseek-v4-pro'],
            apiKey: 'dev-beta-local', baseUrl: location.origin + '/__dev/deepseek/v1',
            isDefault: !hasUserConfiguredAi()
          });
          localStorage.setItem(marker, '1');
        }
        if (listAiProviders().some(p => p.id === id && p.enabled)) send('dev-provider');
      });
    }
  }, { once: true });
  window.addEventListener('error', event => {
    const file = event.filename?.match(/\/src\/(?:[\w.-]+\/)*([\w.-]+)(?:\?|$)/)?.[1];
    send(file ? 'error ' + file + ':' + event.lineno : 'error');
  });
  window.addEventListener('unhandledrejection', () => send('rejection'));
  import.meta.hot.on('vite:afterUpdate', () => send('updated'));
  import.meta.hot.on('vite:error', () => send('vite-error'));
  new PerformanceObserver(list => {
    for (const item of list.getEntries()) {
      if (!/^\/(api|gw)\//.test(new URL(item.name).pathname)) continue;
      if (item.responseStatus >= 400) send('api-' + item.responseStatus);
      if (item.duration >= 100) send('perf-slow ms:' + Math.round(item.duration));
    }
  }).observe({ type: 'resource', buffered: true });
  // Lean perf lines for Dev triage only: first paint, worst long task and slow local API.
  new PerformanceObserver(list => {
    for (const item of list.getEntries()) {
      if (item.name === 'first-contentful-paint') send('perf-fcp ms:' + Math.round(item.startTime));
    }
  }).observe({ type: 'paint', buffered: true });
  let longtaskMax = 0;
  try {
    new PerformanceObserver(list => {
      for (const item of list.getEntries()) longtaskMax = Math.max(longtaskMax, Math.round(item.duration));
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
  setInterval(() => {
    if (!longtaskMax) return;
    send('perf-longtask ms:' + longtaskMax);
    longtaskMax = 0;
  }, 10000);
}

