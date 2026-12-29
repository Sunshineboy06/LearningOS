import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import AboutCard from './AboutCard.svelte';
import { APP_VERSION, RELEASE_NOTES } from './releaseNotes';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('AboutCard', () => {
  it('shows the official site and both filing numbers with links', () => {
    app = mount(AboutCard, { target: document.body });
    flushSync();

    const text = document.body.textContent ?? '';
    expect(text).toContain('learningos2026.xyz');
    expect(text).toContain('赣ICP备2026025570号-1');
    expect(text).toContain('皖公网安备34019102001581号');

    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.about-card a'));
    const hrefs = links.map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('https://learningos2026.xyz');
    expect(hrefs).toContain('https://learningos2026.xyz/changelog/');
    expect(hrefs).toContain('https://beian.miit.gov.cn/');
    expect(hrefs).toContain('https://beian.mps.gov.cn/#/query/webSearch?code=34019102001581');
  });

  it('shows only the latest release note and links to the website for history', () => {
    app = mount(AboutCard, { target: document.body });
    flushSync();

    const latest = RELEASE_NOTES[0];
    const previous = RELEASE_NOTES[1];
    const text = document.body.textContent ?? '';
    expect(text).toContain('最新更新说明');
    expect(document.querySelectorAll('.about-card .note')).toHaveLength(1);
    expect(latest.version).toBe(APP_VERSION);
    expect(text).toContain(APP_VERSION);
    expect(text).toContain(latest.title);
    for (const section of latest.sections ?? []) {
      expect(text).toContain(section.title);
    }
    expect(document.querySelectorAll('.about-card .note-sections section')).toHaveLength(latest.sections?.length ?? 0);
    if (previous) expect(text).not.toContain(previous.version);
    expect(text).not.toContain('第一版正式版');
  });

  it('includes the collapsed third-party voice model and open-source credits, with Apache 2.0 and OFL-1.1 attribution', () => {
    app = mount(AboutCard, { target: document.body });
    flushSync();

    const details = document.querySelector<HTMLDetailsElement>('.about-card details.third-party');
    expect(details).not.toBeNull();
    expect(details!.open).toBe(false);
    expect(details!.querySelector('summary')?.textContent).toContain('第三方语音模型与开源署名');
    const text = details!.textContent ?? '';
    expect(text).toContain('Ice 语音（中文）');
    expect(text).toContain('Qwen3-TTS');
    expect(text).not.toContain('en_GB-cori-medium');
    expect(text).not.toContain('CC BY 4.0');
    expect(text).toContain('Kokoro-82M');
    expect(text).toContain('Apache 2.0');
    expect(text).toContain('en_US-ljspeech-medium');
    expect(text).toContain('en_US-joe-medium');
    expect(text).toContain('CC0');
    expect(text).toContain('Public Domain');
    expect(text).toContain('Nunito');
    expect(text).toContain('Noto Sans SC');
    expect(text).toContain('Literata');
    expect(text).toContain('霞鹜文楷屏显版');
    expect(text).toContain('Liberation Sans');
    expect(text).toContain('ECDICT');
    expect(text).toContain('PDF.js');
    expect(text).toContain('ONNX Runtime');
    expect(text).toContain('eSpeak NG');
    expect(text).toContain('GPLv3');
    expect(text).toContain('OFL-1.1');
    const licLink = details!.querySelector<HTMLAnchorElement>('a[href="./THIRD_PARTY_LICENSES.txt"]');
    expect(licLink).not.toBeNull();
  });
});
