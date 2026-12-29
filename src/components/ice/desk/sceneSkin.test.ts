import { expect, it, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import IceSprite from './IceSprite.svelte';
import { publishScene, sceneForPage, type Scene } from './sceneSkin';
import { chooseSkin, preferences } from './petSkin';
import { parseAppHash } from '../host/routes';

it.each(['#/spaces', '#/spaces/s1', '#/lessons/l1', '#/review?tab=cards&space=s1'])(
  'shares the reading outfit with course page %s', hash => {
    expect(sceneForPage(parseAppHash(hash))).toBe('reading');
  }
);

it('uses the reading space and reader, and limits Coach to English practice', () => {
  const outfit = (hash: string) => sceneForPage(parseAppHash(hash));
  for (const hash of ['#/reading', '#/library', '#/english?tab=read', '#/sites']) {
    expect(outfit(hash)).toBe('reading');
  }
  expect(sceneForPage({ name: 'read', id: 'a1' })).toBe('reading');
  expect(outfit('#/english')).toBe('coach');
  expect(outfit('#/review')).toBeNull();
  expect(outfit('#/today')).toBeNull();
});

it('syncs a late pet, ignores stale artwork and restores the latest general choice', async () => {
  let resolve!: () => void;
  const delay = new Promise<void>(done => { resolve = done; });
  const decoding = vi.fn((_src: string) => Promise.resolve()).mockImplementationOnce(() => delay);
  vi.stubGlobal('Image', class {
    src = '';
    decode() { return decoding(this.src); }
  });
  let close = publishScene('reading');
  function navigate(next: Scene) {
    close?.();
    close = publishScene(next);
  }
  const pet = mount(IceSprite, { target: document.body, props: { active: false, motion: 'idle' } });
  flushSync();
  const skin = () => document.querySelector('canvas')?.dataset.skin;
  try {
    await vi.waitFor(() => expect(decoding).toHaveBeenCalledWith('./ice/skins/study-parts.webp'));
    navigate('coach');
    await vi.waitFor(() => expect(skin()).toBe('coach'));
    resolve();
    chooseSkin('bear');
    await Promise.resolve();
    flushSync();
    expect(skin()).toBe('coach');
    navigate('reading');
    await vi.waitFor(() => expect(skin()).toBe('reading'));
    expect(preferences().choice).toBe('bear');
    navigate(null);
    await vi.waitFor(() => expect(skin()).toBe('bear'));
  } finally {
    close?.();
    await unmount(pet);
    localStorage.clear();
    vi.unstubAllGlobals();
  }
});
