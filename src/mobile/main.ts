import { installAndroidCompanionFetch } from './bridge/companionTransport';
import './theme/mobile-tokens.css';
import { mount } from 'svelte';
import MobileApp from './MobileApp.svelte';

installAndroidCompanionFetch();

const target = document.getElementById('app') ?? document.body;

mount(MobileApp, { target });
