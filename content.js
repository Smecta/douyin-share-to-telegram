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

  /* ---------------- 诊断日志：默认记录，24h / 400 条自动清理 ---------------- */
  const LOG_KEY = 'dy2tg_logs';
  const LOG_MAX_AGE_MS = 24 * 60 * 60 * 1000;
  const LOG_MAX_COUNT = 400;

  function logStamp() {
    const d = new Date();
    const p = (n, l) => String(n).padStart(l || 2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
      `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
  }

  // 串行化写入，避免并发 get/set 互相覆盖丢日志
  let logChain = Promise.resolve();
  function dyLog(msg) {
    try { console.debug('[dy2tg]', msg); } catch (_) { /* ignore */ }
    logChain = logChain.then(async () => {
      const o = await chrome.storage.local.get(LOG_KEY);
      const arr = o[LOG_KEY] || [];
      arr.push(logStamp() + ' ' + msg);
      if (arr.length > LOG_MAX_COUNT) arr.splice(0, arr.length - LOG_MAX_COUNT);
      await chrome.storage.local.set({ [LOG_KEY]: arr });
    }).catch(() => { /* ignore */ });
    return logChain;
  }

  /** 清理过期日志：每次抖音页面加载内容脚本时执行一次（超过 24h 的丢弃） */
  async function pruneLogs() {
    try {
      const o = await chrome.storage.local.get(LOG_KEY);
      const arr = o[LOG_KEY] || [];
      const cutoff = Date.now() - LOG_MAX_AGE_MS;
      const kept = arr.filter((l) => {
        const t = Date.parse(String(l).slice(0, 23).replace(' ', 'T'));
        return !isNaN(t) && t >= cutoff;
      });
      if (kept.length !== arr.length) {
        await chrome.storage.local.set({ [LOG_KEY]: kept });
      }
    } catch (_) { /* ignore */ }
  }

  /* ---------------- 发送队列：点击立即入队，后台串行逐个发送 ---------------- */
  const sendQueue = [];
  let workerRunning = false;
  // MAIN world 钩子截获的 web_shorten 短链事件池（FIFO，按任务创建时间认领）
  const linkEvents = [];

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
    // 必须是真实的 http(s) 链接，且指向抖音分享内容——
    // 防止「feedback@douyin.com」这类页脚文字被误判成链接
    if (!/^https?:\/\//i.test(url)) return false;
    return /v\.douyin\.com|iesdouyin\.com|douyin\.com\/(video|note|live)/i.test(url);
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
   * 从事件池认领一条短链（FIFO，保证与点击顺序一致）。
   * 允许比任务创建早 5 秒内的事件：委托修复前，点击可能发生在任务入队之前
   * （绑定空窗期），钩子先截获、任务后创建。8 秒以上的陈旧事件直接丢弃。
   */
  function takeLinkAfter(ts) {
    const now = Date.now();
    for (let i = linkEvents.length - 1; i >= 0; i--) {
      if (now - linkEvents[i].ts > 8000) { linkEvents.splice(i, 1); }
    }
    for (let i = 0; i < linkEvents.length; i++) {
      if (linkEvents[i].ts > ts - 5000) {
        return linkEvents.splice(i, 1)[0].url;
      }
    }
    return '';
  }

  function enqueueSend(mode, waitingMsg) {
    const task = { t0: Date.now(), mode, result: null };
    sendQueue.push(task);
    dyLog(`入队 mode=${mode} 序位=${sendQueue.length} 池中事件=${linkEvents.length}`);
    if (sendQueue.length > 1) {
      showToast(waitingMsg + `（已加入队列，第 ${sendQueue.length} 个，发完前面自动发）`, 'pending', true);
    } else {
      showToast(waitingMsg, 'pending', true);
    }
    processQueue();
    return task;
  }

  /** 扫分享面板 DOM：输入框值 / 可见文本里的分享短链（面板缓存时不发网络请求） */
  function findLinkInPanel() {
    for (const el of document.querySelectorAll('input,textarea')) {
      const v = String(el.value || '');
      if (isValidShareUrl(v)) return cleanUrl(v);
    }
    try {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        const t = (n.nodeValue || '').trim();
        if (t.length < 200 && isValidShareUrl(t)) {
          const r = n.parentElement.getBoundingClientRect();
          if (r.width > 10 && r.height > 5) return cleanUrl(t);
        }
      }
    } catch (_) { /* ignore */ }
    return '';
  }

  /** 单一工人：串行处理队列，逐个获取链接并发送 */
  async function processQueue() {
    if (workerRunning) return;
    workerRunning = true;
    try {
      while (sendQueue.length) {
        const task = sendQueue[0];
        try {
          await runTask(task);
        } catch (err) {
          task.result = { kind: 'error', msg: '发送失败：' + ((err && err.message) || String(err)) };
        }
        sendQueue.shift();
        reportTaskResult(task);
      }
    } finally {
      workerRunning = false;
    }
  }

  /**
   * 执行单个队列任务：先拿链接，再发后台。
   * 只传链接本身：历史展示数据（标题 / 作者 / 封面等）
   * 全部由后台经 EverSource 解析获得，不再做任何网页抓取——
   * 页面抓取在抖音网页上会拿到推荐流里其它视频的内容，导致数据张冠李戴。
   */
  async function runTask(task) {
    let url = '';
    if (task.mode === 'share') {
      // 1) 先查事件池：排队期间钩子可能早已截获本任务的短链，不能漏
      url = takeLinkAfter(task.t0);
      dyLog(`share任务起跑 池查询=${url || '无'}`);
      // 2) 池里还没有 → 等待。窗口从点击时刻起算 3.5s；若因排队起跑晚了，
      //    至少再给 2s 余量，兜住面板打开后才返回的 web_shorten 响应
      if (!url) {
        const deadline = Math.max(task.t0 + 3500, Date.now() + 2000);
        while (Date.now() < deadline) {
          url = takeLinkAfter(task.t0);
          if (url) break;
          await sleep(150);
        }
      }
      if (url) dyLog('钩子链路取到链接');
      if (!url) {
        dyLog('钩子未截获，先扫分享面板 DOM（缓存场景面板直接显示短链且不发请求）');
        await sleep(400);
        url = findLinkInPanel();
        if (url) dyLog('面板 DOM 读到链接: ' + url);
      }
      if (!url) {
        // 最后兜底：合成点击「复制链接」再读剪贴板
        dyLog('面板也没有，走合成点击「复制链接」兜底');
        await sleep(300);
        const copyBtn = findCopyButton();
        dyLog('兜底找到复制按钮=' + (copyBtn ? String(copyBtn.className).slice(0, 60) : '无'));
        if (copyBtn) {
          realClick(copyBtn);
          url = await waitCopiedLink();
          dyLog('剪贴板兜底结果=' + (url || '失败'));
        }
        linkEvents.length = 0;
      }
    } else {
      // copy 模式：链接已在剪贴板
      url = await waitCopiedLink();
      dyLog('copy任务剪贴板结果=' + (url || '失败'));
    }

    if (!url) {
      task.result = task.mode === 'share'
        ? { kind: 'error', msg: '没能获取分享链接，请改用「复制链接」方式' }
        : { kind: 'error', msg: '没能读到复制链接，请再点一次' };
      return;
    }
    dyLog('开始发送: ' + url);

    const res = await sendToBackground({ type: 'SEND', url });
    dyLog('后台SEND响应: ' + JSON.stringify(res).slice(0, 200));
    if (res && res.ok) {
      task.result = res.duplicate
        ? { kind: 'info', msg: res.message || '刚刚已发送过，已跳过' }
        : { kind: 'success', msg: '已发送到 Telegram ✓' };
      return;
    }
    if (res && (res.code === 'NEED_SETUP' || res.code === 'NEED_CHAT')) {
      task.result = { kind: 'warning', msg: (res.error || '请先完成设置') + ' · 点击打开设置页', openSettings: true };
      return;
    }
    task.result = { kind: 'error', msg: '发送失败：' + ((res && res.error) || '未知错误') };
  }

  /** 展示任务结果（附队列剩余数量） */
  function reportTaskResult(task) {
    const r = task.result;
    if (!r) return;
    const remaining = sendQueue.length;
    let text = r.msg;
    if (remaining > 0 && r.kind === 'success') text += `（队列还剩 ${remaining} 个）`;
    showToast(text, r.kind);
    if (r.openSettings) bindToastClick();
  }

  /** 给「复制链接」绑定接管逻辑（每个 DOM 节点只绑一次） */
  function bindCopyButton() {
    const btn = findCopyButton();
    if (!btn) return false;
    if (btn.getAttribute(BOUND_ATTR) === '1') return true;
    btn.setAttribute(BOUND_ATTR, '1');

    // capture 阶段监听：不阻止抖音原生复制，只在其后读取链接并入队发送
    btn.addEventListener('click', () => {
      enqueueSend('copy', '已接管复制，正在获取分享链接…');
    }, true);

    return true;
  }

  /* ---------------- 接管原生「分享」按钮：点分享图标 → 截获短链 → 自动发送 ---------------- */

  // MAIN world 钩子：每截获一条 web_shorten 短链就放进事件池（带时间戳）
  window.addEventListener('message', (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (d && d.source === 'dy2tg-main' && d.type === 'SHORT_LINK' && d.url) {
      dyLog('钩子截获短链: ' + d.url);
      linkEvents.push({ ts: Date.now(), url: d.url });
    }
  });

  /** 分享图标候选（真实 DOM 实测：video-player-share / feed-share-icon；兼容旧命名与详情页信息栏） */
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

  /**
   * 分享图标接管：用 document 级事件委托（capture），不逐节点绑定——
   * 抖音会频繁重渲染分享图标，逐节点绑定存在「重建后未重绑」的空窗，
   * 用户点击会漏接管。委托在 document 上，重渲染无感知。
   */
  let shareDelegated = false;
  function bindShareDelegation() {
    if (shareDelegated) return;
    shareDelegated = true;
    const SEL = SHARE_SELECTORS.join(',');
    document.addEventListener('click', (e) => {
      try {
        const t = e.target;
        if (!(t instanceof Element)) return;
        // 「复制链接」按钮由 copy 链路接管，避免同一动作入队两次
        if (t.closest('[' + BOUND_ATTR + '="1"]')) return;
        const anchor = t.closest(SEL);
        if (!anchor || !isBoxVisible(anchor)) return;
        dyLog('委托捕获分享点击: e2e=' + (anchor.getAttribute('data-e2e') || '?'));
        enqueueSend('share', '已接管分享，正在获取链接…');
      } catch (_) { /* ignore */ }
    }, true);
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

  function run() {
    const now = Date.now();
    if (now - lastRun < 250) return;
    lastRun = now;
    bindCopyButton();
    bindShareDelegation();
  }

  const observer = new MutationObserver(run);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('DOMContentLoaded', () => setTimeout(run, 500), { once: true });
  setTimeout(run, 800);
  setInterval(run, 1200);
  pruneLogs();
})();
