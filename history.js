/**
 * 发送历史看板：统计 / 搜索 / 状态筛选 / 详情展开 / 复制链接 / 打开原链接 / 重试 / 删除。
 * 数据全部来自 background 的消息接口，页面本身不接触 Token。
 * 详情卡样式对齐设计稿：封面 + 作者文案 + 链接胶囊 + 成功/失败发光状态卡。
 */
'use strict';

const $ = (id) => document.getElementById(id);
const app = $('app');
const DY_LOGO = '<span class="dy-logo"><svg viewBox="0 0 24 24"><use href="#dy-note"></use></svg></span>';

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

function fmtTime(ts) {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '-';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
         `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function clockTime(ts) {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return p(d.getHours()) + ':' + p(d.getMinutes());
}

function relativeTime(ts) {
  const diff = Date.now() - Number(ts || 0);
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + '分钟前';
  if (diff < 24 * 60 * 60 * 1000) return Math.floor(diff / 3600000) + '小时前';
  if (diff < 7 * 24 * 60 * 60 * 1000) return Math.floor(diff / 86400000) + '天前';
  return fmtTime(ts).slice(0, 10);
}

/* ---------------- EverSource 解析数据展示 ---------------- */

function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n >= 1024 * 1024 * 1024) return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return Math.max(1, Math.round(n / 1024)) + ' KB';
}

function fmtDuration(ms) {
  const n = Number(ms) || 0;
  if (n <= 0) return '';
  const sec = Math.round(n / 1000);
  if (sec >= 60) return Math.floor(sec / 60) + '分' + (sec % 60) + '秒';
  return sec + '秒';
}

function qualityLabel(h) {
  if (h.quality === 'original') return '原画';
  if (h.quality === 'high') return '转码最高档';
  return '';
}

function parseSourceLabel(src) {
  const map = {
    'play302:original': 'play302 真原画',
    'fallback_api:original': 'fallback_api 原画档',
    'jingxuan:transcoded': '精选页转码档',
    'bit_rate': 'detail 最高码率档',
    'play_addr': '默认播放地址'
  };
  return map[src] || '';
}

/** 解析数据标签（类型 · 档位 · 体积 · 时长），无解析数据时返回空串 */
function parseChips(h) {
  const chips = [];
  if (h.mediaType) chips.push(esc(h.mediaType));
  const q = qualityLabel(h);
  if (q) chips.push(q);
  const size = fmtSize(h.parseSize);
  if (size) chips.push(size);
  const dur = fmtDuration(h.parseDuration);
  if (dur) chips.push(dur);
  return chips.join(' · ');
}

/* ---------------- 视频预览（xgplayer v3 西瓜播放器） ---------------- */
// 播放器库 lib/xgplayer.min.js 本地打包（MV3 禁止远程脚本），
// 与 EverSource 详情页同一实现：new Player({ el, url, ... })。

const EVERSOURCE_ENDPOINT = 'https://eversource.chchengeng.workers.dev';
let activePlayer = null; // 当前 xgplayer 实例（全局唯一，展开新详情前销毁）

function destroyPlayer() {
  if (activePlayer) {
    try { activePlayer.destroy(); } catch { /* 卸载竞态忽略 */ }
    activePlayer = null;
  }
}

/** 该记录是否带可播放的媒体直链（解析出的 CDN 直链，仅用于预览，不发送） */
function playableUrl(h) {
  // 新记录：解析直链单独存放在 mediaUrl
  const m = String(h.mediaUrl || '');
  if (/^https?:\/\//i.test(m)) return m;
  // 旧记录兼容：2.2.2 之前直链可能直接存在 url 字段里
  const u = String(h.url || '');
  if (!/^https?:\/\//i.test(u)) return '';
  if (h.parseStatus === 'parsed' && /(douyinvod|zjcdn|bdydns|pkoplink|bytecdn|amemv)\.[a-z.]+\//i.test(u)) return u;
  return '';
}

/** 在详情卡封面位置展开播放器；直链失败自动换 EverSource /media 边缘代理重试 */
function openPlayer(itemEl, rec) {
  const card = itemEl.querySelector('.detail-card');
  const coverBox = card && card.querySelector('.detail-cover');
  if (!window.Player) { detailMsg(itemEl, '播放器未加载，请重新加载扩展后重试', 'error'); return; }
  if (!coverBox) return;

  const url = playableUrl(rec);
  if (!url) {
    detailMsg(itemEl, '该记录没有可播放的视频直链（重新分享一次，解析出直链后即可预览）', 'error');
    return;
  }

  destroyPlayer();
  const host = document.createElement('div');
  host.className = 'detail-player';
  const bar = document.createElement('div');
  bar.className = 'detail-player-bar';
  bar.innerHTML = `<span class="dp-title">▶ 视频预览（西瓜播放器）</span><button type="button" class="dp-close">✕ 关闭</button>`;
  host.append(bar);
  const box = document.createElement('div');
  box.className = 'detail-player-box';
  host.append(box);
  coverBox.replaceWith(host);

  bar.querySelector('.dp-close').addEventListener('click', (e) => {
    e.stopPropagation();
    destroyPlayer();
    render(); // 重建详情卡，恢复封面视图
  });

  const build = (srcUrl, isRetry) => {
    destroyPlayer();
    try {
      const player = new window.Player({
        el: box,
        url: srcUrl,
        poster: { useVideoPoster: true, poster: rec.cover || '' },
        width: '100%',
        height: '100%',
        lang: 'zh-cn',
        autoplay: true,
        playsinline: true,
        videoFillMode: 'contain',
        volume: 0.6,
        // 直链带第三方 Referer 会被抖音 CDN 403，显式禁用
        videoAttributes: { preload: 'metadata', referrerpolicy: 'no-referrer' },
        keyShortcut: false,
      });
      activePlayer = player;
      player.on('error', () => {
        if (isRetry) {
          detailMsg(itemEl, '视频加载失败：CDN 直链可能已过期（直链有时效），重新分享一次即可重新解析', 'error');
          return;
        }
        // 直链被防盗链拦截时，换 EverSource 的 /media 边缘代理重试一次
        build(EVERSOURCE_ENDPOINT + '/media?url=' + encodeURIComponent(srcUrl), true);
      });
    } catch (err) {
      detailMsg(itemEl, '播放器初始化失败：' + (err && err.message ? err.message : err), 'error');
    }
  };
  build(url, false);
}

function coverImg(cover, extraClass = '') {
  return /^https?:\/\//i.test(cover || '')
    ? `<img src="${esc(cover)}" alt="" referrerpolicy="no-referrer" class="${extraClass}" data-cover="1">`
    : '';
}

function bindCoverFallback(root) {
  (root || document).querySelectorAll('img[data-cover]').forEach((img) => {
    img.addEventListener('error', () => { img.style.display = 'none'; });
  });
}

let all = [];          // 全量历史（最新在前）
let stats = { total: 0, success: 0, failed: 0 };
let keyword = '';
let statusFilter = 'all';
let pageSize = 20;
let visible = 20;
let expandedId = null;

async function load() {
  const [h, s] = await Promise.all([send('GET_HISTORY', { all: true }), send('HISTORY_STATS')]);
  if (!h.ok) {
    app.innerHTML = `<div class="card"><div class="msg error">加载失败：${esc(h.error)}</div></div>`;
    return;
  }
  all = Array.isArray(h.history) ? h.history : [];
  stats = s.ok ? s : { total: all.length, success: all.filter((x) => x.status === 'success').length, failed: 0 };

  // 支持从设置页 / popup 点某条跳转过来时自动展开
  const focus = new URLSearchParams(location.search).get('focus');
  if (focus && all.some((x) => String(x.id) === focus)) expandedId = focus;

  render();
}

function filtered() {
  const kw = keyword.trim().toLowerCase();
  return all.filter((h) => {
    if (statusFilter !== 'all' && h.status !== statusFilter) return false;
    if (!kw) return true;
    return [h.title, h.url, h.chatTitle, h.author, h.desc, h.error]
      .some((v) => String(v || '').toLowerCase().includes(kw));
  });
}

function render() {
  destroyPlayer(); // 重建 DOM 前先销毁播放器实例，避免残留音视频流
  const list = filtered();
  const shown = list.slice(0, visible);
  const rate = stats.total ? Math.round((stats.success / stats.total) * 100) : 0;

  app.innerHTML = `
    <div class="card">
      <div class="brand">
        ${DY_LOGO}
        <div><h1>google插件抖音分享telegram</h1><p>本地保存，最多 300 条</p></div>
        <button id="back" class="btn ghost back-btn">返回设置</button>
      </div>
      <div class="stats">
        <div><b>${stats.total}</b><span>总发送</span></div>
        <div><b class="ok">${stats.success}</b><span>成功</span></div>
        <div><b class="bad">${stats.failed}</b><span>失败</span></div>
        <div><b>${rate}%</b><span>成功率</span></div>
      </div>
    </div>

    <div class="card">
      <div class="toolbar">
        <input id="search" type="text" placeholder="搜索标题、作者、链接、聊天或错误…" value="${esc(keyword)}" />
        <div class="filters">
          <button class="filter ${statusFilter === 'all' ? 'active' : ''}" data-status="all">全部</button>
          <button class="filter ${statusFilter === 'success' ? 'active' : ''}" data-status="success">成功</button>
          <button class="filter ${statusFilter === 'failed' ? 'active' : ''}" data-status="failed">失败</button>
          <button id="clear" class="link danger clear-btn" ${all.length ? '' : 'disabled'}>清空全部</button>
        </div>
      </div>

      ${all.length === 0 ? `
        <div class="empty-state">
          <svg class="empty-illu" viewBox="0 0 160 160"><use href="#dy-link-illu"></use></svg>
          <p class="empty-title">还没有分享记录</p>
          <p class="empty-sub">当你在抖音点击分享后，记录将出现在这里</p>
        </div>` : list.length === 0 ? `
        <div class="empty"><p>没有匹配的记录，换个关键词或切换状态筛选试试。</p></div>` : `
        <div class="log-list">
          ${shown.map((h) => logItem(h)).join('')}
        </div>
        ${shown.length < list.length ? `
          <button id="more" class="btn ghost block">加载更多（还有 ${list.length - shown.length} 条）</button>` : ''}
      `}
    </div>`;

  bindCoverFallback(app);
  bind();
}

/** 详情卡：按设计稿重做 */
function detailCard(h) {
  const ok = h.status === 'success';
  const author = h.author || '抖音用户';
  const desc = h.desc || h.title || '抖音分享';
  const cover = coverImg(h.cover);
  return `
    <div class="detail-card">
      <button class="detail-close" data-act="toggle" title="收起">✕</button>
      <div class="detail-top">
        <div class="detail-cover">
          ${cover}
          <span class="detail-play ${playableUrl(h) ? '' : 'disabled'}" data-act="play" title="${playableUrl(h) ? '播放视频' : '无视频直链，重新分享一次即可播放'}">▶</span>
        </div>
        <div>
          <div class="detail-title">${esc(h.title || '抖音分享')}</div>
          <div class="detail-author"><span class="avatar">${esc(author.replace(/^@/, '').slice(0, 1))}</span>${esc(author)}</div>
          <p class="detail-desc">${esc(desc)}</p>
          ${parseChips(h) ? `<div class="detail-meta-row" style="margin-top:8px"><span class="detail-meta-chip">🧩 ${parseChips(h)}</span>${h.parseSource ? `<span class="detail-meta-chip">解析来源：${esc(parseSourceLabel(h.parseSource) || h.parseSource)}</span>` : ''}${h.parseAwemeId ? `<span class="detail-meta-chip">作品ID ${esc(h.parseAwemeId)}</span>` : ''}</div>` : ''}
          ${h.parseStatus === 'fallback' ? `<div class="detail-meta-row" style="margin-top:6px"><span class="detail-meta-chip" style="background:var(--fill-amber,rgba(240,160,32,.16));color:var(--amber,#f0a020)">⚠️ ${esc(h.parseNote || '解析失败，以下展示数据为页面抓取，可能不准确')}</span></div>` : ''}
          ${h.parseStatus === 'failed' ? `<div class="detail-meta-row" style="margin-top:6px"><span class="detail-meta-chip" style="background:var(--fill-amber,rgba(240,160,32,.16));color:var(--amber,#f0a020)">⚠️ ${esc(h.parseNote || '解析失败，仅记录了分享链接，未记录标题 / 封面等展示数据')}</span></div>` : ''}
        </div>
      </div>

      <div class="link-pill">
        <span class="lk-ico">🔗</span>
        <span class="lk-url" title="${esc(h.url)}">分享链接：${esc(h.url || '（无链接）')}</span>
        <button class="copy-btn" data-act="copy" title="复制分享链接">⧉</button>
      </div>

      ${h.mediaUrl ? `
      <div class="link-pill">
        <span class="lk-ico">🎬</span>
        <span class="lk-url" title="${esc(h.mediaUrl)}">解析直链（仅预览用，未发送）：${esc(h.mediaUrl)}</span>
        <button class="copy-btn" data-act="copyMedia" title="复制解析直链">⧉</button>
      </div>` : ''}

      ${h.parseNote ? `<p class="hint" style="margin:10px 0 0">${esc(h.parseNote)}</p>` : ''}

      <div class="cover-label">封面图</div>
      <div class="cover-thumb">${cover}</div>

      <div class="detail-meta-row">
        <span class="detail-meta-chip">${esc(fmtTime(h.ts))}</span>
        <span class="detail-meta-chip">发送至 ${esc(h.chatTitle || '未记录聊天')}</span>
        ${h.chatId ? `<span class="detail-meta-chip">ID ${esc(h.chatId)}</span>` : ''}
      </div>

      <div class="status-card ${ok ? 'ok' : 'bad'}">
        <div class="status-head">
          <span class="status-icon">${ok ? '✓' : '✕'}</span>
          <span class="status-title">${ok ? '发送成功' : '发送失败'}</span>
          ${ok ? '' : '<button class="btn-retry" data-act="retry">🔄 重试</button>'}
          ${ok ? '' : `<p class="status-sub">${esc(h.error || '未能送达，请检查网络后重试')}</p>`}
        </div>
        ${ok ? `
          <div class="tg-chip">
            <span class="tg-ico">✈</span>
            <span class="tg-text">${esc(h.sentTitle || h.title || '抖音分享')}</span>
            <span class="tg-time">${esc(clockTime(h.ts))}</span>
          </div>` : ''}
      </div>
    </div>`;
}

function logItem(h) {
  const ok = h.status === 'success';
  const open = String(expandedId) === String(h.id);
  return `
    <div class="log-item ${open ? 'open' : ''}" data-id="${esc(h.id)}">
      <div class="log-row" data-act="toggle">
        ${h.cover ? `<div class="rec-thumb" style="width:36px;height:36px;flex:0 0 36px;border-radius:9px">${coverImg(h.cover)}</div>` : ''}
        <div class="log-main">
          <b>${esc(h.title || '抖音分享')}${h.parseStatus === 'failed' ? ' <span style="color:var(--amber,#f0a020);font-weight:600;font-size:11px">⚠️解析失败·仅记录链接</span>' : h.parseStatus === 'fallback' ? ' <span style="color:var(--amber,#f0a020);font-weight:600;font-size:11px">⚠️解析失败·数据为页面抓取</span>' : ''}</b>
          <small>${esc(h.chatTitle || '未记录聊天')} · ${esc(relativeTime(h.ts))}${parseChips(h) ? ' · ' + parseChips(h) : ''}${h.error ? ' · ' + esc(h.error) : ''}</small>
        </div>
        <span class="tag ${ok ? 'ok' : 'bad'}">${ok ? '已发送' : '发送失败'}</span>
        <span class="chevron">${open ? '▾' : '▸'}</span>
      </div>
      ${open ? `
        <div class="log-detail">
          ${detailCard(h)}
          <div class="detail-actions">
            <button class="btn ghost" data-act="copy"><span>⧉</span> 复制链接</button>
            <button class="btn ghost" data-act="open" ${h.url ? '' : 'disabled'}><span>↗</span> 打开链接</button>
            <button class="btn ghost danger-text" data-act="delete"><span>✕</span> 删除记录</button>
          </div>
          <div class="msg" data-role="detailmsg"></div>
        </div>` : ''}
    </div>`;
}

function bind() {
  $('back').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
    window.close();
  });

  $('search').addEventListener('input', (e) => {
    keyword = e.target.value;
    visible = pageSize;
    const pos = e.target.selectionStart;
    render();
    const el = $('search');
    if (el) { el.focus(); el.setSelectionRange(pos, pos); }
  });

  document.querySelectorAll('.filter').forEach((b) => {
    b.addEventListener('click', () => {
      statusFilter = b.dataset.status;
      visible = pageSize;
      render();
    });
  });

  const more = $('more');
  if (more) more.addEventListener('click', () => { visible += pageSize; render(); });

  const clear = $('clear');
  if (clear) clear.addEventListener('click', async () => {
    if (!confirm('确定清空全部发送历史？此操作不可恢复。')) return;
    const res = await send('CLEAR_HISTORY');
    if (res.ok) { all = []; expandedId = null; visible = pageSize; await load(); }
  });

  app.querySelectorAll('.log-item').forEach((item) => {
    const id = item.dataset.id;
    item.querySelectorAll('[data-act]').forEach((el) => {
      el.addEventListener('click', async (e) => {
        e.stopPropagation();
        const act = el.dataset.act;
        const rec = all.find((x) => String(x.id) === String(id));

        if (act === 'toggle') {
          expandedId = String(expandedId) === String(id) ? null : id;
          render();
          return;
        }
        if (act === 'play') {
          openPlayer(item, rec);
          return;
        }
        if (act === 'copy') {
          if (!rec || !rec.url) return;
          try {
            await navigator.clipboard.writeText(rec.url);
            detailMsg(item, '链接已复制', 'success');
          } catch (_) {
            detailMsg(item, '复制失败，请选中链接后手动复制', 'error');
          }
          return;
        }
        if (act === 'copyMedia') {
          if (!rec || !rec.mediaUrl) return;
          try {
            await navigator.clipboard.writeText(rec.mediaUrl);
            detailMsg(item, '解析直链已复制', 'success');
          } catch (_) {
            detailMsg(item, '复制失败，请选中链接后手动复制', 'error');
          }
          return;
        }
        if (act === 'open') {
          if (rec && rec.url) chrome.tabs.create({ url: rec.url });
          return;
        }
        if (act === 'retry') {
          // 重试一律用原始分享链接：EverSource 开启时可重新解析
          if (!rec || !(rec.sourceUrl || rec.url)) return;
          el.disabled = true;
          const label = el.textContent;
          el.textContent = '重试中…';
          const r = await send('SEND', { url: rec.sourceUrl || rec.url });
          if (r.ok) { await load(); return; }
          el.disabled = false;
          el.textContent = label;
          detailMsg(item, r.error || '重试失败', 'error');
          return;
        }
        if (act === 'delete') {
          if (!confirm('确定删除这条记录？')) return;
          el.disabled = true;
          const res = await send('DELETE_HISTORY_ITEM', { id });
          if (res.ok) {
            all = all.filter((x) => String(x.id) !== String(id));
            if (String(expandedId) === String(id)) expandedId = null;
            stats.total = Math.max(0, stats.total - (res.removed || 0));
            render();
          } else {
            el.disabled = false;
            detailMsg(item, res.error || '删除失败', 'error');
          }
        }
      });
    });
  });
}

function detailMsg(item, text, kind) {
  const el = item.querySelector('[data-role="detailmsg"]');
  if (!el) return;
  el.textContent = text;
  el.className = 'msg ' + (kind || 'info');
}

load();
