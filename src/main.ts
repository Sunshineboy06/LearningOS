import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/literata/opsz.css';
import '@fontsource-variable/literata/opsz-italic.css';
import './styles/tokens.css';
import './styles/app.css';
import { restoreGateways } from './lib';
import { mount } from 'svelte';
import { initTheme } from './components/theme';
import { initOffline } from './components/offline.svelte';
import App from './App.svelte';

initTheme();
initOffline();
void restoreGateways();

const app = mount(App, { target: document.getElementById('app')! });

export default app;
