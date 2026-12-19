import { useEffect, useMemo, useState, type ReactNode } from 'react'

import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassCard,
  GlassTabs,
} from '../components/liquid-glass'
import {
  ChevronIcon,
  DyLogo,
  GearIcon,
  LinkIcon,
  MusicIcon,
  Stage,
  ThemeButton,
  openHistory,
  relativeTime,
  send,
  useConfirm,
  useTheme,
  type AppTheme,
  type HistoryItem,
} from './shared'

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

function qualityText(h: HistoryItem) {
  return [h.mediaType, h.quality === 'original' ? '原画' : h.quality === 'high' ? '转码最高档' : '']
    .filter(Boolean)
    .join(' · ')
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
        <ThemeButton theme={theme} onToggle={onToggleTheme} />
        <GlassButton
          size="sm"
          className="w-10 !px-0"
          icon={<GearIcon />}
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
              查看详情 <ChevronIcon />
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
          <span className="lg-thumb-ph"><MusicIcon /></span>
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
        <div className="lg-empty-icon"><LinkIcon /></div>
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

export default function Popup() {
  const [state, setState] = useState<BotState | null>(null)
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [historyCount, setHistoryCount] = useState(0)
  const [filter, setFilter] = useState<Filter>('all')
  const [loaded, setLoaded] = useState(false)
  const { theme, bgRef, toggleTheme } = useTheme()
  const { ask, node: confirmNode } = useConfirm()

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

  function clearHistory() {
    ask({
      title: '清空全部分享记录？',
      description: '此操作不可恢复。',
      confirmLabel: '清空',
      destructive: true,
      onConfirm: async () => {
        const res = await send('CLEAR_HISTORY')
        if (res?.ok) {
          setHistory([])
          setHistoryCount(0)
        }
      },
    })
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
        {confirmNode}
        <footer className="lg-dock">
          <GlassButtonGroup aria-label="历史操作" size="md">
            <GlassButtonGroupItem onClick={() => openHistory()}>查看全部</GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem onClick={clearHistory} disabled={!total}>
              清空
            </GlassButtonGroupItem>
          </GlassButtonGroup>
          <span className="lg-count">{total} 条</span>
        </footer>
      </div>
    </div>
  )
}
