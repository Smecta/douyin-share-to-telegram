/**
 * MAIN world 钩子（与页面同世界，可拦截原生 fetch/XHR）。
 * 抖音打开分享面板瞬间会请求 GET /aweme/v1/web/web_shorten/?target=<长链>，
 * 响应里就是 v.douyin.com 真短链。这里只做一件事：截获该响应并 postMessage
 * 给内容脚本（isolated world），供「TG 按钮」一键发送使用。
 */
(() => {
  'use strict';
  if (window.__dy2tgHooked) return;
  window.__dy2tgHooked = true;
  const SOURCE = 'dy2tg-main';

  function report(text) {
    try {
      const m = String(text || '').match(/https?:\/\/[^\s"'<>]+/);
      if (m && /douyin\.com|iesdouyin\.com/.test(m[0])) {
        window.postMessage({ source: SOURCE, type: 'SHORT_LINK', url: m[0] }, '*');
      }
    } catch (_) { /* ignore */ }
  }

  // ---- fetch 钩子 ----
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (input) {
      const reqUrl = typeof input === 'string' ? input : (input && input.url) || '';
      const p = origFetch.apply(this, arguments);
      if (/web_shorten/.test(reqUrl)) {
        p.then((res) => {
          try {
            res.clone().text().then(report).catch(() => { /* ignore */ });
          } catch (_) { /* ignore */ }
        }).catch(() => { /* ignore */ });
      }
      return p;
    };
  }

  // ---- XHR 钩子 ----
  const OrigOpen = XMLHttpRequest.prototype.open;
  const OrigSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__dy2tgUrl = url;
    return OrigOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    const xhr = this;
    if (xhr.__dy2tgUrl && /web_shorten/.test(String(xhr.__dy2tgUrl))) {
      xhr.addEventListener('load', function () {
        try { report(xhr.responseText); } catch (_) { /* ignore */ }
      });
    }
    return OrigSend.apply(this, arguments);
  };
})();
