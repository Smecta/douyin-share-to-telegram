import { useEffect, useState } from 'react'

import { GlassButton, GlassCard } from '../components/liquid-glass'
import { GlassInput } from '../components/liquid-glass/glass-input'
import {
  CheckIcon,
  DyLogo,
  MegaphoneIcon,
  MusicIcon,
  UserIcon,
  UsersIcon,
  PageShell,
  openHistory,
  send,
  useConfirm,
  useTheme,
  type HistoryItem,
} from './shared'

type Chat = { id: string; title?: string; type?: string }
type BotState = {
  connected?: boolean
  bot?: { username?: string; id?: string }
  maskedToken?: string
  selectedChat?: Chat
  chats?: Chat[]
}

export default function Options() {
  const { theme, bgRef, toggleTheme } = useTheme()
  const [state, setState] = useState<BotState | null>(null)
  const [view, setView] = useState<'loading' | 'wizard' | 'connected'>('loading')
  const [step, setStep] = useState(1)
  const [token, setToken] = useState('')
  const [busyText, setBusyText] = useState('')
  const [msg, setMsg] = useState<{ text: string; kind: string }>({ text: '', kind: '' })
  const [chatError, setChatError] = useState('')
  const [recent, setRecent] = useState<HistoryItem[]>([])
  const [selectedChatId, setSelectedChatId] = useState('')

  const connected = !!state?.connected
  const { ask, node: confirmNode } = useConfirm()

  async function loadState() {
    const res = await send('GET_STATE')
    if (!res.ok) {
      setState({ connected: false })
      setView('wizard')
      return
    }
    const s: BotState = res.state || { connected: false }
    setState(s)
    if (s.selectedChat?.id) setSelectedChatId(String(s.selectedChat.id))
    if (s.connected) {
      setView('connected')
      const h = await send('GET_HISTORY', { limit: 5 })
      if (h.ok && Array.isArray(h.history)) setRecent(h.history)
    } else {
      setView('wizard')
    }
  }

  useEffect(() => {
    void loadState()
  }, [])

  function showMsg(text: string, kind = 'info') {
    setMsg({ text, kind })
  }

  async function onVerify() {
    const value = token.trim()
    if (!value) {
      showMsg('请先粘贴 Bot Token', 'error')
      return
    }
    setBusyText('验证中…')
    showMsg('正在连接 Telegram 并读取会话列表…', 'info')
    const res = await send('CONNECT_BOT', { token: value })
    setBusyText('')
    if (!res.ok) {
      showMsg(res.error || '验证失败', 'error')
      return
    }
    const s: BotState = res.state || {}
    setState(s)
    setChatError(res.chatError || '')
    if (s.chats?.length) setSelectedChatId(String(s.chats[0].id))
    showMsg('', '')
    // 验证通过后必须显式确认目标聊天，不允许静默采用后台预选的第一个聊天
    setStep(3)
    setView('wizard')
  }

  async function onRefreshChats() {
    setBusyText('刷新中…')
    const res = await send('REFRESH_CHATS')
    setBusyText('')
    if (!res.ok) {
      showMsg(res.error || '刷新失败', 'error')
      return
    }
    setState(res.state || {})
    setChatError('')
    showMsg('列表已刷新', 'success')
  }

  async function onSaveChat() {
    if (!selectedChatId) {
      showMsg('请选择一个聊天', 'error')
      return
    }
    setBusyText('保存中…')
    const res = await send('SELECT_CHAT', { chatId: selectedChatId })
    setBusyText('')
    if (!res.ok) {
      showMsg(res.error || '保存失败', 'error')
      return
    }
    const s: BotState = res.state || {}
    setState(s)
    if (s.selectedChat?.id) setSelectedChatId(String(s.selectedChat.id))
    const h = await send('GET_HISTORY', { limit: 5 })
    if (h.ok && Array.isArray(h.history)) setRecent(h.history)
    showMsg('目标聊天已更新', 'success')
    setView('connected')
  }

  function onDisconnect() {
    ask({
      title: '断开连接？',
      description: '本机保存的 Bot Token、目标聊天和发送历史都会被清除。',
      confirmLabel: '断开连接',
      destructive: true,
      onConfirm: async () => {
        const res = await send('DISCONNECT')
        if (res.ok) {
          setState(res.state || { connected: false })
          setRecent([])
          setStep(1)
          setToken('')
          setView('wizard')
          showMsg('', '')
        }
      },
    })
  }

  function openDouyin() {
    ;(globalThis as any).chrome?.tabs?.create({ url: 'https://www.douyin.com/' })
  }

  return (
    <PageShell theme={theme} bgRef={bgRef} onToggleTheme={toggleTheme} wide>
      <header className="lg-page-header">
        <DyLogo />
        <div className="lg-page-title">
          <span className="lg-eyebrow">EVERSOURCE · TELEGRAM</span>
          <h1>抖音分享到 Telegram</h1>
        </div>
        <span className={`lg-status-pill ${connected ? 'ok' : ''}`}>{connected ? '已连接' : '未连接'}</span>
      </header>

      {view === 'loading' ? (
        <GlassCard className="lg-panel"><div className="lg-muted">加载中…</div></GlassCard>
      ) : view === 'wizard' ? (
        <Wizard
          step={step}
          setStep={setStep}
          token={token}
          setToken={setToken}
          busyText={busyText}
          msg={msg}
          onVerify={onVerify}
          onRefreshChats={onRefreshChats}
          onSaveChat={onSaveChat}
          chats={state?.chats || []}
          selectedChatId={selectedChatId}
          setSelectedChatId={setSelectedChatId}
          chatError={chatError}
          onCancel={connected ? () => { setView('connected'); showMsg('', '') } : undefined}
        />
      ) : (
        <Connected
          state={state!}
          recent={recent}
          busyText={busyText}
          msg={msg}
          onReselect={async () => {
            setBusyText('刷新中…')
            const res = await send('REFRESH_CHATS')
            setBusyText('')
            if (!res.ok) { showMsg(res.error || '刷新失败', 'error'); return }
            const s: BotState = res.state || {}
            setState(s)
            if (s.selectedChat?.id) setSelectedChatId(String(s.selectedChat.id))
            setChatError('')
            setStep(3)
            setView('wizard')
            showMsg('', '')
          }}
          onClear={() =>
            ask({
              title: '清空全部分享记录？',
              description: '此操作不可恢复。',
              confirmLabel: '清空',
              destructive: true,
              onConfirm: async () => {
                const res = await send('CLEAR_HISTORY')
                if (res.ok) setRecent([])
              },
            })
          }
          onOpenHistory={() => openHistory()}
          onOpenItem={(id) => openHistory(id)}
          onOpenDouyin={openDouyin}
          onDisconnect={onDisconnect}
        />
      )}
      {confirmNode}
    </PageShell>
  )
}

function Wizard({
  step, setStep, token, setToken, busyText, msg, onVerify, onRefreshChats, onSaveChat,
  chats, selectedChatId, setSelectedChatId, chatError, onCancel,
}: {
  step: number
  setStep: (n: number) => void
  token: string
  setToken: (s: string) => void
  busyText: string
  msg: { text: string; kind: string }
  onVerify: () => void
  onRefreshChats: () => void
  onSaveChat: () => void
  chats: Chat[]
  selectedChatId: string
  setSelectedChatId: (s: string) => void
  chatError: string
  onCancel?: () => void
}) {
  return (
    <GlassCard className="lg-panel">
      <div className="lg-stepper">
        {[1, 2, 3].map((n) => (
          <span key={n} className={`lg-step ${step >= n ? 'on' : ''}`}>{n}</span>
        ))}
      </div>

      {step === 1 ? (
        <>
          <h2 className="lg-h2">连接你自己的 Bot</h2>
          <p className="lg-muted">凭证只保存在当前浏览器，不上传任何服务器。</p>
          <ol className="lg-guide">
            <li><span className="lg-guide-num">1</span><p>在 Telegram 搜索 <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather</a>，发送 <code>/newbot</code>，按提示创建机器人，拿到 <strong>Bot Token</strong>。</p></li>
            <li><span className="lg-guide-num">2</span><p>先给你的 Bot 随便发一条消息（或把它拉进群），插件才能列出可发送的目标。</p></li>
            <li><span className="lg-guide-num">3</span><p>下一步粘贴 Token 并验证，选好目标即完成。</p></li>
          </ol>
          <GlassButton className="lg-full" disabled={!!busyText} onClick={() => setStep(2)}>
            开始连接 <span aria-hidden>→</span>
          </GlassButton>
        </>
      ) : step === 2 ? (
        <>
          <label className="lg-label" htmlFor="lg-token">Bot Token</label>
          <GlassInput
            aria-label="Bot Token"
            className="lg-full-input"
            type="password"
            autoComplete="off"
            placeholder="123456789:AA…"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <p className="lg-hint">Token 仅用于调用 Telegram 官方接口，不会上传到任何第三方服务器。</p>
          <div className="lg-actions">
            <GlassButton material="tinted" onClick={() => setStep(1)}>上一步</GlassButton>
            <GlassButton disabled={!!busyText || !token.trim()} onClick={onVerify}>
              {busyText || '验证并继续'}
            </GlassButton>
          </div>
          {msg.text ? <div className={`lg-msg ${msg.kind}`}>{msg.text}</div> : null}
        </>
      ) : (
        <>
          {chatError ? <div className="lg-msg warning">{chatError}</div> : null}
          <h2 className="lg-h2">选择发送目标</h2>
          {chats.length ? (
            <div className="lg-chat-list">
              {chats.map((c) => (
                <button
                  key={c.id}
                  className={`lg-chat ${String(c.id) === selectedChatId ? 'active' : ''}`}
                  onClick={() => setSelectedChatId(String(c.id))}
                >
                  <span className="lg-chat-icon">{c.type === 'private' ? <UserIcon /> : c.type === 'channel' ? <MegaphoneIcon /> : <UsersIcon />}</span>
                  <span className="lg-chat-meta">
                    <b>{c.title || c.id}</b>
                    <small>{c.type || 'chat'} · {c.id}</small>
                  </span>
                  {String(c.id) === selectedChatId ? <CheckIcon /> : null}
                </button>
              ))}
            </div>
          ) : (
            <p className="lg-muted">没有找到可发送的聊天。请先给你的 Bot 发一条消息，或把它拉进一个群，然后点「刷新列表」。</p>
          )}
          <div className="lg-actions">
            {onCancel ? <GlassButton material="tinted" onClick={onCancel}>取消</GlassButton> : null}
            <GlassButton material="tinted" onClick={onRefreshChats} disabled={!!busyText}>刷新列表</GlassButton>
            <GlassButton onClick={onSaveChat} disabled={!!busyText || !chats.length || !selectedChatId}>
              {busyText || '保存并完成'}
            </GlassButton>
          </div>
          {msg.text ? <div className={`lg-msg ${msg.kind}`}>{msg.text}</div> : null}
        </>
      )}
    </GlassCard>
  )
}

function Connected({
  state, recent, busyText, msg, onReselect, onClear, onOpenHistory, onOpenItem, onOpenDouyin, onDisconnect,
}: {
  state: BotState
  recent: HistoryItem[]
  busyText: string
  msg: { text: string; kind: string }
  onReselect: () => void
  onClear: () => void
  onOpenHistory: () => void
  onOpenItem: (id: string) => void
  onOpenDouyin: () => void
  onDisconnect: () => void
}) {
  const chat = state.selectedChat
  return (
    <>
      <GlassCard className="lg-panel">
        <div className="lg-section-head">
          <h2 className="lg-h2">连接状态</h2>
          <span className="lg-status-pill ok">已连接</span>
        </div>
        <div className="lg-kv"><span>Bot</span><b>@{state.bot?.username || state.bot?.id || '-'}</b></div>
        <div className="lg-kv"><span>Token</span><code>{state.maskedToken || '-'}</code></div>
        <div className="lg-kv"><span>目标聊天</span><b>{chat?.title || '未选择'}</b></div>
        <GlassButton material="tinted" onClick={onReselect} disabled={!!busyText}>{busyText || '更换目标'}</GlassButton>
        {msg.text ? <div className={`lg-msg ${msg.kind}`}>{msg.text}</div> : null}
      </GlassCard>

      <GlassCard className="lg-panel">
        <div className="lg-section-head">
          <h2 className="lg-h2">最近发送</h2>
          <GlassButton size="sm" material="tinted" onClick={onOpenHistory}>查看全部</GlassButton>
        </div>
        {recent.length ? (
          <div className="lg-rec-list">
            {recent.map((h) => (
              <button key={h.id} className="lg-rec" onClick={() => onOpenItem(h.id)}>
                <span className="lg-rec-thumb">
                  {/^https?:\/\//i.test(h.cover || '') ? <img src={h.cover} alt="" referrerPolicy="no-referrer" /> : <MusicIcon />}
                </span>
                <span className="lg-rec-info">
                  <b>{h.title || '抖音分享'}</b>
                  <small>{[h.author, h.chatTitle].filter(Boolean).join(' · ') || '抖音分享'}</small>
                </span>
                <span className={`lg-dot ${h.status === 'success' ? 'ok' : 'bad'}`} />
              </button>
            ))}
          </div>
        ) : (
          <p className="lg-muted">还没有发送记录。去抖音点一次分享试试。</p>
        )}
        {recent.length ? (
          <GlassButton size="sm" material="tinted" className="lg-danger" onClick={onClear}>清空记录</GlassButton>
        ) : null}
      </GlassCard>

      <GlassCard className="lg-panel">
        <div className="lg-section-head"><h2 className="lg-h2">使用方式</h2></div>
        <p className="lg-muted">打开抖音网页版 → 点视频下方的<strong>分享</strong> → 在分享面板里点 <strong>复制链接</strong>，链接会自动发送到你的 Bot。</p>
        <div className="lg-actions">
          <GlassButton material="tinted" onClick={onOpenDouyin}>打开抖音</GlassButton>
          <GlassButton material="tinted" className="lg-danger" onClick={onDisconnect}>断开连接 / 更换 Bot</GlassButton>
        </div>
      </GlassCard>
    </>
  )
}
