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
import { autoClaimGatewayCheckins, ensureBetaDefaultProvider, restoreGateways } from './lib';
import { mount } from 'svelte';
import { initTheme } from './components/theme';
import { initOffline } from './components/offline.svelte';
import App from './App.svelte';

initTheme();
initOffline();
ensureBetaDefaultProvider();
void restoreGateways()
  .then(() => autoClaimGatewayCheckins())
  .catch(() => {});

const app = mount(App, { target: document.getElementById('app')! });

// Let the launch animation in index.html fade out once the first frame of the app is painted.
// rAF does not run in a hidden window, so a timer backs it up (the listener runs only once).
const appReady = () => document.dispatchEvent(new Event('lo:app-ready'));
requestAnimationFrame(appReady);
setTimeout(appReady, 120);

export default app;
