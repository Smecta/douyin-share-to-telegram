/**
 * Telegram Bot API 封装。
 * 说明：Bot API 没有「用户登录」体系，只有 Bot Token 一种身份。
 * 本模块提供 getMe（验证/连接）、getUpdates（拉取与该 Bot 对话过的聊天）、
 * sendMessage（发送消息）三个能力。
 */

const API_BASE = 'https://api.telegram.org/bot';

/** 带超时与友好错误的请求封装 */
async function request(token, method, params = {}, options = {}) {
  const timeout = options.timeout || 12000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  let resp;
  try {
    resp = await fetch(`${API_BASE}${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: controller.signal
    });
  } catch (err) {
    clearTimeout(timer);
    if (err && err.name === 'AbortError') {
      throw new Error('请求超时，可能是网络不通或被限制访问 api.telegram.org');
    }
    throw new Error('网络请求失败：' + (err && err.message ? err.message : '未知错误'));
  }
  clearTimeout(timer);

  let data;
  try {
    data = await resp.json();
  } catch (_) {
    throw new Error(`接口返回异常（HTTP ${resp.status}，非 JSON 响应）`);
  }

  if (!resp.ok || !data || data.ok !== true) {
    const code = data && data.error_code ? data.error_code : resp.status;
    const desc = data && data.description ? data.description : 'Telegram 接口返回错误';
    throw new Error(`[${code}] ${desc}`);
  }
  return data.result;
}

/** 验证 Token 并获取 Bot 自身信息（即「连接/登录」步骤） */
export async function getMe(token) {
  const t = String(token || '').trim();
  if (!t) throw new Error('Bot Token 不能为空');
  const me = await request(t, 'getMe', {});
  return {
    id: me.id,
    username: me.username || '',
    first_name: me.first_name || '',
    is_bot: !!me.is_bot
  };
}

/**
 * 从 getUpdates 抽取与该 Bot 对话过的聊天列表。
 * offset=-1 + limit=100：只取最近的更新，尽量减少对其他客户端的干扰；
 * 仅用于「列出可发送目标」，不做消息消费确认。
 */
export async function listChats(token) {
  const updates = await request(token, 'getUpdates', { offset: -1, limit: 100, timeout: 0 });
  const map = new Map();

  for (const update of updates) {
    const msg = update.message || update.edited_message ||
                update.channel_post || update.edited_channel_post ||
                update.my_chat_member || null;
    const chat = msg && msg.chat;
    if (!chat || chat.id == null) continue;

    const name = chat.title ||
      [chat.first_name, chat.last_name].filter(Boolean).join(' ') ||
      `聊天 ${chat.id}`;

    map.set(String(chat.id), {
      id: chat.id,
      title: name,
      type: chat.type || 'private',
      username: chat.username || ''
    });
  }

  return Array.from(map.values()).sort((a, b) => {
    const order = { private: 0, group: 1, supergroup: 2, channel: 3 };
    return (order[a.type] ?? 9) - (order[b.type] ?? 9) || a.title.localeCompare(b.title);
  });
}

/** 发送消息到指定 chat；entities 用于群聊里正确 @ 目标 Bot */
export async function sendMessage(token, chatId, text, entities) {
  const params = {
    chat_id: chatId,
    text,
    disable_web_page_preview: false,
    parse_mode: ''
  };
  if (Array.isArray(entities) && entities.length) params.entities = entities;
  return request(token, 'sendMessage', params);
}

/**
 * 组装发送内容：默认只发纯链接。
 * 群聊场景可传入 mention（对方 Bot 用户名，不含 @），
 * 会在链接后追加 " @username" 并生成 mention entity，让对方 Bot 能收到。
 */
export function buildMessage(title, url, mention) {
  const cleanUrl = String(url || '').trim();
  const m = String(mention || '').trim().replace(/^@+/, '');
  if (!m) return { text: cleanUrl, entities: undefined };
  const text = `${cleanUrl} @${m}`;
  // Telegram 的 offset 以 UTF-16 计算；链接是 ASCII，长度即偏移
  const offset = cleanUrl.length + 1; // 链接 + 一个空格
  return {
    text,
    entities: [{ type: 'mention', offset, length: m.length + 1 }]
  };
}

/** 把接口错误转成面向用户的提示 */
export function friendlyError(err) {
  const msg = err && err.message ? err.message : String(err || '未知错误');
  if (/\[401\]|Unauthorized|not found/i.test(msg)) return 'Bot Token 无效或已被撤销，请重新连接';
  if (/\[429\]|Too Many Requests/i.test(msg)) return '发送过于频繁，被 Telegram 限流，请稍后再试';
  if (/\[400\].*chat not found/i.test(msg)) return '目标聊天不存在，请重新选择聊天';
  if (/\[403\]|bot is not a member|have no rights/i.test(msg)) return 'Bot 不在该群或没有发送权限，请把 Bot 拉进群或重新选择';
  if (/getUpdates.*webhook|conflict/i.test(msg)) return '该 Bot 可能设置了 Webhook，无法列出聊天，请在 BotFather 执行 /deletewebhook 后重试';
  if (/超时|timeout|abort/i.test(msg)) return '网络超时，无法访问 Telegram 接口，请检查网络后重试';
  if (/网络请求失败|Failed to fetch|NetworkError/i.test(msg)) return '网络连接失败，无法访问 api.telegram.org，请检查网络或代理设置';
  return msg;
}
