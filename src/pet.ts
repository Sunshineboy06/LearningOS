import '@fontsource-variable/nunito/wght.css';
import '@fontsource-variable/literata/opsz.css';
import '@fontsource-variable/literata/opsz-italic.css';
import './styles/tokens.css';
import './styles/desk.css';
import { mount } from 'svelte';
import { initTheme } from './components/theme';
import IcePet from './components/ice/desk/IcePet.svelte';

initTheme();
mount(IcePet, { target: document.getElementById('app')! });