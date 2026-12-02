/* 倒数日前端 —— 认证 + 主应用 + 管理后台，Worker / Pages 通用 */

const API_BASE = (window.COUNTDOWN_API_BASE || '').replace(/\/$/, '');

const GRADIENTS = {
  aurora: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
  sunset: 'linear-gradient(135deg, #ff7e5f 0%, #feb47b 100%)',
  ocean: 'linear-gradient(135deg, #2193b0 0%, #6dd5ed 100%)',
  forest: 'linear-gradient(135deg, #11998e 0%, #38ef7d 100%)',
  cherry: 'linear-gradient(135deg, #ff9a9e 0%, #fecfef 100%)',
  midnight: 'linear-gradient(135deg, #0f2027 0%, #203a43 50%, #2c5364 100%)',
  candy: 'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)',
  lava: 'linear-gradient(135deg, #ff416c 0%, #ff4b2b 100%)',
};
const EMOJIS = ['📅', '🎉', '🎂', '🎓', '🌊', '✈️', '💍', '🏡', '🎄', '🌸', '⚽', '🎮', '💼', '🐣', '🌈', '⭐'];

const state = {
  me: null,
  config: { registrationEnabled: true, turnstileEnabled: false, turnstileSiteKey: '' },
  items: [],
  filter: 'all',
  sort: 'date_asc',
  editingId: null,
  pendingDeleteId: null,
  turnstileWidgetId: null,
  draft: { emoji: '📅', coverType: 'gradient', coverValue: 'aurora' },
};

const $ = (id) => document.getElementById(id);
const grid = $('grid');

/* ---------- 工具 ---------- */
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
function safeUrl(url) {
  return String(url).replace(/["'\\]/g, '').replace(/\(/g, '%28').replace(/\)/g, '%29');
}
function localDateStr(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function diffDays(target) {
  return Math.round((Date.parse(`${target}T00:00:00Z`) - Date.parse(`${localDateStr()}T00:00:00Z`)) / 86400000);
}
function backgroundFrom(type, value) {
  if (type === 'image' && value) return `url("${safeUrl(value)}")`;
  if (type === 'color' && value) return value;
  return GRADIENTS[value] || GRADIENTS.aurora;
}
let toastTimer;
function toast(message, isError = false) {
  const el = $('toast');
  el.textContent = message;
  el.className = 'toast' + (isError ? ' error' : '');
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

async function api(path, options = {}) {
  const init = { headers: {}, credentials: 'same-origin', ...options };
  if (init.body && typeof init.body !== 'string') {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(init.body);
  }
  let res;
  try {
    res = await fetch(`${API_BASE}/api${path}`, init);
  } catch {
    throw new Error('无法连接服务器，请检查网络');
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && !path.startsWith('/api/auth')) {
    showAuthView();
    throw new Error('登录已过期，请重新登录');
  }
  if (!res.ok || !data || data.success === false) throw new Error(data?.error || `请求失败（${res.status}）`);
  return data.data;
}

/* ---------- 视图切换 ---------- */
function showAuthView() {
  $('appView').hidden = true;
  $('authView').hidden = false;
  state.me = null;
}
function showAppView() {
  $('authView').hidden = true;
  $('appView').hidden = false;
}

/* ---------- 认证 ---------- */
function setAuthTab(tab) {
  document.querySelectorAll('.auth-tab').forEach((t) => t.classList.toggle('active', t.dataset.auth === tab));
  $('loginForm').hidden = tab !== 'login';
  $('registerForm').hidden = tab !== 'register';
  $('loginError').hidden = true;
  $('registerError').hidden = true;
  $('authFoot').innerHTML = tab === 'login'
    ? '还没有账号？<a href="#" data-auth="register">立即注册</a>'
    : '已有账号？<a href="#" data-auth="login">立即登录</a>';
  if (tab === 'register') setupTurnstile();
}

async function loadConfig() {
  try {
    state.config = await api('/config');
  } catch { /* 用默认配置 */ }
  const regTab = $('registerTab');
  regTab.hidden = !state.config.registrationEnabled;
  const foot = $('authFoot');
  if (!state.config.registrationEnabled && state.config.turnstileEnabled === false) {
    // 注册关闭时若当前在注册页，切回登录
  }
  const field = $('turnstileField');
  field.hidden = !state.config.turnstileEnabled;
}

function setupTurnstile() {
  if (!state.config.turnstileEnabled || !state.config.turnstileSiteKey) return;
  if (typeof turnstile === 'undefined' || state.turnstileWidgetId !== null) return;
  try {
    state.turnstileWidgetId = turnstile.render('#turnstileWidget', {
      sitekey: state.config.turnstileSiteKey,
      callback: () => {},
    });
  } catch { /* 脚本未加载完成 */ }
}

async function doLogin(e) {
  e.preventDefault();
  const err = $('loginError');
  err.hidden = true;
  $('loginForm').querySelector('button[type=submit]').disabled = true;
  try {
    state.me = await api('/auth/login', {
      method: 'POST',
      body: { username: $('loginUser').value.trim(), password: $('loginPass').value },
    });
    await onAuthenticated();
  } catch (e2) {
    err.textContent = e2.message;
    err.hidden = false;
  } finally {
    $('loginForm').querySelector('button[type=submit]').disabled = false;
  }
}

async function doRegister(e) {
  e.preventDefault();
  const err = $('registerError');
  err.hidden = true;
  const username = $('regUser').value.trim();
  const password = $('regPass').value;
  if (password !== $('regPass2').value) {
    err.textContent = '两次输入的密码不一致'; err.hidden = false; return;
  }
  const body = { username, password };
  if (state.config.turnstileEnabled) {
    const token = typeof turnstile !== 'undefined' && state.turnstileWidgetId !== null
      ? turnstile.getResponse(state.turnstileWidgetId) : null;
    if (!token) { err.textContent = '请完成人机验证'; err.hidden = false; return; }
    body.turnstileToken = token;
  }
  $('registerForm').querySelector('button[type=submit]').disabled = true;
  try {
    state.me = await api('/auth/register', { method: 'POST', body });
    await onAuthenticated();
    toast(state.me.isAdmin ? '欢迎，管理员！你是首位注册用户' : '注册成功，欢迎使用');
  } catch (e2) {
    err.textContent = e2.message;
    err.hidden = false;
    if (typeof turnstile !== 'undefined' && state.turnstileWidgetId !== null) turnstile.reset(state.turnstileWidgetId);
  } finally {
    $('registerForm').querySelector('button[type=submit]').disabled = false;
  }
}

async function doLogout() {
  try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
  $('userDropdown').hidden = true;
  showAuthView();
  toast('已退出登录');
}

async function onAuthenticated() {
  showAppView();
  $('userName').textContent = state.me.username;
  $('userAvatar').textContent = state.me.username.charAt(0).toUpperCase();
  $('adminBtn').hidden = !state.me.isAdmin;
  await load();
}

/* ---------- 渲染倒数日 ---------- */
function visibleItems() {
  const today = localDateStr();
  return state.items.filter((item) => {
    if (state.filter === 'upcoming') return item.target_date >= today;
    if (state.filter === 'past') return item.target_date < today;
    return true;
  });
}
function renderStats() {
  const today = localDateStr();
  const upcoming = state.items.filter((i) => i.target_date >= today).length;
  $('statAll').textContent = state.items.length;
  $('statUpcoming').textContent = upcoming;
  $('statPast').textContent = state.items.length - upcoming;
}
function createCard(item) {
  const days = diffDays(item.target_date);
  const card = document.createElement('article');
  card.className = 'card';
  card.classList.add(days > 0 ? 'is-upcoming' : days < 0 ? 'is-past' : 'card-today');

  const cover = document.createElement('div');
  cover.className = 'card-cover';
  cover.style.background = backgroundFrom(item.cover_type, item.cover_value);
  const emoji = document.createElement('span');
  emoji.className = 'cover-emoji';
  emoji.textContent = item.emoji || '📅';
  cover.appendChild(emoji);

  const actions = document.createElement('div');
  actions.className = 'card-actions';
  const editBtn = document.createElement('button');
  editBtn.type = 'button'; editBtn.title = '编辑'; editBtn.textContent = '✏️';
  editBtn.addEventListener('click', () => openModal(item));
  const delBtn = document.createElement('button');
  delBtn.type = 'button'; delBtn.className = 'delete'; delBtn.title = '删除'; delBtn.textContent = '🗑️';
  delBtn.addEventListener('click', () => openConfirm(item));
  actions.append(editBtn, delBtn);
  cover.appendChild(actions);

  const body = document.createElement('div');
  body.className = 'card-body';
  const owner = item.username ? `<span class="card-owner">👤 ${esc(item.username)}</span>` : '';
  body.innerHTML = `
    <h3 class="card-title">${esc(item.title)}</h3>
    <p class="card-desc" title="${esc(item.description)}">${esc(item.description) || '&nbsp;'}</p>
    <div class="card-days">
      <span class="num">${Math.abs(days)}</span>
      <span class="unit">${days > 0 ? '天后' : days < 0 ? '天前' : '就是今天！'}</span>
    </div>
    <div class="card-meta">
      <span>${esc(item.target_date)}</span>
      <span class="badge">${days > 0 ? '期待中' : days < 0 ? '已过去' : '今天'}</span>
    </div>
    ${owner}`;

  card.append(cover, body);
  return card;
}
function render() {
  renderStats();
  const items = visibleItems();
  $('empty').hidden = state.items.length !== 0;
  grid.innerHTML = '';
  if (!items.length) return;
  const frag = document.createDocumentFragment();
  items.forEach((item, idx) => {
    const card = createCard(item);
    card.style.animationDelay = `${Math.min(idx * 40, 320)}ms`;
    frag.appendChild(card);
  });
  grid.appendChild(frag);
}
async function load() {
  $('loading').hidden = false;
  $('empty').hidden = true;
  grid.innerHTML = '';
  try {
    const scope = state.me?.isAdmin ? '&scope=all' : '';
    const data = await api(`/events?sort=${encodeURIComponent(state.sort)}${scope}`);
    state.items = data.items || [];
    render();
  } catch (err) {
    toast(err.message, true);
    $('empty').hidden = false;
    $('empty').querySelector('h2').textContent = '加载失败';
    $('empty').querySelector('p').textContent = err.message;
    $('empty').querySelector('button').hidden = true;
  } finally {
    $('loading').hidden = true;
  }
}

/* ---------- 倒数日弹窗 ---------- */
function renderEmojiOptions() {
  const row = $('emojiRow');
  row.innerHTML = '';
  EMOJIS.forEach((emoji) => {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'emoji-option'; btn.textContent = emoji; btn.dataset.emoji = emoji;
    btn.addEventListener('click', () => { state.draft.emoji = emoji; updateEmojiSelection(); updatePreview(); });
    row.appendChild(btn);
  });
}
function renderSwatches() {
  const wrap = $('gradientGrid');
  wrap.innerHTML = '';
  Object.entries(GRADIENTS).forEach(([key, css]) => {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'swatch'; btn.dataset.value = key; btn.style.background = css; btn.title = key;
    btn.addEventListener('click', () => {
      state.draft.coverType = 'gradient'; state.draft.coverValue = key; syncCoverTabs(); updatePreview();
    });
    wrap.appendChild(btn);
  });
}
function updateEmojiSelection() {
  document.querySelectorAll('.emoji-option').forEach((b) => b.classList.toggle('selected', b.dataset.emoji === state.draft.emoji));
}
function syncCoverTabs() {
  document.querySelectorAll('.cover-tab').forEach((t) => t.classList.toggle('active', t.dataset.cover === state.draft.coverType));
  $('coverGradient').hidden = state.draft.coverType !== 'gradient';
  $('coverColor').hidden = state.draft.coverType !== 'color';
  $('coverImage').hidden = state.draft.coverType !== 'image';
  document.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('selected', s.dataset.value === state.draft.coverValue));
}
function updatePreview() {
  $('previewEmoji').textContent = state.draft.emoji || '📅';
  $('previewTitle').textContent = $('fTitle').value.trim() || '标题预览';
  $('previewDate').textContent = $('fDate').value || '选择日期后显示';
  let type = state.draft.coverType;
  let value = type === 'color' ? $('fColor').value : type === 'image' ? $('fImage').value.trim() : state.draft.coverValue;
  $('previewCover').style.background = backgroundFrom(type, value);
}
function openModal(item = null) {
  $('eventForm').reset();
  $('formError').hidden = true;
  state.editingId = item?.id ?? null;
  $('modalTitle').textContent = item ? '编辑倒数日' : '新建倒数日';
  $('submitBtn').textContent = item ? '保存修改' : '创建';
  if (item) {
    $('fTitle').value = item.title; $('fDate').value = item.target_date; $('fDesc').value = item.description || '';
    state.draft = { emoji: item.emoji || '📅', coverType: item.cover_type || 'gradient', coverValue: item.cover_value || 'aurora' };
    $('fColor').value = /^#[0-9a-fA-F]{6}$/.test(item.cover_value) ? item.cover_value : '#6366f1';
    $('fImage').value = item.cover_type === 'image' ? item.cover_value : '';
  } else {
    $('fDate').value = localDateStr();
    state.draft = { emoji: '🎉', coverType: 'gradient', coverValue: 'aurora' };
    $('fColor').value = '#6366f1'; $('fImage').value = '';
  }
  $('colorValue').textContent = $('fColor').value;
  updateEmojiSelection(); syncCoverTabs(); updatePreview();
  $('modal').hidden = false;
  setTimeout(() => $('fTitle').focus(), 50);
}
function closeModal() { $('modal').hidden = true; }
function openConfirm(item) {
  state.pendingDeleteId = item.id;
  $('confirmText').textContent = `「${item.title}」删除后将无法恢复。`;
  $('confirmModal').hidden = false;
}
function closeConfirm() { $('confirmModal').hidden = true; state.pendingDeleteId = null; }

async function saveEvent(e) {
  e.preventDefault();
  const errEl = $('formError'); errEl.hidden = true;
  const title = $('fTitle').value.trim();
  const target_date = $('fDate').value;
  if (!title || !target_date) { errEl.textContent = '请填写标题和日期'; errEl.hidden = false; return; }
  const coverType = state.draft.coverType;
  let coverValue = coverType === 'color' ? $('fColor').value : coverType === 'image' ? $('fImage').value.trim() : state.draft.coverValue;
  if (coverType === 'image' && !coverValue) { errEl.textContent = '请填写图片 URL'; errEl.hidden = false; return; }
  const payload = { title, target_date, description: $('fDesc').value.trim(), emoji: state.draft.emoji, cover_type: coverType, cover_value: coverValue };
  $('submitBtn').disabled = true;
  try {
    if (state.editingId) { await api(`/events/${state.editingId}`, { method: 'PUT', body: payload }); toast('已保存修改'); }
    else { await api('/events', { method: 'POST', body: payload }); toast('倒数日已创建'); }
    closeModal(); await load();
  } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
  finally { $('submitBtn').disabled = false; }
}
async function deleteEvent() {
  if (!state.pendingDeleteId) return;
  try {
    await api(`/events/${state.pendingDeleteId}`, { method: 'DELETE' });
    toast('已删除'); closeConfirm(); await load();
  } catch (err) { toast(err.message, true); }
}

/* ---------- 管理后台 ---------- */
async function openAdmin() {
  $('adminModal').hidden = false;
  await loadAdminSettings();
}
function closeAdmin() { $('adminModal').hidden = true; }
function setAdminTab(tab) {
  document.querySelectorAll('.admin-tab').forEach((t) => t.classList.toggle('active', t.dataset.admin === tab));
  $('adminSettings').hidden = tab !== 'settings';
  $('adminUsers').hidden = tab !== 'users';
  if (tab === 'users') loadAdminUsers();
}
async function loadAdminSettings() {
  $('adminError').hidden = true;
  try {
    const s = await api('/admin/settings');
    $('setRegEnabled').checked = s.registration_enabled === 'true';
    $('setTurnstileEnabled').checked = s.turnstile_enabled === 'true';
    $('setSiteKey').value = s.turnstile_site_key || '';
    $('setSecretKey').value = '';
    $('setSecretKey').placeholder = s.turnstile_secret_key ? '已配置（留空表示不修改）' : '留空表示不修改';
  } catch (err) { $('adminError').textContent = err.message; $('adminError').hidden = false; }
}
async function saveAdminSettings() {
  const errEl = $('adminError'); errEl.hidden = true;
  const body = {
    registration_enabled: $('setRegEnabled').checked ? 'true' : 'false',
    turnstile_enabled: $('setTurnstileEnabled').checked ? 'true' : 'false',
    turnstile_site_key: $('setSiteKey').value.trim(),
  };
  const secret = $('setSecretKey').value.trim();
  if (secret) body.turnstile_secret_key = secret;
  try {
    await api('/admin/settings', { method: 'PUT', body });
    await loadConfig();
    toast('设置已保存');
  } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
}
async function loadAdminUsers() {
  const wrap = $('userList');
  wrap.innerHTML = '<p class="hint">加载中…</p>';
  try {
    const data = await api('/admin/users');
    wrap.innerHTML = '';
    data.items.forEach((u) => {
      const row = document.createElement('div');
      row.className = 'user-row';
      const isSelf = u.id === state.me.id;
      row.innerHTML = `
        <div class="user-row-main">
          <span class="avatar">${esc(u.username.charAt(0).toUpperCase())}</span>
          <div>
            <strong>${esc(u.username)} ${isSelf ? '<span class="tag-self">你</span>' : ''}</strong>
            <span class="user-row-meta">${esc(u.role === 'admin' ? '管理员' : '普通用户')} · 注册于 ${esc(u.created_at || '-')}</span>
          </div>
        </div>`;
      const ctrl = document.createElement('div');
      ctrl.className = 'user-row-ctrl';
      const roleBtn = document.createElement('button');
      roleBtn.className = 'ghost-btn small';
      roleBtn.textContent = u.role === 'admin' ? '降为普通用户' : '设为管理员';
      roleBtn.disabled = isSelf;
      roleBtn.addEventListener('click', async () => {
        try {
          await api(`/admin/users/${u.id}`, { method: 'PUT', body: { role: u.role === 'admin' ? 'user' : 'admin' } });
          toast('角色已更新'); loadAdminUsers();
        } catch (err) { toast(err.message, true); }
      });
      const delBtn = document.createElement('button');
      delBtn.className = 'danger-btn small'; delBtn.textContent = '删除';
      delBtn.disabled = isSelf;
      delBtn.addEventListener('click', async () => {
        if (!confirm(`确认删除用户「${u.username}」及其所有倒数日？`)) return;
        try { await api(`/admin/users/${u.id}`, { method: 'DELETE' }); toast('用户已删除'); loadAdminUsers(); }
        catch (err) { toast(err.message, true); }
      });
      ctrl.append(roleBtn, delBtn);
      row.appendChild(ctrl);
      wrap.appendChild(row);
    });
  } catch (err) { wrap.innerHTML = `<p class="form-error">${esc(err.message)}</p>`; }
}

/* ---------- 主题 ---------- */
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('themeToggle').textContent = theme === 'dark' ? '☀️' : '🌙';
  localStorage.setItem('countdown-theme', theme);
}

/* ---------- PWA ---------- */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('SW 注册失败', e));
  });
}
function setupInstallPrompt() {
  const btn = $('installBtn');
  let deferred = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; btn.hidden = false; });
  btn.addEventListener('click', async () => {
    if (deferred) {
      deferred.prompt();
      await deferred.userChoice;
      deferred = null; btn.hidden = true;
    } else toast('请在浏览器菜单中选择「添加到主屏幕」');
  });
  window.addEventListener('appinstalled', () => { btn.hidden = true; toast('应用已安装'); });
}

/* ---------- 初始化 ---------- */
function init() {
  const saved = localStorage.getItem('countdown-theme');
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  applyTheme(saved || (prefersDark ? 'dark' : 'light'));

  renderEmojiOptions(); renderSwatches();

  // 认证事件
  $('loginForm').addEventListener('submit', doLogin);
  $('registerForm').addEventListener('submit', doRegister);
  $('logoutBtn').addEventListener('click', doLogout);
  $('userBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    $('userDropdown').hidden = !$('userDropdown').hidden;
  });
  document.addEventListener('click', () => { $('userDropdown').hidden = true; });

  document.querySelectorAll('[data-auth]').forEach((el) => {
    el.addEventListener('click', (e) => { e.preventDefault(); setAuthTab(el.dataset.auth); });
  });

  // 主应用事件
  $('addBtn').addEventListener('click', () => openModal());
  $('emptyAddBtn').addEventListener('click', () => openModal());
  $('themeToggle').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  $('adminBtn').addEventListener('click', openAdmin);

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      state.filter = tab.dataset.filter;
      render();
    });
  });
  $('sortSelect').addEventListener('change', (e) => { state.sort = e.target.value; load(); });

  document.querySelectorAll('.cover-tab').forEach((tab) => {
    tab.addEventListener('click', () => { state.draft.coverType = tab.dataset.cover; syncCoverTabs(); updatePreview(); });
  });
  $('fColor').addEventListener('input', (e) => { $('colorValue').textContent = e.target.value; updatePreview(); });
  $('fImage').addEventListener('input', updatePreview);
  $('fTitle').addEventListener('input', updatePreview);
  $('fDate').addEventListener('change', updatePreview);
  $('eventForm').addEventListener('submit', saveEvent);
  $('confirmDeleteBtn').addEventListener('click', deleteEvent);

  // 管理后台事件
  document.querySelectorAll('.admin-tab').forEach((t) => t.addEventListener('click', () => setAdminTab(t.dataset.admin)));
  $('saveSettingsBtn').addEventListener('click', saveAdminSettings);

  // 关闭按钮
  document.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', closeModal));
  document.querySelectorAll('[data-close-confirm]').forEach((el) => el.addEventListener('click', closeConfirm));
  document.querySelectorAll('[data-close-admin]').forEach((el) => el.addEventListener('click', closeAdmin));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeModal(); closeConfirm(); closeAdmin(); }
  });

  registerServiceWorker();
  setupInstallPrompt();

  // 启动：先加载公开配置，再检查登录态
  (async () => {
    await loadConfig();
    try {
      state.me = await api('/auth/me');
      await onAuthenticated();
    } catch {
      setAuthTab('login');
      showAuthView();
    }
  })();
}

init();
