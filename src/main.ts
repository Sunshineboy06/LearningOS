import '@fontsource-variable/nunito/wght.css';
// The two Chinese faces declare ~200 unicode-range slices (≈80 kB gzip of @font-face rules), so their
// stylesheets load as separate chunks in parallel instead of sitting in the entry CSS. Until they
// arrive (well inside the launch animation) Chinese falls back to the system font.
void import('@fontsource-variable/noto-sans-sc/wght.css');
void import('lxgw-wenkai-screen-webfont/lxgwwenkaigbscreen.css');
import '@fontsource-variable/literata/opsz.css';
import '@fontsource-variable/literata/opsz-italic.css';
import './styles/tokens.css';
import './styles/app.css';
import './styles/glass.css';
import './styles/material.css';
import './styles/android-motion.css';
import './styles/android-shell.css';
import { isAndroidShellActive } from './android/platform';
import { autoClaimGatewayCheckins, ensureBetaDefaultProvider, restoreGateways } from './lib/light';
import { mount } from 'svelte';
import { initTheme } from './components/theme';
import { initOffline } from './components/offline.svelte';
import App from './App.svelte';

initTheme();

const isBrowserShell =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('browserShell');

let app: ReturnType<typeof mount> | null = null;

if (isBrowserShell) {
  // Standalone study browser shell window: no app bootstrap, splash or background sync.
  document.documentElement.classList.remove('lo-booting');
  document.getElementById('lo-splash')?.remove();
  void (async () => {
    const { default: BrowserShell } = await import('./components/browser/BrowserShell.svelte');
    app = mount(BrowserShell, { target: document.getElementById('app')! });
    document.dispatchEvent(new Event('lo:app-ready'));
  })();
} else {
  initOffline();
  ensureBetaDefaultProvider();
  if (!isAndroidShellActive()) {
    void restoreGateways()
      .then(() => autoClaimGatewayCheckins())
      .catch(() => {});
  }

  app = mount(App, { target: document.getElementById('app')! });

  // Let the launch animation in index.html fade out once the first frame of the app is painted.
  // rAF does not run in a hidden window, so a timer backs it up (the listener runs only once).
  const appReady = () => document.dispatchEvent(new Event('lo:app-ready'));
  requestAnimationFrame(appReady);
  setTimeout(appReady, 120);
}

export default app;
