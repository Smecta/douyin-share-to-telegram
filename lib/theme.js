/**
 * 共享主题切换（options.html / history.html 使用；popup 是独立 React 应用，自带同样逻辑）。
 * 主题偏好存在 localStorage 的 dy2tg-popup-theme，与 popup 共用同一个 key，
 * 保证三个界面的明暗选择一致。切换时同步 <html data-theme>（驱动 CSS 变量）与
 * WebGL 背景（bg.js 暴露的 window.__dySetTheme）。
 *
 * 加载顺序：必须在 bg.js 之前引入——本脚本先设好 data-theme，bg.js 据此初始化调色板。
 */
(function () {
  'use strict';

  var KEY = 'dy2tg-popup-theme';

  var ICON_MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  var ICON_SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';

  function systemTheme() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function stored() {
    try {
      var v = localStorage.getItem(KEY);
      if (v === 'light' || v === 'dark') return v;
    } catch (e) { /* localStorage 不可用 */ }
    return null;
  }

  function current() {
    return document.documentElement.dataset.theme || stored() || systemTheme();
  }

  function updateButton() {
    var btn = document.getElementById('themeToggle');
    if (!btn) return;
    var toDark = current() !== 'dark';
    var label = toDark ? '切换到深色主题' : '切换到浅色主题';
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
    btn.innerHTML = toDark ? ICON_MOON : ICON_SUN;
  }

  function apply(theme) {
    document.documentElement.dataset.theme = theme;
    if (typeof window.__dySetTheme === 'function') window.__dySetTheme(theme);
    updateButton();
  }

  function toggle() {
    var next = current() === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, next); } catch (e) { /* 忽略持久化失败 */ }
    apply(next);
  }

  // 首帧应用：手动偏好优先，否则跟随系统
  apply(stored() || systemTheme());

  var btn = document.getElementById('themeToggle');
  if (btn) btn.addEventListener('click', toggle);

  // 系统主题变化：仅当用户从未手动选择时才跟随
  var mql = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
  if (mql) {
    var onChange = function () {
      if (!stored()) apply(systemTheme());
    };
    if (mql.addEventListener) mql.addEventListener('change', onChange);
    else if (mql.addListener) mql.addListener(onChange);
  }

  window.__dyTheme = { current: current, apply: apply, toggle: toggle };
})();
