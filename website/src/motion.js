const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

function observe(element, threshold, update) {
  if (!('IntersectionObserver' in window)) return update(true);
  new IntersectionObserver(([entry]) => update(entry.intersectionRatio >= threshold),
    { threshold }).observe(element);
}

function lift(element, delay = 0) {
  if (!reduced.matches) element.animate([
    { opacity: 0, transform: 'translateY(12px)' },
    { opacity: 1, transform: 'translateY(0)' }
  ], { duration: 460, delay, fill: 'backwards', easing: 'cubic-bezier(.2,.72,.2,1)' });
}

function buttonFor(element, label) {
  const button = document.createElement('button');
  button.type = 'button';
  if (label) button.setAttribute('aria-label', label);
  button.className = element.className;
  button.append(...element.childNodes);
  element.replaceWith(button);
  return button;
}

// The timeline belongs to the visible scene. Its progress bar is the only clock.
function showcase() {
  const card = $('.shot-card');
  const tabs = all('.tab');
  const scenes = all('.scene');
  const pictures = all('[data-tab-shot]');
  const play = $('.play');
  const original = $('.original');
  const bar = $('.elapsed');
  let index = 0;
  let visible = false;
  let stopped = false;
  let automatic = true;
  let finished = false;
  let raw = false;

  function sync() {
    card.classList.toggle('paused', stopped || !visible || document.hidden || raw);
    card.classList.toggle('raw', raw);
    original.textContent = raw ? '返回演示' : '查看原图';
    play.hidden = raw || reduced.matches;
    play.textContent = finished ? '重播' : stopped ? '继续' : '暂停';
  }

  function select(next) {
    index = next;
    finished = false;
    tabs.forEach((tab, i) => {
      const active = index === i;
      tab.classList.toggle('is-active', active);
      tab.querySelector('button').setAttribute('aria-expanded', String(active));
      tab.querySelector('.tab-body').inert = !active;
      pictures[i].classList.toggle('is-active', active);
      scenes[i].classList.remove('current');
    });
    bar.classList.remove('running');
    void bar.offsetWidth;
    scenes[index].classList.add('current');
    bar.classList.add('running');
    sync();
  }

  tabs.forEach((tab, i) => {
    const body = tab.querySelector('.tab-body');
    const inner = document.createElement('div');
    inner.append(...body.childNodes);
    body.append(inner);
    body.id = 'description-' + tab.dataset.tab;
    const head = tab.querySelector('button');
    head.setAttribute('aria-controls', body.id);
    head.onclick = () => {
      automatic = false;
      stopped = false;
      select(i);
    };
  });
  play.onclick = () => {
    if (finished) select(index);
    else stopped = !stopped;
    sync();
  };
  original.onclick = () => {
    raw = !raw;
    sync();
  };
  bar.onanimationend = () => {
    if (automatic && !$('.tabs').contains(document.activeElement)) select((index + 1) % tabs.length);
    else {
      finished = true;
      sync();
    }
  };
  $('.controls').hidden = false;
  card.classList.add('ready');
  select(0);
  observe(card, .45, value => { visible = value; sync(); });
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', () => select(index));
}

// Scroll changes depth only. Native scrolling, anchor links and keyboard navigation stay intact.
function atmosphere() {
  const hero = $('.hero');
  const toggle = $('.sky-toggle');
  const trail = $('.trail');
  const closing = $('.closing');
  const actions = all('.hero-cta, .closing-actions');
  const navDownload = $('.nav-actions .pill-primary');
  const header = $('.site-header');
  const exam = $('.exam-demo');
  let frozen = false;
  let pending = false;
  const clamp = x => Math.min(1, Math.max(0, x));
  function paint() {
    pending = false;
    const h = innerHeight;
    const headerBottom = header.getBoundingClientRect().bottom;
    // Measure stable rows, not the links that move on hover. Fade both links
    // together before the fixed header can cut through either of them.
    let visibleDownload;
    const focused = document.activeElement;
    let focusedRowCovered = false;
    for (const row of actions) {
      const rect = row.getBoundingClientRect();
      const gap = rect.top - headerBottom;
      const covered = gap <= 10;
      if (covered && row.contains(focused)) focusedRowCovered = true;
      const alpha = reduced.matches ? 1 : clamp((gap - 10) / 32);
      row.style.setProperty('--action-opacity', String(alpha));
      row.classList.toggle('under-header', covered);
      if (!covered && rect.top < h) visibleDownload = row.querySelector('.pill-primary');
    }
    header.classList.toggle('show-download', !visibleDownload);
    if (visibleDownload && focused === navDownload) {
      visibleDownload.focus({ preventScroll: true });
    } else if (!visibleDownload && focusedRowCovered) {
      navDownload.focus({ preventScroll: true });
    }
    const y = Math.min(scrollY, hero.offsetHeight);
    hero.style.setProperty('--drift', frozen || reduced.matches ? '0px' : y * .13 + 'px');
    for (const el of [trail, closing, exam]) {
      const rect = el.getBoundingClientRect();
      const progress = clamp((h - rect.top) / (h * .44 + rect.height * .4));
      el.style.setProperty('--view', reduced.matches ? 1 : progress.toFixed(3));
    }
  }
  function schedule() {
    if (!pending) requestAnimationFrame(paint);
    pending = true;
  }
  function reset() {
    hero.style.setProperty('--x', '0px');
    hero.style.setProperty('--y', '0px');
  }
  hero.onpointermove = e => {
    if (frozen || reduced.matches || e.pointerType !== 'mouse') return;
    hero.style.setProperty('--x', (e.clientX / innerWidth - .5) * 16 + 'px');
    hero.style.setProperty('--y', (e.clientY / innerHeight - .5) * 10 + 'px');
  };
  hero.onpointerleave = reset;
  toggle.hidden = false;
  toggle.onclick = () => {
    frozen = !frozen;
    hero.classList.toggle('still', frozen);
    toggle.textContent = frozen ? '▶' : 'Ⅱ';
    toggle.setAttribute('aria-label', frozen ? '播放天空与滚动文字' : '暂停天空与滚动文字');
    reset();
    schedule();
  };
  observe(hero, .01, on => hero.classList.toggle('away', !on));
  addEventListener('scroll', schedule, { passive: true });
  addEventListener('resize', schedule);
  addEventListener('pageshow', schedule);
  if ('ResizeObserver' in window) {
    const layout = new ResizeObserver(schedule);
    layout.observe($('main'));
    layout.observe(header);
  }
  reduced.addEventListener('change', () => { reset(); schedule(); });
  paint();
}

function examRange() {
  const lessons = all('.lecture-track li');
  const outputs = all('.exam-out-row span');
  const collection = $('.collection');
  const buttons = lessons.map((item, i) => {
    const button = document.createElement('button');
    button.append(item.querySelector('b'));
    button.setAttribute('aria-label', '第 ' + (i + 1) + ' 讲' + (i === 0 ? ' · 中值定理' : ''));
    item.append(button);
    button.onclick = () => {
      item.classList.toggle('is-in');
      render(true);
    };
    return button;
  });
  function render(animate) {
    collection.replaceChildren();
    const selected = lessons.filter((item, i) => {
      const active = item.classList.contains('is-in');
      buttons[i].setAttribute('aria-pressed', String(active));
      if (active) {
        const line = document.createElement('i');
        line.style.setProperty('--start', (i + .5) / lessons.length * 100 + '%');
        collection.append(line);
      }
      return active;
    });
    const n = selected.length;
    const mistakes = selected.some(el => el.classList.contains('has-miss')) ? 2 : 0;
    outputs[0].textContent = n ? n + ' 个考点 · ' + mistakes + ' 道错题' : '请选择至少一讲';
    outputs[1].textContent = !n ? '—' : selected.includes(lessons[0]) ? '中值定理 · 条件与易错点' : '公式与易错条件';
    outputs[2].textContent = n ? '已收拢 ' + n + ' 讲 · 可打印 / 存为 PDF' : '—';
    if (animate) outputs.forEach((el, i) => lift(el, i * 65));
  }
  render(false);
}

function choose(items, render) {
  const select = index => {
    items.forEach((button, i) => {
      button.classList.toggle('is-on', i === index);
      button.setAttribute('aria-pressed', String(i === index));
    });
    render(index);
  };
  items.forEach((button, i) => { button.onclick = () => select(i); });
  select(0);
}

function practice() {
  const passage = $('.passage p');
  const example = passage.textContent;
  const prompts = [example, '先合上原文，试着听出和「记住」有关的那个词。',
    'It’s easier to memorise a word  /  when you see it in context.',
    '用自己的话说一遍。什么能让一个单词更容易记住？', '试着用 memorise 写一句话，描述你记单词的方法。'];
  const steps = all('.journey li').map(li => {
    const button = document.createElement('button');
    button.append(...li.childNodes);
    li.append(button);
    return button;
  });
  choose(steps, i => {
    $('.passage small').textContent = '英语练习示例 · ' + steps[i].firstChild.textContent;
    passage.textContent = prompts[i];
    lift(passage);
  });

  const answer = $('.demo-ai p');
  const answers = [answer.textContent,
    '因为证明要用罗尔定理。减去连接两端点的直线后，得到的辅助函数仍需在闭区间上连续。',
    '先把曲线两端连起来。曲线到这条直线的竖直距离，在哪个条件下保证能取到最大值？',
    '如果你的证明只写了「开区间可导，所以闭区间连续」，就漏掉了两个端点。区间内部可导推不出端点处连续。',
    '试试反例。在 [0, 1) 上取 f(x) = 0，另设 f(1) = 1。割线斜率是 1，内部的导数却处处为 0。'];
  answer.setAttribute('aria-live', 'polite');
  choose(all('.demo-modes span').map(el => buttonFor(el)), i => {
    answer.textContent = answers[i];
    lift(answer);
  });

  const state = $('.trail-list .st');
  state.setAttribute('aria-live', 'polite');
  let previousStatus = 0;
  const statuses = all('.trail-story span').map(el => buttonFor(el));
  choose(statuses, i => {
    const flag = all('.demo-act')[2];
    if (i !== 0 && flag.matches('button')) flag.setAttribute('aria-pressed', 'false');
    state.className = ['st', 'st is-ok', 'st is-done'][i];
    state.textContent = statuses[i].textContent;
    lift(state);
  });
  const note = $('.demo-actions .demo-note');
  note.setAttribute('aria-live', 'polite');
  all('.demo-act').forEach((el, i) => {
    const button = buttonFor(el);
    button.setAttribute('aria-pressed', 'false');
    button.onclick = () => {
      const active = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(active));
      note.textContent = active ? ['示例 · 已转成复习卡', '示例 · 已存进知识库', '示例 · 足迹中待验证'][i] : '示例 · 已撤销';
      if (i === 2) {
        if (active) previousStatus = statuses.findIndex(status => status.classList.contains('is-on'));
        statuses[active ? 0 : previousStatus].click();
      }
      lift(note);
    };
  });
}

function tangentDemo() {
  const slider = $('#endpoint');
  const point = (x, y) => [20 + 88 * x, 132 - 12 * y];
  function update() {
    const b = slider.valueAsNumber;
    const mid = b / 2;
    const end = point(b, b * b);
    const contact = point(mid, mid * mid);
    const tangent = x => point(x, b * x - mid * mid);
    $('.secant').setAttribute('d', 'M20 132 L' + end);
    $('.parallel').setAttribute('d', 'M' + tangent(b / 4) + ' L' + tangent(b * .87));
    $('.mid').setAttribute('transform', 'translate(' + contact + ')');
    $('.end').setAttribute('transform', 'translate(' + end + ')');
    $('.tangent output').textContent = 'b = ' + b.toFixed(1) + '　ξ = ' + mid.toFixed(2);
  }
  slider.oninput = update;
  update();
}

let solidUpdate = () => {};
function solidDemo() {
  const slider = $('#azimuth');
  if (!slider) return;
  const ns = 'http://www.w3.org/2000/svg';
  const axes = $('.solid-axes');
  const mesh = $('.solid-mesh');
  const dots = $('.solid-points');
  const make = (tag, attrs = {}) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const R = 1.22;
  const N = 16;
  const elev = 0.5;
  const scale = 45;
  const cx = 152;
  const cy = 82;
  const zOf = (x, y) => 0.48 * (x * x + y * y);
  const project = (x, y, z, yaw) => {
    const a = yaw * Math.PI / 180;
    const xr = x * Math.cos(a) - y * Math.sin(a);
    const yr = x * Math.sin(a) + y * Math.cos(a);
    return [cx + xr * scale, cy + (yr * Math.sin(elev) - z * Math.cos(elev)) * scale];
  };
  const line = (group, points, extra = {}) => {
    group.append(make('polyline', { points: points.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)).join(' '), ...extra }));
  };
  solidUpdate = () => {
    const yaw = slider.valueAsNumber;
    axes.replaceChildren();
    mesh.replaceChildren();
    dots.replaceChildren();
    line(axes, [project(-R, 0, 0, yaw), project(R, 0, 0, yaw)], { 'stroke-dasharray': '3 4' });
    line(axes, [project(0, -R, 0, yaw), project(0, R, 0, yaw)], { 'stroke-dasharray': '3 4' });
    line(axes, [project(0, 0, 0, yaw), project(0, 0, 1.65, yaw)], { 'stroke-dasharray': '3 4' });
    for (let i = 0; i <= N; i++) {
      const t = -R + (2 * R * i) / N;
      const px = [], py = [];
      for (let j = 0; j <= N; j++) {
        const s = -R + (2 * R * j) / N;
        px.push(project(t, s, zOf(t, s), yaw));
        py.push(project(s, t, zOf(s, t), yaw));
      }
      line(mesh, px, { 'stroke-opacity': i % 4 === 0 ? '0.95' : '0.5', 'stroke-width': i % 4 === 0 ? '1.5' : '1' });
      line(mesh, py, { 'stroke-opacity': i % 4 === 0 ? '0.95' : '0.5', 'stroke-width': i % 4 === 0 ? '1.5' : '1' });
    }
    const apex = project(0, 0, 0, yaw);
    dots.append(make('circle', { cx: apex[0].toFixed(1), cy: apex[1].toFixed(1), r: '3.2' }));
    $('.solid output').textContent = '旋转 ' + yaw.toFixed(0) + '°';
  };
  slider.oninput = solidUpdate;
  solidUpdate();
}

function figureSwitch() {
  const buttons = all('[data-figure]');
  const panels = all('[data-figure-panel]');
  const show = name => {
    buttons.forEach(button => {
      const active = button.dataset.figure === name;
      button.classList.toggle('is-on', active);
      button.setAttribute('aria-pressed', String(active));
    });
    panels.forEach(panel => { panel.hidden = panel.dataset.figurePanel !== name; });
    if (name === 'solid') solidUpdate();
  };
  buttons.forEach(button => { button.onclick = () => show(button.dataset.figure); });
  show('tangent');
}

tangentDemo();
solidDemo();
figureSwitch();
atmosphere();
showcase();
examRange();
practice();
