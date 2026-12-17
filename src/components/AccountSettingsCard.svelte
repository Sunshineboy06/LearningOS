<script lang="ts">
  import { tick } from 'svelte';
  import {
    AccountError,
    accountAvailable,
    changePassword,
    deleteAccount,
    getCurrentUser,
    getSyncStatus,
    login,
    logout,
    onAccountChanged,
    onSyncStatus,
    register,
    syncNow,
    type AccountUser,
    type SyncStatus
  } from '../lib';
  import { formatRelativeTime } from './format';
  import Icon from './Icon.svelte';

  interface Props {
    focusRequested?: boolean;
    onFocusHandled?: () => void;
  }

  let { focusRequested = false, onFocusHandled }: Props = $props();

  let sectionEl = $state<HTMLElement | null>(null);

  // Availability & session state
  let checking = $state(true);
  let available = $state(false);
  let user = $state<AccountUser | null>(null);
  let syncStatus = $state<SyncStatus>(getSyncStatus());
  let nowMs = $state(Date.now());

  // Auth form state (signed out)
  let authMode = $state<'login' | 'register'>('login');
  let loginUsername = $state('');
  let loginPassword = $state('');
  let showLoginPwd = $state(false);

  let regUsername = $state('');
  let regPassword = $state('');
  let regConfirm = $state('');
  let showRegPwd = $state(false);
  let showRegConfirm = $state(false);
  let agreePrivacy = $state(false);

  let authSubmitting = $state(false);
  let authError = $state('');

  // Forced or voluntary password change state
  let showChangePwd = $state(false);
  let oldPwd = $state('');
  let newPwd = $state('');
  let confirmNewPwd = $state('');
  let showOldPwd = $state(false);
  let showNewPwd = $state(false);
  let showConfirmNewPwd = $state(false);
  let pwdSubmitting = $state(false);
  let pwdError = $state('');

  // Status feedback when signed in
  let accountNotice = $state('');

  // Logout choice modal
  let showLogoutModal = $state(false);
  let logoutSubmitting = $state(false);
  let logoutError = $state('');
  let logoutBtnEl = $state<HTMLButtonElement | null>(null);
  let logoutBackdropEl = $state<HTMLDivElement | null>(null);
  let logoutModalEl = $state<HTMLDivElement | null>(null);
  let logoutKeepBtnEl = $state<HTMLButtonElement | null>(null);

  // Delete account modal
  let showDeleteModal = $state(false);
  let deletePassword = $state('');
  let showDeletePwd = $state(false);
  let deleteSubmitting = $state(false);
  let deleteError = $state('');
  let deleteBtnEl = $state<HTMLButtonElement | null>(null);
  let deleteBackdropEl = $state<HTMLDivElement | null>(null);
  let deleteModalEl = $state<HTMLDivElement | null>(null);
  let deletePwdInputEl = $state<HTMLInputElement | null>(null);

  // Modal focus restoration and background inert management
  let modalTriggerEl: HTMLElement | null = null;
  let inertElements: HTMLElement[] = [];

  const USERNAME_RE = /^[a-z0-9_]{3,20}$/i;

  function validateUsername(raw: string): { valid: boolean; tone: 'muted' | 'ok' | 'warn'; message: string } {
    const trimmed = raw.trim();
    if (!trimmed) {
      return { valid: false, tone: 'muted', message: '3–20 位英文字母、数字或下划线（不区分大小写）' };
    }
    if (!/^[a-z0-9_]+$/i.test(trimmed)) {
      return { valid: false, tone: 'warn', message: '只能包含英文字母、数字和下划线（_）' };
    }
    if (trimmed.length < 3) {
      return { valid: false, tone: 'warn', message: `还需至少 ${3 - trimmed.length} 个字符（共 3–20 位）` };
    }
    if (trimmed.length > 20) {
      return { valid: false, tone: 'warn', message: `已超出 ${trimmed.length - 20} 个字符（最多 20 位）` };
    }
    return { valid: true, tone: 'ok', message: '用户名格式符合要求' };
  }

  function validatePassword(
    pwd: string,
    usernameToCompare?: string
  ): { valid: boolean; tone: 'muted' | 'ok' | 'warn'; message: string } {
    if (!pwd) {
      return { valid: false, tone: 'muted', message: '8–64 位字符，不能与用户名相同' };
    }
    if (pwd.length < 8) {
      return { valid: false, tone: 'warn', message: `至少 8 位（当前 ${pwd.length} 位）` };
    }
    if (pwd.length > 64) {
      return { valid: false, tone: 'warn', message: `最多 64 位（当前 ${pwd.length} 位）` };
    }
    if (usernameToCompare && pwd.toLowerCase() === usernameToCompare.trim().toLowerCase()) {
      return { valid: false, tone: 'warn', message: '密码不能与用户名相同' };
    }
    return { valid: true, tone: 'ok', message: '密码长度符合要求' };
  }

  function validateConfirm(
    pwd: string,
    confirm: string
  ): { valid: boolean; tone: 'muted' | 'ok' | 'warn'; message: string } {
    if (!confirm) {
      return { valid: false, tone: 'muted', message: '请再次输入相同的密码' };
    }
    if (confirm !== pwd) {
      return { valid: false, tone: 'warn', message: '两次输入的密码不一致' };
    }
    return { valid: true, tone: 'ok', message: '两次输入的密码一致' };
  }

  let loginUserHint = $derived.by(() => {
    const trimmed = loginUsername.trim();
    if (!trimmed) return { tone: 'muted' as const, message: '3–20 位字母、数字或下划线' };
    if (!USERNAME_RE.test(trimmed)) return validateUsername(trimmed);
    return { tone: 'muted' as const, message: '3–20 位字母、数字或下划线' };
  });

  let loginPwdHint = $derived.by(() => {
    if (!loginPassword) return { tone: 'muted' as const, message: '密码长度 8–64 位' };
    if (loginPassword.length < 8 || loginPassword.length > 64) {
      return { tone: 'muted' as const, message: `已输入 ${loginPassword.length} 位（常规密码为 8–64 位）` };
    }
    return { tone: 'muted' as const, message: `已输入 ${loginPassword.length} 位` };
  });

  let regUserHint = $derived(validateUsername(regUsername));
  let regPwdHint = $derived(validatePassword(regPassword, regUsername));
  let regConfirmHint = $derived(validateConfirm(regPassword, regConfirm));

  let chgNewPwdHint = $derived(validatePassword(newPwd, user?.username));
  let chgConfirmHint = $derived(validateConfirm(newPwd, confirmNewPwd));

  let syncSummary = $derived.by(() => {
    const phase = syncStatus.phase;
    const pendingText = syncStatus.pending > 0 ? ` · 待上传 ${syncStatus.pending} 条` : '';
    if (phase === 'syncing') {
      return { dot: 'syncing' as const, text: '同步中…' };
    }
    if (phase === 'error') {
      return {
        dot: 'error' as const,
        text: `同步出错：${syncStatus.error || '请稍后重试'}${pendingText}`
      };
    }
    if (phase === 'offline') {
      return {
        dot: 'offline' as const,
        text: `当前离线，联网后自动同步${pendingText}`
      };
    }
    if (phase === 'idle') {
      const timeText = syncStatus.lastSyncedAt
        ? `已同步 · ${formatRelativeTime(syncStatus.lastSyncedAt, nowMs)}`
        : '已就绪';
      return {
        dot: 'idle' as const,
        text: `${timeText}${pendingText}`
      };
    }
    return {
      dot: 'offline' as const,
      text: `等待同步${pendingText}`
    };
  });

  $effect(() => {
    let active = true;
    void Promise.all([accountAvailable(), getCurrentUser()])
      .then(([avail, current]) => {
        if (!active) return;
        available = avail;
        user = current;
        syncStatus = getSyncStatus();
      })
      .catch(() => {
        if (!active) return;
        available = false;
        user = null;
      })
      .finally(() => {
        if (active) checking = false;
      });

    const unsubAccount = onAccountChanged((nextUser) => {
      user = nextUser;
      if (nextUser) available = true;
      if (!nextUser) {
        showChangePwd = false;
        showLogoutModal = false;
        showDeleteModal = false;
        resetPasswordFields();
      }
    });

    const unsubSync = onSyncStatus((nextStatus) => {
      syncStatus = nextStatus;
      nowMs = Date.now();
    });

    const timer = setInterval(() => {
      nowMs = Date.now();
    }, 30_000);

    return () => {
      active = false;
      unsubAccount();
      unsubSync();
      clearInterval(timer);
    };
  });

  $effect(() => {
    if (!focusRequested) return;
    void tick().then(() => {
      sectionEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      onFocusHandled?.();
    });
  });

  function resetPasswordFields() {
    oldPwd = '';
    newPwd = '';
    confirmNewPwd = '';
    showOldPwd = false;
    showNewPwd = false;
    showConfirmNewPwd = false;
    pwdError = '';
  }

  function switchAuthMode(next: 'login' | 'register') {
    if (authSubmitting || authMode === next) return;
    authMode = next;
    authError = '';
  }

  function errorMessage(err: unknown, fallback: string): string {
    if (err instanceof AccountError || err instanceof Error) {
      return err.message || fallback;
    }
    return fallback;
  }

  async function handleLoginSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (authSubmitting) return;
    authError = '';
    accountNotice = '';

    const cleanUser = loginUsername.trim();
    if (!cleanUser) {
      authError = '请输入用户名';
      return;
    }
    if (!loginPassword) {
      authError = '请输入密码';
      return;
    }

    authSubmitting = true;
    try {
      const loggedIn = await login(cleanUser, loginPassword);
      user = loggedIn;
      loginPassword = '';
      showLoginPwd = false;
      resetPasswordFields();
    } catch (err) {
      authError = errorMessage(err, '登录失败，请稍后重试');
    } finally {
      authSubmitting = false;
    }
  }

  async function handleRegisterSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (authSubmitting) return;
    authError = '';
    accountNotice = '';

    const cleanUser = regUsername.trim();
    const userCheck = validateUsername(cleanUser);
    if (!cleanUser) {
      authError = '请输入用户名';
      return;
    }
    if (!userCheck.valid) {
      authError = '用户名需为 3–20 位字母、数字或下划线';
      return;
    }
    const pwdCheck = validatePassword(regPassword, cleanUser);
    if (!regPassword) {
      authError = '请输入密码';
      return;
    }
    if (!pwdCheck.valid) {
      authError = pwdCheck.message;
      return;
    }
    if (regPassword !== regConfirm) {
      authError = '两次输入的密码不一致';
      return;
    }
    if (!agreePrivacy) {
      authError = '请先阅读并同意《隐私说明》';
      return;
    }

    authSubmitting = true;
    try {
      const registered = await register(cleanUser, regPassword, agreePrivacy);
      user = registered;
      regPassword = '';
      regConfirm = '';
      showRegPwd = false;
      showRegConfirm = false;
      agreePrivacy = false;
      resetPasswordFields();
    } catch (err) {
      authError = errorMessage(err, '注册失败，请稍后重试');
    } finally {
      authSubmitting = false;
    }
  }

  async function handleChangePasswordSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (pwdSubmitting || !user) return;
    pwdError = '';
    accountNotice = '';

    if (!oldPwd) {
      pwdError = user.mustChangePassword ? '请输入临时密码' : '请输入原密码';
      return;
    }
    const pwdCheck = validatePassword(newPwd, user.username);
    if (!newPwd) {
      pwdError = '请输入新密码';
      return;
    }
    if (!pwdCheck.valid) {
      pwdError = pwdCheck.message;
      return;
    }
    if (newPwd !== confirmNewPwd) {
      pwdError = '两次输入的新密码不一致';
      return;
    }

    const wasForced = Boolean(user.mustChangePassword);
    pwdSubmitting = true;
    try {
      await changePassword(oldPwd, newPwd);
      const refreshed = await getCurrentUser();
      if (refreshed) user = refreshed;
      else if (user) user = { ...user, mustChangePassword: undefined };
      resetPasswordFields();
      showChangePwd = false;
      accountNotice = wasForced ? '新密码已设置，正在同步数据。' : '密码已修改，其他设备需重新登录。';
    } catch (err) {
      pwdError = errorMessage(err, '修改密码失败，请稍后重试');
    } finally {
      pwdSubmitting = false;
    }
  }

  async function handleSyncNow() {
    if (syncStatus.phase === 'syncing') return;
    accountNotice = '';
    await syncNow();
  }

  const FOCUSABLE_SELECTOR =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function getFocusableElements(container: HTMLElement): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (el) => !el.hasAttribute('disabled') && el.getClientRects().length > 0
    );
  }

  function releaseBackgroundInert() {
    for (const el of inertElements) {
      el.inert = false;
    }
    inertElements = [];
  }

  function trapBackgroundInert(backdropEl: HTMLElement) {
    releaseBackgroundInert();
    const trapped: HTMLElement[] = [];
    let current: HTMLElement | null = backdropEl;
    while (current && current !== document.body) {
      const parent: HTMLElement | null = current.parentElement;
      if (!parent) break;
      for (const child of Array.from(parent.children)) {
        if (child === current || !(child instanceof HTMLElement)) continue;
        if (!child.inert) {
          child.inert = true;
          trapped.push(child);
        }
      }
      current = parent;
    }
    inertElements = trapped;
  }

  $effect(() => {
    const activeBackdrop = showLogoutModal
      ? logoutBackdropEl
      : showDeleteModal
        ? deleteBackdropEl
        : null;
    if (!activeBackdrop) {
      releaseBackgroundInert();
      return;
    }
    trapBackgroundInert(activeBackdrop);
    return () => {
      releaseBackgroundInert();
    };
  });

  function openLogoutModal() {
    modalTriggerEl =
      (document.activeElement instanceof HTMLElement ? document.activeElement : null) ?? logoutBtnEl;
    logoutError = '';
    showLogoutModal = true;
    void tick().then(() => logoutKeepBtnEl?.focus());
  }

  async function confirmLogout(keepLocalData: boolean) {
    if (logoutSubmitting) return;
    logoutError = '';
    logoutSubmitting = true;
    try {
      await logout({ keepLocalData });
      showLogoutModal = false;
      modalTriggerEl = null;
      user = null;
      accountNotice = keepLocalData ? '已退出登录，本机学习数据已保留。' : '已退出登录，本机学习数据已清除。';
    } catch (err) {
      logoutError = errorMessage(err, '退出登录失败，请稍后重试');
    } finally {
      logoutSubmitting = false;
    }
  }

  function openDeleteModal() {
    modalTriggerEl =
      (document.activeElement instanceof HTMLElement ? document.activeElement : null) ?? deleteBtnEl;
    deletePassword = '';
    showDeletePwd = false;
    deleteError = '';
    showDeleteModal = true;
    void tick().then(() => deletePwdInputEl?.focus());
  }

  async function handleDeleteSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (deleteSubmitting) return;
    deleteError = '';
    if (!deletePassword) {
      deleteError = '请输入当前密码以确认注销';
      return;
    }
    deleteSubmitting = true;
    try {
      await deleteAccount(deletePassword);
      showDeleteModal = false;
      modalTriggerEl = null;
      deletePassword = '';
      user = null;
      accountNotice = '账号及服务器数据已删除，本机数据已保留。';
    } catch (err) {
      deleteError = errorMessage(err, '注销失败，请检查密码后重试');
    } finally {
      deleteSubmitting = false;
    }
  }

  function closeModals() {
    if (logoutSubmitting || deleteSubmitting) return;
    const wasLogout = showLogoutModal;
    const wasDelete = showDeleteModal;
    showLogoutModal = false;
    showDeleteModal = false;
    releaseBackgroundInert();
    const restoreTarget =
      (modalTriggerEl && modalTriggerEl.isConnected ? modalTriggerEl : null) ??
      (wasLogout ? logoutBtnEl : wasDelete ? deleteBtnEl : null);
    modalTriggerEl = null;
    if (restoreTarget) {
      void tick().then(() => {
        if (restoreTarget.isConnected) {
          restoreTarget.focus();
        }
      });
    }
  }

  function handleWindowKeydown(e: KeyboardEvent) {
    if (!showLogoutModal && !showDeleteModal) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      closeModals();
      return;
    }

    if (e.key === 'Tab') {
      const dialogEl = showLogoutModal ? logoutModalEl : deleteModalEl;
      if (!dialogEl) return;
      const focusables = getFocusableElements(dialogEl);
      if (focusables.length === 0) {
        e.preventDefault();
        dialogEl.focus();
        return;
      }
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const currentIndex = active ? focusables.indexOf(active) : -1;
      if (e.shiftKey) {
        if (currentIndex <= 0) {
          e.preventDefault();
          focusables[focusables.length - 1].focus();
        }
      } else if (currentIndex === -1 || currentIndex >= focusables.length - 1) {
        e.preventDefault();
        focusables[0].focus();
      }
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<section
  id="account-section"
  bind:this={sectionEl}
  class="tile-card settings-card"
  aria-labelledby="account-heading"
>
  <div class="section-head">
    <h2 id="account-heading" class="section-title">账号与同步</h2>
    {#if checking}
      <p class="section-desc">正在检查账号服务状态…</p>
    {:else if !available}
      <p class="section-desc">当前为本机使用，数据只保存在这台设备上。</p>
    {:else if !user}
      <p class="section-desc">注册后可在多台设备同步生词本、复习进度与阅读统计；不注册也能在本机完整使用。</p>
    {:else if user.mustChangePassword}
      <p class="section-desc">当前登录账号：<b>{user.username}</b></p>
    {:else}
      <p class="section-desc">已开启多设备云端同步，本机离线时仍可照常阅读与复习。</p>
    {/if}
  </div>

  {#if !checking && available}
    {#if !user}
      <!-- Signed-out: Login / Register tabs -->
      <div class="preset-row" role="group" aria-label="切换登录或注册">
        <button
          type="button"
          class="preset-chip"
          class:is-active={authMode === 'login'}
          aria-pressed={authMode === 'login'}
          disabled={authSubmitting}
          onclick={() => switchAuthMode('login')}
        >
          登录
        </button>
        <button
          type="button"
          class="preset-chip"
          class:is-active={authMode === 'register'}
          aria-pressed={authMode === 'register'}
          disabled={authSubmitting}
          onclick={() => switchAuthMode('register')}
        >
          注册
        </button>
      </div>

      {#if authMode === 'login'}
        <form class="form-grid" onsubmit={handleLoginSubmit} novalidate>
          <div class="field-group">
            <label class="field-label" for="account-login-username">用户名</label>
            <input
              id="account-login-username"
              type="text"
              class="field-input"
              autocomplete="username"
              autocapitalize="none"
              spellcheck="false"
              placeholder="3–20 位字母、数字或下划线"
              disabled={authSubmitting}
              bind:value={loginUsername}
            />
            <p
              class="field-hint"
              class:is-warn={loginUserHint.tone === 'warn'}
            >{loginUserHint.message}</p>
          </div>

          <div class="field-group">
            <label class="field-label" for="account-login-password">密码</label>
            <div class="password-wrap">
              <input
                id="account-login-password"
                type={showLoginPwd ? 'text' : 'password'}
                class="field-input password-input"
                autocomplete="current-password"
                placeholder="请输入密码"
                disabled={authSubmitting}
                bind:value={loginPassword}
              />
              <button
                type="button"
                class="icon-btn toggle-key-btn"
                aria-label={showLoginPwd ? '隐藏密码' : '显示密码'}
                onclick={() => (showLoginPwd = !showLoginPwd)}
              >
                <Icon name={showLoginPwd ? 'eye-off' : 'eye'} size={16} />
              </button>
            </div>
            <p class="field-hint">{loginPwdHint.message}</p>
          </div>

          <p class="account-note">
            忘记密码无法自助找回，请牢记。<a href="#/privacy" class="inline-link">查看《隐私说明》</a>
          </p>

          <div class="form-actions">
            <button type="submit" class="btn btn-primary" disabled={authSubmitting}>
              {authSubmitting ? '正在登录…' : '登录'}
            </button>
          </div>

          {#if authError}
            <div class="alert alert-error" role="alert">{authError}</div>
          {/if}
        </form>
      {:else}
        <form class="form-grid" onsubmit={handleRegisterSubmit} novalidate>
          <div class="field-group">
            <label class="field-label" for="account-reg-username">用户名</label>
            <input
              id="account-reg-username"
              type="text"
              class="field-input"
              autocomplete="username"
              autocapitalize="none"
              spellcheck="false"
              placeholder="例如 study_2026"
              disabled={authSubmitting}
              bind:value={regUsername}
            />
            <p
              class="field-hint"
              class:is-ok={regUserHint.tone === 'ok'}
              class:is-warn={regUserHint.tone === 'warn'}
            >{regUserHint.message}</p>
          </div>

          <div class="field-group">
            <label class="field-label" for="account-reg-password">密码</label>
            <div class="password-wrap">
              <input
                id="account-reg-password"
                type={showRegPwd ? 'text' : 'password'}
                class="field-input password-input"
                autocomplete="new-password"
                placeholder="8–64 位字符"
                disabled={authSubmitting}
                bind:value={regPassword}
              />
              <button
                type="button"
                class="icon-btn toggle-key-btn"
                aria-label={showRegPwd ? '隐藏密码' : '显示密码'}
                onclick={() => (showRegPwd = !showRegPwd)}
              >
                <Icon name={showRegPwd ? 'eye-off' : 'eye'} size={16} />
              </button>
            </div>
            <p
              class="field-hint"
              class:is-ok={regPwdHint.tone === 'ok'}
              class:is-warn={regPwdHint.tone === 'warn'}
            >{regPwdHint.message}</p>
          </div>

          <div class="field-group">
            <label class="field-label" for="account-reg-confirm">确认密码</label>
            <div class="password-wrap">
              <input
                id="account-reg-confirm"
                type={showRegConfirm ? 'text' : 'password'}
                class="field-input password-input"
                autocomplete="new-password"
                placeholder="再次输入密码"
                disabled={authSubmitting}
                bind:value={regConfirm}
              />
              <button
                type="button"
                class="icon-btn toggle-key-btn"
                aria-label={showRegConfirm ? '隐藏确认密码' : '显示确认密码'}
                onclick={() => (showRegConfirm = !showRegConfirm)}
              >
                <Icon name={showRegConfirm ? 'eye-off' : 'eye'} size={16} />
              </button>
            </div>
            <p
              class="field-hint"
              class:is-ok={regConfirmHint.tone === 'ok'}
              class:is-warn={regConfirmHint.tone === 'warn'}
            >{regConfirmHint.message}</p>
          </div>

          <div class="checkbox-row">
            <input
              id="account-agree-privacy"
              type="checkbox"
              class="checkbox-input"
              disabled={authSubmitting}
              bind:checked={agreePrivacy}
            />
            <span class="checkbox-text">
              <label for="account-agree-privacy">我已阅读并同意</label>
              <a href="#/privacy" class="inline-link">《隐私说明》</a>
            </span>
          </div>

          <p class="account-note">忘记密码无法自助找回，请牢记。</p>

          <div class="form-actions">
            <button type="submit" class="btn btn-primary" disabled={authSubmitting}><Icon name="user" size={16} />
              {authSubmitting ? '正在注册…' : '注册并同步'}
            </button>
          </div>

          {#if authError}
            <div class="alert alert-error" role="alert">{authError}</div>
          {/if}
        </form>
      {/if}

      {#if accountNotice}
        <div class="alert alert-success" role="status">{accountNotice}</div>
      {/if}
    {:else if user.mustChangePassword}
      <!-- Logged in with a temporary password: must change before anything else -->
      <div class="alert temp-pwd-banner" role="status">
        你在使用临时密码，请先设置新密码
      </div>

      <form class="form-grid" onsubmit={handleChangePasswordSubmit} novalidate>
        <div class="field-group">
          <label class="field-label" for="force-old-pwd">临时密码（原密码）</label>
          <div class="password-wrap">
            <input
              id="force-old-pwd"
              type={showOldPwd ? 'text' : 'password'}
              class="field-input password-input"
              autocomplete="current-password"
              placeholder="输入刚刚登录使用的临时密码"
              disabled={pwdSubmitting}
              bind:value={oldPwd}
            />
            <button
              type="button"
              class="icon-btn toggle-key-btn"
              aria-label={showOldPwd ? '隐藏临时密码' : '显示临时密码'}
              onclick={() => (showOldPwd = !showOldPwd)}
            >
              <Icon name={showOldPwd ? 'eye-off' : 'eye'} size={16} />
            </button>
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" for="force-new-pwd">新密码</label>
          <div class="password-wrap">
            <input
              id="force-new-pwd"
              type={showNewPwd ? 'text' : 'password'}
              class="field-input password-input"
              autocomplete="new-password"
              placeholder="8–64 位字符"
              disabled={pwdSubmitting}
              bind:value={newPwd}
            />
            <button
              type="button"
              class="icon-btn toggle-key-btn"
              aria-label={showNewPwd ? '隐藏新密码' : '显示新密码'}
              onclick={() => (showNewPwd = !showNewPwd)}
            >
              <Icon name={showNewPwd ? 'eye-off' : 'eye'} size={16} />
            </button>
          </div>
          <p
            class="field-hint"
            class:is-ok={chgNewPwdHint.tone === 'ok'}
            class:is-warn={chgNewPwdHint.tone === 'warn'}
          >{chgNewPwdHint.message}</p>
        </div>

        <div class="field-group">
          <label class="field-label" for="force-confirm-pwd">确认新密码</label>
          <div class="password-wrap">
            <input
              id="force-confirm-pwd"
              type={showConfirmNewPwd ? 'text' : 'password'}
              class="field-input password-input"
              autocomplete="new-password"
              placeholder="再次输入新密码"
              disabled={pwdSubmitting}
              bind:value={confirmNewPwd}
            />
            <button
              type="button"
              class="icon-btn toggle-key-btn"
              aria-label={showConfirmNewPwd ? '隐藏确认密码' : '显示确认密码'}
              onclick={() => (showConfirmNewPwd = !showConfirmNewPwd)}
            >
              <Icon name={showConfirmNewPwd ? 'eye-off' : 'eye'} size={16} />
            </button>
          </div>
          <p
            class="field-hint"
            class:is-ok={chgConfirmHint.tone === 'ok'}
            class:is-warn={chgConfirmHint.tone === 'warn'}
          >{chgConfirmHint.message}</p>
        </div>

        <div class="form-actions">
          <button type="submit" class="btn btn-primary" disabled={pwdSubmitting}><Icon name="check" size={16} />
            {pwdSubmitting ? '正在保存…' : '设置新密码并继续'}
          </button>
        </div>

        {#if pwdError}
          <div class="alert alert-error" role="alert">{pwdError}</div>
        {/if}
      </form>
    {:else}
      <!-- Signed in normally -->
      <div class="account-summary">
        <div class="account-meta">
          <div class="account-user-row">
            <span class="account-avatar" aria-hidden="true">
              <Icon name="user" size={16} />
            </span>
            <span class="account-username">{user.username}</span>
          </div>
          <div class="sync-row" role="status" aria-live="polite">
            <span
              class="sync-indicator"
              class:is-idle={syncSummary.dot === 'idle'}
              class:is-error={syncSummary.dot === 'error'}
              class:is-offline={syncSummary.dot === 'offline'}
              class:is-syncing={syncSummary.dot === 'syncing'}
              aria-hidden="true"
            ></span>
            <span class="sync-text" class:is-error={syncSummary.dot === 'error'}>{syncSummary.text}</span>
          </div>
        </div>

        <button
          type="button"
          class="btn btn-primary sync-now-btn"
          disabled={syncStatus.phase === 'syncing'}
          onclick={handleSyncNow}
        >
          <span class="sync-btn-icon" class:is-spinning={syncStatus.phase === 'syncing'} aria-hidden="true">
            <Icon name="sync" size={15} />
          </span>
          <span>{syncStatus.phase === 'syncing' ? '同步中…' : '立即同步'}</span>
        </button>
      </div>

      <div class="account-actions">
        <button
          type="button"
          class="btn"
          aria-expanded={showChangePwd}
          onclick={() => {
            showChangePwd = !showChangePwd;
            if (!showChangePwd) resetPasswordFields();
            accountNotice = '';
          }}
        ><Icon name="pen" size={16} />
          修改密码
        </button>
        <button bind:this={logoutBtnEl} type="button" class="btn" onclick={openLogoutModal}><Icon name="user" size={16} />退出登录</button>
        <button bind:this={deleteBtnEl} type="button" class="btn btn-danger" onclick={openDeleteModal}><Icon name="trash" size={16} />注销账号</button>
        <a href="#/privacy" class="privacy-link-btn">《隐私说明》</a>
      </div>

      {#if showChangePwd}
        <form class="sub-panel form-grid" onsubmit={handleChangePasswordSubmit} novalidate>
          <h3 class="sub-panel-title">修改密码</h3>

          <div class="field-group">
            <label class="field-label" for="chg-old-pwd">原密码</label>
            <div class="password-wrap">
              <input
                id="chg-old-pwd"
                type={showOldPwd ? 'text' : 'password'}
                class="field-input password-input"
                autocomplete="current-password"
                placeholder="输入当前密码"
                disabled={pwdSubmitting}
                bind:value={oldPwd}
              />
              <button
                type="button"
                class="icon-btn toggle-key-btn"
                aria-label={showOldPwd ? '隐藏原密码' : '显示原密码'}
                onclick={() => (showOldPwd = !showOldPwd)}
              >
                <Icon name={showOldPwd ? 'eye-off' : 'eye'} size={16} />
              </button>
            </div>
          </div>

          <div class="field-group">
            <label class="field-label" for="chg-new-pwd">新密码</label>
            <div class="password-wrap">
              <input
                id="chg-new-pwd"
                type={showNewPwd ? 'text' : 'password'}
                class="field-input password-input"
                autocomplete="new-password"
                placeholder="8–64 位字符"
                disabled={pwdSubmitting}
                bind:value={newPwd}
              />
              <button
                type="button"
                class="icon-btn toggle-key-btn"
                aria-label={showNewPwd ? '隐藏新密码' : '显示新密码'}
                onclick={() => (showNewPwd = !showNewPwd)}
              >
                <Icon name={showNewPwd ? 'eye-off' : 'eye'} size={16} />
              </button>
            </div>
            <p
            class="field-hint"
            class:is-ok={chgNewPwdHint.tone === 'ok'}
            class:is-warn={chgNewPwdHint.tone === 'warn'}
          >{chgNewPwdHint.message}</p>
          </div>

          <div class="field-group">
            <label class="field-label" for="chg-confirm-pwd">确认新密码</label>
            <div class="password-wrap">
              <input
                id="chg-confirm-pwd"
                type={showConfirmNewPwd ? 'text' : 'password'}
                class="field-input password-input"
                autocomplete="new-password"
                placeholder="再次输入新密码"
                disabled={pwdSubmitting}
                bind:value={confirmNewPwd}
              />
              <button
                type="button"
                class="icon-btn toggle-key-btn"
                aria-label={showConfirmNewPwd ? '隐藏确认密码' : '显示确认密码'}
                onclick={() => (showConfirmNewPwd = !showConfirmNewPwd)}
              >
                <Icon name={showConfirmNewPwd ? 'eye-off' : 'eye'} size={16} />
              </button>
            </div>
            <p
            class="field-hint"
            class:is-ok={chgConfirmHint.tone === 'ok'}
            class:is-warn={chgConfirmHint.tone === 'warn'}
          >{chgConfirmHint.message}</p>
          </div>

          <div class="form-actions">
            <button type="submit" class="btn btn-primary" disabled={pwdSubmitting}><Icon name="check" size={16} />
              {pwdSubmitting ? '正在保存…' : '保存新密码'}
            </button>
            <button
              type="button"
              class="btn btn-ghost"
              disabled={pwdSubmitting}
              onclick={() => {
                showChangePwd = false;
                resetPasswordFields();
              }}
            >
              取消
            </button>
          </div>

          {#if pwdError}
            <div class="alert alert-error" role="alert">{pwdError}</div>
          {/if}
        </form>
      {/if}

      {#if accountNotice}
        <div class="alert alert-success" role="status">{accountNotice}</div>
      {/if}
    {/if}
  {/if}
</section>

{#if showLogoutModal}
  <div bind:this={logoutBackdropEl} class="modal-backdrop">
    <button
      type="button"
      class="modal-scrim"
      tabindex="-1"
      aria-hidden="true"
      onclick={closeModals}
    ></button>
    <div
      bind:this={logoutModalEl}
      class="modal-card"
      role="dialog"
      aria-modal="true"
      aria-labelledby="logout-modal-title"
      tabindex="-1"
    >
      <div class="modal-head">
        <h3 id="logout-modal-title" class="modal-title">退出登录</h3>
        <button
          type="button"
          class="icon-btn"
          aria-label="关闭"
          disabled={logoutSubmitting}
          onclick={closeModals}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      <p class="modal-desc">请选择如何处理这台设备上的学习数据：</p>
      <p class="modal-note">
        已导入的文章和 PDF 只保存在本地浏览器中，无论选哪一项都不会删除文章。
      </p>

      {#if logoutError}
        <div class="alert alert-error" role="alert">{logoutError}</div>
      {/if}

      <div class="modal-stack-actions">
        <button
          bind:this={logoutKeepBtnEl}
          type="button"
          class="btn btn-primary"
          disabled={logoutSubmitting}
          onclick={() => void confirmLogout(true)}
        ><Icon name="check" size={16} />
          {logoutSubmitting ? '正在退出…' : '保留本机数据并退出'}
        </button>
        <button
          type="button"
          class="btn btn-danger"
          disabled={logoutSubmitting}
          onclick={() => void confirmLogout(false)}
        ><Icon name="trash" size={16} />
          {logoutSubmitting ? '正在退出…' : '清除本机学习数据并退出'}
        </button>
        <button
          type="button"
          class="btn btn-ghost"
          disabled={logoutSubmitting}
          onclick={closeModals}
        >
          取消
        </button>
      </div>
    </div>
  </div>
{/if}

{#if showDeleteModal}
  <div bind:this={deleteBackdropEl} class="modal-backdrop">
    <button
      type="button"
      class="modal-scrim"
      tabindex="-1"
      aria-hidden="true"
      onclick={closeModals}
    ></button>
    <div
      bind:this={deleteModalEl}
      class="modal-card"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-modal-title"
      tabindex="-1"
    >
      <div class="modal-head">
        <h3 id="delete-modal-title" class="modal-title is-danger">注销账号</h3>
        <button
          type="button"
          class="icon-btn"
          aria-label="关闭"
          disabled={deleteSubmitting}
          onclick={closeModals}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      <p class="modal-desc">
        此操作不可撤销。确认注销后，服务器上的账号和全部同步数据（生词本、复习进度、阅读统计）将被立即删除；
        <strong>这台设备上的本地数据和文章会保留</strong>。
      </p>

      <form class="form-grid" onsubmit={handleDeleteSubmit} novalidate>
        <div class="field-group">
          <label class="field-label" for="delete-account-password">请输入当前密码以确认注销</label>
          <div class="password-wrap">
            <input
              bind:this={deletePwdInputEl}
              id="delete-account-password"
              type={showDeletePwd ? 'text' : 'password'}
              class="field-input password-input"
              autocomplete="current-password"
              placeholder="输入当前登录密码"
              disabled={deleteSubmitting}
              bind:value={deletePassword}
            />
            <button
              type="button"
              class="icon-btn toggle-key-btn"
              aria-label={showDeletePwd ? '隐藏密码' : '显示密码'}
              onclick={() => (showDeletePwd = !showDeletePwd)}
            >
              <Icon name={showDeletePwd ? 'eye-off' : 'eye'} size={16} />
            </button>
          </div>
        </div>

        {#if deleteError}
          <div class="alert alert-error" role="alert">{deleteError}</div>
        {/if}

        <div class="modal-row-actions">
          <button
            type="submit"
            class="btn btn-danger"
            disabled={deleteSubmitting || !deletePassword}
          ><Icon name="trash" size={16} />
            {deleteSubmitting ? '正在注销…' : '确认注销账号'}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            disabled={deleteSubmitting}
            onclick={closeModals}
          >
            取消
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<style>
  .settings-card {
    padding: 22px 24px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .section-desc {
    margin: 4px 0 0;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .section-desc b {
    color: var(--green-800);
    font-weight: 600;
  }

  .preset-row {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }

  .preset-chip {
    padding: 5px 13px;
    font-size: 13px;
    font-weight: 500;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    transition:
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .preset-chip:hover:not(:disabled) {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .preset-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 40%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  .form-grid {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .field-group {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .field-label {
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
  }

  .password-wrap {
    position: relative;
  }

  .password-input {
    padding-right: 40px;
  }

  .toggle-key-btn {
    position: absolute;
    right: 5px;
    top: 50%;
    transform: translateY(-50%);
  }

  .field-hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.45;
    color: var(--ink-3);
  }

  .field-hint.is-ok {
    color: var(--success);
  }

  .field-hint.is-warn {
    color: var(--danger);
  }

  .checkbox-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    font-size: 13.5px;
    line-height: 1.5;
    color: var(--ink);
  }

  .checkbox-input {
    width: 16px;
    height: 16px;
    margin-top: 3px;
    accent-color: var(--green-700);
    flex-shrink: 0;
    cursor: pointer;
  }

  .checkbox-text {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px;
  }

  .checkbox-text label {
    cursor: pointer;
  }

  .inline-link {
    color: var(--green-700);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .account-note {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-3);
    line-height: 1.5;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .form-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .temp-pwd-banner {
    background: var(--brass-wash);
    border-color: var(--brass-soft);
    color: var(--green-800);
    font-weight: 500;
  }

  .account-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 14px 16px;
    border-radius: 12px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }

  .account-meta {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .account-user-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .account-avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: var(--green-wash);
    color: var(--green-800);
    flex-shrink: 0;
  }

  .account-username {
    font-weight: 600;
    font-size: 15px;
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sync-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--ink-2);
    min-width: 0;
  }

  .sync-text {
    word-break: break-word;
  }

  .sync-text.is-error {
    color: var(--danger);
  }

  .sync-indicator {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
    background: var(--ink-3);
  }

  .sync-indicator.is-idle {
    background: var(--success);
  }

  .sync-indicator.is-error {
    background: var(--danger);
  }

  .sync-indicator.is-offline {
    background: var(--brass);
  }

  .sync-indicator.is-syncing {
    width: 11px;
    height: 11px;
    background: transparent;
    border: 2px solid color-mix(in srgb, var(--green-700) 28%, transparent);
    border-top-color: var(--green-700);
    animation: account-spin 0.75s linear infinite;
  }

  .sync-now-btn {
    flex-shrink: 0;
  }

  .sync-btn-icon {
    display: inline-flex;
  }

  .sync-btn-icon.is-spinning {
    animation: account-spin 0.9s linear infinite;
  }

  @keyframes account-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .account-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .privacy-link-btn {
    margin-left: auto;
    font-size: 13px;
    color: var(--ink-2);
    text-decoration: underline;
    text-decoration-color: var(--rule-strong);
    text-underline-offset: 3px;
  }

  .privacy-link-btn:hover {
    color: var(--green-700);
  }

  .sub-panel {
    margin-top: 4px;
    padding: 16px;
    border-radius: 12px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }

  .sub-panel-title {
    margin: 0;
    font-size: 14.5px;
    font-weight: 600;
    color: var(--ink);
  }

  /* Modal dialog */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }

  .modal-scrim {
    position: absolute;
    inset: 0;
    background: var(--backdrop);
    border: 0;
    cursor: default;
  }

  .modal-card {
    position: relative;
    z-index: 1;
    width: min(440px, 100%);
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 16px;
    padding: 20px 22px;
    box-shadow: var(--shadow-card);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .modal-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .modal-title.is-danger {
    color: var(--danger);
  }

  .modal-desc {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--ink);
  }

  .modal-note {
    margin: 0;
    font-size: 13px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .modal-stack-actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 4px;
  }

  .modal-stack-actions .btn {
    width: 100%;
  }

  .modal-row-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 4px;
  }

  @media (max-width: 719px) {
    .settings-card {
      padding: 18px 16px;
    }

    .account-summary {
      flex-direction: column;
      align-items: stretch;
    }

    .sync-now-btn {
      width: 100%;
    }

    .privacy-link-btn {
      margin-left: 0;
    }

    .modal-card {
      padding: 18px 16px;
    }
  }
</style>
