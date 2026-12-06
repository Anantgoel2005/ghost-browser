import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { WebSocket, WebSocketServer } from 'ws'

const PORT = Number(process.env.PORT || 8080)
const HOST = process.env.HOST || '127.0.0.1'
const DATABASE_PATH = resolve(process.env.DARKROOM_DB_PATH || './data/darkroom.sqlite')
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000
const MAX_PAYLOAD_CHARS = 2_800_000
const MAX_HISTORY_BATCH = 1000
const MAX_ROOM_BYTES = 64 * 1024 * 1024
const MAX_TOTAL_BYTES = 512 * 1024 * 1024
const MAX_OUTBOUND = 4 * 1024 * 1024

mkdirSync(dirname(DATABASE_PATH), { recursive: true })
const db = new DatabaseSync(DATABASE_PATH)
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS rooms (
    code TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    last_active_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS envelopes (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    room_code TEXT NOT NULL,
    message_id TEXT NOT NULL,
    handle TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(room_code, message_id),
    FOREIGN KEY(room_code) REFERENCES rooms(code)
  );
  CREATE INDEX IF NOT EXISTS envelopes_room_seq ON envelopes(room_code, seq);
  CREATE INDEX IF NOT EXISTS envelopes_created_at ON envelopes(created_at);
`)

const touchRoom = db.prepare(`
  INSERT INTO rooms(code, created_at, last_active_at) VALUES (?, ?, ?)
  ON CONFLICT(code) DO UPDATE SET last_active_at = excluded.last_active_at
`)
const insertEnvelope = db.prepare(`
  INSERT OR IGNORE INTO envelopes(room_code, message_id, handle, payload, created_at)
  VALUES (?, ?, ?, ?, ?)
`)
const findEnvelope = db.prepare(`
  SELECT seq, handle, payload, created_at AS ts FROM envelopes
  WHERE room_code = ? AND message_id = ?
`)
const historyAfter = db.prepare(`
  SELECT seq, handle, payload, created_at AS ts FROM envelopes
  WHERE room_code = ? AND seq > ? ORDER BY seq ASC LIMIT ?
`)
const roomUsage = db.prepare('SELECT COALESCE(SUM(length(payload)), 0) AS bytes FROM envelopes WHERE room_code = ?')
const totalUsage = db.prepare('SELECT COALESCE(SUM(length(payload)), 0) AS bytes FROM envelopes')
const roomCount = db.prepare('SELECT COUNT(*) AS count FROM rooms')
const pruneEnvelopes = db.prepare(`DELETE FROM envelopes WHERE created_at <= ?`)

const rooms = new Map()
const server = createServer((request, response) => {
  if (request.url === '/health') {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ ok: true, retentionDays: 30 }))
    return
  }
  response.writeHead(404).end()
})
const wss = new WebSocketServer({ server, maxPayload: MAX_PAYLOAD_CHARS + 4096 })

function safeSend(socket, value) {
  if (socket.bufferedAmount > MAX_OUTBOUND) { socket.close(1008, 'Slow consumer'); return }
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value))
}

function participants(roomCode) {
  return [...(rooms.get(roomCode) || [])].map((client) => client.handle).filter(Boolean)
}

function broadcast(roomCode, value) {
  for (const client of rooms.get(roomCode) || []) safeSend(client.socket, value)
}

function broadcastParticipants(roomCode, message) {
  broadcast(roomCode, { type: 'system', msg: message, participants: participants(roomCode) })
}

function normalizeRoom(value) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  return /^[A-HJ-NP-Z2-9]{8}$/.test(code) ? code : ''
}

function normalizeHandle(value) {
  return typeof value === 'string' ? value.trim().slice(0, 20) : ''
}

function sendHistory(client, since) {
  const history = []; let bytes = 0
  for (const row of historyAfter.iterate(client.room, since, MAX_HISTORY_BATCH)) {
    if (history.length && bytes + row.payload.length > MAX_OUTBOUND) break
    history.push(row); bytes += row.payload.length
  }
  const cursor = history.length ? Number(history[history.length - 1].seq) : since
  const more = db.prepare('SELECT 1 FROM envelopes WHERE room_code = ? AND seq > ? LIMIT 1').get(client.room, cursor)
  safeSend(client.socket, { type: 'history', messages: history, cursor, hasMore: !!more })
}
function leave(client) {
  const previous = client.room
  if (!previous) return
  rooms.get(previous)?.delete(client)
  if (!rooms.get(previous)?.size) rooms.delete(previous)
  else broadcastParticipants(previous, client.handle + ' disconnected')
  client.room = ''
}

wss.on('connection', (socket) => {
  if (wss.clients.size > 64) { socket.close(1013, 'Server capacity'); return }
  const client = {
    socket,
    room: '',
    handle: '',
    messagesThisWindow: 0,
    windowStartedAt: Date.now(),
    lastActive: Date.now(),
    commands: 0
  }

  socket.on('message', (raw) => {
    try {
    client.lastActive = Date.now()
    if (Date.now() - client.windowStartedAt >= 60_000) { client.windowStartedAt = Date.now(); client.commands = 0; client.messagesThisWindow = 0 }
    if (++client.commands > 240) { socket.close(1008, 'Rate limit'); return }
    let message
    try {
      message = JSON.parse(raw.toString())
    } catch {
      safeSend(socket, { type: 'error', msg: 'Malformed message' })
      return
    }

    if (!message || typeof message !== 'object' || Array.isArray(message)) return
    if (message.type === 'history' && client.room) {
      sendHistory(client, Number.isSafeInteger(message.since) && message.since >= 0 ? message.since : 0)
      return
    }

    if (message.type === 'ping') {
      safeSend(socket, { type: 'pong', ts: Date.now() })
      return
    }

    if (message.type === 'join') {
      const roomCode = normalizeRoom(message.room)
      if (!roomCode) {
        safeSend(socket, { type: 'error', msg: 'Invalid room code' })
        return
      }
      if (rooms.get(roomCode)?.size >= 32 || Number(roomCount.get().count) >= 1000) {
        safeSend(socket, { type: 'error', msg: 'Room capacity reached' }); return
      }
      leave(client)
      const now = Date.now()
      client.room = roomCode
      client.handle =
        normalizeHandle(message.handle) || `ghost-${Math.random().toString(36).slice(2, 10)}`
      touchRoom.run(roomCode, now, now)
      if (!rooms.has(roomCode)) rooms.set(roomCode, new Set())
      rooms.get(roomCode).add(client)
      safeSend(socket, {
        type: 'joined',
        handle: client.handle,
        participants: participants(roomCode)
      })

      const since = Number.isSafeInteger(message.since) && message.since >= 0 ? message.since : 0
      sendHistory(client, since)
      broadcastParticipants(roomCode, `${client.handle} joined`)
      return
    }

    if (message.type !== 'message' || !client.room) return
    const now = Date.now()
    if (now - client.windowStartedAt >= 60_000) {
      client.windowStartedAt = now
      client.messagesThisWindow = 0
    }
    client.messagesThisWindow += 1
    if (client.messagesThisWindow > 120) {
      safeSend(socket, { type: 'error', msg: 'Message rate limit exceeded' })
      return
    }
    if (typeof message.payload !== 'string' || message.payload.length > MAX_PAYLOAD_CHARS) {
      safeSend(socket, { type: 'error', msg: 'Invalid or oversized payload' })
      return
    }

    if (Number(roomUsage.get(client.room).bytes) + message.payload.length > MAX_ROOM_BYTES ||
        Number(totalUsage.get().bytes) + message.payload.length > MAX_TOTAL_BYTES) {
      safeSend(socket, { type: 'error', msg: 'Storage quota reached' }); return
    }
    const messageId = createHash('sha256').update(message.payload).digest('hex')
    touchRoom.run(client.room, now, now)
    const result = insertEnvelope.run(client.room, messageId, client.handle, message.payload, now)
    const stored = findEnvelope.get(client.room, messageId)
    const envelope = {
      type: 'message',
      seq: Number(stored.seq),
      handle: stored.handle,
      payload: stored.payload,
      ts: Number(stored.ts)
    }
    if (Number(result.changes) > 0) broadcast(client.room, envelope)
    else safeSend(socket, envelope)
    } catch (err) { console.error('Message handling failed', err); safeSend(socket, { type: 'error', msg: 'Message could not be processed' }) }
  })

  socket.on('error', () => socket.terminate())
  socket.on('close', () => leave(client))
})

pruneEnvelopes.run(Date.now() - RETENTION_MS)
const heartbeatTimer = setInterval(() => {
  for (const socket of wss.clients) {
    socket.ping()
  }
}, 30_000)
heartbeatTimer.unref()
wss.on('connection', socket => {
  let alive = true
  socket.on('pong', () => { alive = true })
  const timer = setInterval(() => { if (!alive) socket.terminate(); alive = false }, 60_000)
  socket.on('close', () => clearInterval(timer))
})
const pruneTimer = setInterval(() => pruneEnvelopes.run(Date.now() - RETENTION_MS), 60 * 60 * 1000)
pruneTimer.unref()

server.listen(PORT, HOST, () => {
  console.log(`Ghost Dark Room server listening on ws://${HOST}:${PORT}`)
  console.log(`Encrypted envelope database: ${DATABASE_PATH}`)
})

function shutdown() {
  clearInterval(pruneTimer)
  clearInterval(heartbeatTimer)
  for (const socket of wss.clients) socket.close(1001, 'Server stopping')
  const deadline = setTimeout(() => { for (const socket of wss.clients) socket.terminate() }, 3000)
  deadline.unref()
  wss.close()
  server.close(() => {
    db.close()
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
