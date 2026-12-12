/**
 * Service Worker：所有敏感操作（Token 校验、API 调用、历史写入）集中在此。
 * content script 与 popup 只通过消息通信，永远拿不到原始 Token。
 */
import {
  getConfig, saveConfig, resetConfig, publicState,
  getSelectedChat, getHistory, addHistory, clearHistory, deleteHistory, getHistoryCount
} from './lib/store.js';
import { getMe, listChats, sendMessage, buildMessage, friendlyError } from './lib/telegram.js';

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
      const url = String(msg.url || '').trim();
      const title = String(msg.title || '').trim() || '抖音分享';
      const author = String(msg.author || '').trim().slice(0, 60);
      const desc = String(msg.desc || '').trim().slice(0, 300);
      const cover = /^https?:\/\//i.test(String(msg.cover || '').trim())
        ? String(msg.cover).trim().slice(0, 500) : '';
      if (!url) return { ok: false, code: 'BAD_CONTENT', error: '未获取到可分享的内容链接' };

      if (isDuplicate(url, chat.id)) {
        return ok({ duplicate: true, message: '该内容刚刚已发送，已自动跳过重复点击' });
      }

      // 仅在群聊（group / supergroup）且配置了对方 Bot 时追加 @提及；私聊保持纯链接
      const isGroup = chat.type === 'group' || chat.type === 'supergroup';
      const mention = isGroup ? (cfg.mentionBot || '') : '';
      const built = buildMessage(title, url, mention);
      const text = built.text;
      try {
        await sendMessage(cfg.botToken, chat.id, text, built.entities);
        await addHistory({
          title, url, author, desc, cover, chatId: chat.id, chatTitle: chat.title, status: 'success'
        });
        return ok({ message: `已发送到「${chat.title}」` });
      } catch (err) {
        const error = friendlyError(err);
        await addHistory({
          title, url, author, desc, cover, chatId: chat.id, chatTitle: chat.title, status: 'failed', error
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
