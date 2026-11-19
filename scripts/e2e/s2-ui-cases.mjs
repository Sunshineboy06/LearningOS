import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { until } from './full-browser.mjs';

const account = '#account-section';
const submit = account + ' button[type="submit"]';
const dot = '.sync-dot-btn';
const alert = '[role="alert"]';
const username = '#account-login-username';
const password = '#account-login-password';
const original = 'fixture-password-s2';
const updated = 'fixture-changed-s2';
const button = (page, label) => page.click(account + ' button', label);
const alertText = (page, text) => page.waitText(account + ' ' + alert, text, 10000);
const syncText = (page, text) => page.waitText(account + ' .sync-text', text, 12000);

export const openRoute = (page, origin, route = '') => page.navigate(origin + '/#/' + route);

export async function offline(page, value) {
  await page.send('Network.emulateNetworkConditions', {
    offline: value, latency: 0, downloadThroughput: -1, uploadThroughput: -1
  });
  await until(() => page.eval((value) => navigator.onLine === !value, value), value ? '浏览器断网' : '浏览器联网');
}

async function holdRequest(page, path) {
  await page.eval((path) => {
    const fetch = window.fetch;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    window.fetch = async (url, init) => {
      if (String(url).includes(path)) await gate;
      return fetch(url, init);
    };
    window.s2Release = () => { window.fetch = fetch; release(); };
  }, path);
  return () => page.eval(() => window.s2Release());
}

async function tabTo(page, selector, label = '') {
  for (let attempt = 0; attempt < 60; attempt++) {
    const focused = await page.eval((selector, label) => {
      const el = document.activeElement;
      return el.matches(selector) && (!label || el.innerText.trim() === label);
    }, selector, label);
    if (focused) return;
    await page.key('Tab');
  }
  throw new Error('Tab 无法到达 ' + selector + ' ' + label);
}

async function focusVisible(page) {
  return page.eval(() => {
    const el = document.activeElement;
    const style = getComputedStyle(el);
    return el.matches(':focus-visible') &&
      (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0 || style.boxShadow !== 'none');
  });
}

async function verifyDialogFocus(page, name, initial, tag, directory, quick) {
  const label = name === 'logout' ? '退出登录' : '注销账号';
  const dialog = '[role="dialog"][aria-labelledby="' + name + '-modal-title"]';
  const focus = () => page.eval((selector) => {
    const el = document.activeElement;
    return { id: el.id, label: el.getAttribute('aria-label') || el.innerText.trim().slice(0, 70),
      inside: !!el.closest(selector) };
  }, dialog);
  const record = { closes: {} };
  for (const method of ['escape', 'cancel', 'scrim']) {
    await tabTo(page, account + ' button', label);
    await page.key('Enter');
    await page.wait(dialog);
    await until(async () => {
      const active = await focus();
      return active.inside && (active.id === initial || active.label === initial);
    }, label + '初始焦点');
    const background = await page.eval((selector) => {
      const card = document.querySelector(selector);
      const selectors = ['#account-section .account-actions button', '.theme-btn', 'a.logo', '.pill-nav a'];
      return Object.fromEntries(selectors.map((target) => [target, !!document.querySelector(target)?.closest('[inert]') && !card.closest('[inert]')]));
    }, dialog);
    assert.ok(Object.values(background).every(Boolean), label + '背景未被 inert 隔离');
    if (method === 'escape') {
      record.initial = await focus();
      record.background = background;
      record.cycles = {};
      for (const [direction, modifier] of [['Tab', 0], ['Shift+Tab', 8]]) {
        const cycle = [];
        for (let i = 0; i < 8; i++) {
          await page.key('Tab', modifier);
          cycle.push(await focus());
        }
        record.cycles[direction] = cycle;
        assert.ok(cycle.every((item) => item.inside), label + '焦点移出弹窗');
        assert.ok(new Set(cycle.map(({ id, label }) => id || label)).size > 1, label + '焦点未在控件间移动');
      }
    }
    if (method === 'escape') await page.key('Escape');
    if (method === 'cancel') await page.click(dialog + ' button', '取消');
    if (method === 'scrim') {
      const point = { x: 12, y: 12 };
      assert.ok(await page.eval(({ x, y }) => !!document.elementFromPoint(x, y)?.matches('.modal-scrim'), point),
        label + '遮罩不在点击位置');
      await page.clickAt(point);
    }
    const restored = await until(() => page.eval((selector, label) => {
      const inert = document.querySelectorAll('[inert]').length;
      const active = document.activeElement;
      return !document.querySelector(selector) && inert === 0 && active.matches('#account-section .account-actions button')
        && active.innerText.trim() === label && { inert, focus: active.innerText.trim() };
    }, dialog, label), label + '关闭后清除 inert 并归还焦点');
    if (!quick) await page.shot(join(directory, [tag, name, method, 'restored'].join('-') + '.png'));
    await page.click('.theme-btn', '书房');
    await until(() => page.eval(() => document.documentElement.dataset.theme === ''), '关闭后可切换书房配色');
    await page.click('.theme-btn', '晨雾');
    await until(() => page.eval(() => document.documentElement.dataset.theme === 'mist'), '恢复晨雾配色');
    record.closes[method] = { ...restored, backgroundClickable: true };
  }
  return record;
}

export async function loginUi(page, credentials, keyboard = false) {
  await page.wait(username, 10000);
  if (keyboard) {
    await tabTo(page, username);
    const visible = await focusVisible(page);
    await page.send('Input.insertText', { text: credentials.username });
    await tabTo(page, password);
    await page.send('Input.insertText', { text: credentials.password });
    await page.key('Enter');
    return visible;
  }
  await page.fill(username, credentials.username);
  await page.fill(password, credentials.password);
  await page.click(submit);
}

async function logOut(page, clear = false) {
  if (!await page.query('[role="dialog"] #logout-modal-title')) await button(page, '退出登录');
  await page.click('[role="dialog"] button', clear ? '清除本机学习数据并退出' : '保留本机数据并退出');
  await page.wait(username + ', #account-reg-username');
  if (await page.query('#account-reg-username')) await button(page, '登录');
  await page.wait(username);
}

function matrix(tag, directory, axe, evidence, options) {
  return async (page, state) => {
    if (options.quick) return;
    await page.send('Page.bringToFront');
    if (!await page.eval(() => !!window.axe)) await page.js(axe + '\n;void 0');
    const theme = async (palette) => page.eval((palette) => {
      document.documentElement.dataset.theme = palette;
      scrollTo(0, 0);
    }, palette);
    try {
      for (const palette of ['mist', '', 'mint', 'violet']) {
        await theme(palette);
        for (const scheme of ['light', 'dark']) {
          await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
          await page.pointer('mouseMoved', { x: 2, y: 2 });
          // Text and backgrounds can use different transitions when switching color schemes.
          await sleep(350);
          for (const width of [375, 1280]) {
            await page.viewport(width, 900);
            const key = [tag, state, palette || 'study', scheme, width].join('-');
            const scan = await page.eval(async () => {
              await document.fonts.ready;
              // Viewport changes can start new CSS transitions after the scheme switch.
              const painted = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
              await painted();
              await Promise.allSettled(document.getAnimations()
                .filter((animation) => animation instanceof CSSTransition)
                .map((animation) => animation.finished));
              await painted();
              const { violations, incomplete } = await axe.run(document, {
                runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }
              });
              const mark = document.querySelector('a.logo[href="#/"] .os');
              const isBrandMark = mark?.innerText.trim() === 'OS' &&
                mark.closest('a').innerText.replace(/\s+/g, ' ').trim() === 'Learning OS';
              return {
                version: axe.version, width: document.documentElement.clientWidth,
                horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                violations: violations.map(({ id, impact, nodes }) => ({
                  id, impact, nodes: nodes.map(({ target, failureSummary }) => ({
                    target, failureSummary,
                    disposition: id === 'color-contrast' && target.length === 1 && target[0] === '.os' && isBrandMark
                      ? '品牌标识（同 M02 复核口径）' : null
                  }))
                })),
                incomplete: incomplete.map(({ id, nodes }) => ({ id, nodes: nodes.length }))
              };
            });
            await page.shot(join(directory, key + '.png'));
            evidence.push({ state, palette: palette || 'study', scheme, width, screenshot: key + '.png', ...scan });
          }
        }
      }
    } finally {
      await theme('mist');
      await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      await page.viewport(1280);
    }
  };
}

async function ensureLearning(page) {
  return page.eval(async () => {
    const { learning } = window.s2;
    const article = await learning.createArticle({ title: 'S2 local article', kind: 'text',
      blocks: [{ type: 'p', text: 'A quiet garden has a blue door.' }] });
    const { entry } = await learning.lookup('memory');
    await learning.saveWord(entry, { articleId: article.id, articleTitle: article.title, sentence: 'A good memory helps.' });
    await learning.logReading(article.id, 4);
    return article.id;
  });
}

async function assertLearning(page, articleId, kept) {
  const counts = await page.eval(async (id) => {
    const { db, learning } = window.s2;
    return { article: !!await learning.getArticle(id), words: await db.words.count(),
      days: await db.readingDays.count(), reading: await db.readingRecords.count() };
  }, articleId);
  assert.deepEqual(counts, { article: true, words: Number(kept), days: Number(kept), reading: Number(kept) });
}

export async function runUi({ tag, page, other, local, fixture, origin, localOrigin, directory, axe, attach, options, result }) {
  const { cases, visuals, exceptions } = result;
  const capture = matrix(tag, directory, axe, visuals, options);
  const identity = { username: 'ui_s2_' + tag, password: original };
  const modified = { ...identity, password: updated };
  const note = (id, detail) => { cases[id] = { status: '通过', detail }; console.log(tag, id, '通过'); };

  await openRoute(local, localOrigin, 'settings');
  await local.waitText(account, '当前为本机使用，数据只保存在这台设备上。');
  assert.equal(await local.query(dot + ', ' + username), false);
  await capture(local, 'local');
  await openRoute(local, localOrigin);
  await local.wait('.shelf');
  assert.equal(await local.query('.home-account-hint, ' + dot), false);
  note('U01', '未设置 LO_API；设置、顶栏与首页均为本机模式');

  await openRoute(page, origin);
  await page.waitText('.home-account-hint', '注册后可在多台设备同步');
  await openRoute(page, origin, 'settings');
  await attach(page);
  await page.wait(username, 10000);
  await capture(page, 'login');
  await button(page, '注册');
  await page.fill('#account-reg-username', 'a-b');
  await page.click(submit);
  await alertText(page, '用户名需为 3–20 位字母、数字或下划线');
  await page.fill('#account-reg-username', identity.username);
  await page.fill('#account-reg-password', 'short');
  await page.click(submit);
  await alertText(page, '至少 8 位');
  await page.fill('#account-reg-password', identity.password);
  await page.fill('#account-reg-confirm', 'mismatch');
  await page.click(submit);
  await alertText(page, '两次输入的密码不一致');
  await page.fill('#account-reg-confirm', identity.password);
  await page.click(submit);
  await alertText(page, '请先阅读并同意《隐私说明》');
  await capture(page, 'registration-validation');
  await page.click('#account-agree-privacy');
  const registerRelease = await holdRequest(page, '/auth/register');
  try {
    await page.click(submit);
    await page.waitText(submit, '正在注册');
    assert.equal(await page.eval((s) => document.querySelector(s).disabled, submit), true);
    await capture(page, 'registering');
  } finally {
    await registerRelease();
  }
  await syncText(page, '已同步');

  await openRoute(other, origin, 'settings');
  await attach(other);
  await other.wait(username);
  await button(other, '注册');
  await other.fill('#account-reg-username', identity.username);
  await other.fill('#account-reg-password', identity.password);
  await other.fill('#account-reg-confirm', identity.password);
  await other.click('#account-agree-privacy');
  await other.click(submit);
  await alertText(other, '用户名已被使用');
  note('U02', '校验错误与真实 409；注册过程中按钮禁用');

  await logOut(page);
  await loginUi(page, { ...identity, password: 'fixture-wrong-s2' });
  await alertText(page, '用户名或密码不正确');
  await openRoute(page, origin, 'privacy');
  await page.wait('.privacy-paper');
  await openRoute(page, origin, 'settings');
  const syncRelease = await holdRequest(page, '/api/sync?');
  try {
    result.keyboardLoginFocus = await loginUi(page, identity, true);
    await page.wait(dot + '.is-syncing', 12000);
    await syncText(page, '同步中');
    await capture(page, 'syncing');
  } finally {
    await syncRelease();
  }
  await syncText(page, '已同步');
  await page.wait(dot + '[aria-label*="已同步"]');
  await capture(page, 'signed-in');
  cases.U03 = { status: '待测', detail: '错误密码、键盘登录、同步中到已同步已通过，待验证真实 429' };

  await button(other, '登录');
  await loginUi(other, identity);
  await syncText(other, '已同步');
  const localArticle = await ensureLearning(page);
  const otherArticle = await ensureLearning(other);
  await button(page, '修改密码');
  await page.fill('#chg-old-pwd', original);
  await page.fill('#chg-new-pwd', updated);
  await page.fill('#chg-confirm-pwd', updated);
  await page.click(submit, '保存新密码');
  await page.waitText(account, '密码已修改');
  await syncText(page, '已同步');
  await other.click('.sync-now-btn');
  await other.wait(username);
  assert.equal(await other.query(dot), false);
  await assertLearning(other, otherArticle, true);
  note('U05', 'B 在下次同步收到 401 后回到登录，词本、阅读记录和文章仍在');

  await tabTo(page, account + ' button', '退出登录');
  result.keyboardLogoutFocus = await focusVisible(page);
  result.dialogFocus = {};
  for (const [name, initial] of [['logout', '保留本机数据并退出'], ['delete', 'delete-account-password']]) {
    try {
      result.dialogFocus[name] = await verifyDialogFocus(page, name, initial, tag, directory, options.quick);
    } catch (error) {
      result.dialogFocus[name] = { error: error.message };
      if (!options.quick) await page.shot(join(directory, tag + '-' + name + '-focus-failure.png'));
      await page.key('Escape');
    }
  }
  await tabTo(page, account + ' button', '退出登录');
  await page.key('Enter');
  await page.wait('#logout-modal-title');
  await capture(page, 'logout-dialog');
  await tabTo(page, '[role="dialog"] button', '保留本机数据并退出');
  await page.key('Enter');
  await page.wait(username);
  await assertLearning(page, localArticle, true);
  await loginUi(page, modified);
  await syncText(page, '已同步');
  await logOut(page, true);
  await assertLearning(page, localArticle, false);
  note('U06', '键盘完成保留式退出；清除式退出移除词本与阅读数据，文章保留');

  const temporary = await fixture.resetPassword(identity.username);
  await loginUi(page, { ...identity, password: temporary });
  await page.wait('#force-old-pwd');
  await page.eval(() => { window.s2BeforeReload = true; });
  await page.send('Page.reload');
  await until(() => page.eval(() => !window.s2BeforeReload && !!document.querySelector('#force-old-pwd')),
    '重新打开页面仍须修改临时密码', 12000);
  await attach(page);
  assert.equal(await page.query('.sync-now-btn, .account-actions, ' + username), false);
  await capture(page, 'temporary-password');
  await page.fill('#force-old-pwd', temporary);
  await page.fill('#force-new-pwd', original);
  await page.fill('#force-confirm-pwd', original);
  await page.click(submit, '设置新密码并继续');
  await syncText(page, '已同步');
  assert.equal(await page.query('#force-old-pwd'), false);
  note('U04', '实际执行 reset-password，登录只显示强制改密；改密后自动同步');

  await offline(page, true);
  try {
    await syncText(page, '当前离线');
    await page.wait(dot + '.is-offline');
    await capture(page, 'offline');
  } finally {
    await offline(page, false);
  }
  await syncText(page, '已同步');
  await fixture.stop();
  try {
    await page.click('.sync-now-btn');
    const error = await syncText(page, '同步出错');
    assert.match(error, /无法连接|账号服务/);
    await page.wait(dot + '.is-error');
    await capture(page, 'sync-error');
  } finally {
    await fixture.start();
  }
  await page.click('.sync-now-btn');
  await syncText(page, '已同步');
  note('U08', '浏览器断网显示离线，联网自动恢复；真实账号进程停机显示中文错误');

  await page.click(account + ' a[href="#/privacy"]');
  await page.wait('.privacy-paper');
  const expected = (await readFile('docs/design/privacy.md', 'utf8')).split(/\r?\n/).slice(1).join('\n')
    .replace(/^#+\s+|^-\s+/gm, '').replaceAll('**', '').replace(/\s+/g, ' ').trim();
  const actual = await page.eval(() => document.querySelector('.privacy-paper').innerText
    .replace('Learning OS 隐私说明', '').replace(/\s+/g, ' ').trim());
  assert.equal(actual, expected);
  await capture(page, 'privacy');
  await page.click('.privacy-topbar button', '返回');
  assert.equal(await page.eval(() => location.hash), '#/settings');
  await syncText(page, '已同步');
  note('U09', '隐私文本逐段匹配设计文档，从设置进入并返回原路由');

  const before = await fixture.inspect(identity.username);
  assert.ok(before.id && before.sync_records > 0 && before.sync_receipts > 0 && before.login_sessions > 0);
  await button(page, '注销账号');
  await page.wait('#delete-modal-title');
  await capture(page, 'delete-confirmation');
  assert.equal(await page.eval(() => document.querySelector('[role="dialog"] button[type="submit"]').disabled), true);
  await page.fill('#delete-account-password', 'fixture-wrong-delete');
  await page.click('[role="dialog"] button[type="submit"]');
  await page.waitText('[role="dialog"] ' + alert, '用户名或密码不正确');
  await capture(page, 'delete-error');
  const countsBeforeDelete = await page.eval(async () => ({ words: await window.s2.db.words.count(),
    days: await window.s2.db.readingDays.count() }));
  await page.fill('#delete-account-password', original);
  await page.click('[role="dialog"] button[type="submit"]');
  await page.wait(username);
  assert.equal(await page.query(dot), false);
  assert.deepEqual(await fixture.inspect(identity.username, before.id), {
    id: null, login_sessions: 0, sync_records: 0, sync_receipts: 0, active_words: 0
  });
  assert.deepEqual(await page.eval(async () => ({ words: await window.s2.db.words.count(),
    days: await window.s2.db.readingDays.count() })), countsBeforeDelete);
  assert.ok(await page.eval((id) => window.s2.learning.getArticle(id), localArticle));
  note('U07', '弹窗确认与口令校验；注销后回到未登录，本机保留，SQLite 账号、会话、同步记录和回执均已删除');

  await fixture.clearRateWindows();
  const failures = await page.eval(async () => {
    const statuses = [];
    for (let i = 0; i < 10; i++) {
      const response = await fetch('./api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LO-Client': '1' },
        body: JSON.stringify({ username: 'fixture_rate_s2', password: 'fixture-wrong-s2' })
      });
      statuses.push(response.status);
    }
    const fetchLogin = window.fetch;
    window.fetch = async (url, init) => {
      const response = await fetchLogin(url, init);
      if (String(url).includes('/auth/login')) window.s2LoginStatus = response.status;
      return response;
    };
    return statuses;
  });
  assert.deepEqual(failures, Array(10).fill(401));
  await loginUi(page, { username: 'fixture_rate_s2', password: 'fixture-wrong-s2' });
  await alertText(page, '请');
  assert.equal(await page.eval(() => window.s2LoginStatus), 429);
  assert.match(await page.text(account + ' ' + alert), /频繁|次数|分钟/);
  await capture(page, 'login-rate-limit');
  await fixture.clearRateWindows();
  note('U03', '真实 401 与 429 中文提示；键盘登录，顶栏从同步中变为已同步');

  const violations = visuals.flatMap((item) => item.violations);
  const actionable = violations.filter(({ impact, nodes }) =>
    ['critical', 'serious'].includes(impact) && nodes.some((node) => !node.disposition));
  const dialogErrors = Object.fromEntries(Object.entries(result.dialogFocus).flatMap(([name, value]) =>
    value.error ? [[name, value.error]] : []));
  const failed = !result.keyboardLoginFocus || !result.keyboardLogoutFocus || Object.keys(dialogErrors).length > 0 ||
    visuals.some((item) => item.horizontalOverflow) || actionable.length > 0 || exceptions.length > 0;
  cases.U10 = { status: failed ? '失败' : options.quick ? '未测' : '通过',
    detail: { screenshots: visuals.length, violations: violations.length,
      keyboardLoginFocus: result.keyboardLoginFocus, keyboardLogoutFocus: result.keyboardLogoutFocus,
      actionable: actionable.length, dialogErrors, exceptions: exceptions.length } };
  console.log(tag, 'U10', cases.U10.status);
}
