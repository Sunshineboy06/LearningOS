import { mount, unmount, flushSync } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';
import IceSprite from './IceSprite.svelte';
import { chooseSkin } from './petSkin';

let instance: ReturnType<typeof mount>;
afterEach(async () => {
  if (instance) await unmount(instance);
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('follows storage events, ignores late decodes and falls back if a costume is missing', async () => {
  let finish!: () => void;
  const stale = new Promise<void>(resolve => { finish = resolve; });
  vi.stubGlobal('Image', class {
    src = '';
    decode() {
      if (this.src.endsWith('heads.webp')) return stale;
      return Promise.resolve();
    }
  });
  instance = mount(IceSprite, { target: document.body, props: { motion: 'idle', active: false } });
  flushSync();
  const skin = () => document.querySelector('canvas')?.dataset.skin;
  chooseSkin('bear');
  chooseSkin('sakura');
  finish();
  await vi.waitFor(() => expect(skin()).toBe('sakura'));
  flushSync();
  expect(skin()).toBe('sakura');
  localStorage.setItem('lo.ice.pet.scene', 'course');
  window.dispatchEvent(new StorageEvent('storage', { key: 'lo.ice.pet.scene' }));
  flushSync();
  expect(skin()).toBe('sakura');
  localStorage.setItem('lo.ice.pet.skin', 'penguin');
  window.dispatchEvent(new StorageEvent('storage', { key: 'lo.ice.pet.skin' }));
  await vi.waitFor(() => expect(skin()).toBe('penguin'));
  await unmount(instance);
  vi.stubGlobal('Image', class {
    src = '';
    decode() { return this.src.includes('skins/') ? Promise.reject(new Error('missing')) : Promise.resolve(); }
  });
  instance = mount(IceSprite, { target: document.body, props: { motion: 'idle', active: false } });
  flushSync();
  await new Promise(resolve => setTimeout(resolve, 0));
  await vi.waitFor(() => expect(skin()).toBe('cloud'));
});
