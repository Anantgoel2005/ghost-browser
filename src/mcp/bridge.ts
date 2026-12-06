/**
 * MCP Bridge Client — connects to the Ghost Browser Electron process
 * via WebSocket IPC to execute browser commands.
 */

import WebSocket from 'ws'
import fs from 'fs'
import path from 'path'
import os from 'os'

let ws: WebSocket | null = null
let requestId = 0
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()

/** Discover the port by reading the port file written by the Electron process. */
function discoverPort(): { port: number; token: string } {
  // Electron stores userData in platform-specific locations
  const possiblePaths = [
    // Windows: %APPDATA%/ghost-browser
    path.join(process.env.APPDATA || '', 'ghost-browser', 'mcp-bridge-port'),
    // macOS: ~/Library/Application Support/ghost-browser
    path.join(os.homedir(), 'Library', 'Application Support', 'ghost-browser', 'mcp-bridge-port'),
    // Linux: ~/.config/ghost-browser
    path.join(os.homedir(), '.config', 'ghost-browser', 'mcp-bridge-port')
  ]

  for (const p of possiblePaths.map(p => p.replace(/ghost-browser([/\\])mcp-bridge-port$/, 'chakravyuh$1mcp-bridge.json'))) {
    try {
      const content = fs.readFileSync(p, 'utf8').trim()
      const { port, token, version } = JSON.parse(content)
      if (version === 1 && Number.isInteger(port) && port > 0 && port < 65536 &&
          typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)) return { port, token }
    } catch {
      // Try next path
    }
  }

  throw new Error(
    'Ghost Browser is not running or MCP bridge is not started. ' +
      'Make sure Ghost Browser is open before starting the MCP server.'
  )
}

/** Connect to the Ghost Browser bridge. */
let connecting: Promise<void> | null = null
export async function connect(): Promise<void> {
  if (ws && ws.readyState === WebSocket.OPEN) return
  if (connecting) return connecting
  connecting = openConnection().finally(() => { connecting = null })
  return connecting
}

async function openConnection(): Promise<void> {

  const { port, token } = discoverPort()
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`, { headers: { Authorization: `Bearer ${token}` },
      handshakeTimeout: 5000, maxPayload: 16 * 1024 * 1024 })

    socket.on('open', () => {
      ws = socket
      console.error(`[MCP] Connected to Ghost Browser on port ${port}`)
      resolve()
    })

    socket.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString())
        const p = pending.get(msg.id)
        if (p) {
          pending.delete(msg.id)
          if (msg.error) {
            p.reject(new Error(msg.error))
          } else {
            p.resolve(msg.result)
          }
        }
      } catch (e) {
        console.error('[MCP] Failed to parse response:', e)
      }
    })

    socket.on('close', () => {
      ws = null
      // Reject all pending requests
      for (const [id, p] of pending) {
        p.reject(new Error('Connection closed'))
        pending.delete(id)
      }
    })

    socket.on('error', (err) => {
      reject(new Error(`Failed to connect to Ghost Browser: ${err.message}`))
    })
  })
}

/** Send a command to the Ghost Browser bridge and wait for the response. */
export async function send(method: string, params: Record<string, any> = {}): Promise<any> {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    await connect()
  }

  const id = ++requestId
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(`Request timed out: ${method}`))
    }, 30000)

    pending.set(id, {
      resolve: (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      reject: (e) => {
        clearTimeout(timer)
        reject(e)
      }
    })

    ws!.send(JSON.stringify({ id, method, params }))
  })
}

/** Disconnect from the bridge. */
export function disconnect(): void {
  if (ws) {
    ws.close()
    ws = null
  }
}
