import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/literata/opsz.css';
import '@fontsource-variable/literata/opsz-italic.css';
import './styles/tokens.css';
import './styles/app.css';
import { mount } from 'svelte';
import { initTheme } from './components/theme';
import App from './App.svelte';

initTheme();

const app = mount(App, { target: document.getElementById('app')! });

export default app;
