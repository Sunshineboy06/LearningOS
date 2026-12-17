import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/literata/opsz.css';
import '@fontsource-variable/literata/opsz-italic.css';
import './styles/tokens.css';
import './styles/app.css';
import './styles/glass.css';
import { restoreGateways } from './lib';
import { mount } from 'svelte';
import { initTheme } from './components/theme';
import { initOffline } from './components/offline.svelte';
import App from './App.svelte';

initTheme();
initOffline();
void restoreGateways();

const app = mount(App, { target: document.getElementById('app')! });

// Let the launch animation in index.html fade out once the first frame of the app is painted.
// rAF does not run in a hidden window, so a timer backs it up (the listener runs only once).
const appReady = () => document.dispatchEvent(new Event('lo:app-ready'));
requestAnimationFrame(appReady);
setTimeout(appReady, 120);

export default app;
