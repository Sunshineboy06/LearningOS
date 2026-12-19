import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import AboutCard from './AboutCard.svelte';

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

    const text = document.body.textContent ?? '';
    expect(text).toContain('最新更新说明');
    expect(document.querySelectorAll('.about-card .note')).toHaveLength(1);
    expect(text).toContain('319.0.3');
    expect(text).not.toContain('319.0.2');
    expect(text).not.toContain('第一版正式版');
  });
});
