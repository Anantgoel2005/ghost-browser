import { memo, useEffect, useRef, useState, useCallback } from 'react'
// @ts-ignore — tweetnacl is a CJS/UMD bundle, types via @types/tweetnacl if added
import nacl from 'tweetnacl'
import { trapFocus } from '../../utils/focusTrap'
import ChakravyuhEmblem from '../common/ChakravyuhEmblem'
import {
  listRooms,
  loadRoomMessages,
  pruneExpiredMessages,
  saveMessage,
  saveRoom,
  type StoredRoom
} from './DarkRoomStore'

// ── Tiny nacl helpers ────────────────────────────────────────────────────────
const enc = new TextEncoder()
const dec = new TextDecoder()
const toB64 = (u: Uint8Array) => btoa(String.fromCharCode(...u))
const fromB64 = (s: string) => new Uint8Array([...atob(s)].map((c) => c.charCodeAt(0)))

// ── Persistent user identity ──────────────────────────────────────────────────
// Each user gets a curve25519 keypair generated once and saved in localStorage.
// The public key is never sent to the server — it only derives the default handle.
const IDENTITY_KEY = 'dr_identity_v1'

interface Identity {
  pubKey: string // base64
  privKey: string // base64
}

function getOrCreateIdentity(): Identity {
  const stored = localStorage.getItem(IDENTITY_KEY)
  if (stored) {
    try {
      return JSON.parse(stored)
    } catch {}
  }
  const kp = nacl.box.keyPair()
  const id: Identity = { pubKey: toB64(kp.publicKey), privKey: toB64(kp.secretKey) }
  localStorage.setItem(IDENTITY_KEY, JSON.stringify(id))
  return id
}

function deriveHandle(pubKeyB64: string): string {
  // First 8 chars of the base64 pubkey, lowercased, prefixed with "maya-"
  return (
    'maya-' +
    pubKeyB64
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 8)
      .toLowerCase()
  )
}

function encrypt(text: string, key: Uint8Array): string {
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength)
  const box = nacl.secretbox(enc.encode(text), nonce, key)
  return toB64(
    new Uint8Array(
      JSON.stringify({ c: toB64(box), n: toB64(nonce) })
        .split('')
        .map((c) => c.charCodeAt(0))
    )
  )
}

function decrypt(payload: string, key: Uint8Array): string | null {
  try {
    const raw = dec.decode(fromB64(payload))
    const { c, n } = JSON.parse(raw)
    const opened = nacl.secretbox.open(fromB64(c), fromB64(n), key)
    return opened ? dec.decode(opened) : null
  } catch {
    return null
  }
}

function randomRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from({ length: 8 }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
}
function fmtTime(ts: number) {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  })
}
// ── Types ─────────────────────────────────────────────────────────────────────
type Phase = 'setup-onion' | 'connecting-tor' | 'lobby' | 'chat'

interface ChatMessage {
  id: string
  handle: string
  text: string | null
  ts: number
  own: boolean
  isSystem?: boolean
  attachment?: ChatAttachment
  delivery?: 'pending' | 'sent'
}

interface ChatAttachment {
  type: 'image' | 'link'
  url: string
  name?: string
}

interface WireMessage {
  v: 1
  id: string
  text: string
  attachment?: ChatAttachment
}

const MAX_IMAGE_BYTES = 1_500_000
const MAX_ENCRYPTED_PAYLOAD_CHARS = 2_800_000
const RECONNECT_DELAYS = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000]
const HEARTBEAT_INTERVAL = 25_000
const currentTimestamp = () => Date.now()

function validateAttachment(value: unknown): ChatAttachment | undefined {
  if (!value || typeof value !== 'object') return undefined
  const candidate = value as Partial<ChatAttachment>
  if (candidate.type === 'link' && typeof candidate.url === 'string') {
    try {
      const url = new URL(candidate.url)
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        return { type: 'link', url: url.toString() }
      }
    } catch {}
  }
  if (candidate.type === 'image' && typeof candidate.url === 'string') {
    if (
      /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(candidate.url) &&
      candidate.url.length <= Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 128
    ) {
      return {
        type: 'image',
        url: candidate.url,
        name: typeof candidate.name === 'string' ? candidate.name.slice(0, 120) : undefined
      }
    }
  }
  return undefined
}

interface DarkRoomPanelProps {
  onClose: () => void
}

const MessageHistory = memo(function MessageHistory({ messages }: { messages: ChatMessage[] }) {
  return (
    <>
      {messages.map((m) => (
        <div key={m.id} style={m.isSystem ? S.sysMsg : m.own ? S.ownMsg : S.otherMsg}>
          {!m.isSystem && (
            <div style={S.msgHeader}>
              <span
                style={{
                  color: m.own ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                  fontSize: 11
                }}
              >
                {m.handle}
              </span>
              <span style={{ fontSize: 10, color: 'var(--color-text-muted)' }}>
                {fmtTime(m.ts)}
                {m.own && m.delivery === 'pending' ? ' · queued' : ''}
              </span>
            </div>
          )}
          <div style={m.isSystem ? {} : S.msgBody}>
            {m.text === null ? (
              <span
                style={{
                  color: 'var(--color-error, #ff4466)',
                  fontStyle: 'italic',
                  fontSize: 12
                }}
              >
                [decryption failed]
              </span>
            ) : m.attachment?.type === 'image' ? (
              <figure className="darkroom-attachment">
                <img src={m.attachment.url} alt={m.attachment.name || 'Shared image'} />
                <figcaption>{m.attachment.name || 'Encrypted image'}</figcaption>
              </figure>
            ) : m.attachment?.type === 'link' ? (
              <a
                className="darkroom-link-card"
                href={m.attachment.url}
                target="_blank"
                rel="noreferrer"
                onClick={(event) => {
                  event.preventDefault()
                  window.api.createTab(m.attachment!.url)
                }}
              >
                <span>Shared link</span>
                <strong>{m.attachment.url}</strong>
              </a>
            ) : (
              m.text
            )}
          </div>
        </div>
      ))}
    </>
  )
})

// ── Component ─────────────────────────────────────────────────────────────────
export default function DarkRoomPanel({ onClose }: DarkRoomPanelProps) {
  const [phase, setPhase] = useState<Phase>('connecting-tor')
  const [torProgress, setTorProgress] = useState(0)
  const [torStatus, setTorStatus] = useState('Initializing...')
  const [torError, setTorError] = useState('')

  const [onionAddr, setOnionAddr] = useState('')

  // Load (or generate) the user's persistent identity once (lazy init avoids re-running on every render)
  const [handleInput, setHandleInput] = useState(() => deriveHandle(getOrCreateIdentity().pubKey))
  const [inviteInput, setInviteInput] = useState('')
  const [lobbyError, setLobbyError] = useState('')

  const [myHandle, setMyHandle] = useState('')
  const [roomCode, setRoomCode] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [participants, setParticipants] = useState<string[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [msgText, setMsgText] = useState('')
  const [copyLabel, setCopyLabel] = useState('Copy invite')
  const [joining, setJoining] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [dropError, setDropError] = useState('')
  const [savedRooms, setSavedRooms] = useState<StoredRoom[]>([])
  const [connectionState, setConnectionState] = useState<
    'offline' | 'connecting' | 'connected' | 'reconnecting'
  >('offline')
  const [closing, setClosing] = useState(false)
  const requestClose = useCallback(
    (e?: React.MouseEvent) => {
      if (e) {
        e.stopPropagation()
        e.preventDefault()
      }
      if (closing) return
      setClosing(true)
      window.setTimeout(onClose, 190)
    },
    [closing, onClose]
  )

  const wsRef = useRef<WebSocket | null>(null)
  const roomKeyRef = useRef<Uint8Array | null>(null)
  const msgEndRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLInputElement>(null)
  const composerFocusLockedRef = useRef(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const proxyPort = useRef<number>(0)
  const myHandleRef = useRef<string>('')
  const activeRoomRef = useRef<{
    code: string
    key: Uint8Array
    handle: string
    invite: string
  } | null>(null)
  const shouldReconnectRef = useRef(false)
  const reconnectAttemptRef = useRef(0)
  const roomCursorRef = useRef(0)
  const reconnectTimerRef = useRef<number | null>(null)
  const pendingPayloadsRef = useRef<Array<{ payload: string; messageId: string }>>([])
  const inFlightPayloadsRef = useRef<Map<string, string>>(new Map())

  const refreshRooms = useCallback(() => {
    listRooms()
      .then(setSavedRooms)
      .catch(() => setSavedRooms([]))
  }, [])

  useEffect(() => {
    pruneExpiredMessages().catch(() => {})
    refreshRooms()
  }, [refreshRooms])

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    panelRef.current?.focus()
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') requestClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      previouslyFocused?.focus()
    }
  }, [requestClose])

  useEffect(() => {
    if (phase !== 'chat') return
    const restoreComposerFocus = () => {
      if (!composerFocusLockedRef.current) return
      window.api.darkroomFocusUI()
      window.setTimeout(() => composerRef.current?.focus({ preventScroll: true }), 0)
    }
    window.addEventListener('blur', restoreComposerFocus)
    return () => window.removeEventListener('blur', restoreComposerFocus)
  }, [phase])

  // ── Boot: load config, start tor+proxy ───────────────────────────────────
  useEffect(() => {
    let cancelled = false

    async function boot() {
      const cfg = await window.api.darkroomGetConfig()
      if (cancelled) return

      if (cfg.onionAddr) setOnionAddr(cfg.onionAddr)

      if (!cfg.torFound) {
        setTorError('Tor not found. Try reinstalling Chakravyuh or contact support.')
        setPhase('connecting-tor')
        return
      }

      // If Tor already bootstrapped in background — go straight to lobby
      if (cfg.torStatus === 'ready') {
        const result = await window.api.darkroomStart()
        if (cancelled) return
        if (result.ok) {
          proxyPort.current = result.port ?? 0
          setPhase('lobby')
          return
        }
      }

      setPhase('connecting-tor')
      setTorStatus(cfg.torStatus === 'bootstrapping' ? 'Connecting to Tor...' : 'Starting Tor...')

      // Listen for bootstrap progress pushed from main process
      window.api.onDarkroomTorStatus((data: { status: string; progress: number | null }) => {
        if (data.status === 'bootstrapping' && data.progress !== null) {
          setTorProgress(data.progress)
          setTorStatus(`Bootstrapping Tor... ${data.progress}%`)
        } else if (data.status === 'ready') {
          setTorProgress(100)
          setTorStatus('Tor ready')
        } else if (data.status === 'error') {
          setTorError('Tor failed to connect. Check your internet connection.')
        }
      })

      const result = await window.api.darkroomStart()
      if (cancelled) return

      if (!result.ok) {
        if (result.error === 'TOR_NOT_FOUND') {
          setTorError('Tor not found. Try reinstalling Chakravyuh or contact support.')
        } else if (result.error === 'NO_ONION_ADDR') {
          setPhase('setup-onion')
        } else {
          setTorError(`Tor error: ${result.error}`)
        }
        return
      }

      proxyPort.current = result.port ?? 0
      setPhase('lobby')
    }

    boot()
    return () => {
      cancelled = true
    }
  }, [])

  // Auto-scroll messages
  useEffect(() => {
    msgEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // ── Create room ───────────────────────────────────────────────────────────
  function handleCreate() {
    if (joining) return
    const code = randomRoomCode()
    const key = nacl.randomBytes(32) as Uint8Array
    joinRoom(code, key, handleInput.trim())
  }

  // ── Join room from invite code ────────────────────────────────────────────
  function handleJoin() {
    if (joining) return
    const raw = inviteInput.trim()
    if (!raw.includes(':')) {
      setLobbyError('Paste a full invite code (ROOMCODE:key)')
      return
    }
    const [code, ...rest] = raw.split(':')
    let key: Uint8Array
    try {
      key = fromB64(rest.join(':'))
    } catch {
      setLobbyError('Bad invite code')
      return
    }
    if (key.length !== 32) {
      setLobbyError('Invalid key length')
      return
    }
    joinRoom(code.toUpperCase(), key, handleInput.trim())
  }

  // ── Connect WebSocket through local Tor proxy ─────────────────────────────
  async function joinRoom(code: string, key: Uint8Array, handle: string) {
    // Close any existing connection silently before opening a new one
    if (wsRef.current) {
      wsRef.current.onclose = null
      wsRef.current.close()
      wsRef.current = null
    }

    setJoining(true)
    setLobbyError('')

    // Ensure proxy is running and has a valid port
    if (!proxyPort.current) {
      try {
        const result = await window.api.darkroomStart()
        if (result.ok && result.port) {
          proxyPort.current = result.port
        } else {
          setJoining(false)
          setLobbyError(
            result.error
              ? `Tor error: ${result.error}`
              : 'Tor proxy failed to start. Check your connection.'
          )
          return
        }
      } catch {
        setJoining(false)
        setLobbyError('Failed to initialize Tor onion connection.')
        return
      }
    }

    roomKeyRef.current = key
    const invite = `${code}:${toB64(key)}`
    activeRoomRef.current = { code, key, handle, invite }
    roomCursorRef.current = savedRooms.find((room) => room.code === code)?.lastCursor ?? 0
    shouldReconnectRef.current = true
    reconnectAttemptRef.current = 0
    setConnectionState('connecting')
    try {
      const history = await loadRoomMessages(code)
      setMessages(history)
    } catch {
      setMessages([])
    }

    connectRoom(code, key, handle, invite)
  }

  function connectRoom(code: string, key: Uint8Array, handle: string, invite: string) {
    if (!shouldReconnectRef.current) return
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current)
      reconnectTimerRef.current = null
    }

    const ws = new WebSocket(`ws://127.0.0.1:${proxyPort.current}`)
    wsRef.current = ws

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'join',
          room: code,
          handle: handle || '',
          since: roomCursorRef.current
        })
      )
    }

    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data)
        handleServerMsg(msg, code, key, invite)
      } catch {}
    }

    ws.onclose = () => {
      if (wsRef.current !== ws) return
      wsRef.current = null
      for (const [payload, messageId] of inFlightPayloadsRef.current) {
        if (!pendingPayloadsRef.current.some((item) => item.messageId === messageId)) {
          pendingPayloadsRef.current.push({ payload, messageId })
        }
      }
      inFlightPayloadsRef.current.clear()
      setJoining(false)
      if (shouldReconnectRef.current && activeRoomRef.current) {
        setConnectionState('reconnecting')
        const attempt = reconnectAttemptRef.current++
        const delay = RECONNECT_DELAYS[Math.min(attempt, RECONNECT_DELAYS.length - 1)]
        reconnectTimerRef.current = window.setTimeout(() => {
          const room = activeRoomRef.current
          if (room && shouldReconnectRef.current) {
            connectRoom(room.code, room.key, room.handle, room.invite)
          }
        }, delay)
      } else {
        setConnectionState('offline')
      }
    }

    ws.onerror = () => {
      setJoining(false)
      if (phase === 'lobby') {
        setLobbyError(
          'Failed to reach Tor sanctum server. The Tor circuit may still be negotiating or the server is unavailable.'
        )
      }
      ws.close()
    }
  }

  function handleServerMsg(msg: any, code: string, key: Uint8Array, invite: string) {
    switch (msg.type) {
      case 'joined':
        setJoining(false)
        setConnectionState('connected')
        reconnectAttemptRef.current = 0
        setMyHandle(msg.handle)
        myHandleRef.current = msg.handle
        setRoomCode(code)
        setInviteCode(invite)
        setParticipants(msg.participants || [])
        setPhase('chat')
        saveRoom({
          code,
          key: toB64(key),
          handle: msg.handle,
          invite,
          joinedAt: currentTimestamp(),
          lastActiveAt: currentTimestamp(),
          lastCursor: roomCursorRef.current
        })
          .then(refreshRooms)
          .catch(() => {})
        while (pendingPayloadsRef.current.length && wsRef.current?.readyState === WebSocket.OPEN) {
          const pending = pendingPayloadsRef.current.shift()!
          wsRef.current.send(JSON.stringify({ type: 'message', payload: pending.payload }))
          inFlightPayloadsRef.current.set(pending.payload, pending.messageId)
        }
        break

      case 'history': {
        if (!Array.isArray(msg.messages)) break
        for (const envelope of msg.messages.slice(-1000)) {
          if (
            typeof envelope?.payload !== 'string' ||
            envelope.payload.length > MAX_ENCRYPTED_PAYLOAD_CHARS
          )
            continue
          const decrypted = decrypt(envelope.payload, key)
          if (!decrypted) continue
          try {
            const parsed = JSON.parse(decrypted) as WireMessage
            if (parsed.v !== 1 || typeof parsed.id !== 'string' || typeof parsed.text !== 'string')
              continue
            const attachment = validateAttachment(parsed.attachment)
            if (parsed.attachment && !attachment) continue
            const historical: ChatMessage = {
              id: parsed.id,
              handle: String(envelope.handle || 'unknown'),
              text: parsed.text,
              ts: typeof envelope.ts === 'number' ? envelope.ts : currentTimestamp(),
              own: envelope.handle === myHandleRef.current,
              attachment,
              delivery: envelope.handle === myHandleRef.current ? 'sent' : undefined
            }
            setMessages((previous) =>
              previous.some((item) => item.id === historical.id)
                ? previous
                : [...previous, historical].sort((a, b) => a.ts - b.ts)
            )
            saveMessage({ ...historical, roomCode: code }).catch(() => {})
            recordRoomCursor(envelope.seq, code, key, invite)
          } catch {}
        }
        recordRoomCursor(msg.cursor, code, key, invite)
        break
      }

      case 'message': {
        if (typeof msg.payload !== 'string' || msg.payload.length > MAX_ENCRYPTED_PAYLOAD_CHARS) {
          addSystem('Blocked an invalid or oversized attachment.')
          break
        }
        const decrypted = decrypt(msg.payload, key)
        let text = decrypted
        let attachment: ChatAttachment | undefined
        let wireId = ''
        if (decrypted) {
          try {
            const parsed = JSON.parse(decrypted) as WireMessage
            if (parsed.v === 1) {
              wireId = typeof parsed.id === 'string' ? parsed.id : ''
              text = parsed.text
              attachment = validateAttachment(parsed.attachment)
              if (parsed.attachment && !attachment) {
                addSystem('Blocked an unsafe attachment.')
                break
              }
            }
          } catch {}
        }
        if (msg.handle === myHandleRef.current) {
          const messageId = inFlightPayloadsRef.current.get(msg.payload) || wireId
          inFlightPayloadsRef.current.delete(msg.payload)
          if (messageId) {
            setMessages((previous) => {
              const updated = previous.map((item) =>
                item.id === messageId ? { ...item, delivery: 'sent' as const } : item
              )
              const delivered = updated.find((item) => item.id === messageId)
              if (delivered && !delivered.isSystem) {
                saveMessage({ ...delivered, roomCode: code }).catch(() => {})
              }
              return updated
            })
          }
          recordRoomCursor(msg.seq, code, key, invite)
          break
        }
        const incoming: ChatMessage = {
          id: wireId || crypto.randomUUID(),
          handle: msg.handle,
          text,
          ts: typeof msg.ts === 'number' ? msg.ts : currentTimestamp(),
          own: false,
          attachment
        }
        setMessages((prev) =>
          prev.some((existing) => existing.id === incoming.id) ? prev : [...prev, incoming]
        )
        saveMessage({ ...incoming, roomCode: code }).catch(() => {})
        recordRoomCursor(msg.seq, code, key, invite)
        break
      }

      case 'system':
        addSystem(msg.msg)
        if (Array.isArray(msg.participants)) {
          setParticipants(msg.participants)
        }
        break

      case 'error':
        addSystem(`[Server] ${msg.msg}`)
        break
    }
  }

  function recordRoomCursor(value: unknown, code: string, key: Uint8Array, invite: string): void {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= roomCursorRef.current)
      return
    roomCursorRef.current = value
    const existing = savedRooms.find((room) => room.code === code)
    saveRoom({
      code,
      key: toB64(key),
      handle: myHandleRef.current || existing?.handle || '',
      invite,
      joinedAt: existing?.joinedAt ?? currentTimestamp(),
      lastActiveAt: currentTimestamp(),
      lastCursor: value
    })
      .then(refreshRooms)
      .catch(() => {})
  }

  function addSystem(text: string) {
    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        handle: '',
        text,
        ts: currentTimestamp(),
        own: false,
        isSystem: true
      }
    ])
  }

  // ── Send message ──────────────────────────────────────────────────────────
  const sendWireMessage = useCallback((text: string, attachment?: ChatAttachment) => {
    if (!roomKeyRef.current || !activeRoomRef.current) return false
    const safeAttachment = attachment ? validateAttachment(attachment) : undefined
    if (attachment && !safeAttachment) return false
    const messageId = crypto.randomUUID()
    const payload = encrypt(
      JSON.stringify({
        v: 1,
        id: messageId,
        text: text.slice(0, 2000),
        attachment: safeAttachment
      } satisfies WireMessage),
      roomKeyRef.current
    )
    const isOpen = wsRef.current?.readyState === WebSocket.OPEN
    const outgoing: ChatMessage = {
      id: messageId,
      handle: myHandleRef.current,
      text: text.slice(0, 2000),
      attachment: safeAttachment,
      ts: currentTimestamp(),
      own: true,
      delivery: 'pending'
    }
    if (isOpen) {
      wsRef.current!.send(JSON.stringify({ type: 'message', payload }))
      inFlightPayloadsRef.current.set(payload, messageId)
    } else {
      pendingPayloadsRef.current.push({ payload, messageId })
      setConnectionState('reconnecting')
    }
    setMessages((prev) => [...prev, outgoing])
    saveMessage({ ...outgoing, roomCode: activeRoomRef.current.code }).catch(() => {})
    saveRoom({
      code: activeRoomRef.current.code,
      key: toB64(activeRoomRef.current.key),
      handle: myHandleRef.current,
      invite: activeRoomRef.current.invite,
      joinedAt: currentTimestamp(),
      lastActiveAt: currentTimestamp(),
      lastCursor: roomCursorRef.current
    }).catch(() => {})
    return true
  }, [])

  const sendMessage = useCallback(() => {
    const text = msgText.trim()
    if (text && sendWireMessage(text)) setMsgText('')
  }, [msgText, sendWireMessage])

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault()
      event.stopPropagation()
      setDragActive(false)
      setDropError('')
      const file = Array.from(event.dataTransfer.files).find((item) =>
        item.type.startsWith('image/')
      )
      if (phase !== 'chat' || wsRef.current?.readyState !== WebSocket.OPEN) {
        setDropError('Join a room before sending an attachment.')
        return
      }
      if (file) {
        if (file.size > MAX_IMAGE_BYTES) {
          setDropError('Image is too large. Maximum encrypted attachment size is 1.5 MB.')
          return
        }
        const reader = new FileReader()
        reader.onload = () => {
          if (!sendWireMessage('', { type: 'image', url: String(reader.result), name: file.name }))
            setDropError('The encrypted image could not be sent.')
        }
        reader.onerror = () => setDropError('That image could not be read.')
        reader.readAsDataURL(file)
        return
      }
      const uri = event.dataTransfer
        .getData('text/uri-list')
        .split(/\r?\n/)
        .find((line) => line && !line.startsWith('#'))
      const htmlUrl = event.dataTransfer
        .getData('text/html')
        .match(/(?:href|src)=["']([^"']+)["']/i)?.[1]
      const candidate = uri || htmlUrl || event.dataTransfer.getData('text/plain').trim()
      try {
        const parsed = new URL(candidate)
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('unsupported')
        if (!sendWireMessage('', { type: 'link', url: parsed.toString() }))
          setDropError('The link could not be sent.')
      } catch {
        setDropError('Drop an image file or a valid http/https link.')
      }
    },
    [phase, sendWireMessage]
  )

  // ── Panic / leave ─────────────────────────────────────────────────────────
  const panic = useCallback(() => {
    shouldReconnectRef.current = false
    activeRoomRef.current = null
    if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current)
    wsRef.current?.close()
    wsRef.current = null
    roomKeyRef.current = null
    setMessages([])
    setParticipants([])
    setRoomCode('')
    setInviteCode('')
    setMyHandle('')
    setMsgText('')
    pendingPayloadsRef.current = []
    inFlightPayloadsRef.current.clear()
    setPhase('lobby')
    setConnectionState('offline')
    refreshRooms()
  }, [refreshRooms])

  function rejoinSavedRoom(room: StoredRoom) {
    try {
      const key = fromB64(room.key)
      if (key.length !== 32) throw new Error('invalid key')
      joinRoom(room.code, key, handleInput.trim() || room.handle)
    } catch {
      setLobbyError(`Saved key for ${room.code} is invalid.`)
    }
  }

  // ── Copy invite ───────────────────────────────────────────────────────────
  const copyInvite = useCallback(() => {
    navigator.clipboard.writeText(inviteCode).then(() => {
      setCopyLabel('Copied!')
      setTimeout(() => setCopyLabel('Copy invite'), 2000)
    })
  }, [inviteCode])

  // ── Keepalive ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const id = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }))
      }
    }, HEARTBEAT_INTERVAL)
    return () => clearInterval(id)
  }, [])

  // ── Cleanup on unmount ────────────────────────────────────────────────────
  useEffect(() => {
    return () => {
      shouldReconnectRef.current = false
      if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current)
      wsRef.current?.close()
    }
  }, [])

  // ─────────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div
      className={`darkroom-overlay ${closing ? 'closing' : ''}`}
      style={S.overlay}
      onClick={requestClose}
    >
      <div
        ref={panelRef}
        className={`darkroom-panel no-drag ${dragActive ? 'drag-active' : ''}`}
        style={S.panel}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="darkroom-title"
        tabIndex={-1}
        onKeyDown={trapFocus}
        onPointerDownCapture={(event) => {
          if (event.target !== composerRef.current) composerFocusLockedRef.current = false
        }}
        onDragEnter={(event) => {
          event.preventDefault()
          if (phase === 'chat') setDragActive(true)
        }}
        onDragOver={(event) => {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragActive(false)
        }}
        onDrop={handleDrop}
      >
        {/* Header */}
        <div className="darkroom-header" style={S.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ChakravyuhEmblem size={22} animated={true} />
            <span id="darkroom-title" style={S.headerTitle}>
              <span style={{ color: '#f5b942' }}>MAYA</span>
              <span style={{ color: '#38bdf8' }}>SABHA</span>
            </span>
            <span style={S.headerBadge}>E2E ENCRYPTED · TOR ONION · EPHEMERAL</span>
          </div>
          <button
            type="button"
            className="no-drag"
            onClick={(e) => {
              e.stopPropagation()
              requestClose(e)
            }}
            style={S.closeBtn}
            aria-label="Close Mayasabha"
          >
            ✕
          </button>
        </div>

        {/* ── Phase: setup onion addr ── */}
        {phase === 'setup-onion' && (
          <div style={S.centered}>
            <div style={S.setupBox}>
              <div style={S.setupTitle}>SERVER UNAVAILABLE</div>
              <div style={S.setupDesc}>
                Mayasabha server configuration is missing.
                <br />
                Please reinstall Chakravyuh to restore it.
              </div>
            </div>
          </div>
        )}

        {/* ── Phase: connecting to Tor ── */}
        {phase === 'connecting-tor' && (
          <div style={S.centered}>
            <div style={S.setupBox}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }}>
                <ChakravyuhEmblem size={52} animated={true} />
              </div>
              {torError ? (
                <>
                  <div
                    style={{ color: 'var(--color-error, #ff4466)', marginBottom: 12, fontSize: 13 }}
                  >
                    {torError}
                  </div>
                </>
              ) : (
                <>
                  <div style={S.setupTitle}>{torStatus}</div>
                  <div style={S.progressTrack}>
                    <div style={{ ...S.progressFill, width: `${torProgress}%` }} />
                  </div>
                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 8, textAlign: 'center' }}>
                    Establishing encrypted tunnel through Tor onion routing...
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* ── Phase: lobby (create / join) ── */}
        {phase === 'lobby' && (
          <div style={S.centered}>
            <div style={{ ...S.setupBox, width: 420 }}>
              <div style={S.setupTitle}>MAYASABHA SANCTUM</div>
              <div style={S.setupDesc}>The Illusory Chamber of Anonymous Communications</div>
              <div style={S.field}>
                <label style={S.label}>
                  YOUR HANDLE{' '}
                  <span style={{ color: '#f5b942', fontSize: 9 }}>
                    · derived from your key
                  </span>
                </label>
                <input
                  style={S.input}
                  placeholder="maya-XXXX"
                  value={handleInput}
                  onChange={(e) => setHandleInput(e.target.value)}
                  maxLength={20}
                  spellCheck={false}
                />
              </div>

              {savedRooms.length > 0 && (
                <div style={S.savedRooms}>
                  <div style={S.label}>SAVED SANCTUMS</div>
                  {savedRooms.map((room) => (
                    <button
                      key={room.code}
                      style={S.savedRoomButton}
                      onClick={() => rejoinSavedRoom(room)}
                      disabled={joining}
                    >
                      <span style={{ color: '#f5b942' }}>{room.code}</span>
                      <small>Last active {new Date(room.lastActiveAt).toLocaleDateString()}</small>
                    </button>
                  ))}
                  <div style={S.retentionNote}>Sanctum messages reset automatically after 30 days.</div>
                </div>
              )}

              <button
                style={{
                  ...S.btnPrimary,
                  opacity: joining ? 0.5 : 1,
                  cursor: joining ? 'not-allowed' : 'pointer'
                }}
                onClick={handleCreate}
                disabled={joining}
              >
                {joining ? 'Opening Sanctum...' : 'Create New Sanctum'}
              </button>

              <div style={S.dividerLine}>— or join existing —</div>

              <div style={S.field}>
                <label style={S.label}>Invite code</label>
                <input
                  style={S.input}
                  placeholder="ABCD1234:base64key..."
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !joining && handleJoin()}
                  spellCheck={false}
                />
              </div>
              <button
                style={{
                  ...S.btnSecondary,
                  opacity: joining ? 0.5 : 1,
                  cursor: joining ? 'not-allowed' : 'pointer'
                }}
                onClick={handleJoin}
                disabled={joining}
              >
                {joining ? 'Connecting...' : 'Enter Sanctum'}
              </button>

              {lobbyError && <div style={S.errorMsg}>{lobbyError}</div>}

              <div
                style={{
                  marginTop: 16,
                  paddingTop: 12,
                  borderTop: '1px solid var(--color-border-subtle)',
                  fontSize: 11,
                  color: 'var(--color-text-muted)'
                }}
              >
                Connected via Tor · Server: {onionAddr.slice(0, 16)}…
              </div>
            </div>
          </div>
        )}

        {/* ── Phase: chat ── */}
        {phase === 'chat' && (
          <div style={S.chatLayout}>
            {/* Sidebar */}
            <div style={S.chatSidebar}>
              <div style={S.sideSection}>
                <div style={S.sideLabel}>YOUR HANDLE</div>
                <div style={S.sideValue}>{myHandle}</div>
              </div>

              <div style={S.sideSection}>
                <div style={S.sideLabel}>ROOM</div>
                <div style={{ ...S.sideValue, letterSpacing: 2, fontSize: 13 }}>{roomCode}</div>
                <div style={S.connectionStatus} data-state={connectionState}>
                  <span
                    style={{
                      ...S.connectionDot,
                      background:
                        connectionState === 'connected'
                          ? '#39d98a'
                          : connectionState === 'offline'
                            ? '#ff4466'
                            : '#ffb020'
                    }}
                  />
                  {connectionState === 'connected'
                    ? 'Connected'
                    : connectionState === 'reconnecting'
                      ? 'Reconnecting…'
                      : connectionState === 'connecting'
                        ? 'Connecting…'
                        : 'Offline'}
                </div>
              </div>

              <div style={S.sideSection}>
                <div style={S.sideLabel}>INVITE CODE</div>
                <div
                  style={{
                    fontSize: 10,
                    color: 'var(--color-text-muted)',
                    wordBreak: 'break-all',
                    marginBottom: 6,
                    lineHeight: 1.5,
                    maxHeight: 50,
                    overflow: 'hidden'
                  }}
                >
                  {inviteCode}
                </div>
                <button style={S.btnSmall} onClick={copyInvite}>
                  {copyLabel}
                </button>
              </div>

              <div style={S.sideSection}>
                <div style={S.sideLabel}>PARTICIPANTS ({participants.length})</div>
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                    maxHeight: 120,
                    overflowY: 'auto'
                  }}
                >
                  {participants.map((h) => (
                    <div
                      key={h}
                      style={{
                        fontSize: 12,
                        color:
                          h === myHandle ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                        padding: '2px 0'
                      }}
                    >
                      {h === myHandle ? '▶ ' : '  '}
                      {h}
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ marginTop: 'auto', paddingTop: 12 }}>
                <div style={{ fontSize: 10, color: 'var(--color-text-muted)', marginBottom: 8 }}>
                  Via Tor · E2E encrypted
                </div>
                <button style={S.btnDanger} onClick={panic}>
                  Back to rooms
                </button>
              </div>
            </div>

            {/* Messages */}
            <div style={S.chatMain}>
              {dragActive && (
                <div className="darkroom-drop-target">
                  <strong>Drop to send securely</strong>
                  <span>Images up to 1.5 MB or web links</span>
                </div>
              )}
              <div style={S.messageList}>
                <MessageHistory messages={messages} />
                <div ref={msgEndRef} />
              </div>

              {dropError && (
                <div className="darkroom-drop-error" role="alert">
                  {dropError}
                  <button onClick={() => setDropError('')} aria-label="Dismiss">
                    ×
                  </button>
                </div>
              )}

              <div style={S.inputRow}>
                <input
                  ref={composerRef}
                  style={S.msgInput}
                  placeholder={
                    connectionState === 'connected'
                      ? 'Message (encrypted before sending)...'
                      : 'Message will be queued until reconnected...'
                  }
                  value={msgText}
                  onChange={(e) => setMsgText(e.target.value)}
                  onFocus={() => {
                    composerFocusLockedRef.current = true
                  }}
                  onBlur={() => {
                    if (!composerFocusLockedRef.current) return
                    window.setTimeout(() => {
                      if (!composerFocusLockedRef.current || phase !== 'chat') return
                      window.api.darkroomFocusUI()
                      composerRef.current?.focus({ preventScroll: true })
                    }, 0)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      sendMessage()
                    }
                  }}
                  maxLength={2000}
                  spellCheck={false}
                />
                <button style={S.sendBtn} onClick={sendMessage}>
                  Send
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ── Styles ────────────────────────────────────────────────────────────────────
const S: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed',
    top: 96,
    right: 0,
    bottom: 0,
    width: 'min(620px, 46vw)',
    zIndex: 200,
    display: 'flex',
    flexDirection: 'column',
    pointerEvents: 'all',
    background: 'transparent'
  },
  panel: {
    width: '100%',
    height: '100%',
    background: 'rgba(8, 12, 28, 0.96)',
    borderLeft: '1px solid rgba(96, 165, 250, 0.22)',
    borderTop: 'none',
    borderRight: 'none',
    borderBottom: 'none',
    borderRadius: 0,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    boxShadow: '-16px 0 44px rgba(0, 0, 0, 0.65), 0 0 24px rgba(37, 99, 235, 0.15)',
    backdropFilter: 'blur(32px) saturate(160%)',
    position: 'relative',
    pointerEvents: 'all'
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '14px 20px',
    borderBottom: '1px solid rgba(96, 165, 250, 0.14)',
    background: 'rgba(11, 17, 38, 0.92)',
    flexShrink: 0
  },
  headerIcon: {
    fontSize: 16,
    color: '#f5b942'
  },
  headerTitle: {
    fontSize: 13.5,
    fontWeight: 800,
    letterSpacing: 2,
    color: '#f8fafc',
    fontFamily: "'SF Mono', monospace"
  },
  headerBadge: {
    fontSize: 9.5,
    color: '#93c5fd',
    letterSpacing: 1.2,
    fontFamily: "'SF Mono', monospace",
    padding: '3px 8px',
    borderRadius: 6,
    background: 'rgba(56, 189, 248, 0.1)',
    border: '1px solid rgba(56, 189, 248, 0.2)'
  },
  closeBtn: {
    background: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.14)',
    color: '#cbd5e1',
    cursor: 'pointer',
    fontSize: 14,
    width: 32,
    height: 32,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    transition: 'all 0.2s ease'
  },
  centered: {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28
  },
  setupBox: {
    width: 380,
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
    background: 'rgba(12, 19, 44, 0.7)',
    border: '1px solid rgba(96, 165, 250, 0.16)',
    padding: 24,
    borderRadius: 16,
    boxShadow: '0 16px 40px rgba(0, 0, 0, 0.35)'
  },
  setupTitle: {
    fontSize: 14,
    fontWeight: 800,
    letterSpacing: 2,
    color: '#f5b942',
    fontFamily: "'SF Mono', monospace",
    textAlign: 'center'
  },
  setupDesc: {
    fontSize: 12,
    color: '#94a3b8',
    lineHeight: 1.5,
    textAlign: 'center'
  },
  torIcon: {
    fontSize: 32,
    color: '#f5b942',
    textAlign: 'center'
  },
  progressTrack: {
    height: 6,
    background: 'rgba(15, 23, 50, 0.8)',
    border: '1px solid rgba(96, 165, 250, 0.2)',
    borderRadius: 9999,
    overflow: 'hidden',
    marginTop: 8
  },
  progressFill: {
    height: '100%',
    background: 'linear-gradient(90deg, #f5b942, #38bdf8)',
    borderRadius: 9999,
    transition: 'width 0.4s ease',
    boxShadow: '0 0 12px rgba(245, 185, 66, 0.5)'
  },
  field: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6
  },
  label: {
    fontSize: 10.5,
    color: '#94a3b8',
    letterSpacing: 1.2,
    fontFamily: "'SF Mono', monospace"
  },
  savedRooms: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    padding: 10,
    maxHeight: 180,
    overflowY: 'auto',
    background: 'rgba(9, 14, 32, 0.8)',
    border: '1px solid rgba(96, 165, 250, 0.12)',
    borderRadius: 10
  },
  savedRoomButton: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    width: '100%',
    padding: '9px 12px',
    border: '1px solid rgba(96, 165, 250, 0.12)',
    borderRadius: 8,
    background: 'rgba(15, 23, 52, 0.7)',
    color: '#f8fafc',
    cursor: 'pointer',
    fontFamily: "'SF Mono', monospace",
    textAlign: 'left',
    transition: 'all 0.2s ease'
  },
  retentionNote: {
    color: '#64748b',
    fontSize: 10,
    paddingTop: 2,
    textAlign: 'center'
  },
  input: {
    background: 'rgba(9, 14, 32, 0.8)',
    border: '1px solid rgba(96, 165, 250, 0.18)',
    borderRadius: 9,
    color: '#f8fafc',
    padding: '10px 12px',
    fontSize: 13,
    fontFamily: "'SF Mono', monospace",
    outline: 'none',
    width: '100%',
    boxSizing: 'border-box'
  },
  btnPrimary: {
    background: 'linear-gradient(135deg, #ffd369 0%, #f5b942 50%, #e59819 100%)',
    border: 'none',
    borderRadius: 9,
    color: '#060913',
    padding: '11px 16px',
    fontSize: 13,
    fontWeight: 700,
    cursor: 'pointer',
    width: '100%',
    boxShadow: '0 0 16px rgba(245, 185, 66, 0.35)',
    transition: 'all 0.2s ease'
  },
  btnSecondary: {
    background: 'rgba(15, 23, 52, 0.7)',
    border: '1px solid rgba(96, 165, 250, 0.24)',
    borderRadius: 9,
    color: '#f8fafc',
    padding: '11px 16px',
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
    width: '100%',
    transition: 'all 0.2s ease'
  },
  btnSmall: {
    background: 'rgba(15, 23, 52, 0.6)',
    border: '1px solid rgba(96, 165, 250, 0.16)',
    borderRadius: 6,
    color: '#93c5fd',
    padding: '5px 12px',
    fontSize: 11,
    cursor: 'pointer',
    fontFamily: "'SF Mono', monospace"
  },
  btnDanger: {
    background: 'rgba(239, 68, 68, 0.1)',
    border: '1px solid rgba(239, 68, 68, 0.3)',
    borderRadius: 8,
    color: '#f87171',
    padding: '8px 14px',
    fontSize: 11.5,
    cursor: 'pointer',
    width: '100%',
    fontFamily: "'SF Mono', monospace",
    letterSpacing: 1
  },
  dividerLine: {
    fontSize: 11,
    color: '#64748b',
    textAlign: 'center',
    margin: '4px 0'
  },
  errorMsg: {
    fontSize: 12,
    color: '#f87171',
    padding: '8px 12px',
    border: '1px solid rgba(239, 68, 68, 0.4)',
    borderRadius: 8,
    background: 'rgba(239, 68, 68, 0.1)'
  },

  // Chat layout
  chatLayout: {
    flex: 1,
    display: 'flex',
    overflow: 'hidden'
  },
  chatSidebar: {
    width: 200,
    borderRight: '1px solid rgba(96, 165, 250, 0.14)',
    background: 'rgba(9, 14, 32, 0.6)',
    padding: 16,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    flexShrink: 0
  },
  sideSection: {
    marginBottom: 16,
    paddingBottom: 16,
    borderBottom: '1px solid rgba(96, 165, 250, 0.1)'
  },
  sideLabel: {
    fontSize: 10,
    color: '#64748b',
    letterSpacing: 1.2,
    fontFamily: "'SF Mono', monospace",
    marginBottom: 6
  },
  sideValue: {
    fontSize: 12,
    color: '#f5b942',
    fontFamily: "'SF Mono', monospace",
    wordBreak: 'break-all',
    fontWeight: 600
  },
  connectionStatus: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    marginTop: 7,
    color: '#94a3b8',
    fontSize: 10.5,
    fontFamily: "'SF Mono', monospace"
  },
  connectionDot: {
    width: 7,
    height: 7,
    borderRadius: '50%',
    boxShadow: '0 0 8px currentColor'
  },
  chatMain: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden'
  },
  messageList: {
    flex: 1,
    overflowY: 'auto',
    padding: '14px 16px',
    display: 'flex',
    flexDirection: 'column',
    gap: 8
  },
  sysMsg: {
    textAlign: 'center',
    fontSize: 11,
    color: 'var(--color-text-muted)',
    fontFamily: 'monospace',
    padding: '3px 0'
  },
  ownMsg: {
    alignSelf: 'flex-end',
    maxWidth: '78%',
    padding: '8px 12px',
    background: 'var(--color-accent-subtle, rgba(100,200,255,0.08))',
    borderRadius: '12px 12px 2px 12px',
    border: '1px solid var(--color-accent-muted, rgba(100,200,255,0.2))'
  },
  otherMsg: {
    alignSelf: 'flex-start',
    maxWidth: '78%',
    padding: '8px 12px',
    background: 'var(--color-bg-tertiary, #1e1e24)',
    borderRadius: '12px 12px 12px 2px',
    border: '1px solid var(--color-border-subtle)'
  },
  msgHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 4
  },
  msgBody: {
    fontSize: 13,
    color: 'var(--color-text-primary)',
    lineHeight: 1.5,
    wordBreak: 'break-word',
    whiteSpace: 'pre-wrap'
  },
  inputRow: {
    display: 'flex',
    borderTop: '1px solid var(--color-border-subtle)',
    flexShrink: 0
  },
  msgInput: {
    flex: 1,
    background: 'transparent',
    border: 'none',
    outline: 'none',
    padding: '13px 16px',
    fontSize: 13,
    color: 'var(--color-text-primary)',
    fontFamily: 'inherit'
  },
  sendBtn: {
    background: 'var(--color-accent)',
    border: 'none',
    color: '#000',
    padding: '13px 20px',
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
    flexShrink: 0
  }
}
