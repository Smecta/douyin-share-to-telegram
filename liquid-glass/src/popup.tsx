import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassCard,
  GlassTabs,
} from '../components/liquid-glass'
import { mountWebGLBackground, type AppTheme, type WebGLBackground } from './webgl-bg'

type HistoryItem = {
  id: string
  title?: string
  author?: string
  cover?: string
  url?: string
  status?: string
  ts?: number
  mediaType?: string
  quality?: string
}

type BotState = {
  connected?: boolean
  selectedChat?: { title?: string }
  maskedToken?: string
}

type StateResult = { ok: boolean; state?: BotState; historyCount?: number; error?: string }
type HistoryResult = { ok: boolean; history?: HistoryItem[]; error?: string }

const TABS = [
  { value: 'all', label: '全部' },
  { value: 'success', label: '成功' },
  { value: 'failed', label: '失败' },
] as const

type Filter = (typeof TABS)[number]['value']

function send(type: string, payload: Record<string, unknown> = {}): Promise<any> {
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

function openHistory(id?: string) {
  const api = (globalThis as any).chrome
  if (!api?.runtime?.getURL || !api?.tabs?.create) return
  const base = api.runtime.getURL('history.html')
  api.tabs.create({ url: id ? `${base}?focus=${encodeURIComponent(id)}` : base })
}

function relativeTime(ts?: number) {
  const diff = Date.now() - Number(ts || 0)
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}小时前`
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}天前`
  return new Date(ts || 0).toLocaleDateString('zh-CN')
}

function qualityText(h: HistoryItem) {
  return [h.mediaType, h.quality === 'original' ? '原画' : h.quality === 'high' ? '转码最高档' : '']
    .filter(Boolean)
    .join(' · ')
}

const GearIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
)

const LinkIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" stroke-linejoin="round">
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </svg>
)

const ChevronIcon = (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m6 3 5 5-5 5" />
  </svg>
)

const SunIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </svg>
)

const MoonIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
)

function DyLogo() {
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

function Stage({ theme, bgRef }: { theme: AppTheme; bgRef: React.MutableRefObject<WebGLBackground | null> }) {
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
    // 只在挂载时创建一次 WebGL 上下文；主题变化通过 bgRef 单独同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    bgRef.current?.setTheme(theme)
  }, [theme, bgRef])
  return (
    <div className="lg-stage" aria-hidden="true">
      <canvas ref={canvasRef} className="lg-stage-canvas" />
      <div className="lg-stage-veil" />
    </div>
  )
}

function Header({
  connected,
  chatTitle,
  theme,
  onToggleTheme,
}: {
  connected: boolean
  chatTitle?: string
  theme: AppTheme
  onToggleTheme: () => void
}) {
  const toDark = theme === 'light'
  return (
    <header className="lg-header">
      <div className="lg-brand">
        <DyLogo />
        <div className="lg-brand-text">
          <span className="lg-eyebrow">EVERSOURCE · TELEGRAM</span>
          <h1 className="lg-title">分享记录</h1>
          <span className="lg-sub">{connected ? `发送至 ${chatTitle || '未选择'}` : '尚未连接 Bot'}</span>
        </div>
      </div>
      <div className="lg-header-actions">
        <GlassButton
          size="sm"
          className="w-10 !px-0"
          icon={toDark ? MoonIcon : SunIcon}
          aria-label={toDark ? '切换到深色主题' : '切换到浅色主题'}
          title={toDark ? '切换到深色主题' : '切换到浅色主题'}
          onClick={onToggleTheme}
        />
        <GlassButton
          size="sm"
          className="w-10 !px-0"
          icon={GearIcon}
          aria-label="设置"
          title="设置"
          onClick={() => void send('OPEN_SETTINGS')}
        />
      </div>
    </header>
  )
}

function Hero({ item }: { item: HistoryItem }) {
  const ok = item.status === 'success'
  const quality = qualityText(item)
  const cover = /^https?:\/\//i.test(item.cover || '')
    ? { backgroundImage: `url("${String(item.cover).replace(/"/g, '%22')}")` }
    : undefined
  return (
    <GlassCard
      className="lg-hero"
      onClick={() => openHistory(item.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          openHistory(item.id)
        }
      }}
      role="button"
      tabIndex={0}
    >
      <div className="lg-hero-inner">
        {cover ? <span className="lg-hero-cover" style={cover} aria-hidden="true" /> : null}
        <span className="lg-hero-veil" aria-hidden="true" />
        <div className="lg-hero-content">
          <div className="lg-hero-top">
            <span className="lg-chip">最近一条</span>
            <span className={`lg-dot ${ok ? 'ok' : 'bad'}`} title={ok ? '已发送' : '发送失败'} />
          </div>
          <div className="lg-hero-copy">
            <div className="lg-hero-title">{item.title || '抖音分享'}</div>
            <div className="lg-hero-meta">
              {item.author || '抖音分享'} · {relativeTime(item.ts)}
            </div>
          </div>
          <div className="lg-hero-bottom">
            <span className="lg-pills">{quality ? <span className="lg-pill">{quality}</span> : null}</span>
            <span className="lg-open">
              查看详情 {ChevronIcon}
            </span>
          </div>
        </div>
      </div>
    </GlassCard>
  )
}

function Row({ item }: { item: HistoryItem }) {
  const ok = item.status === 'success'
  const quality = qualityText(item)
  return (
    <div
      className="lg-row"
      role="button"
      tabIndex={0}
      onClick={() => openHistory(item.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          openHistory(item.id)
        }
      }}
    >
      <span className="lg-thumb">
        {/^https?:\/\//i.test(item.cover || '') ? (
          <img src={item.cover} alt="" referrerPolicy="no-referrer" />
        ) : (
          <span className="lg-thumb-ph">♪</span>
        )}
      </span>
      <span className="lg-row-body">
        <span className="lg-row-title">{item.title || '抖音分享'}</span>
        <span className="lg-row-sub">{[item.author, quality].filter(Boolean).join(' · ') || item.url || '抖音分享'}</span>
      </span>
      <span className="lg-row-trail">
        <span className={`lg-dot ${ok ? 'ok' : 'bad'}`} title={ok ? '已发送' : '发送失败'} />
        <span className="lg-time">{relativeTime(item.ts)}</span>
      </span>
    </div>
  )
}

function EmptyState({ connected, filter }: { connected: boolean; filter: Filter }) {
  const filteredEmpty = connected && filter !== 'all'
  const title = !connected ? '连接 Telegram' : filteredEmpty ? `没有${filter === 'success' ? '成功' : '失败'}记录` : '还没有分享记录'
  const sub = !connected
    ? '先连接你自己的 Bot，之后在抖音点击分享，记录就会出现在这里。'
    : filteredEmpty
      ? '切换「全部」看看其他记录。'
      : '在抖音点击分享或复制链接，记录会自动出现在这里。'
  const cta = !connected ? '开始连接' : filteredEmpty ? '' : '打开抖音'
  return (
    <GlassCard className="lg-empty">
      <div className="lg-empty-inner">
        <div className="lg-empty-icon">{LinkIcon}</div>
        <div className="lg-empty-title">{title}</div>
        <div className="lg-empty-sub">{sub}</div>
        {cta ? (
          <GlassButton
            size="md"
            material="tinted"
            className="bg-blue-600 text-white"
            onClick={() =>
              connected
                ? (globalThis as any).chrome?.tabs?.create({ url: 'https://www.douyin.com/' })
                : void send('OPEN_SETTINGS')
            }
          >
            {cta}
          </GlassButton>
        ) : null}
      </div>
    </GlassCard>
  )
}

const THEME_KEY = 'dy2tg-popup-theme'

function initialTheme(): AppTheme {
  try {
    const saved = globalThis.localStorage?.getItem(THEME_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    /* localStorage 不可用时回退到系统主题 */
  }
  return globalThis.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light'
}

export default function Popup() {
  const [state, setState] = useState<BotState | null>(null)
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [historyCount, setHistoryCount] = useState(0)
  const [filter, setFilter] = useState<Filter>('all')
  const [loaded, setLoaded] = useState(false)
  const [theme, setTheme] = useState<AppTheme>(initialTheme)
  const bgRef = useRef<WebGLBackground | null>(null)

  // 主题落到 <html data-theme>，CSS 变量随之切换；手动选择会持久化。
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  function toggleTheme() {
    setTheme((prev) => {
      const next: AppTheme = prev === 'dark' ? 'light' : 'dark'
      try {
        globalThis.localStorage?.setItem(THEME_KEY, next)
      } catch {
        /* 忽略持久化失败 */
      }
      return next
    })
  }

  async function load() {
    const res: StateResult = await send('GET_STATE')
    if (!res.ok) {
      setState({ connected: false })
      setLoaded(true)
      return
    }
    setState(res.state || { connected: false })
    setHistoryCount(res.historyCount || 0)
    const hist: HistoryResult = await send('GET_HISTORY', { limit: 8 })
    setHistory(hist.ok && Array.isArray(hist.history) ? hist.history : [])
    setLoaded(true)
  }

  useEffect(() => {
    void load()
  }, [])

  const filtered = useMemo(() => {
    if (filter === 'success') return history.filter((h) => h.status === 'success')
    if (filter === 'failed') return history.filter((h) => h.status !== 'success')
    return history
  }, [filter, history])

  const connected = !!state?.connected
  const total = Math.max(historyCount, history.length)

  async function clearHistory() {
    if (!globalThis.confirm?.('确定清空全部分享记录？此操作不可恢复。')) return
    const res = await send('CLEAR_HISTORY')
    if (res?.ok) {
      setHistory([])
      setHistoryCount(0)
    }
  }

  let body: ReactNode
  if (!loaded) {
    body = <div className="lg-loading">加载中…</div>
  } else if (!connected) {
    body = <EmptyState connected={false} filter={filter} />
  } else if (filtered.length) {
    body = (
      <>
        <Hero item={filtered[0]} />
        <div className="lg-section">
          <span className="lg-section-label">最近发送</span>
          <span className="lg-section-count">{filtered.length} 条</span>
        </div>
        {filtered.length > 1 ? (
          <div className="lg-list">
            {filtered.slice(1, 5).map((item) => (
              <Row key={item.id} item={item} />
            ))}
          </div>
        ) : null}
        <div className="lg-footnote">仅保存在此浏览器 · 最多 300 条</div>
      </>
    )
  } else {
    body = <EmptyState connected filter={filter} />
  }

  return (
    <div className="lg-root">
      <Stage theme={theme} bgRef={bgRef} />
      <div className="lg-shell">
        <Header
          connected={connected}
          chatTitle={state?.selectedChat?.title}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
        {connected ? (
          <GlassTabs
            aria-label="筛选记录"
            size="md"
            className="lg-tabs"
            options={TABS.map((t) => ({ value: t.value, label: t.label }))}
            value={filter}
            onValueChange={(next) => next && setFilter(next as Filter)}
          />
        ) : null}
        <div className="lg-scroll">{body}</div>
        <footer className="lg-dock">
          <GlassButtonGroup aria-label="历史操作" size="md">
            <GlassButtonGroupItem onClick={() => openHistory()}>查看全部</GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem onClick={() => void clearHistory()} disabled={!total}>
              清空
            </GlassButtonGroupItem>
          </GlassButtonGroup>
          <span className="lg-count">{total} 条</span>
        </footer>
      </div>
    </div>
  )
}
