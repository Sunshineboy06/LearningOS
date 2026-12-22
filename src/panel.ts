import '@fontsource-variable/nunito/wght.css';
import '@fontsource-variable/literata/opsz.css';
import '@fontsource-variable/literata/opsz-italic.css';
import './styles/tokens.css';
import './styles/desk.css';
import { mount } from 'svelte';
import { initTheme } from './components/theme';
import IcePanelWindow from './components/ice/desk/IcePanelWindow.svelte';

initTheme();
mount(IcePanelWindow, { target: document.getElementById('app')! });