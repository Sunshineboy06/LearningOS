import { SITE_CONFIG } from './config.js';
import { liquid } from '../../src/components/glass/liquid';

document.documentElement.classList.add('js');

/* ---------- 手机端液态玻璃滚动滑块（隐藏原生滚动条） ---------- */
const MOBILE_SCROLL_QUERY = '(max-width: 900px)';
if (typeof window !== 'undefined' && 'matchMedia' in window) {
  const thumb = document.createElement('div');
  thumb.className = 'scroll-thumb lg';
  thumb.setAttribute('aria-hidden', 'true');
  document.body.appendChild(thumb);
  liquid(thumb, { radius: 8, bezel: 7, refraction: 16, dispersion: 0.14, blur: 1.4, saturate: 1.5 });

  let hideTimer = 0;
  let dragging = false;
  let dragStartY = 0;
  let dragStartScroll = 0;

  const isMobile = () => window.matchMedia(MOBILE_SCROLL_QUERY).matches;

  const layoutThumb = () => {
    if (!isMobile()) {
      thumb.classList.remove('is-visible');
      return;
    }
    const docH = document.documentElement.scrollHeight;
    const viewH = window.innerHeight;
    const maxScroll = docH - viewH;
    if (maxScroll <= 8) {
      thumb.classList.remove('is-visible');
      return;
    }
    const thumbH = Math.max(56, Math.min(104, Math.round(viewH * (viewH / docH) * 1.2)));
    thumb.style.height = `${thumbH}px`;
    const top = 12 + (window.scrollY / maxScroll) * (viewH - 24 - thumbH);
    thumb.style.top = `${Math.round(top)}px`;
  };

  const revealThumb = () => {
    if (!isMobile()) return;
    layoutThumb();
    thumb.classList.add('is-visible');
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      if (!dragging) thumb.classList.remove('is-visible');
    }, 1100);
  };

  window.addEventListener('scroll', revealThumb, { passive: true });
  window.addEventListener('resize', () => {
    layoutThumb();
    if (isMobile() && window.scrollY > 0) revealThumb();
  });

  thumb.addEventListener('pointerdown', (e) => {
    if (!isMobile()) return;
    dragging = true;
    dragStartY = e.clientY;
    dragStartScroll = window.scrollY;
    thumb.classList.add('is-dragging', 'is-visible');
    thumb.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  });
  thumb.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const track = Math.max(1, window.innerHeight - 24 - thumb.offsetHeight);
    const ratio = maxScroll / track;
    const next = Math.max(0, Math.min(maxScroll, dragStartScroll + (e.clientY - dragStartY) * ratio));
    window.scrollTo(0, next);
    layoutThumb();
  });
  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    thumb.classList.remove('is-dragging');
    try { thumb.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
    revealThumb();
  };
  thumb.addEventListener('pointerup', endDrag);
  thumb.addEventListener('pointercancel', endDrag);
  layoutThumb();
}

/* ---------- 顶部导航：首屏透明，下滚变实底；移动端菜单 ---------- */
const header = document.querySelector('[data-site-header]');
const isHome = document.body.dataset.page === 'home';

function updateHeader() {
  if (!header) return;
  if (!isHome) {
    header.classList.add('is-solid');
    return;
  }
  const hero = document.querySelector('.hero');
  const mobile = window.matchMedia(MOBILE_SCROLL_QUERY).matches;
  const threshold = mobile ? 16 : hero ? hero.offsetHeight - 140 : 80;
  header.classList.toggle('is-solid', window.scrollY > threshold);
}
updateHeader();
window.addEventListener('scroll', updateHeader, { passive: true });
window.addEventListener('resize', updateHeader);

const navToggle = document.querySelector('[data-nav-toggle]');
if (navToggle && header) {
  navToggle.addEventListener('click', () => {
    const open = header.classList.toggle('is-menu-open');
    navToggle.setAttribute('aria-expanded', String(open));
  });
  document.querySelectorAll('.nav-panel a, .nav-panel button').forEach((el) => {
    el.addEventListener('click', () => {
      header.classList.remove('is-menu-open');
      navToggle.setAttribute('aria-expanded', 'false');
    });
  });
}

/* ---------- 滚动进入动画 ---------- */
const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const revealEls = [...document.querySelectorAll('[data-reveal]')];
if (reduceMotion || !('IntersectionObserver' in window)) {
  revealEls.forEach((el) => el.classList.add('is-in'));
} else {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-in');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
  revealEls.forEach((el) => observer.observe(el));
}

/* ---------- 首页第 2 屏：选项卡切换真实界面截图 ---------- */
const TAB_PILLS = {
  read: 'memorise · 已收入词本',
  course: '第 1 讲 · 中值定理',
  today: '夜深了，小雨'
};
const TAB_TAGS = {
  read: '读到这里 · 第 1 页',
  course: '高等数学 · 第 1 讲',
  today: '今天 · 接着来'
};

const featureTabs = [...document.querySelectorAll('.tab[data-tab]')];
if (featureTabs.length) {
  const pictures = [...document.querySelectorAll('.shot-card picture[data-tab-shot]')];
  const pill = document.querySelector('[data-feature-pill]');
  const tag = document.querySelector('[data-feature-tag]');

  const selectTab = (key, animate = false) => {
    featureTabs.forEach((tab) => {
      const on = tab.dataset.tab === key;
      tab.classList.toggle('is-active', on);
      tab.querySelector('.tab-head')?.setAttribute('aria-expanded', String(on));
    });
    pictures.forEach((pic) => {
      const on = pic.dataset.tabShot === key;
      pic.classList.toggle('is-active', on);
      if (on && animate) {
        pic.classList.remove('is-entering');
        void pic.offsetWidth;
        pic.classList.add('is-entering');
      }
    });
    if (pill && TAB_PILLS[key]) pill.textContent = TAB_PILLS[key];
    if (tag && TAB_TAGS[key]) tag.innerHTML = `${TAB_TAGS[key]}<span class="dot"></span>`;
  };

  featureTabs.forEach((tab) => {
    tab.querySelector('.tab-head')?.addEventListener('click', () => selectTab(tab.dataset.tab, true));
  });
  selectTab('read');
}

/* ---------- 下载页：读取 latest.json ---------- */
const downloadStatus = document.querySelector('[data-download-status]');
if (downloadStatus) {
  const base = String(SITE_CONFIG.downloadBaseUrl || '').replace(/\/+$/, '');
  const configured = /^https?:\/\//i.test(base) && !/example\.invalid/i.test(base);
  const versionEl = document.querySelector('[data-download-version]');
  const dateEl = document.querySelector('[data-download-date]');
  const sizeEl = document.querySelector('[data-download-size]');
  const shaEl = document.querySelector('[data-download-sha]');
  const primaryBtns = [...document.querySelectorAll('[data-download-primary]')];
  const backupBtns = [...document.querySelectorAll('[data-download-backup]')];

  const setStatus = (text, isError = false) => {
    downloadStatus.textContent = text;
    downloadStatus.classList.toggle('is-error', isError);
  };
  const setButtons = (href, backupHref = '') => {
    primaryBtns.forEach((btn) => {
      if (href) {
        btn.href = href;
        btn.removeAttribute('aria-disabled');
        btn.classList.remove('is-disabled');
        btn.textContent = backupHref ? '下载 Windows 安装包（国内加速）' : '下载 Windows 安装包';
      } else {
        btn.removeAttribute('href');
        btn.setAttribute('aria-disabled', 'true');
        btn.classList.add('is-disabled');
        btn.textContent = '下载通道准备中';
      }
    });
    backupBtns.forEach((btn) => {
      if (href && backupHref) {
        btn.href = backupHref;
        btn.hidden = false;
        btn.removeAttribute('aria-disabled');
      } else {
        btn.removeAttribute('href');
        btn.hidden = true;
        btn.setAttribute('aria-disabled', 'true');
      }
    });
  };

  if (!configured) {
    if (versionEl) versionEl.textContent = '准备中';
    if (dateEl) dateEl.textContent = '—';
    if (sizeEl) sizeEl.textContent = '—';
    if (shaEl) shaEl.textContent = '下载域名配置后，这里会读取 latest.json 显示安装包大小与 SHA-256。';
    setButtons('');
    setStatus('下载服务正在准备中，稍后再来看看；也可以先到 GitHub 查看源码。');
  } else {
    setButtons('');
    setStatus('正在读取最新版本信息…');
    (async () => {
      try {
        const res = await fetch(`${base}/latest.json`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const version = String(data.version || '');
        if (!version) throw new Error('missing version');
        const platform = data.platforms?.['windows-x86_64'] || {};
        const url = platform.url || `${base}/LearningOS-${version}-x64-setup.exe`;
        const backupUrl = platform.backup_url || '';
        const size = typeof data.size === 'number' ? data.size : 0;
        if (versionEl) versionEl.textContent = version;
        if (dateEl) {
          const d = data.pub_date ? new Date(data.pub_date) : null;
          dateEl.textContent = d && !Number.isNaN(d.getTime())
            ? d.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
            : '—';
        }
        if (sizeEl) sizeEl.textContent = size > 0 ? `${(size / 1024 / 1024).toFixed(1)} MB` : '—';
        if (shaEl) shaEl.textContent = data.sha256 ? String(data.sha256) : '最新清单未提供 SHA-256';
        setButtons(url, backupUrl);
        setStatus('已读取最新版本信息。');
      } catch {
        if (versionEl) versionEl.textContent = '—';
        if (dateEl) dateEl.textContent = '—';
        if (sizeEl) sizeEl.textContent = '—';
        if (shaEl) shaEl.textContent = '暂时读取不到 latest.json。';
        setButtons('');
        setStatus('暂时读取不到版本信息，请稍后再试；也可以先到 GitHub Releases 查看。', true);
      }
    })();
  }
}

/* ---------- 页脚年份 ---------- */
document.querySelectorAll('[data-year]').forEach((el) => {
  el.textContent = '2026';
});
