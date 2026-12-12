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

  /** 抓取当前视频的真实信息（作者 + 描述 + 话题），替代通用的「抖音-记录美好生活」 */
  function getTitle() {
    const GENERIC = /^(抖音|记录美好生活|抖音[\-—·]?记录美好生活|抖音分享)$/;
    function meaningful(s) {
      s = String(s || '').trim();
      return s.length >= 2 && s.length <= 300 && !GENERIC.test(s) && !/^[\d\W]+$/.test(s);
    }
    function visible(el) {
      try {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      } catch (_) { return false; }
    }
    function lines(el) {
      return (el.innerText || el.textContent || '')
        .split('\n').map((s) => s.trim()).filter(Boolean);
    }

    let author = '';
    let desc = '';
    let tags = '';

    // 1) 从「话题标签(#)」元素入手：抖音详情页左侧描述区通常带 #话题
    //    找到含 # 的最小可见元素，再综合它的父容器拿作者与描述
    const hashEls = [];
    for (const el of document.querySelectorAll('div,span,p')) {
      if (!visible(el) || el.children.length > 4) continue;
      const txt = (el.innerText || el.textContent || '').trim();
      if (/#[^\s#]{1,20}/.test(txt) && txt.length <= 400) hashEls.push(el);
    }

    for (const el of hashEls) {
      // 作者：@ 开头的行
      if (!author) {
        const am = (el.innerText || el.textContent || '').match(/@[^\s·@]{2,30}/);
        if (am) author = am[0];
      }
      // 描述 + 话题：取该元素及父级的文本行
      for (const src of [el, el.parentElement, el.parentElement && el.parentElement.parentElement]) {
        if (!src) continue;
        for (const line of lines(src)) {
          if (/^@/.test(line)) {
            if (!author) author = (line.match(/@[^\s·@]{2,30}/) || [''])[0];
            continue;
          }
          if (/^#[\s\S]/.test(line) || /#\S/.test(line)) {
            if (!tags || line.length > tags.length) tags = line.slice(0, 200);
            continue;
          }
          if (meaningful(line) && line.length > desc.length && !/^(分享|复制链接|下载|收藏|举报)$/.test(line)) {
            desc = line;
          }
        }
      }
      if (desc || tags) break;
    }

    // 2) 专用选择器补充（作者 / 描述）
    if (!author) {
      for (const sel of ['[data-e2e="video-user-name"]', '[data-e2e="author-name"]', '[class*="author-name"]']) {
        for (const el of document.querySelectorAll(sel)) {
          if (!visible(el)) continue;
          const m = (el.innerText || el.textContent || '').match(/@?[^\s·@]{2,30}/);
          if (m) { author = m[0].startsWith('@') ? m[0] : '@' + m[0]; break; }
        }
        if (author) break;
      }
    }
    if (!desc) {
      for (const sel of [
        '[data-e2e="video-desc"]', '[data-e2e="video-description"]',
        '[data-e2e="video-info-desc"]', '[data-e2e="desc"]',
        '[data-e2e="video-title"]', '[class*="video-desc"]', '[class*="videoDesc"]'
      ]) {
        for (const el of document.querySelectorAll(sel)) {
          if (!visible(el)) continue;
          const line = lines(el)[0] || '';
          if (meaningful(line) && !/^@/.test(line) && !/^#/.test(line)) { desc = line; break; }
        }
        if (desc) break;
      }
    }

    // 3) 组装：作者 + 描述 + 话题
    const parts = [];
    if (author) parts.push(author);
    if (desc && !tags) {
      // 描述里可能自带话题
      parts.push(desc.slice(0, 200));
    } else if (desc || tags) {
      parts.push((desc || '').slice(0, 120));
      parts.push(tags.slice(0, 120));
    }
    const composed = parts.filter(Boolean).join(' ').trim();
    if (meaningful(composed)) return composed.slice(0, 240);

    // 4) 兜底：og:title / og:description / document.title
    const ogTitle = document.querySelector('meta[property="og:title"]');
    const ogDesc = document.querySelector('meta[property="og:description"]');
    let t = (ogTitle && ogTitle.content || '').replace(/\s*[-_|]\s*抖音.*$/, '').trim();
    if (!meaningful(t)) t = (ogDesc && ogDesc.content || '').replace(/\s*[-_|]\s*抖音.*$/, '').trim().split('\n')[0];
    if (!meaningful(t)) t = (document.title || '').replace(/\s*[-_|]\s*抖音.*$/, '').trim();
    return meaningful(t) ? t.slice(0, 200) : '抖音分享';
  }

  /**
   * 抓取封面图（用于「抖音分享记录」列表与详情卡片）。
   * 优先 og:image / video poster，再退到页面里可见的大图；拿不到时由 UI 用渐变占位。
   */
  function getCover() {
    const candidates = [];
    for (const sel of ['meta[property="og:image"]', 'meta[name="twitter:image"]',
                       'meta[property="og:image:secure_url"]', 'meta[itemprop="image"]']) {
      const el = document.querySelector(sel);
      if (el && el.content) candidates.push(el.content.trim());
    }
    for (const v of document.querySelectorAll('video[poster]')) {
      if (v.poster) candidates.push(v.poster);
    }
    for (const img of document.querySelectorAll('img[src]')) {
      const r = img.getBoundingClientRect();
      if (r.width >= 120 && r.height >= 120) candidates.push(img.src);
    }
    for (const c of candidates) {
      if (/^https?:\/\//i.test(c) && !/data:image|base64/i.test(c)) return c.slice(0, 500);
      if (/^\/\//.test(c)) return ('https:' + c).slice(0, 500);
    }
    return '';
  }

  /** 把 getTitle() 的组合串拆成设计稿需要的：标题 / 作者 / 描述 / 封面 */
  function getMeta() {
    const composed = getTitle();
    let author = (composed.match(/@[^\s·@]{2,30}/) || [''])[0];

    // 专用选择器作者优先（getTitle 未必带 @）
    if (!author) {
      for (const sel of ['[data-e2e="video-user-name"]', '[data-e2e="author-name"]', '[class*="author-name"]']) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const raw = (el.innerText || el.textContent || '').trim().split('\n')[0];
        if (raw && raw.length <= 30) { author = raw.startsWith('@') ? raw : '@' + raw; break; }
      }
    }

    let rest = composed.replace(/^@[^\s·@]{2,30}\s*/, '').trim();
    const desc = rest.slice(0, 160);
    // 短标题：去掉话题标签后的第一句
    let title = rest.replace(/#\S+/g, '').replace(/[\s，,。！!？?]+/g, ' ').trim().split(' ')[0] || '';
    if (title.length < 2 || title.length > 40) {
      title = (rest.split(/[。！？!?\n]/)[0] || '').replace(/#\S+/g, '').trim().slice(0, 40);
    }
    if (title.length < 2) title = '抖音分享';

    return { title, author, desc, cover: getCover() };
  }

  function showToast(message, kind) {
    let toast = document.getElementById('dy2tg-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'dy2tg-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.className = 'dy2tg-toast show ' + (kind || 'info');
    clearTimeout(toast._timer);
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

  /** 把链接发给 Bot（只用 toast 反馈，不改任何页面元素） */
  async function sendToBot(url) {
    if (inFlight) return;
    inFlight = true;
    try {
      const meta = getMeta();
      const res = await sendToBackground({
        type: 'SEND', url,
        title: meta.title, author: meta.author, desc: meta.desc, cover: meta.cover
      });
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
        showToast('正在发送中，请稍候…', 'info');
        return;
      }
      const url = await waitCopiedLink();
      if (!url) {
        showToast('没能读到复制链接，请再点一次', 'error');
        return;
      }
      await sendToBot(url);
    }, true);

    return true;
  }

  function run() {
    const now = Date.now();
    if (now - lastRun < 250) return;
    lastRun = now;
    bindCopyButton();
  }

  const observer = new MutationObserver(run);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('DOMContentLoaded', () => setTimeout(run, 500), { once: true });
  setTimeout(run, 800);
  setInterval(run, 1200);
})();
