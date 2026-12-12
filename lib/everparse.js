/**
 * EverSource 解析通道：复用 EverSource（Smecta/EverSource）项目的
 * 「官方原画直连」方案（linux.do 3041970 帖子）。
 *
 * EverSource 部署的 Cloudflare Worker 提供 /douyin 端点：
 *   短链展开 → 作品 ID → 精选 detail / Web detail 并行取 video_id →
 *   play302(ratio=default) 拿上传级真原画 → fallback_api 补元数据 →
 *   多级回退（精选页转码最高档 / bit_rate / play_addr）→ 归一化 JSON。
 *   全程不需要任何密钥；响应带 Access-Control-Allow-Origin: *，
 *   扩展的 Service Worker 可直接调用（无需额外 host 权限）。
 *
 * Worker 返回的媒体地址包成同源 /media?url=...（EverSource 站点内部约定），
 * 本模块将其解包回 CDN 直链后再交给 Telegram 发送。
 */

const TIMEOUT_MS = 25000;

/**
 * 固定的 EverSource Worker 地址（本项目专用部署，不向用户开放配置）。
 * /douyin 端点做抖音官方原画直连解析；/media 端点为站点内部约定，这里仅解包。
 */
export const EVERSOURCE_ENDPOINT = 'https://eversource.chchengeng.workers.dev';

/** 抖音分享链接识别：短链 / 分享页 / 长链 */
export function isDouyinLink(url) {
  const s = String(url || '').trim();
  if (!s) return false;
  return /(?:^|\/\/)(?:v\.douyin\.com|www\.iesdouyin\.com|www\.douyin\.com|iesdouyin\.com|douyin\.com)\//i.test(s)
    || /\/share\/(?:video|slides?|note)\//i.test(s);
}

/** 校验并归一化 EverSource Worker 地址（http(s)，去掉尾部斜杠） */
export function normalizeEndpoint(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) throw new Error('EverSource Worker 地址不能为空');
  let u;
  try {
    u = new URL(s);
  } catch {
    throw new Error('EverSource Worker 地址格式不正确，应为 https://xxx.workers.dev 这样的完整地址');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    throw new Error('EverSource Worker 地址必须以 http(s):// 开头');
  }
  return u.origin;
}

/**
 * 从分享文案 / 任意文本中提取第一条可解析链接。
 * Worker 的 /douyin 端点只接受纯链接；用户粘贴完整分享文案
 * （含举报电话、话题标签等）时先在这里把链接抽出来。
 * 抖音链接优先，其次任意 http(s) 链接；都不是则返回空串。
 */
export function extractShareUrl(input) {
  const s = String(input || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) {
    try {
      return new URL(s).toString();
    } catch { /* 整体不是合法 URL，继续按文案提取 */ }
  }
  // 常见分享文案的链接两侧是空格 / 中文标点 / 行尾，按这些边界截断。
  // 半角 ? ! = & 是 URL 查询参数的合法字符（长链的 modal_id / xsec_token 不能丢），
  // 只把全角标点当边界。
  const candidates = s.match(/https?:\/\/[^\s，,。；；！？、）)】》"'<>]+/gi) || [];
  if (!candidates.length) return '';
  const douyin = candidates.find((u) => /(?:^|\/\/)(?:v\.douyin\.com|www\.iesdouyin\.com|www\.douyin\.com|iesdouyin\.com|douyin\.com)\//i.test(u));
  const picked = douyin || candidates[0];
  // 去掉尾部可能粘连的标点
  return picked.replace(/[)，。；！？、】》"'<>]+$/, '');
}

/** EverSource Worker 返回的 /media?url=... 解包回 CDN 直链 */
function unwrapMediaUrl(u) {
  const m = String(u || '').match(/^https?:\/\/[^/]+\/media\?url=([^&]+)/);
  if (!m) return String(u || '');
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

function friendlyParseError(status, msg) {
  const m = String(msg || '');
  if (status === 403) return 'EverSource Worker 拒绝了该链接（不在允许的抖音域名白名单内）';
  if (status === 404) return m || '未能从分享链接识别作品 ID，请粘贴完整的抖音分享文案';
  if (status === 502) return m || '抖音详情接口未返回数据，可能被风控限流，请稍后重试';
  if (status === 0 || status >= 500) return m || `EverSource Worker 异常（HTTP ${status}）`;
  return m || `EverSource 解析失败（HTTP ${status}）`;
}

/**
 * 调用 EverSource Worker /douyin 端点解析抖音分享链接（单次）。
 */
async function parseOnce(base, url) {
  const target = `${base}/douyin?url=${encodeURIComponent(String(url || '').trim())}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let resp;
  try {
    resp = await fetch(target, {
      method: 'GET',
      signal: controller.signal,
      referrerPolicy: 'no-referrer',
      headers: { 'Accept': 'application/json' }
    });
  } catch (err) {
    clearTimeout(timer);
    if (err && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
      throw new Error('EverSource 解析超时，抖音接口可能正被限流，请稍后重试');
    }
    throw new Error('EverSource Worker 不可达：' + (err && err.message ? err.message : '网络请求失败'));
  }
  clearTimeout(timer);

  let raw;
  try {
    raw = await resp.json();
  } catch {
    throw new Error(`EverSource Worker 返回了非 JSON 内容（HTTP ${resp.status}），通常是地址不对或 Worker 未部署 /douyin 端点`);
  }

  if (!resp.ok || !raw || raw.code !== 200 || !raw.data) {
    throw new Error(friendlyParseError(resp.status, raw && raw.msg));
  }

  const d = raw.data || {};
  const extra = d.extra || {};
  const mediaType = d.type === 'images' ? '图集'
    : d.type === 'live_photo' ? '实况'
    : d.type === 'video' ? '视频' : '链接';

  // 视频作品：优先用解析出的媒体直链（原画 / 转码最高档）；
  // 图集 / 实况没有单一主视频地址，保留原始分享链接交由后续处理。
  const videoUrl = unwrapMediaUrl(d.url || '');
  const images = Array.isArray(d.images) ? d.images.map(unwrapMediaUrl).filter(Boolean) : [];
  const livePhotos = Array.isArray(d.live_photo)
    ? d.live_photo.map((p) => ({ image: unwrapMediaUrl(p && p.image), video: unwrapMediaUrl(p && p.video) }))
    : [];

  return {
    ok: true,
    mediaType,
    mediaUrl: d.type === 'video' && videoUrl ? videoUrl : '',
    images,
    livePhotos,
    title: String(d.title || '').trim(),
    desc: String(d.desc || '').trim(),
    author: String((d.author && (d.author.name || '')) || '').trim(),
    cover: unwrapMediaUrl(d.cover || ''),
    music: d.music && d.music.url ? { url: unwrapMediaUrl(d.music.url), title: d.music.title || '' } : null,
    quality: String(d.quality || ''),
    originalSource: String(extra.originalSource || ''),
    original: !!extra.original,
    size: Number(extra.size) || 0,
    duration: Number(extra.duration) || 0,
    awemeId: String(extra.aweme_id || ''),
    endpoint: base
  };
}

/**
 * 解析入口：抖音详情接口的风控 / 限流是瞬时的（同一链接稍后即可成功），
 * 失败后短暂退避再重试一次，避免发送时一次抖动就退回不可靠的页面抓取数据。
 */
export async function parseDouyinViaEverSource(endpoint, url) {
  const base = normalizeEndpoint(endpoint || EVERSOURCE_ENDPOINT);
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1200));
    try {
      return await parseOnce(base, url);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}
