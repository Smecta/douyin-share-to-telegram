/**
 * 设置 / 引导界面逻辑（options.html 与 popup.html 共用）。
 * 两种视图通过 body[data-view] 区分：wizard 完整引导 / compact 快捷面板。
 * 动效使用 GSAP（lib/gsap.min.js 本地加载，未加载时静默降级）。
 */
'use strict';

const $ = (id) => document.getElementById(id);
const VIEW = document.body.dataset.view || 'compact';
const app = $('app');
const G = window.gsap || null;

/* ---------------- 动效助手 ---------------- */
const FX = {
  enter(el, vars = {}) {
    if (!G || !el) return;
    G.fromTo(el, { autoAlpha: 0, y: 12 },
      { autoAlpha: 1, y: 0, duration: .45, ease: 'power3.out', clearProps: 'transform', ...vars });
  },
  stagger(els, vars = {}) {
    if (!G || !els || !els.length) return;
    G.fromTo(els, { autoAlpha: 0, y: 10 },
      { autoAlpha: 1, y: 0, duration: .4, ease: 'power2.out', stagger: .06, clearProps: 'transform', ...vars });
  },
  pop(el, to = 1.08) {
    if (!G || !el) return;
    G.fromTo(el, { scale: 1 }, { scale: to, duration: .16, yoyo: true, repeat: 1, ease: 'power1.inOut', transformOrigin: 'center' });
  },
  press(el) {
    if (!G || !el) return;
    G.fromTo(el, { scale: 1 }, { scale: .96, duration: .1, yoyo: true, repeat: 1, ease: 'power2.out' });
  },
  ring(el, color = 'rgba(34,158,217,.5)') {
    if (!G || !el) return;
    G.fromTo(el, { boxShadow: '0 0 0 0 ' + color },
      { boxShadow: '0 0 0 12px rgba(34,158,217,0)', duration: .65, ease: 'power2.out' });
  },
  shake(el) {
    if (!G || !el) return;
    G.fromTo(el, { x: -5 }, { x: 0, duration: .5, ease: 'elastic.out(1,0.3)' });
  }
};

function send(type, payload = {}) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type, ...payload }, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: '扩展内部通信失败：' + chrome.runtime.lastError.message });
        return;
      }
      resolve(res || { ok: false, error: '扩展无响应' });
    });
  });
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function setMsg(text, kind = 'info') {
  const el = $('msg');
  if (!el) return;
  el.textContent = text || '';
  el.className = 'msg ' + (kind || 'info');
}

function busy(btn, on, busyText) {
  if (!btn) return;
  if (on) {
    btn.dataset.label = btn.dataset.label || btn.textContent;
    btn.textContent = busyText || '处理中…';
    btn.disabled = true;
    btn.classList.add('is-busy');
  } else {
    btn.textContent = btn.dataset.label || btn.textContent;
    btn.disabled = false;
    btn.classList.remove('is-busy');
    delete btn.dataset.label;
  }
}

let state = null;
let historyCount = 0;
let wizardStep = 1;
let connectResult = null;

/* ---------------- 设计稿组件片段 ---------------- */
const DY_LOGO = '<span class="dy-logo"><svg viewBox="0 0 24 24"><use href="#dy-note"></use></svg></span>';

/* Apple 风格线性图标（SF Symbols 观感，随 currentColor） */
const ICON_GEAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
const ICON_CHECK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5 6.3 12 13 4.5"/></svg>';
const ICON_X = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
const ICON_LINK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';

/* ---------------- Apple 风格 popup 组件 ---------------- */
function iosNav() {
  return `
    <header class="ios-nav">
      <div class="ios-nav-title">
        <span class="ios-nav-logo"><svg viewBox="0 0 24 24"><use href="#dy-note"></use></svg></span>
        <div class="ios-nav-text">
          <h1>分享记录</h1>
          <span class="ios-nav-sub">抖音 · Telegram</span>
        </div>
      </div>
      <button id="openSettings" class="ios-gear" aria-label="设置" title="设置">${ICON_GEAR}</button>
    </header>`;
}

function iosRow(h) {
  const ok = h.status === 'success';
  const pq = [h.mediaType, h.quality === 'original' ? '原画' : h.quality === 'high' ? '转码最高档' : '']
    .filter(Boolean).join(' · ');
  const sub = [h.author, pq].filter(Boolean).join(' · ') || shortUrl(h.url);
  return `
    <div class="ios-row" data-id="${esc(h.id)}" role="button" tabindex="0">
      ${coverHtml(h.cover, 'ios-thumb')}
      <div class="ios-row-body">
        <div class="ios-row-title">${esc(h.title || '抖音分享')}</div>
        <div class="ios-row-sub">${esc(sub)}</div>
      </div>
      <div class="ios-row-trail">
        <span class="ios-status ${ok ? 'ok' : 'bad'}" title="${ok ? '已发送' : '发送失败'}">${ok ? ICON_CHECK : ICON_X}</span>
        <span class="ios-time">${esc(relativeTime(h.ts))}</span>
      </div>
    </div>`;
}

function iosEmpty(sub, btnText) {
  return `
    <div class="ios-empty">
      <div class="ios-empty-icon">${ICON_LINK}</div>
      <div class="ios-empty-title">还没有分享记录</div>
      <div class="ios-empty-sub">${esc(sub || '在抖音点击分享或复制链接，记录会自动出现在这里')}</div>
      <button id="tryNow" class="ios-cta">${esc(btnText || '打开抖音')}</button>
    </div>`;
}

function iosNeedSetup() {
  return `
    <div class="ios-empty">
      <div class="ios-empty-icon">${ICON_LINK}</div>
      <div class="ios-empty-title">连接 Telegram</div>
      <div class="ios-empty-sub">先连接你自己的 Bot，之后在抖音点击分享，记录就会出现在这里。</div>
      <button id="tryNow" class="ios-cta">开始连接</button>
    </div>`;
}

function relativeTime(ts) {
  const diff = Date.now() - Number(ts || 0);
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 3600 * 1000) return Math.floor(diff / 60000) + '分钟前';
  if (diff < 86400 * 1000) return Math.floor(diff / 3600000) + '小时前';
  if (diff < 7 * 86400 * 1000) return Math.floor(diff / 86400000) + '天前';
  return new Date(ts).toLocaleDateString('zh-CN');
}

function clockTime(ts) {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return p(d.getHours()) + ':' + p(d.getMinutes());
}

function shortUrl(url) {
  const s = String(url || '');
  return s.length > 34 ? s.slice(0, 34) + '…' : s;
}

function coverHtml(cover, cls) {
  const placeholder = '<span class="ph">♪</span>';
  const img = /^https?:\/\//i.test(cover)
    ? `<img src="${esc(cover)}" alt="" referrerpolicy="no-referrer" data-cover="1">` : '';
  return `<div class="${cls}">${placeholder}${img}</div>`;
}

/** 图片加载失败时露出渐变占位 */
function bindCoverFallback(root) {
  (root || document).querySelectorAll('img[data-cover]').forEach((img) => {
    img.addEventListener('error', () => { img.style.display = 'none'; });
  });
}

function recItem(h) {
  const ok = h.status === 'success';
  // 解析数据标记：类型 · 档位（原画 / 转码最高档）
  const pq = [h.mediaType, h.quality === 'original' ? '原画' : h.quality === 'high' ? '转码最高档' : '']
    .filter(Boolean).join('·');
  return `
    <div class="rec-item" data-id="${esc(h.id)}" title="查看详情">
      ${coverHtml(h.cover, 'rec-thumb')}
      <div class="rec-info">
        <b class="rec-title">${esc(h.title || '抖音分享')}${h.parseStatus === 'failed' || h.parseStatus === 'fallback' ? ' <span style="color:var(--amber,#f0a020);font-weight:600;font-size:11px">⚠️解析失败</span>' : ''}</b>
        <span class="rec-author">${esc(h.author || (h.chatTitle ? '发送至 ' + h.chatTitle : '抖音分享'))}${pq ? ' · ' + esc(pq) : ''}</span>
        <span class="rec-url">${esc(shortUrl(h.url))}</span>
      </div>
      <div class="rec-side">
        <div class="rec-side-top">
          <span class="rec-status ${ok ? 'ok' : 'bad'}">${ok ? '✓ 已发送' : '✕ 发送失败'}</span>
          <button class="rec-more" data-more="1" title="更多">⋮</button>
        </div>
        <span class="rec-time">${esc(relativeTime(h.ts))}</span>
      </div>
    </div>`;
}

function emptyState(sub, btnText) {
  return `
    <div class="empty-state">
      <svg class="empty-illu" viewBox="0 0 160 160"><use href="#dy-link-illu"></use></svg>
      <p class="empty-title">还没有分享记录</p>
      <p class="empty-sub">${esc(sub || '当你在抖音点击分享后，记录将出现在这里')}</p>
      <button id="tryNow" class="hero-btn">${esc(btnText || '立即体验')}</button>
    </div>`;
}

function panelHead() {
  return `
    <div class="panel-head">
      ${DY_LOGO}
      <h1 class="p-title">抖音分享记录</h1>
      <button id="openSettings" class="icon-btn" title="设置" aria-label="设置">⚙</button>
    </div>`;
}

function openHistory(focusId) {
  const url = chrome.runtime.getURL('history.html') +
    (focusId ? '?focus=' + encodeURIComponent(focusId) : '');
  chrome.tabs.create({ url });
}

async function refresh() {
  const res = await send('GET_STATE');
  if (!res.ok) {
    app.innerHTML = `<div class="card"><div class="msg error">${esc(res.error)}</div></div>`;
    return;
  }
  state = res.state;
  historyCount = res.historyCount || 0;
  render();
}

function render() {
  if (!state || !state.connected) renderWizard();
  else renderDashboard();
}

/* ---------------- 连接引导（新 UI 方案：进度条分步） ---------------- */

function wizardShell(inner) {
  return `
  <div class="wiz">
    <div class="wiz-head">
      <div class="wiz-brand"><span class="wiz-logo"><svg viewBox="0 0 24 24"><use href="#dy-note"></use></svg></span><h1>连接 Telegram Bot</h1></div>
      <div class="wiz-steps">
        <span class="${wizardStep >= 1 ? 'on' : ''}">1</span>
        <i></i>
        <span class="${wizardStep >= 2 ? 'on' : ''}">2</span>
        <i></i>
        <span class="${wizardStep >= 3 ? 'on' : ''}">3</span>
      </div>
    </div>
    <div class="wiz-body" id="wizBody">${inner}</div>
  </div>`;
}

function animateWizard() {
  // 入场动效已移除（保留点击/反馈动效）
}

function renderWizard() {
  if (VIEW === 'compact') {
    app.innerHTML = `
      <div class="ios-view">
        ${iosNav()}
        <div class="ios-scroll">${iosNeedSetup()}</div>
      </div>`;
    $('openSettings').addEventListener('click', () => { send('OPEN_SETTINGS'); });
    $('tryNow').addEventListener('click', () => { send('OPEN_SETTINGS'); });
    return;
  }

  // 完整引导（options 页面）
  if (wizardStep === 1) {
    app.innerHTML = wizardShell(`
      <div class="wiz-lead">连接你<strong>自己的 Bot</strong>，凭证只保存在当前浏览器，不上传任何服务器。</div>
      <div class="wiz-guides">
        <div class="wiz-guide"><span class="g-num">1</span><p>在 Telegram 搜索 <a href="https://t.me/BotFather" target="_blank" rel="noopener">@BotFather</a>，发送 <code>/newbot</code>，按提示创建机器人，拿到 <strong>Bot Token</strong>。</p></div>
        <div class="wiz-guide"><span class="g-num">2</span><p>先给你的 Bot 随便发一条消息（或把它拉进群），插件才能列出可发送的目标。</p></div>
        <div class="wiz-guide"><span class="g-num">3</span><p>下一步粘贴 Token 并验证，选好目标即完成。</p></div>
      </div>
      <button id="next" class="btn primary block">开始连接 →</button>`);
    animateWizard();
    $('next').addEventListener('click', () => { FX.press($('next')); wizardStep = 2; renderWizard(); });
    return;
  }

  if (wizardStep === 2) {
    app.innerHTML = wizardShell(`
      <label for="token">Bot Token</label>
      <input id="token" type="password" autocomplete="off" placeholder="123456789:AA…-…" />
      <p class="hint">Token 仅用于调用 Telegram 官方接口，不会上传到任何第三方服务器。</p>
      <div class="row">
        <button id="back" class="btn ghost">上一步</button>
        <button id="verify" class="btn primary">验证并继续</button>
      </div>
      <div id="msg" class="msg"></div>`);
    animateWizard();
    $('back').addEventListener('click', () => { wizardStep = 1; renderWizard(); });
    $('verify').addEventListener('click', async () => {
      const token = $('token').value.trim();
      if (!token) { setMsg('请先粘贴 Bot Token', 'error'); FX.shake($('token')); return; }
      const btn = $('verify');
      busy(btn, true, '验证中…');
      setMsg('正在连接 Telegram 并读取会话列表…', 'info');
      const res = await send('CONNECT_BOT', { token });
      busy(btn, false);
      if (!res.ok) { setMsg(res.error, 'error'); FX.shake(btn); return; }
      connectResult = res;
      state = res.state;
      wizardStep = 3;
      renderWizard();
    });
    return;
  }

  // step 3：选择目标聊天
  const chats = (state && state.chats) || (connectResult && connectResult.state && connectResult.state.chats) || [];
  const chatError = connectResult && connectResult.chatError;
  const selected = state && state.selectedChat ? String(state.selectedChat.id) : '';

  app.innerHTML = wizardShell(`
    ${chatError ? `<div class="msg warning">${esc(chatError)}</div>` : ''}
    ${chats.length ? `
      <div class="chat-list">
        ${chats.map((c) => `
          <label class="chat-item ${String(c.id) === selected ? 'active' : ''}">
            <input type="radio" name="chat" value="${esc(c.id)}" ${String(c.id) === selected ? 'checked' : ''} />
            <span class="chat-icon">${c.type === 'private' ? '👤' : c.type === 'channel' ? '📢' : '👥'}</span>
            <span class="chat-meta"><b>${esc(c.title)}</b><small>${esc(c.type)} · ${esc(c.id)}</small></span>
            <span class="chat-check">✓</span>
          </label>`).join('')}
      </div>
    ` : `
      <div class="empty">
        <p><strong>没有找到可发送的聊天。</strong></p>
        <p>请先给你的 Bot 发一条消息，或把它拉进一个群，然后点「刷新列表」。</p>
      </div>`}
    <div class="row">
      <button id="refresh" class="btn ghost">刷新列表</button>
      <button id="save" class="btn primary" ${chats.length ? '' : 'disabled'}>保存并完成</button>
    </div>
    <div id="msg" class="msg"></div>`);
  animateWizard();

  // 选中动效
  app.querySelectorAll('input[name="chat"]').forEach((input) => {
    input.addEventListener('change', () => {
      app.querySelectorAll('.chat-item').forEach((it) => it.classList.remove('active'));
      const label = input.closest('.chat-item');
      if (label) {
        label.classList.add('active');
        FX.ring(label);
        const icon = label.querySelector('.chat-icon');
        if (icon) FX.pop(icon, 1.3);
      }
    });
  });

  $('refresh').addEventListener('click', async () => {
    const btn = $('refresh');
    FX.press(btn);
    busy(btn, true, '刷新中…');
    const res = await send('REFRESH_CHATS');
    busy(btn, false);
    if (!res.ok) { setMsg(res.error, 'error'); return; }
    state = res.state;
    setMsg('列表已刷新', 'success');
    renderWizard();
  });

  $('save').addEventListener('click', async () => {
    const picked = document.querySelector('input[name="chat"]:checked');
    if (!picked) { setMsg('请选择一个聊天', 'error'); return; }
    const btn = $('save');
    FX.press(btn);
    busy(btn, true, '保存中…');
    const res = await send('SELECT_CHAT', { chatId: picked.value });
    busy(btn, false);
    if (!res.ok) { setMsg(res.error, 'error'); FX.shake(btn); return; }
    state = res.state;
    renderDashboard();
  });
}

/* ---------------- 已连接：popup 精简面板（严格不滚动） ---------------- */

async function renderCompactDashboard() {
  const res = await send('GET_HISTORY', { limit: 4 });
  const list = res.ok && Array.isArray(res.history) ? res.history : [];
  const total = Math.max(historyCount, list.length);

  // Apple 风格：导航栏 + 分组列表 + 底部工具栏，固定展示最近 4 条
  app.innerHTML = `
    <div class="ios-view">
      ${iosNav()}
      <div class="ios-scroll">
        ${list.length ? `
          <div class="ios-group">
            <div class="ios-group-label">最近发送</div>
            <div class="ios-card">${list.map(iosRow).join('')}</div>
          </div>` : iosEmpty('在抖音点击分享或复制链接，记录会自动出现在这里', '打开抖音')}
        <div class="ios-footnote">仅保存在此浏览器 · 最多 300 条</div>
      </div>
      <footer class="ios-toolbar">
        <button id="viewAll" class="ios-tool-btn">查看全部<span class="ios-chevron">›</span></button>
        <span class="ios-count">${total} 条</span>
        <button id="clear" class="ios-tool-btn danger" ${total ? '' : 'disabled'}>清空</button>
      </footer>
    </div>`;
  bindCoverFallback(app);

  $('openSettings').addEventListener('click', () => { send('OPEN_SETTINGS'); });

  const viewAll = $('viewAll');
  if (viewAll) viewAll.addEventListener('click', () => openHistory());

  const tryNow = $('tryNow');
  if (tryNow) tryNow.addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://www.douyin.com/' });
  });

  const clearBtn = $('clear');
  if (clearBtn) clearBtn.addEventListener('click', async () => {
    if (!confirm('确定清空全部分享记录？此操作不可恢复。')) return;
    const r = await send('CLEAR_HISTORY');
    if (r.ok) { historyCount = 0; await renderCompactDashboard(); }
  });

  app.querySelectorAll('.ios-row').forEach((item) => {
    const open = () => openHistory(item.dataset.id);
    item.addEventListener('click', open);
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
    });
  });
}

/* ---------------- 已连接：设置面板（options 完整页） ---------------- */

async function renderDashboard() {
  if (VIEW === 'compact') { await renderCompactDashboard(); return; }
  const chat = state.selectedChat;
  const hist = await send('GET_HISTORY', { limit: 5 });
  const history = hist.ok ? hist.history : [];

  app.innerHTML = `
    <div class="card">
      <div class="brand">
        ${DY_LOGO}
        <div><h1>google插件抖音分享telegram</h1><p>发送至 ${esc(chat ? chat.title : '未选择目标')}</p></div>
        <span class="badge ok">已连接</span>
      </div>
      <div class="kv"><span>Bot</span><b>${esc(state.bot ? ('@' + (state.bot.username || state.bot.id)) : '-')}</b></div>
      <div class="kv"><span>Token</span><code>${esc(state.maskedToken)}</code></div>
      <div class="kv"><span>目标聊天</span><b>${esc(chat ? chat.title : '未选择')}</b></div>
      <div class="row">
        <button id="reselect" class="btn ghost">更换目标</button>
      </div>
      <div id="msg" class="msg"></div>
    </div>

    <div class="card">
      <div class="card-title">
        <span>最近发送</span>
        <span class="title-actions">
          <button id="viewAll" class="link">查看全部 →</button>
          ${history.length ? '<button id="clear" class="link danger">清空</button>' : ''}
        </span>
      </div>
      ${history.length ? `
        <div class="rec-list">${history.map(recItem).join('')}</div>` :
        '<p class="hint">还没有发送记录。去抖音点一次分享试试。</p>'}
    </div>

    <div class="card tips">
      <div class="card-title"><span>使用方式</span></div>
      <p>打开抖音网页版 → 点视频下方的<strong>分享</strong> → 在分享面板里点 <strong>复制链接</strong>，链接会自动发送到你的 Bot。</p>
      <button id="openDouyin" class="btn ghost block">打开抖音</button>
      <button id="disconnect" class="link danger block">断开连接 / 更换 Bot</button>
    </div>`;

  $('reselect').addEventListener('click', async () => {
    FX.press($('reselect'));
    const btn = $('reselect');
    busy(btn, true, '刷新中…');
    const res = await send('REFRESH_CHATS');
    busy(btn, false);
    if (!res.ok) { setMsg(res.error, 'error'); return; }
    state = res.state;
    wizardStep = 3;
    connectResult = { chatError: '' };
    renderWizard();
  });

  const clearBtn = $('clear');
  if (clearBtn) clearBtn.addEventListener('click', async () => {
    FX.press(clearBtn);
    const res = await send('CLEAR_HISTORY');
    if (res.ok) renderDashboard();
  });

  $('viewAll').addEventListener('click', () => openHistory());
  bindCoverFallback(app);
  app.querySelectorAll('.rec-item').forEach((item) => {
    const open = () => openHistory(item.dataset.id);
    item.addEventListener('click', open);
    const more = item.querySelector('[data-more]');
    if (more) more.addEventListener('click', (e) => { e.stopPropagation(); open(); });
  });

  $('openDouyin').addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://www.douyin.com/' });
  });

  $('disconnect').addEventListener('click', async () => {
    if (!confirm('确定断开连接？本机保存的 Bot Token、目标聊天、@提及设置和发送历史都会被清除。')) return;
    const res = await send('DISCONNECT');
    if (res.ok) { state = res.state; wizardStep = 1; connectResult = null; renderWizard(); }
  });
}

refresh();
