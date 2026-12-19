import { useEffect, useMemo, useRef, useState } from 'react'

import { GlassButton, GlassCard, GlassTabs } from '../components/liquid-glass'
import { GlassInput } from '../components/liquid-glass/glass-input'
import {
  CheckIcon,
  ChevronIcon,
  clockTime,
  CopyIcon,
  DyLogo,
  DownloadIcon,
  EVERSOURCE_ENDPOINT,
  ExternalIcon,
  FilmIcon,
  fmtSize,
  fmtTime,
  GalleryIcon,
  LinkIcon,
  LiveIcon,
  MusicIcon,
  PlaneIcon,
  PlayIcon,
  PageShell,
  parseChips,
  parseSourceLabel,
  playableUrl,
  recordCover,
  relativeTime,
  SearchIcon,
  send,
  useConfirm,
  useTheme,
  XIcon,
  type HistoryItem,
} from './shared'

type Stats = { total: number; success: number; failed: number }

const FILTERS = [
  { value: 'all', label: '全部' },
  { value: 'success', label: '成功' },
  { value: 'failed', label: '失败' },
] as const
type Filter = (typeof FILTERS)[number]['value']

export default function History() {
  const { theme, bgRef, toggleTheme } = useTheme()
  const { ask, node: confirmNode } = useConfirm()
  const [all, setAll] = useState<HistoryItem[]>([])
  const [stats, setStats] = useState<Stats>({ total: 0, success: 0, failed: 0 })
  const [keyword, setKeyword] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [visible, setVisible] = useState(20)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')

  async function load() {
    const [h, s] = await Promise.all([
      send('GET_HISTORY', { all: true }),
      send('HISTORY_STATS'),
    ])
    if (!h.ok) {
      setLoadError(h.error || '加载失败')
      setLoaded(true)
      return
    }
    const items: HistoryItem[] = Array.isArray(h.history) ? h.history : []
    setAll(items)
    setStats(s.ok ? { total: s.total, success: s.success, failed: s.failed } : {
      total: items.length,
      success: items.filter((x) => x.status === 'success').length,
      failed: 0,
    })
    const focus = new URLSearchParams(location.search).get('focus')
    if (focus && items.some((x) => String(x.id) === focus)) setExpandedId(focus)
    setLoaded(true)
  }

  useEffect(() => {
    void load()
  }, [])

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return all.filter((h) => {
      if (filter !== 'all' && h.status !== filter) return false
      if (!kw) return true
      return [h.title, h.url, h.chatTitle, h.author, h.desc, h.error]
        .some((v) => String(v || '').toLowerCase().includes(kw))
    })
  }, [all, filter, keyword])

  const shown = filtered.slice(0, visible)
  const rate = stats.total ? Math.round((stats.success / stats.total) * 100) : 0

  function backToSettings() {
    const api = (globalThis as any).chrome
    if (api?.runtime?.openOptionsPage) api.runtime.openOptionsPage()
    globalThis.close?.()
  }

  function clearAll() {
    ask({
      title: '清空全部发送历史？',
      description: '此操作不可恢复。',
      confirmLabel: '清空',
      destructive: true,
      onConfirm: async () => {
        const res = await send('CLEAR_HISTORY')
        if (res.ok) {
          setAll([])
          setExpandedId(null)
          setVisible(20)
          setStats({ total: 0, success: 0, failed: 0 })
        }
      },
    })
  }

  return (
    <PageShell theme={theme} bgRef={bgRef} onToggleTheme={toggleTheme} wide>
      <header className="lg-page-header">
        <DyLogo />
        <div className="lg-page-title">
          <span className="lg-eyebrow">EVERSOURCE · TELEGRAM</span>
          <h1>发送历史</h1>
        </div>
        <GlassButton className="w-auto !px-4" onClick={backToSettings}>返回设置</GlassButton>
      </header>

      <GlassCard className="lg-panel">
        <div className="lg-stats">
          <div><b>{stats.total}</b><span>总发送</span></div>
          <div><b className="ok">{stats.success}</b><span>成功</span></div>
          <div><b className="bad">{stats.failed}</b><span>失败</span></div>
          <div><b>{rate}%</b><span>成功率</span></div>
        </div>
      </GlassCard>

      <GlassCard className="lg-panel">
        <div className="lg-toolbar">
          <GlassInput
            aria-label="搜索历史"
            className="lg-full-input"
            start={<SearchIcon />}
            placeholder="搜索标题、作者、链接、聊天或错误…"
            value={keyword}
            onChange={(e) => { setKeyword(e.target.value); setVisible(20) }}
          />
          <div className="lg-filter-row">
            <GlassTabs
              aria-label="状态筛选"
              size="sm"
              className="lg-tabs"
              options={FILTERS.map((f) => ({ value: f.value, label: f.label }))}
              value={filter}
              onValueChange={(next) => { if (next) { setFilter(next as Filter); setVisible(20) } }}
            />
            <GlassButton size="sm" material="tinted" className="lg-danger" disabled={!all.length} onClick={clearAll}>
              清空全部
            </GlassButton>
          </div>
        </div>

        {!loaded ? (
          <div className="lg-muted">加载中…</div>
        ) : loadError ? (
          <div className="lg-msg error">加载失败：{loadError}</div>
        ) : all.length === 0 ? (
          <div className="lg-empty-state">
            <div className="lg-empty-icon"><LinkIcon /></div>
            <div className="lg-empty-title">还没有分享记录</div>
            <div className="lg-empty-sub">当你在抖音点击分享后，记录将出现在这里</div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="lg-muted">没有匹配的记录，换个关键词或切换状态筛选试试。</div>
        ) : (
          <>
            <div className="lg-log-list">
              {shown.map((h) => (
                <LogItem
                  key={h.id}
                  item={h}
                  open={String(expandedId) === String(h.id)}
                  onToggle={() => setExpandedId((prev) => String(prev) === String(h.id) ? null : String(h.id))}
                  onDeleted={(removed) => {
                    setAll((prev) => prev.filter((x) => String(x.id) !== String(h.id)))
                    setExpandedId(null)
                    setStats((s) => ({ ...s, total: Math.max(0, s.total - (removed || 0)) }))
                  }}
                  onReload={() => void load()}
                />
              ))}
            </div>
            {shown.length < filtered.length ? (
              <GlassButton className="lg-full" material="tinted" onClick={() => setVisible((v) => v + 20)}>
                加载更多（还有 {filtered.length - shown.length} 条）
              </GlassButton>
            ) : null}
          </>
        )}
      </GlassCard>
      {confirmNode}
    </PageShell>
  )
}

function LogItem({
  item, open, onToggle, onDeleted, onReload,
}: {
  item: HistoryItem
  open: boolean
  onToggle: () => void
  onDeleted: (removed: number) => void
  onReload: () => void
}) {
  const ok = item.status === 'success'
  const cover = recordCover(item)
  const chips = parseChips(item)
  return (
    <div className={`lg-log ${open ? 'open' : ''}`}>
      <button className="lg-log-row" onClick={onToggle}>
        {cover ? (
          <span className="lg-log-thumb"><img src={cover} alt="" referrerPolicy="no-referrer" /></span>
        ) : null}
        <span className="lg-log-main">
          <b>
            {item.title || '抖音分享'}
            {item.parseStatus === 'failed' ? <span className="lg-warn">解析失败 · 仅记录链接</span>
              : item.parseStatus === 'fallback' ? <span className="lg-warn">解析失败 · 数据为页面抓取</span> : null}
          </b>
          <small>
            {[item.chatTitle || '未记录聊天', relativeTime(item.ts), chips, item.error]
              .filter(Boolean).join(' · ')}
          </small>
        </span>
        <span className={`lg-tag ${ok ? 'ok' : 'bad'}`}>{ok ? '已发送' : '发送失败'}</span>
        <span className={`lg-chev ${open ? 'open' : ''}`}><ChevronIcon /></span>
      </button>
      {open ? <Detail item={item} onDeleted={onDeleted} onReload={onReload} /> : null}
    </div>
  )
}

function Detail({
  item, onDeleted, onReload,
}: {
  item: HistoryItem
  onDeleted: (removed: number) => void
  onReload: () => void
}) {
  const [playing, setPlaying] = useState(false)
  const [liveIndex, setLiveIndex] = useState<number | null>(null)
  const [msg, setMsg] = useState<{ text: string; kind: string }>({ text: '', kind: '' })
  const [busy, setBusy] = useState('')

  const ok = item.status === 'success'
  const isGallery = item.mediaType === '图集'
  const isLive = item.mediaType === '实况'
  const cover = recordCover(item)
  const chips = parseChips(item)
  const canPlay = !!(playableUrl(item) && !isGallery && !isLive)
  const hasMedia = !!(item.mediaUrl || item.images?.length || item.livePhotos?.length)

  function notify(text: string, kind = 'info') {
    setMsg({ text, kind })
  }

  async function copy(text: string, label: string) {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      notify(`${label}已复制`, 'success')
    } catch {
      notify('复制失败，请选中链接后手动复制', 'error')
    }
  }

  function openUrl(url?: string) {
    if (!url) return
    ;(globalThis as any).chrome?.tabs?.create({ url })
  }

  async function download(kind: string, index = -1) {
    setBusy('准备下载…')
    const res = await send('DOWNLOAD_MEDIA', { id: item.id, kind, index })
    setBusy('')
    notify(res.ok ? res.message : (res.error || '下载失败'), res.ok ? 'success' : 'error')
  }

  async function retry() {
    const url = item.sourceUrl || item.url
    if (!url) return
    setBusy('重试中…')
    const res = await send('SEND', { url })
    setBusy('')
    if (res.ok) { onReload(); return }
    notify(res.error || '重试失败', 'error')
  }

  const { ask, node: confirmNode } = useConfirm()

  function del() {
    ask({
      title: '删除这条记录？',
      confirmLabel: '删除',
      destructive: true,
      onConfirm: async () => {
        const res = await send('DELETE_HISTORY_ITEM', { id: item.id })
        if (res.ok) onDeleted(res.removed || 0)
        else notify(res.error || '删除失败', 'error')
      },
    })
  }

  const playerUrl = liveIndex !== null
    ? item.livePhotos?.[liveIndex]?.video || ''
    : playableUrl(item)

  return (
    <div className="lg-detail">
      <div className={`lg-dc-status ${ok ? 'ok' : 'bad'}`}>
        <span className="lg-dc-dot">{ok ? <CheckIcon /> : <XIcon />}</span>
        <b>{ok ? `已发送到「${item.chatTitle || '未记录聊天'}」` : '发送失败'}</b>
        {!ok ? <GlassButton size="sm" material="tinted" onClick={retry} disabled={!!busy}>重试</GlassButton> : null}
        <span className="lg-dc-time">{fmtTime(item.ts)}</span>
      </div>
      {!ok ? <div className="lg-msg error">{item.error || '未能送达，请检查网络后重试'}</div> : null}

      <div className="lg-dc-head">
        <div className="lg-dc-cover">
          {playing && playerUrl ? (
            <VideoPlayer
              url={playerUrl}
              poster={cover}
              onClose={() => { setPlaying(false); setLiveIndex(null) }}
              onError={(retried) => {
                notify(retried
                  ? '视频加载失败：CDN 直链可能已过期，重新分享一次即可重新解析'
                  : '视频加载失败', 'error')
              }}
            />
          ) : (
            <>
              {cover ? <img src={cover} alt="" referrerPolicy="no-referrer" /> : <span className="lg-dc-ph"><MusicIcon /></span>}
              <span className="lg-dc-type">{isGallery ? <><GalleryIcon /> 图集</> : isLive ? <><LiveIcon /> 实况</> : <><FilmIcon /> 视频</>}</span>
              {canPlay ? (
                <GlassButton
                  className="lg-dc-play"
                  icon={<PlayIcon />}
                  aria-label="播放视频"
                  title="播放视频"
                  onClick={() => setPlaying(true)}
                />
              ) : null}
            </>
          )}
        </div>
        <div className="lg-dc-info">
          <div className="lg-dc-title">{item.title || '抖音分享'}</div>
          <div className="lg-dc-author">
            <span className="lg-avatar">{(item.author || '抖音用户').replace(/^@/, '').slice(0, 1)}</span>
            {item.author || '抖音用户'}
          </div>
          {(chips || item.parseSource || item.parseAwemeId) ? (
            <div className="lg-chip-row">
              {chips ? <span className="lg-chip">{chips}</span> : null}
              {item.parseSource ? <span className="lg-chip">{parseSourceLabel(item.parseSource) || item.parseSource}</span> : null}
              {item.parseAwemeId ? <span className="lg-chip">作品ID {item.parseAwemeId}</span> : null}
            </div>
          ) : null}
          {item.parseStatus !== 'parsed' ? (
            <div className="lg-warn">{item.parseNote || '解析数据缺失，以下展示可能不完整'}</div>
          ) : null}
          {item.desc ? <p className="lg-dc-desc">{item.desc}</p> : null}
        </div>
      </div>

      <div className="lg-dc-section">
        <div className="lg-dc-section-title">媒体与下载</div>
        {isGallery && item.images?.length ? (
          <div className="lg-gallery cols-3">
            {item.images.map((u, i) => (
              <figure key={i} className="lg-cell">
                <img src={u} alt="" loading="lazy" referrerPolicy="no-referrer" />
                <span className="lg-cell-idx">{i + 1}</span>
                <GlassButton className="lg-cell-dl" icon={<DownloadIcon />} aria-label={`下载第 ${i + 1} 张`} title={`下载第 ${i + 1} 张`} onClick={() => download('one', i)} />
              </figure>
            ))}
          </div>
        ) : isLive && item.livePhotos?.length ? (
          <div className="lg-gallery cols-2">
            {item.livePhotos.map((p, i) => (
              <figure key={i} className="lg-cell">
                <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                {p.video ? (
                  <GlassButton className="lg-live-badge" icon={<PlayIcon />} iconPosition="start" onClick={() => { setLiveIndex(i); setPlaying(true) }}>
                    实况
                  </GlassButton>
                ) : null}
                <GlassButton className="lg-cell-dl" icon={<DownloadIcon />} aria-label={`下载第 ${i + 1} 组`} title={`下载第 ${i + 1} 组`} onClick={() => download('one', i)} />
              </figure>
            ))}
          </div>
        ) : canPlay ? (
          <div className="lg-muted">点击封面上的 ▶ 预览播放（西瓜播放器）</div>
        ) : (
          <div className="lg-muted">解析未获得媒体直链{item.parseStatus === 'parsed' ? '（图集 / 实况除外）' : '，重新分享一次即可'}</div>
        )}
        {hasMedia ? (
          <GlassButton
            className="lg-full"
            icon={<DownloadIcon />}
            iconPosition="start"
            onClick={() => download('all')}
            disabled={!!busy}
          >
            {busy || (isGallery ? `下载全部 ${item.images?.length} 张图片`
              : isLive ? `下载全部 ${item.livePhotos?.length} 组实况（图 + 视频）`
              : `下载视频${item.parseSize ? `（${fmtSize(item.parseSize)}）` : ''}`)}
          </GlassButton>
        ) : null}
      </div>

      <div className="lg-dc-section">
        <div className="lg-dc-section-title">链接</div>
        <div className="lg-link-pill">
          <LinkIcon />
          <span className="lg-link-url" title={item.url}>分享链接：{item.url || '（无链接）'}</span>
          <GlassButton size="sm" className="lg-pill-copy" icon={<CopyIcon />} aria-label="复制分享链接" title="复制分享链接" onClick={() => copy(item.url || '', '分享链接')} />
        </div>
        {item.mediaUrl ? (
          <div className="lg-link-pill">
            <FilmIcon />
            <span className="lg-link-url" title={item.mediaUrl}>解析直链（仅预览用，未发送）：{item.mediaUrl}</span>
            <GlassButton size="sm" className="lg-pill-copy" icon={<CopyIcon />} aria-label="复制解析直链" title="复制解析直链" onClick={() => copy(item.mediaUrl || '', '解析直链')} />
          </div>
        ) : null}
      </div>

      {ok && (item.sentTitle || item.title) ? (
        <div className="lg-tg-chip"><PlaneIcon /><span>{item.sentTitle || item.title}</span><span>{clockTime(item.ts)}</span></div>
      ) : null}

      <div className="lg-chip-row">
        <span className="lg-chip">发送至 {item.chatTitle || '未记录聊天'}</span>
        {item.chatId ? <span className="lg-chip">ID {item.chatId}</span> : null}
      </div>

      <div className="lg-actions">
        <GlassButton material="tinted" icon={<CopyIcon />} iconPosition="start" onClick={() => copy(item.url || '', '链接')}>复制链接</GlassButton>
        <GlassButton material="tinted" icon={<ExternalIcon />} iconPosition="start" onClick={() => openUrl(item.url)} disabled={!item.url}>打开链接</GlassButton>
        <GlassButton material="tinted" className="lg-danger" icon={<XIcon />} iconPosition="start" onClick={del}>删除记录</GlassButton>
      </div>
      {msg.text ? <div className={`lg-msg ${msg.kind}`}>{msg.text}</div> : null}
      {confirmNode}
    </div>
  )
}

/** xgplayer v3 西瓜播放器：直链失败自动换 EverSource /media 边缘代理重试一次 */
function VideoPlayer({
  url, poster, onClose, onError,
}: {
  url: string
  poster: string
  onClose: () => void
  onError: (retried: boolean) => void
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<any>(null)

  useEffect(() => {
    const Player = (globalThis as any).Player
    if (!Player || !boxRef.current) {
      onError(false)
      return
    }
    let disposed = false

    const build = (src: string, retried: boolean) => {
      if (disposed) return
      try {
        playerRef.current?.destroy?.()
        const player = new Player({
          el: boxRef.current,
          url: src,
          poster: { useVideoPoster: true, poster: poster || '' },
          width: '100%',
          height: '100%',
          lang: 'zh-cn',
          autoplay: true,
          playsinline: true,
          videoFillMode: 'contain',
          volume: 0.6,
          videoAttributes: { preload: 'metadata', referrerpolicy: 'no-referrer' },
          keyShortcut: false,
        })
        playerRef.current = player
        player.on('error', () => {
          if (retried) {
            onError(true)
            return
          }
          build(EVERSOURCE_ENDPOINT + '/media?url=' + encodeURIComponent(src), true)
        })
      } catch {
        onError(retried)
      }
    }
    build(url, false)

    return () => {
      disposed = true
      try { playerRef.current?.destroy?.() } catch { /* 卸载竞态忽略 */ }
      playerRef.current = null
    }
    // 播放器只在挂载时创建一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="lg-player">
      <div className="lg-player-bar">
        <span className="lg-player-title"><PlayIcon /> 视频预览（西瓜播放器）</span>
        <GlassButton size="sm" className="lg-player-close" icon={<XIcon />} onClick={onClose}>关闭</GlassButton>
      </div>
      <div className="lg-player-box" ref={boxRef} />
    </div>
  )
}
