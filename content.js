(() => {
  'use strict';

  /**
   * 接管抖音分享弹窗的「复制链接」：
   *  - 不注入任何按钮，不改动页面外观
   *  - 用户点击原生「复制链接」时，抖音照常把真实链接写入剪贴板
   *  - 本脚本捕获该链接，同时发送到 Telegram Bot（视频/图集/实况均适用）
   */

  const BOUND_ATTR = 'data-dy2tg-bound';
  let lastRun = 0;
  let inFlight = false;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** 安全地给后台发消息：兼容 Promise / callback 两种返回，避免 chrome 未定义 */
  function sendToBackground(payload) {
    return new Promise((resolve) => {
      try {
        if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
          resolve({ ok: false, error: '扩展运行环境异常，请重新加载扩展后重试' });
          return;
        }
        const maybe = chrome.runtime.sendMessage(payload, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: '扩展通信失败：' + chrome.runtime.lastError.message });
          } else {
            resolve(res || { ok: false, error: '扩展无响应' });
          }
        });
        // 某些环境返回 Promise（无 callback），避免重复 resolve
        if (maybe && typeof maybe.then === 'function') {
          maybe.then((res) => resolve(res || { ok: false, error: '扩展无响应' }))
               .catch((err) => resolve({ ok: false, error: (err && err.message) || String(err) }));
        }
      } catch (err) {
        resolve({ ok: false, error: '扩展通信异常：' + ((err && err.message) || String(err)) });
      }
    });
  }

  function cleanUrl(text) {
    const s = String(text || '').trim();
    const m = s.match(/https?:\/\/[^\s"'<>]+/);
    if (!m) return s;
    return m[0].replace(/[),.;，。]+$/, '');
  }

  function isValidShareUrl(text) {
    const url = cleanUrl(text);
    if (!url) return false;
    if (/^https?:\/\/[^/]*douyin\.com\/?(\?|$)/.test(url) &&
        !/\/video\//.test(url) && !/v\.douyin\.com/.test(url)) return false;
    return /douyin\.com|iesdouyin\.com/.test(url);
  }

  /** 定位分享弹窗里原生的「复制链接」按钮（可点击容器） */
  function findCopyButton() {
    const leaves = [];
    try {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const t = (node.nodeValue || '').trim();
        if (/复制链接|复制连接|Copy link/i.test(t) && t.length <= 20) {
          if (node.parentElement) leaves.push(node.parentElement);
        }
      }
    } catch (_) { /* ignore */ }

    if (!leaves.length) {
      for (const el of document.querySelectorAll('div,span,p,li,button,a')) {
        if (el.children.length === 0 && /复制链接|复制连接/.test((el.textContent || '').trim())) {
          leaves.push(el);
        }
      }
    }
    if (!leaves.length) {
      for (const el of document.querySelectorAll('[title*="复制"],[aria-label*="复制"],[data-e2e*="copy" i]')) {
        leaves.push(el);
      }
    }

    for (const leaf of leaves) {
      let el = leaf;
      for (let i = 0; i < 6 && el; i++) {
        const r = el.getBoundingClientRect();
        let cs = null;
        try { cs = getComputedStyle(el); } catch (_) { /* ignore */ }
        const visible = r.width >= 24 && r.height >= 20 && r.width < 600 && r.height < 200 &&
          (!cs || (cs.visibility !== 'hidden' && cs.display !== 'none'));
        if (visible) return el;
        el = el.parentElement;
      }
    }
    return null;
  }

  /** 点击「复制链接」后，轮询读取剪贴板拿到抖音写入的真实链接 */
  async function waitCopiedLink() {
    let baseline = '';
    try { baseline = (await navigator.clipboard.readText()).trim(); } catch (_) { /* ignore */ }

    let fallbackValid = '';
    const start = Date.now();
    // 2.5s 窗口：抖音写入剪贴板偶尔略慢，宁可多等，
    // 也不把点击前的旧剪贴板内容（上次复制的东西）误当本次分享链接
    while (Date.now() - start < 2500) {
      try {
        const text = (await navigator.clipboard.readText()).trim();
        if (isValidShareUrl(text)) {
          // 优先取与点击前不同的新内容；否则先记下，超时后仍可用
          if (text !== baseline) return cleanUrl(text);
          fallbackValid = cleanUrl(text);
        }
      } catch (_) { /* ignore */ }
      await sleep(120);
    }
    return fallbackValid;
  }

function showToast(message, kind, sticky) {
    let toast = document.getElementById('dy2tg-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'dy2tg-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.className = 'dy2tg-toast show ' + (kind || 'info');
    clearTimeout(toast._timer);
    // sticky：过程态不自动消失，直到结果态原地替换
    if (sticky) { toast._timer = null; return; }
    toast._timer = setTimeout(() => { toast.className = 'dy2tg-toast ' + (kind || 'info'); }, 3200);
  }

  function bindToastClick() {
    const toast = document.getElementById('dy2tg-toast');
    if (!toast) return;
    toast.style.pointerEvents = 'auto';
    toast.style.cursor = 'pointer';
    toast.onclick = () => {
      sendToBackground({ type: 'OPEN_SETTINGS' });
      toast.onclick = null;
    };
  }

  /**
   * 把链接发给 Bot。只传链接本身：历史展示数据（标题 / 作者 / 封面等）
   * 全部由后台经 EverSource 解析获得，不再做任何网页抓取——
   * 页面抓取在抖音网页上会拿到推荐流里其它视频的内容，导致数据张冠李戴。
   */
  async function sendToBot(url) {
    if (inFlight) return;
    inFlight = true;
    try {
      const res = await sendToBackground({ type: 'SEND', url });
      if (res && res.ok) {
        if (res.duplicate) {
          showToast(res.message || '刚刚已发送过，已跳过', 'info');
        } else {
          showToast('已发送到 Telegram ✓', 'success');
        }
        return;
      }
      if (res && (res.code === 'NEED_SETUP' || res.code === 'NEED_CHAT')) {
        showToast((res.error || '请先完成设置') + ' · 点击打开设置页', 'warning');
        bindToastClick();
        return;
      }
      showToast('发送失败：' + ((res && res.error) || '未知错误'), 'error');
    } catch (err) {
      showToast('发送失败：' + (err && err.message ? err.message : err), 'error');
    } finally {
      inFlight = false;
    }
  }

  /** 给「复制链接」绑定接管逻辑（每个 DOM 节点只绑一次） */
  function bindCopyButton() {
    const btn = findCopyButton();
    if (!btn) return false;
    if (btn.getAttribute(BOUND_ATTR) === '1') return true;
    btn.setAttribute(BOUND_ATTR, '1');

    // capture 阶段监听：不阻止抖音原生复制，只在其后读取链接并发送
    btn.addEventListener('click', async () => {
      if (inFlight) {
        showToast('正在发送中，请稍候…', 'pending', true);
        return;
      }
      // 即时反馈：点击瞬间就出现过程态（旋转加载环），避免干等 Telegram 响应
      showToast('已接管复制，正在获取分享链接…', 'pending', true);
      const url = await waitCopiedLink();
      if (!url) {
        showToast('没能读到复制链接，请再点一次', 'error');
        return;
      }
      showToast('已复制链接，正在发送到 Telegram…', 'pending', true);
      await sendToBot(url);
    }, true);

    return true;
  }

  /* ---------------- 侧栏「TG」按钮（头像上方，风格对齐抖音原生图标列） ---------------- */

  const RAIL_BTN_ID = 'dy2tg-rail-btn';
  // MAIN world 钩子截获的 web_shorten 真短链
  let hookUrl = '';
  let hookAt = 0;
  window.addEventListener('message', (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (d && d.source === 'dy2tg-main' && d.type === 'SHORT_LINK' && d.url) {
      hookUrl = d.url;
      hookAt = Date.now();
    }
  });

  /** 分享图标候选（真实 DOM 实测：video-player-share / feed-share-icon；兼容旧命名） */
  const SHARE_SELECTORS = [
    '[data-e2e="video-player-share"]',
    '[data-e2e="video-player-share-icon"]',
    '[data-e2e="feed-share-icon"]',
    '[data-e2e="live-share-icon"]',
    '[aria-label="分享"]',
    'div[data-e2e*="share" i]'
  ];

  function isBoxVisible(el) {
    const r = el.getBoundingClientRect();
    return r.width > 10 && r.height > 10;
  }

  /** 定位分享图标（多个候选，只取可见的；返回第一个命中的可见元素） */
  function findVisibleShareAnchor() {
    for (const s of SHARE_SELECTORS) {
      let list;
      try { list = document.querySelectorAll(s); } catch (_) { continue; }
      for (const el of list) {
        if (isBoxVisible(el)) return el;
      }
    }
    return null;
  }

  /** 从分享图标向上找「图标竖列」容器（含头像/赞/评论/收藏/分享 ≥4 个可见子项） */
  function findRailFromAnchor(anchor) {
    let el = anchor;
    for (let i = 0; i < 8 && el; i++) {
      const r = el.getBoundingClientRect();
      const kids = Array.from(el.children).filter((c) => {
        const cr = c.getBoundingClientRect();
        return cr.width > 8 && cr.height > 8;
      });
      if (kids.length >= 4 && r.width <= 180 && r.height > 240) return el;
      el = el.parentElement;
    }
    return null;
  }

  /** 找到可见的侧栏竖列：逐个候选锚点尝试向上定位 */
  function findRail() {
    for (const s of SHARE_SELECTORS) {
      let list;
      try { list = document.querySelectorAll(s); } catch (_) { continue; }
      for (const el of list) {
        if (!isBoxVisible(el)) continue;
        const rail = findRailFromAnchor(el);
        if (rail) return rail;
      }
    }
    return null;
  }

  /** 派发一套真实指针/鼠标事件序列，保证 React 合成事件能收到 */
  function realClick(el) {
    const opts = { bubbles: true, cancelable: true, view: window, button: 0 };
    try {
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
      el.dispatchEvent(new MouseEvent('click', opts));
    } catch (_) {
      try { el.click(); } catch (_2) { /* ignore */ }
    }
  }

  function closeSharePanel() {
    try {
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true
      }));
    } catch (_) { /* ignore */ }
  }

  /** 点击 TG 按钮：触发原生分享面板 → 钩子截获短链 → 失败降级「复制链接」读剪贴板 */
  async function onRailButton(btn) {
    if (inFlight) {
      showToast('正在发送中，请稍候…', 'pending', true);
      return;
    }
    showToast('正在获取分享链接…', 'pending', true);

    const anchor = findVisibleShareAnchor();
    if (anchor) realClick(anchor);

    const t0 = Date.now();
    let url = '';
    while (Date.now() - t0 < 3500) {
      if (hookAt > t0 && hookUrl) { url = hookUrl; break; }
      await sleep(150);
    }

    if (!url) {
      await sleep(700);
      const copyBtn = findCopyButton();
      if (copyBtn) {
        realClick(copyBtn);
        url = await waitCopiedLink();
      }
    }
    closeSharePanel();

    if (!url) {
      showToast('获取链接失败，请改用原生「复制链接」方式', 'error');
      return;
    }
    showToast('已获取链接，正在发送到 Telegram…', 'pending', true);
    await sendToBot(url);
  }

  /** 在侧栏头像上方注入 TG 按钮（已注入则跳过；页面重渲染后自动补回） */
  let railButton = null;
  function injectRailButton() {
    const rail = findRail();
    if (!rail) return;
    if (railButton && railButton.isConnected && railButton.parentElement === rail) return;

    const btn = document.createElement('div');
    btn.id = RAIL_BTN_ID;
    btn.setAttribute('role', 'button');
    btn.setAttribute('aria-label', '发送到 Telegram');
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>' +
      '<span>TG</span>';
    btn.addEventListener('click', () => onRailButton(btn));
    rail.insertBefore(btn, rail.firstChild);
    railButton = btn;
  }

  function run() {
    const now = Date.now();
    if (now - lastRun < 250) return;
    lastRun = now;
    bindCopyButton();
    injectRailButton();
  }

  const observer = new MutationObserver(run);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('DOMContentLoaded', () => setTimeout(run, 500), { once: true });
  setTimeout(run, 800);
  setInterval(run, 1200);
})();
