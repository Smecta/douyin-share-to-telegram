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
        <b class="rec-title">${esc(h.title || '抖音分享')}${h.parseStatus === 'fallback' ? ' <span style="color:var(--amber,#f0a020);font-weight:600;font-size:11px">⚠️解析失败</span>' : ''}</b>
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
      <div class="panel">
        ${panelHead()}
        <div class="panel-body">${emptyState('先连接你的 Telegram Bot，之后在抖音点击分享，记录就会出现在这里', '开始连接')}</div>
      </div>`;
    $('openSettings').addEventListener('click', () => { FX.press($('openSettings')); send('OPEN_SETTINGS'); });
    $('tryNow').addEventListener('click', () => { FX.press($('tryNow')); send('OPEN_SETTINGS'); });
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

  // 「抖音分享记录」面板：固定展示最近 4 条，不出现滚动内容
  app.innerHTML = `
    <div class="panel">
      ${panelHead()}
      <div class="panel-body">
        ${list.length ? `<div class="rec-list">${list.map(recItem).join('')}</div>` : emptyState()}
      </div>
      <div class="panel-foot">
        <span class="count">共 ${total} 条记录</span>
        <button id="clear" class="btn-pink" ${total ? '' : 'disabled'}>🗑 清空记录</button>
      </div>
    </div>`;
  bindCoverFallback(app);

  $('openSettings').addEventListener('click', () => {
    FX.press($('openSettings'));
    send('OPEN_SETTINGS');
  });

  const tryNow = $('tryNow');
  if (tryNow) tryNow.addEventListener('click', () => {
    FX.press(tryNow);
    chrome.tabs.create({ url: 'https://www.douyin.com/' });
  });

  const clearBtn = $('clear');
  if (clearBtn) clearBtn.addEventListener('click', async () => {
    FX.press(clearBtn);
    if (!confirm('确定清空全部分享记录？此操作不可恢复。')) return;
    const r = await send('CLEAR_HISTORY');
    if (r.ok) { historyCount = 0; await renderCompactDashboard(); }
  });

  app.querySelectorAll('.rec-item').forEach((item) => {
    const open = () => openHistory(item.dataset.id);
    item.addEventListener('click', open);
    const more = item.querySelector('[data-more]');
    if (more) more.addEventListener('click', (e) => { e.stopPropagation(); open(); });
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
        <button id="test" class="btn primary">测试发送</button>
        <button id="reselect" class="btn ghost">更换目标</button>
      </div>
      <div id="msg" class="msg"></div>
    </div>

    <div class="card">
      <div class="card-title"><span>群聊 @提及</span></div>
      <p class="hint">目标为群聊时，会在链接后自动 @ 这个 Bot，让它收到并解析。私聊不受影响，仍只发纯链接。</p>
      <label for="mentionBot">对方 Bot 用户名</label>
      <input id="mentionBot" type="text" autocomplete="off" placeholder="例如 TheirBot（不用带 @）" value="${esc(state.mentionBot || '')}" />
      <div class="row">
        <button id="saveMention" class="btn primary">保存 @提及</button>
      </div>
      <div id="mentionMsg" class="msg"></div>
    </div>

    <div class="card">
      <div class="card-title"><span>EverSource 解析（历史数据增强）</span></div>
      <p class="hint">发送前由 EverSource Worker 的 <code>/douyin</code> 端点解析一次，用解析结果填充「最近发送」列表与详情卡数据（真实标题 / 作者 / 高清封面 / 类型 / 档位 / 体积 / 时长），并支持详情页视频预览。<b>Telegram 发送的内容不变，始终是原始分享链接。</b></p>
      <div class="kv"><span>解析端点（已固定）</span><code>${esc(state.parseEndpoint || 'https://eversource.chchengeng.workers.dev')}</code></div>
      <label class="switch-row">
        <input type="checkbox" id="parseEnabled" ${state.parseEnabled ? 'checked' : ''} />
        <span>发送前解析展示数据（标题 / 封面 / 类型 / 档位等）</span>
      </label>
      <div class="row">
        <button id="saveParse" class="btn primary">保存开关状态</button>
        <button id="testParse" class="btn ghost">测试解析</button>
      </div>
      <label for="testParseUrl">测试用分享链接</label>
      <input id="testParseUrl" type="text" autocomplete="off" placeholder="粘贴完整的抖音分享文案或纯链接" />
      <div id="parseMsg" class="msg"></div>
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

  $('test').addEventListener('click', async () => {
    const btn = $('test');
    FX.press(btn);
    busy(btn, true, '发送中…');
    const res = await send('TEST_SEND');
    busy(btn, false);
    setMsg(res.ok ? res.message : res.error, res.ok ? 'success' : 'error');
    if (!res.ok) FX.shake(btn);
  });

  $('saveMention').addEventListener('click', async () => {
    const btn = $('saveMention');
    FX.press(btn);
    busy(btn, true, '保存中…');
    const res = await send('SET_MENTION_BOT', { mention: $('mentionBot').value.trim() });
    busy(btn, false);
    const m = $('mentionMsg');
    if (m) { m.textContent = res.ok ? res.message : res.error; m.className = 'msg ' + (res.ok ? 'success' : 'error'); }
    if (res.ok) state = res.state;
  });

  $('saveParse').addEventListener('click', async () => {
    const btn = $('saveParse');
    FX.press(btn);
    busy(btn, true, '保存中…');
    const res = await send('SET_PARSE', { enabled: $('parseEnabled').checked });
    busy(btn, false);
    const m = $('parseMsg');
    if (m) { m.textContent = res.ok ? res.message : res.error; m.className = 'msg ' + (res.ok ? 'success' : 'error'); }
    if (res.ok) state = res.state;
  });

  $('testParse').addEventListener('click', async () => {
    const btn = $('testParse');
    FX.press(btn);
    busy(btn, true, '解析中…');
    const res = await send('TEST_PARSE', { url: $('testParseUrl').value.trim() });
    busy(btn, false);
    const m = $('parseMsg');
    if (m) { m.textContent = res.ok ? res.message : res.error; m.className = 'msg ' + (res.ok ? 'success' : 'error'); }
    if (!res.ok) FX.shake(btn);
  });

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
