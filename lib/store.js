/**
 * 统一存储层：配置 + 发送历史。
 * 所有凭证只写入浏览器本地 chrome.storage.local，代码内无任何硬编码账号或 Token。
 * 历史数据结构为后续「发送历史看板」预留（status / chat / error / ts 均已落盘）。
 */

const CONFIG_KEY = 'dy2tg_config';
const HISTORY_KEY = 'dy2tg_history';
import { EVERSOURCE_ENDPOINT } from './everparse.js';
export const MAX_HISTORY = 300;

export const DEFAULT_CONFIG = {
  onboarded: false,
  botToken: '',
  bot: null,          // { id, username, first_name }
  chats: [],          // [{ id, title, type, username }]
  selectedChatId: '',
  mentionBot: '',    // 群聊发送时在链接后 @ 的对方 Bot 用户名（不含 @）
  createdAt: null
};

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export async function getConfig() {
  const raw = await chrome.storage.local.get(CONFIG_KEY);
  const cfg = raw && isObject(raw[CONFIG_KEY]) ? raw[CONFIG_KEY] : {};
  return { ...DEFAULT_CONFIG, ...cfg };
}

export async function saveConfig(patch) {
  const current = await getConfig();
  const next = { ...current, ...(patch || {}) };
  await chrome.storage.local.set({ [CONFIG_KEY]: next });
  return next;
}

export async function resetConfig() {
  const next = { ...DEFAULT_CONFIG };
  await chrome.storage.local.set({ [CONFIG_KEY]: next });
  return next;
}

export function maskToken(token) {
  const t = String(token || '');
  if (!t) return '';
  if (t.length <= 12) return t.slice(0, 2) + '••••' + t.slice(-2);
  return t.slice(0, 6) + '••••••••' + t.slice(-4);
}

export function getSelectedChat(cfg) {
  if (!cfg || !cfg.selectedChatId) return null;
  return (cfg.chats || []).find((c) => String(c.id) === String(cfg.selectedChatId)) || null;
}

export function publicState(cfg) {
  return {
    onboarded: !!cfg.onboarded,
    connected: !!(cfg.botToken && cfg.bot),
    bot: cfg.bot ? {
      id: cfg.bot.id,
      username: cfg.bot.username || '',
      first_name: cfg.bot.first_name || ''
    } : null,
    maskedToken: maskToken(cfg.botToken),
    chats: (cfg.chats || []).map((c) => ({
      id: c.id, title: c.title, type: c.type, username: c.username || ''
    })),
    selectedChat: getSelectedChat(cfg),
    mentionBot: cfg.mentionBot || '',
    parseEndpoint: EVERSOURCE_ENDPOINT,  // 固定端点，仅供展示；解析始终开启
    createdAt: cfg.createdAt || null
  };
}

export async function getHistory(limit = 50) {
  const raw = await chrome.storage.local.get(HISTORY_KEY);
  const list = Array.isArray(raw[HISTORY_KEY]) ? raw[HISTORY_KEY] : [];
  return typeof limit === 'number' && limit > 0 ? list.slice(0, limit) : list;
}

export async function addHistory(entry) {
  const raw = await chrome.storage.local.get(HISTORY_KEY);
  const list = Array.isArray(raw[HISTORY_KEY]) ? raw[HISTORY_KEY] : [];
  const record = {
    id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    ts: Date.now(),
    title: String(entry.title || '抖音分享'),
    url: String(entry.url || ''),
    author: String(entry.author || ''),
    desc: String(entry.desc || ''),
    cover: String(entry.cover || ''),
    chatId: entry.chatId ?? null,
    chatTitle: String(entry.chatTitle || ''),
    status: entry.status === 'success' ? 'success' : 'failed',
    error: entry.error ? String(entry.error) : '',
    // EverSource 解析通道扩展字段（旧记录没有这些字段，展示层按缺省处理）
    // url 始终为发送到 Telegram 的原始分享链接；mediaUrl 是解析出的媒体直链（预览用）
    sourceUrl: String(entry.sourceUrl || ''),      // 原始分享链接（与 url 一致，兼容旧记录）
    mediaUrl: String(entry.mediaUrl || ''),        // 解析出的媒体直链（详情页预览用，不发送）
    parseStatus: entry.parseStatus || '',           // parsed / fallback / off / skipped
    parseNote: String(entry.parseNote || ''),       // 解析结果说明（档位 / 回退原因）
    mediaType: String(entry.mediaType || ''),       // 视频 / 图集 / 实况
    quality: String(entry.quality || ''),           // original / high
    parseSize: Number(entry.parseSize) || 0,        // 解析出的媒体体积（字节）
    parseDuration: Number(entry.parseDuration) || 0,// 解析出的时长（毫秒）
    parseSource: String(entry.parseSource || ''),   // 解析来源（play302:original 等）
    parseAwemeId: String(entry.parseAwemeId || ''), // 解析出的作品 ID（核对数据是否对应所分享的视频）
    sentTitle: String(entry.sentTitle || ''),       // 实际发送到 Telegram 的标题（页面抓取，供消息预览展示）
    // 图集 / 实况适配：解析出的多媒体直链也落盘，供详情页展示与下载
    images: Array.isArray(entry.images) ? entry.images.map((x) => String(x || '')).filter(Boolean) : [],
    livePhotos: Array.isArray(entry.livePhotos)
      ? entry.livePhotos
          .filter((p) => p && typeof p === 'object')
          .map((p) => ({ image: String(p.image || ''), video: String(p.video || '') }))
          .filter((p) => p.image || p.video)
      : []
  };
  const next = [record, ...list].slice(0, MAX_HISTORY);
  await chrome.storage.local.set({ [HISTORY_KEY]: next });
  return record;
}

export async function clearHistory() {
  await chrome.storage.local.set({ [HISTORY_KEY]: [] });
  return true;
}

export async function deleteHistory(id) {
  const raw = await chrome.storage.local.get(HISTORY_KEY);
  const list = Array.isArray(raw[HISTORY_KEY]) ? raw[HISTORY_KEY] : [];
  const next = list.filter((h) => String(h.id) !== String(id));
  await chrome.storage.local.set({ [HISTORY_KEY]: next });
  return { removed: list.length - next.length };
}

export async function getHistoryCount() {
  return (await getHistory(0)).length;
}
