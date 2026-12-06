/**
 * MCP Bridge — WebSocket server inside the Electron main process.
 *
 * The standalone MCP server process connects here and sends JSON-RPC-style
 * commands.  This bridge translates them into real TabManager /
 * GhostStackOrchestrator / webContents calls and sends the results back.
 *
 * Protocol:
 *   → { id, method, params }
 *   ← { id, result } | { id, error }
 */

import { WebSocketServer, WebSocket } from 'ws'
import { windowInstances, type WindowInstance } from './index'
import fs from 'fs'
import path from 'path'
import { app } from 'electron'
import crypto from 'node:crypto'
import { z } from 'zod'
import { sameSecret } from '../shared/security'

let wss: WebSocketServer | null = null
let bridgePort = 0
let bridgeToken = ''
const commandSchema = z.object({
  id: z.union([z.string().max(100), z.number().finite()]),
  method: z.string().max(100),
  params: z.record(z.string(), z.unknown()).optional()
})
const paramsSchema = z.object({
  tabId: z.string().max(100).optional(), url: z.string().max(8192).optional(),
  code: z.string().max(100_000).optional(), selector: z.string().max(4096).optional(),
  text: z.string().max(100_000).optional(), timeout: z.number().int().min(1).max(30_000).optional(),
  format: z.enum(['text', 'html']).optional(), settings: z.record(z.string(), z.unknown()).optional()
}).strict()

/** Port file so the MCP process knows where to connect. */
function portFilePath(): string {
  return path.join(app.getPath('userData'), 'mcp-bridge.json')
}

/** Get the active window instance (first one, or null). */
function getActiveInstance(): WindowInstance | null {
  return windowInstances.find(inst => inst.mainWindow.isFocused()) ?? windowInstances[0] ?? null
}

// ─── Command Handlers ────────────────────────────────────────────────────────

type Handler = (params: any) => Promise<any>

const handlers: Record<string, Handler> = {
  // ── Tab Management ──────────────────────────────────────────────────────

  'tabs.list': async () => {
    const inst = getActiveInstance()
    if (!inst) return { tabs: [], activeTabId: null }
    return inst.tabManager.getTabsState()
  },

  'tabs.create': async (params) => {
    const inst = getActiveInstance()
    if (!inst) throw new Error('No browser window open')
    const id = inst.tabManager.createTab(params.url || 'ghost://newtab')
    return { tabId: id }
  },

  'tabs.close': async (params) => {
    const inst = getActiveInstance()
    if (!inst) throw new Error('No browser window open')
    inst.tabManager.closeTab(params.tabId)
    return { success: true }
  },

  'tabs.switch': async (params) => {
    const inst = getActiveInstance()
    if (!inst) throw new Error('No browser window open')
    inst.tabManager.switchTab(params.tabId)
    return { success: true }
  },

  'tabs.navigate': async (params) => {
    const inst = getActiveInstance()
    if (!inst) throw new Error('No browser window open')
    const tabId = params.tabId || inst.tabManager.getTabsState().activeTabId
    if (!tabId) throw new Error('No active tab')
    inst.tabManager.navigateTo(tabId, params.url)
    return { success: true, tabId }
  },

  'tabs.back': async (params) => {
    const inst = getActiveInstance()
    if (!inst) throw new Error('No browser window open')
    const tabId = params.tabId || inst.tabManager.getTabsState().activeTabId
    if (!tabId) throw new Error('No active tab')
    inst.tabManager.goBack(tabId)
    return { success: true }
  },

  'tabs.forward': async (params) => {
    const inst = getActiveInstance()
    if (!inst) throw new Error('No browser window open')
    const tabId = params.tabId || inst.tabManager.getTabsState().activeTabId
    if (!tabId) throw new Error('No active tab')
    inst.tabManager.goForward(tabId)
    return { success: true }
  },

  'tabs.reload': async (params) => {
    const inst = getActiveInstance()
    if (!inst) throw new Error('No browser window open')
    const tabId = params.tabId || inst.tabManager.getTabsState().activeTabId
    if (!tabId) throw new Error('No active tab')
    inst.tabManager.reload(tabId)
    return { success: true }
  },

  // ── Page Interaction ────────────────────────────────────────────────────

  'page.getContent': async (params) => {
    const wc = resolveWebContents(params.tabId)
    const format = params.format || 'text'

    if (format === 'html') {
      const html = await wc.executeJavaScript('document.documentElement.outerHTML')
      return { content: html }
    }
    // Default: readable text
    const text = await wc.executeJavaScript(`
      (function() {
        const sel = window.getSelection();
        if (sel && sel.toString().length > 0) return sel.toString();
        return document.body.innerText;
      })()
    `)
    return { content: text }
  },

  'page.screenshot': async (params) => {
    const wc = resolveWebContents(params.tabId)
    const image = await wc.capturePage()
    if (image.isEmpty()) throw new Error('Captured image is empty')
    const png = image.toPNG()
    return { base64: png.toString('base64'), mimeType: 'image/png' }
  },

  'page.executeJs': async (params) => {
    const wc = resolveWebContents(params.tabId)
    const result = await wc.executeJavaScript(params.code)
    return { result: result !== undefined ? JSON.parse(JSON.stringify(result)) : null }
  },

  'page.click': async (params) => {
    const wc = resolveWebContents(params.tabId)
    await wc.executeJavaScript(`
      (function() {
        const el = document.querySelector(${JSON.stringify(params.selector)});
        if (!el) throw new Error('Element not found: ' + ${JSON.stringify(params.selector)});
        el.click();
        return true;
      })()
    `)
    return { success: true }
  },

  'page.type': async (params) => {
    const wc = resolveWebContents(params.tabId)
    await wc.executeJavaScript(`
      (function() {
        const el = document.querySelector(${JSON.stringify(params.selector)});
        if (!el) throw new Error('Element not found: ' + ${JSON.stringify(params.selector)});
        el.focus();
        el.value = ${JSON.stringify(params.text)};
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()
    `)
    return { success: true }
  },

  'page.waitFor': async (params) => {
    const wc = resolveWebContents(params.tabId)
    const timeout = params.timeout || 10000
    const found = await wc.executeJavaScript(`
      new Promise((resolve, reject) => {
        const sel = ${JSON.stringify(params.selector)};
        if (document.querySelector(sel)) { resolve(true); return; }
        const observer = new MutationObserver(() => {
          if (document.querySelector(sel)) {
            observer.disconnect();
            resolve(true);
          }
        });
        observer.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => {
          observer.disconnect();
          resolve(false);
        }, ${timeout});
      })
    `)
    return { found }
  },

  // ── GhostStack ──────────────────────────────────────────────────────────

  'ghoststack.getStatus': async () => {
    const inst = getActiveInstance()
    if (!inst) throw new Error('No browser window open')
    // The orchestrator registers its own IPC handler; reuse internal logic
    return inst.ghostStack.getStatus()
  },

  'ghoststack.getSettings': async () => {
    const inst = getActiveInstance()
    if (!inst) throw new Error('No browser window open')
    return inst.ghostStack.getSettings()
  },

  'ghoststack.updateSettings': async (params) => {
    const inst = getActiveInstance()
    if (!inst) throw new Error('No browser window open')
    inst.ghostStack.updateSettings(params.settings)
    return { success: true }
  },

  'ghoststack.getBlockingStats': async () => {
    const inst = getActiveInstance()
    if (!inst) throw new Error('No browser window open')
    return inst.ghostStack.getBlockingEngine().getStats()
  },

  'ghoststack.clearData': async () => {
    const inst = getActiveInstance()
    if (!inst) throw new Error('No browser window open')
    await inst.ghostStack.clearAllData()
    return { success: true }
  }
}

/** Resolve a webContents from an optional tabId (falls back to active tab). */
function resolveWebContents(tabId?: string): Electron.WebContents {
  const inst = getActiveInstance()
  if (!inst) throw new Error('No browser window open')

  const state = inst.tabManager.getTabsState()
  const id = tabId || state.activeTabId
  if (!id) throw new Error('No active tab')

  const tab = inst.tabManager.getTab(id)
  if (!tab) throw new Error(`Tab not found: ${id}`)
  if (tab.view.webContents.isDestroyed()) throw new Error(`Tab web contents destroyed: ${id}`)
  return tab.view.webContents
}

// ─── WebSocket Server ─────────────────────────────────────────────────────────

async function handleMessage(ws: WebSocket, raw: string): Promise<void> {
  let id: string | number | null = null
  try {
    const msg = commandSchema.parse(JSON.parse(raw))
    id = msg.id ?? null
    const handler = Object.hasOwn(handlers, msg.method) ? handlers[msg.method] : undefined
    if (!handler) {
      ws.send(JSON.stringify({ id, error: `Unknown method: ${msg.method}` }))
      return
    }
    const params = paramsSchema.parse(msg.params || {})
    for (const field of ({ 'tabs.navigate': ['url'], 'page.executeJs': ['code'],
      'page.click': ['selector'], 'page.type': ['selector', 'text'],
      'page.waitFor': ['selector'], 'ghoststack.updateSettings': ['settings'] } as Record<string, string[]>)[msg.method] ?? []) {
      if (params[field as keyof typeof params] === undefined) throw new Error('Missing parameter: ' + field)
    }
    const result = await handler(params)
    if (ws.readyState !== WebSocket.OPEN) return
    ws.send(JSON.stringify({ id, result }))
  } catch (err: any) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id, error: err.message || String(err) }))
  }
}

/**
 * Start the MCP bridge WebSocket server.
 * Returns the port it is listening on.
 */
export function startMcpBridge(): Promise<number> {
  if (wss) return Promise.resolve(bridgePort)
  bridgeToken = crypto.randomBytes(32).toString('hex')
  return new Promise((resolve, reject) => {
    // Use port 0 to let the OS assign a free port
    wss = new WebSocketServer({ host: '127.0.0.1', port: 0, maxPayload: 256 * 1024,
      verifyClient: ({ req }) => !req.headers.origin &&
        sameSecret(req.headers.authorization, `Bearer ${bridgeToken}`)
    }, () => {
      const addr = wss!.address()
      if (typeof addr === 'object' && addr) {
        bridgePort = addr.port
        // Write port to file so the MCP server process can discover it
        try {
          fs.writeFileSync(portFilePath(), JSON.stringify({ version: 1, port: bridgePort, token: bridgeToken }), { mode: 0o600 })
        } catch (e) {
          wss?.close()
          reject(e)
          return
        }
        console.log(`[MCP Bridge] Listening on ws://127.0.0.1:${bridgePort}`)
        resolve(bridgePort)
      } else {
        reject(new Error('Failed to bind MCP Bridge WebSocket'))
      }
    })

    wss.on('connection', (ws) => {
      let busy = false
      let requests = 0
      const timer = setInterval(() => { requests = 0 }, 60_000)
      console.log('[MCP Bridge] Client connected')
      ws.on('message', (data) => {
        if (busy || ++requests > 120) { ws.close(1008, 'Rate limit'); return }
        busy = true
        void handleMessage(ws, data.toString()).finally(() => { busy = false })
      })
      ws.on('close', () => {
        clearInterval(timer)
        console.log('[MCP Bridge] Client disconnected')
      })
    })

    wss.on('error', (err) => {
      console.error('[MCP Bridge] Server error:', err)
      reject(err)
    })
  })
}

/** Stop the MCP bridge. */
export function stopMcpBridge(): void {
  if (wss) {
    for (const client of wss.clients) client.terminate()
    wss.close()
    wss = null
  }
  bridgePort = 0
  bridgeToken = ''
  try {
    fs.unlinkSync(portFilePath())
  } catch {}
}

/** Get the current bridge port (0 if not started). */
export function getMcpBridgePort(): number {
  return bridgePort
}
