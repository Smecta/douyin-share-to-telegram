import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import { GlassButton } from '../components/liquid-glass'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '../components/liquid-glass/glass-dialog'
import { mountWebGLBackground, type AppTheme, type WebGLBackground } from './webgl-bg'

export type { AppTheme, WebGLBackground } from './webgl-bg'

/* ---------------- 扩展通信 ---------------- */
export function send(type: string, payload: Record<string, unknown> = {}): Promise<any> {
  return new Promise((resolve) => {
    const api = (globalThis as any).chrome
    if (!api?.runtime?.sendMessage) {
      resolve({ ok: false, error: '扩展内部通信失败' })
      return
    }
    api.runtime.sendMessage({ type, ...payload }, (res: any) => {
      const lastError = api.runtime.lastError
      if (lastError) {
        resolve({ ok: false, error: '扩展内部通信失败：' + lastError.message })
        return
      }
      resolve(res || { ok: false, error: '扩展无响应' })
    })
  })
}

/** 在新标签页打开历史页（可带 focus 定位到某条记录） */
export function openHistory(id?: string) {
  const api = (globalThis as any).chrome
  if (!api?.runtime?.getURL || !api?.tabs?.create) return
  const base = api.runtime.getURL('history.html')
  api.tabs.create({ url: id ? `${base}?focus=${encodeURIComponent(id)}` : base })
}

/* ---------------- 主题（localStorage 与 popup 共用同一 key） ---------------- */
const THEME_KEY = 'dy2tg-popup-theme'

function readInitialTheme(): AppTheme {
  try {
    const saved = globalThis.localStorage?.getItem(THEME_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    /* 忽略 */
  }
  return globalThis.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light'
}

export function useTheme() {
  const [theme, setTheme] = useState<AppTheme>(readInitialTheme)
  const bgRef = useRef<WebGLBackground | null>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => {
    bgRef.current?.setTheme(theme)
  }, [theme])

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: AppTheme = prev === 'dark' ? 'light' : 'dark'
      try {
        globalThis.localStorage?.setItem(THEME_KEY, next)
      } catch {
        /* 忽略 */
      }
      return next
    })
  }, [])

  return { theme, bgRef, toggleTheme }
}

/* ---------------- WebGL 光斑舞台 ---------------- */
export function Stage({ theme, bgRef }: { theme: AppTheme; bgRef: React.MutableRefObject<WebGLBackground | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const bg = mountWebGLBackground(canvas, theme)
    bgRef.current = bg
    return () => {
      bg.dispose()
      bgRef.current = null
    }
    // 仅挂载时创建一次，后续主题变化由 useTheme 的 effect 同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div className="lg-stage" aria-hidden="true">
      <canvas ref={canvasRef} className="lg-stage-canvas" />
      <div className="lg-stage-veil" />
    </div>
  )
}

/* ---------------- 图标 ---------------- */
export const SunIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </svg>
)

export const MoonIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
)

export const GearIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
)

export const LinkIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </svg>
)

export const CheckIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 8.5 6.3 12 13 4.5" />
  </svg>
)

export const XIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
    <path d="M4 4l8 8M12 4l-8 8" />
  </svg>
)

export const ChevronIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m6 3 5 5-5 5" />
  </svg>
)

export const SearchIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
)

export const PlayIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M8 5.5v13a1 1 0 0 0 1.53.85l10.2-6.5a1 1 0 0 0 0-1.7L9.53 4.65A1 1 0 0 0 8 5.5z" />
  </svg>
)

export const DownloadIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3v12m0 0 4.5-4.5M12 15l-4.5-4.5" />
    <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
  </svg>
)

export const CopyIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="9" width="12" height="12" rx="2.5" />
    <path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" />
  </svg>
)

export const ExternalIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 4h6v6M20 4l-9 9" />
    <path d="M19 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4.5" />
  </svg>
)

export const FilmIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="M7 5v14M17 5v14M3 12h18M3 8.5h4M3 15.5h4M17 8.5h4M17 15.5h4" />
  </svg>
)

export const GalleryIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <circle cx="9" cy="9.5" r="1.8" />
    <path d="m3.5 17.5 4.7-4.2a1.5 1.5 0 0 1 2 0L15 17.5M14 14.7l2.3-2a1.5 1.5 0 0 1 2 0l2.4 2.1" />
  </svg>
)

export const LiveIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" />
    <path d="M6.2 6.2a8.2 8.2 0 0 0 0 11.6M17.8 6.2a8.2 8.2 0 0 1 0 11.6" />
  </svg>
)

export const MusicIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 18V6.5a1 1 0 0 1 .8-1l8-1.6a1 1 0 0 1 1.2 1V16" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="16.5" cy="16" r="2.5" />
  </svg>
)

export const PlaneIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 2 11 13" />
    <path d="M22 2 15 22l-4-9-9-4 20-7z" />
  </svg>
)

export const UserIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="8" r="4" />
    <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
  </svg>
)

export const MegaphoneIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 10.5v3a1.5 1.5 0 0 0 1.5 1.5H6l4.5 4V5.5L6 9.5H4.5A1.5 1.5 0 0 0 3 11z" transform="rotate(0)" />
    <path d="M14 8.5a4.5 4.5 0 0 1 0 7M17 6a8 8 0 0 1 0 12" />
  </svg>
)

export const UsersIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="9" cy="8.5" r="3.5" />
    <path d="M2.5 19.5a6.5 6.5 0 0 1 13 0" />
    <path d="M16 5.6a3.5 3.5 0 0 1 0 5.8M18.5 13.7a6.5 6.5 0 0 1 3 5.3" />
  </svg>
)

export function DyLogo() {
  return (
    <span className="lg-logo">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="currentColor"
          d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.9 3.21-1.92.08-3.85-.6-5.23-1.94-1.36-1.32-2.1-3.18-2.05-5.08.05-1.9 1-3.72 2.43-4.9 1.45-1.2 3.42-1.75 5.28-1.53v4.13c-.57-.1-1.18-.06-1.72.16-.56.22-1.02.62-1.3 1.15-.3.55-.36 1.22-.18 1.81.19.6.62 1.1 1.18 1.37.57.28 1.25.32 1.85.12.6-.2 1.09-.65 1.34-1.22.24-.55.26-1.18.25-1.78V.02z"
        />
      </svg>
    </span>
  )
}

/* ---------------- 主题切换按钮 ---------------- */
export function ThemeButton({ theme, onToggle }: { theme: AppTheme; onToggle: () => void }) {
  const toDark = theme === 'light'
  return (
    <GlassButton
      size="sm"
      className="w-10 !px-0"
      icon={toDark ? <MoonIcon /> : <SunIcon />}
      aria-label={toDark ? '切换到深色主题' : '切换到浅色主题'}
      title={toDark ? '切换到深色主题' : '切换到浅色主题'}
      onClick={onToggle}
    />
  )
}

/* ---------------- 格式化 ---------------- */
export function relativeTime(ts?: number) {
  const diff = Date.now() - Number(ts || 0)
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}小时前`
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}天前`
  return new Date(ts || 0).toLocaleDateString('zh-CN')
}

export function fmtTime(ts?: number) {
  const d = new Date(Number(ts || 0))
  if (isNaN(d.getTime())) return '-'
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export function clockTime(ts?: number) {
  const d = new Date(Number(ts || 0))
  if (isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}

export function fmtSize(bytes?: number) {
  const n = Number(bytes) || 0
  if (n <= 0) return ''
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(2) + ' GB'
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(1) + ' MB'
  return Math.max(1, Math.round(n / 1024)) + ' KB'
}

export function fmtDuration(ms?: number) {
  const n = Number(ms) || 0
  if (n <= 0) return ''
  const sec = Math.round(n / 1000)
  if (sec >= 60) return `${Math.floor(sec / 60)}分${sec % 60}秒`
  return `${sec}秒`
}

export function qualityLabel(h: { quality?: string }) {
  if (h.quality === 'original') return '原画'
  if (h.quality === 'high') return '转码最高档'
  return ''
}

export function parseSourceLabel(src?: string) {
  const map: Record<string, string> = {
    'play302:original': 'play302 真原画',
    'fallback_api:original': 'fallback_api 原画档',
    'jingxuan:transcoded': '精选页转码档',
    bit_rate: 'detail 最高码率档',
    play_addr: '默认播放地址',
  }
  return (src && map[src]) || ''
}

export type HistoryItem = {
  id: string
  title?: string
  author?: string
  desc?: string
  cover?: string
  url?: string
  sourceUrl?: string
  status?: string
  ts?: number
  chatTitle?: string
  chatId?: string
  error?: string
  mediaType?: string
  quality?: string
  parseSize?: number
  parseDuration?: number
  parseStatus?: string
  parseNote?: string
  parseSource?: string
  parseAwemeId?: string
  mediaUrl?: string
  images?: string[]
  livePhotos?: { image: string; video?: string }[]
  sentTitle?: string
}

export function parseChips(h: HistoryItem) {
  const chips = [h.mediaType, qualityLabel(h), fmtSize(h.parseSize), fmtDuration(h.parseDuration)]
    .filter(Boolean)
  return chips.join(' · ')
}

export function recordCover(h: HistoryItem) {
  if (/^https?:\/\//i.test(h.cover || '')) return h.cover!
  if (Array.isArray(h.images) && h.images[0]) return h.images[0]
  if (Array.isArray(h.livePhotos) && h.livePhotos[0]?.image) return h.livePhotos[0].image
  return ''
}

/** 该记录是否带可播放的媒体直链（仅用于预览，不发送） */
export function playableUrl(h: HistoryItem) {
  const m = String(h.mediaUrl || '')
  if (/^https?:\/\//i.test(m)) return m
  const u = String(h.url || '')
  if (!/^https?:\/\//i.test(u)) return ''
  if (h.parseStatus === 'parsed' && /(douyinvod|zjcdn|bdydns|pkoplink|bytecdn|amemv)\.[a-z.]+\//i.test(u)) return u
  return ''
}

export const EVERSOURCE_ENDPOINT = 'https://eversource.chchengeng.workers.dev'

/* ---------------- 玻璃确认对话框（替换原生 confirm） ---------------- */
export type ConfirmRequest = {
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  /** 确认按钮用 iOS 风格红字（删除 / 清空等破坏性操作） */
  destructive?: boolean
  onConfirm: () => void
}

/**
 * 把 `window.confirm` 换成 liquid-glass 玻璃确认对话框。
 * `ask(request)` 打开对话框；把返回的 `node` 渲染在页面根部即可。
 */
export function useConfirm() {
  const [req, setReq] = useState<ConfirmRequest | null>(null)
  const ask = useCallback((r: ConfirmRequest) => setReq(r), [])
  const node = (
    <GlassDialog alert open={!!req} onOpenChange={(open: boolean) => { if (!open) setReq(null) }}>
      <GlassDialogContent>
        <GlassDialogTitle>{req?.title}</GlassDialogTitle>
        {req?.description ? <GlassDialogDescription>{req.description}</GlassDialogDescription> : null}
        <GlassDialogFooter>
          <GlassDialogClose variant="quiet">{req?.cancelLabel || '取消'}</GlassDialogClose>
          <GlassDialogClose
            variant={req?.destructive ? 'destructive' : 'solid'}
            value="confirm"
            onClick={() => req?.onConfirm()}
          >
            {req?.confirmLabel || '确定'}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
  return { ask, node }
}

/** 通用页面外框：WebGL 舞台 + 内容 + 右上主题按钮 */
export function PageShell({
  theme,
  bgRef,
  onToggleTheme,
  children,
  wide,
}: {
  theme: AppTheme
  bgRef: React.MutableRefObject<WebGLBackground | null>
  onToggleTheme: () => void
  children: ReactNode
  wide?: boolean
}) {
  return (
    <div className={`lg-root lg-page${wide ? ' lg-page-wide' : ''}`}>
      <Stage theme={theme} bgRef={bgRef} />
      <div className="lg-page-topbar">
        <ThemeButton theme={theme} onToggle={onToggleTheme} />
      </div>
      <div className="lg-page-scroll">{children}</div>
    </div>
  )
}
