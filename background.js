/**
 * Service Worker：所有敏感操作（Token 校验、API 调用、历史写入）集中在此。
 * content script 与 popup 只通过消息通信，永远拿不到原始 Token。
 */
import {
  getConfig, saveConfig, resetConfig, publicState,
  getSelectedChat, getHistory, addHistory, clearHistory, deleteHistory, getHistoryCount
} from './lib/store.js';
import { getMe, listChats, sendMessage, buildMessage, friendlyError } from './lib/telegram.js';
import { isDouyinLink, normalizeEndpoint, parseDouyinViaEverSource, extractShareUrl, EVERSOURCE_ENDPOINT } from './lib/everparse.js';

// —— 重复点击防护：同一内容 + 同一聊天，短时间内只发一次 ——
const DEDUPE_MS = 8000;
const recentSends = new Map(); // key -> timestamp

function dedupeKey(url, chatId) {
  return `${chatId}::${url}`;
}
function isDuplicate(url, chatId) {
  const key = dedupeKey(url, chatId);
  const last = recentSends.get(key);
  const now = Date.now();
  if (last && now - last < DEDUPE_MS) return true;
  recentSends.set(key, now);
  // 清理过期项，避免无限增长
  if (recentSends.size > 200) {
    for (const [k, t] of recentSends) {
      if (now - t > DEDUPE_MS * 2) recentSends.delete(k);
    }
  }
  return false;
}

function ok(data) { return { ok: true, ...(data || {}) }; }
function fail(error) { return { ok: false, error: friendlyError(error) }; }

// —— 下载：清单构造 + chrome.downloads 带代理回退 ——

/** Windows / macOS 非法文件名字符清洗 */
function sanitizeFilename(s) {
  return String(s || '').replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** 按记录类型构造下载清单 [{ url, filename }]；msg.kind = 'all' | 'one'，msg.index 单张下标 */
function buildDownloadJobs(rec, msg) {
  const kind = msg.kind === 'one' ? 'one' : 'all';
  const index = Number(msg.index) >= 0 ? Number(msg.index) : -1;
  const baseName = sanitizeFilename(rec.title || '抖音分享').slice(0, 40) || '抖音分享';
  const baseDir = '抖音分享/' + baseName + '-' + (rec.parseAwemeId ? rec.parseAwemeId.slice(-6) : String(rec.id).slice(-4));
  const jobs = [];

  if (rec.mediaType === '图集' && Array.isArray(rec.images) && rec.images.length) {
    if (kind === 'one' && index >= 0 && rec.images[index]) {
      jobs.push({ url: rec.images[index], filename: `${baseDir}-第${index + 1}张.jpeg` });
    } else {
      rec.images.forEach((u, i) => jobs.push({ url: u, filename: `${baseDir}-第${i + 1}张.jpeg` }));
    }
  } else if (rec.mediaType === '实况' && Array.isArray(rec.livePhotos) && rec.livePhotos.length) {
    if (kind === 'one' && index >= 0 && rec.livePhotos[index]) {
      const p = rec.livePhotos[index];
      if (p.image) jobs.push({ url: p.image, filename: `${baseDir}-实况${index + 1}.jpeg` });
      if (p.video) jobs.push({ url: p.video, filename: `${baseDir}-实况${index + 1}.mp4` });
    } else {
      rec.livePhotos.forEach((p, i) => {
        if (p.image) jobs.push({ url: p.image, filename: `${baseDir}-实况${i + 1}.jpeg` });
        if (p.video) jobs.push({ url: p.video, filename: `${baseDir}-实况${i + 1}.mp4` });
      });
    }
  } else if (rec.mediaUrl) {
    const isAudio = /\.(mp3|m4a|aac)(\?|$)/i.test(rec.mediaUrl);
    jobs.push({ url: rec.mediaUrl, filename: baseDir + (isAudio ? '.mp3' : '.mp4') });
  }
  // 限制单次下载数量，防止极端图集打爆下载队列
  return jobs.slice(0, 30);
}

/** 单个下载任务：先直链；启动失败或中断（非用户取消）时换 /media 代理重试一次 */
function downloadOne(job) {
  return new Promise((resolve) => {
    let retried = false;
    const proxied = EVERSOURCE_ENDPOINT + '/media?url=' + encodeURIComponent(job.url);

    const start = (url) => {
      chrome.downloads.download({ url, filename: job.filename, saveAs: false }, (downloadId) => {
        if (chrome.runtime.lastError || !downloadId) {
          if (!retried) { retried = true; start(proxied); return; }
          resolve(false);
          return;
        }
        const onChange = (delta) => {
          if (delta.id !== downloadId) return;
          const st = delta.state && delta.state.current;
          if (st === 'complete') { cleanup(); resolve(true); return; }
          if (st === 'interrupted') {
            const err = (delta.error && delta.error.current) || '';
            cleanup();
            if (err !== 'USER_CANCELED' && !retried) { retried = true; start(proxied); return; }
            resolve(false);
          }
        };
        const cleanup = () => chrome.downloads.onChanged.removeListener(onChange);
        chrome.downloads.onChanged.addListener(onChange);
        // 大文件保护：60s 后不再监听（下载继续，只是不再反馈结果）
        setTimeout(() => { cleanup(); resolve(true); }, 60000);
      });
    };
    start(job.url);
  });
}

async function runDownloads(jobs) {
  const results = await Promise.all(jobs.map(downloadOne));
  const started = results.filter(Boolean).length;
  return { ok: started > 0, started, total: jobs.length };
}

/** 统一的消息路由 */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handleMessage(msg, sender)
    .then(sendResponse)
    .catch((err) => sendResponse(fail(err)));
  return true; // 异步响应
});

async function handleMessage(msg) {
  const type = msg && msg.type;

  switch (type) {
    case 'GET_STATE': {
      const cfg = await getConfig();
      return ok({ state: publicState(cfg), historyCount: await getHistoryCount() });
    }

    // 连接 Bot：验证 Token → 拉取聊天列表 → 落地配置
    case 'CONNECT_BOT': {
      const token = String(msg.token || '').trim();
      let bot;
      try {
        bot = await getMe(token);
      } catch (err) {
        return fail(err);
      }
      let chats = [];
      let chatError = '';
      try {
        chats = await listChats(token);
      } catch (err) {
        // Token 有效但拉列表失败（如 Webhook 冲突）仍允许连接，用户可稍后重试
        chatError = friendlyError(err);
      }
      await saveConfig({
        onboarded: true,
        botToken: token,
        bot,
        chats,
        selectedChatId: (chats[0] && chats[0].id) || '',
        createdAt: (await getConfig()).createdAt || Date.now()
      });
      return ok({
        state: publicState(await getConfig()),
        chatError,
        message: chatError ? 'Bot 已连接，但读取聊天列表失败：' + chatError : 'Bot 连接成功'
      });
    }

    case 'REFRESH_CHATS': {
      const cfg = await getConfig();
      if (!cfg.botToken) return fail(new Error('尚未连接 Bot'));
      try {
        const chats = await listChats(cfg.botToken);
        const stillValid = chats.some((c) => String(c.id) === String(cfg.selectedChatId));
        await saveConfig({
          chats,
          selectedChatId: stillValid ? cfg.selectedChatId : ((chats[0] && chats[0].id) || '')
        });
        return ok({ state: publicState(await getConfig()), message: '聊天列表已刷新' });
      } catch (err) {
        return fail(err);
      }
    }

    case 'SELECT_CHAT': {
      const cfg = await getConfig();
      const chatId = msg.chatId;
      const exists = (cfg.chats || []).some((c) => String(c.id) === String(chatId));
      if (!exists) return fail(new Error('所选聊天不在当前列表中，请刷新后重试'));
      await saveConfig({ selectedChatId: chatId });
      return ok({ state: publicState(await getConfig()), message: '目标聊天已保存' });
    }

    // 设置群聊 @提及的对方 Bot 用户名（去掉 @ 前缀，只允许合法字符）
    case 'SET_MENTION_BOT': {
      const raw = String(msg.mention || '').trim().replace(/^@+/, '');
      const mention = raw.replace(/[^A-Za-z0-9_]/g, '').slice(0, 32);
      await saveConfig({ mentionBot: mention });
      return ok({
        state: publicState(await getConfig()),
        message: mention ? `已设置群聊 @提及：@${mention}` : '已清除群聊 @提及'
      });
    }

    // 测试 EverSource 解析：用用户提供的分享链接跑一次完整解析
    case 'TEST_PARSE': {
      const url = extractShareUrl(msg.url);
      if (!url) return fail(new Error('没有在输入内容里找到链接，请粘贴完整的抖音分享文案或纯链接'));
      try {
        const r = await parseDouyinViaEverSource(EVERSOURCE_ENDPOINT, url);
        const sizeMb = r.size > 0 ? (r.size / 1024 / 1024).toFixed(1) + ' MB' : '';
        return ok({
          message: `解析成功：${r.mediaType}${r.title ? '「' + r.title.slice(0, 40) + '」' : ''}`
            + `${r.quality ? ' · ' + (r.original ? '原画' : '转码最高档') : ''}`
            + `${sizeMb ? ' · ' + sizeMb : ''}`
            + (r.mediaUrl ? '' : '（该类型无单一视频直链，详情页将无法预览播放）')
        });
      } catch (err) {
        return fail(err);
      }
    }

    case 'DISCONNECT': {
      await resetConfig();
      recentSends.clear();
      return ok({ state: publicState(await getConfig()) });
    }

    // 核心发送：完整边界校验 + 去重 + 历史落盘
    case 'SEND': {
      const cfg = await getConfig();
      if (!cfg.onboarded || !cfg.botToken || !cfg.bot) {
        return { ok: false, code: 'NEED_SETUP', error: '尚未连接 Telegram，请先完成连接引导' };
      }
      const chat = getSelectedChat(cfg);
      if (!chat) {
        return { ok: false, code: 'NEED_CHAT', error: '尚未选择目标聊天，请先在设置中选择' };
      }
      const url = extractShareUrl(msg.url);
      if (!url) return { ok: false, code: 'BAD_CONTENT', error: '未获取到可分享的内容链接' };

      if (isDuplicate(url, chat.id)) {
        return ok({ duplicate: true, message: '该内容刚刚已发送，已自动跳过重复点击' });
      }

      // —— EverSource 解析（唯一展示数据源，不做任何网页抓取）——
      // Telegram 始终发送原始分享链接；历史列表 / 详情卡的标题、作者、封面、
      // 类型、档位、体积、时长全部来自解析结果。
      // 解析失败时绝不使用页面抓取数据，只记录链接与失败原因，避免展示
      // 推荐流里其它视频的内容。
      let displayTitle = '抖音分享';
      let displayAuthor = '';
      let displayDesc = '';
      let displayCover = '';
      let parseStatus = 'skipped';
      let parseNote = '';
      let mediaType = '';
      let quality = '';
      let parseSize = 0;
      let parseDuration = 0;
      let parseSource = '';
      let parseAwemeId = '';
      let mediaUrl = '';
      let parseImages = [];      // 图集图片直链
      let parseLivePhotos = [];  // 实况 [{image, video}]
      if (isDouyinLink(url)) {
        try {
          const parsed = await parseDouyinViaEverSource(EVERSOURCE_ENDPOINT, url);
          mediaType = parsed.mediaType;
          quality = parsed.quality;
          mediaUrl = parsed.mediaUrl || '';
          parseSize = parsed.size || 0;
          parseDuration = parsed.duration || 0;
          parseSource = parsed.originalSource || '';
          parseAwemeId = parsed.awemeId || '';
          parseImages = Array.isArray(parsed.images) ? parsed.images : [];
          parseLivePhotos = Array.isArray(parsed.livePhotos) ? parsed.livePhotos : [];
          parseStatus = 'parsed';
          parseNote = `已解析展示数据（${parsed.mediaType} · ${parsed.original ? '原画' : '转码最高档'}）`;
          if (parsed.title) displayTitle = parsed.title.slice(0, 120);
          if (parsed.author) displayAuthor = parsed.author.slice(0, 60);
          if (parsed.desc) displayDesc = parsed.desc.slice(0, 300);
          if (parsed.cover) displayCover = parsed.cover;
        } catch (err) {
          parseStatus = 'failed';
          parseNote = '解析失败，仅记录链接（不做网页抓取）：' + friendlyError(err);
        }
      } else {
        parseNote = '非抖音链接，跳过解析';
      }

      // 仅在群聊（group / supergroup）且配置了对方 Bot 时追加 @提及；私聊保持纯链接
      const isGroup = chat.type === 'group' || chat.type === 'supergroup';
      const mention = isGroup ? (cfg.mentionBot || '') : '';
      // 发送到 Telegram 的内容始终是原始分享链接，不受解析影响
      const built = buildMessage(displayTitle, url, mention);
      const text = built.text;
      try {
        await sendMessage(cfg.botToken, chat.id, text, built.entities);
        await addHistory({
          title: displayTitle, url, author: displayAuthor, desc: displayDesc, cover: displayCover,
          chatId: chat.id, chatTitle: chat.title, status: 'success',
          sourceUrl: url, parseStatus, parseNote, mediaType, quality,
          parseSize, parseDuration, parseSource, parseAwemeId, mediaUrl,
          images: parseImages, livePhotos: parseLivePhotos
        });
        return ok({
          message: `已发送到「${chat.title}」`
            + (parseStatus === 'parsed' ? '（' + parseNote + '）' : '')
            + (parseStatus === 'failed' ? '（⚠️ 解析失败，未记录展示数据）' : '')
        });
      } catch (err) {
        const error = friendlyError(err);
        await addHistory({
          title: displayTitle, url, author: displayAuthor, desc: displayDesc, cover: displayCover,
          chatId: chat.id, chatTitle: chat.title, status: 'failed', error,
          sourceUrl: url, parseStatus, parseNote, mediaType, quality,
          parseSize, parseDuration, parseSource, parseAwemeId, mediaUrl,
          images: parseImages, livePhotos: parseLivePhotos
        });
        return { ok: false, code: 'API_ERROR', error };
      }
    }

    case 'TEST_SEND': {
      const cfg = await getConfig();
      const chat = getSelectedChat(cfg);
      if (!chat) return fail(new Error('尚未选择目标聊天'));
      try {
        await sendMessage(cfg.botToken, chat.id, '✅ 连接测试成功，「google插件抖音分享telegram」已就绪。');
        return ok({ message: `测试消息已发送到「${chat.title}」` });
      } catch (err) {
        return fail(err);
      }
    }

    case 'GET_HISTORY': {
      const full = await getHistory(0);
      const all = msg.all === true;
      const limit = all ? full.length : (Number(msg.limit) > 0 ? Number(msg.limit) : 20);
      const offset = Number(msg.offset) > 0 ? Number(msg.offset) : 0;
      const history = full.slice(offset, offset + limit);
      return ok({ history, total: full.length, offset, limit });
    }

    case 'HISTORY_STATS': {
      const full = await getHistory(0);
      const success = full.filter((h) => h.status === 'success').length;
      const failed = full.length - success;
      return ok({ total: full.length, success, failed });
    }

    case 'DELETE_HISTORY_ITEM': {
      const id = String(msg.id || '');
      if (!id) return fail(new Error('缺少记录 ID'));
      const res = await deleteHistory(id);
      return ok({ ...res, message: res.removed ? '该条记录已删除' : '记录不存在或已删除' });
    }

    case 'CLEAR_HISTORY': {
      await clearHistory();
      return ok({ message: '历史记录已清空' });
    }

    // 下载解析出的媒体：视频直链 / 图集逐张 / 实况图+视频。
    // 抖音 CDN 直链带时效与防盗链，直链启动失败或中断时自动换 EverSource /media 边缘代理重试。
    case 'DOWNLOAD_MEDIA': {
      const id = String(msg.id || '');
      if (!id) return fail(new Error('缺少记录 ID'));
      const rec = (await getHistory(0)).find((h) => String(h.id) === id);
      if (!rec) return fail(new Error('记录不存在或已被删除'));

      const jobs = buildDownloadJobs(rec, msg);
      if (!jobs.length) {
        return fail(new Error('该记录没有可下载的媒体文件（解析未获得直链，重新分享一次即可）'));
      }
      const started = await runDownloads(jobs);
      if (!started.ok) return fail(new Error(started.error || '下载启动失败，请检查网络或稍后重试'));
      return ok({
        message: started.total > 1
          ? `已开始下载 ${started.started}/${started.total} 个文件（保存到浏览器默认下载目录的「抖音分享」文件夹）`
          : '已开始下载，保存到浏览器默认下载目录的「抖音分享」文件夹'
      });
    }

    case 'OPEN_SETTINGS': {
      await chrome.runtime.openOptionsPage();
      return ok();
    }

    default:
      return fail(new Error('未知的消息类型：' + type));
  }
}

// 首次安装时打开设置页，引导完成连接
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    chrome.runtime.openOptionsPage().catch(() => {});
  }
});
