import { installAndroidCompanionFetch } from './bridge/companionTransport';
import { installDictionaryProvider } from '../lib';
import { createMobileDictionaryProvider, mobileDictPack } from './components/reader/mobileDictPack';
import './theme/mobile-tokens.css';
import { mount } from 'svelte';
import MobileApp from './MobileApp.svelte';

installAndroidCompanionFetch();
installDictionaryProvider(createMobileDictionaryProvider(mobileDictPack));

const target = document.getElementById('app') ?? document.body;

mount(MobileApp, { target });
