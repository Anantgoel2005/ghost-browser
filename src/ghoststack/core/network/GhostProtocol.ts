import { protocol } from 'electron'
import http from 'node:http'
import crypto from 'node:crypto'
import { Readable } from 'node:stream'
import { GhostEngine } from './GhostEngine'
import { Web3Resolver } from '../../dns/Web3Resolver'
import { publicHttpsUrl } from '../../../shared/security'

const web3 = new Web3Resolver()
let relayServer: http.Server | null = null
let localRelayPort = 0
const contexts = new Map<string, { origin: string; source: string; expires: number }>()
const contextKeys = new Map<string, string>()
export function getRelayPort(): number { return localRelayPort }
export function clearRelayContexts(): void { contexts.clear(); contextKeys.clear() }

function contextFor(source: string): string {
  const page = publicHttpsUrl(source.replace(/^ghost:/, 'https:'))
  const origin = `ghost://${page.host}`
  const existing = contextKeys.get(origin)
  if (existing && (contexts.get(existing)?.expires || 0) > Date.now()) return existing
  if (contexts.size >= 512) {
    const oldest = contexts.keys().next().value
    if (oldest) { contextKeys.delete(contexts.get(oldest)!.origin); contexts.delete(oldest) }
  }
  const token = crypto.randomBytes(32).toString('hex')
  contexts.set(token, { origin, source: page.origin, expires: Date.now() + 30 * 60_000 })
  contextKeys.set(origin, token)
  return token
}

export function relayUrlFor(target: string, source: string): string {
  publicHttpsUrl(target)
  return `http://127.0.0.1:${localRelayPort}/r/${contextFor(source)}?u=${encodeURIComponent(target)}`
}

async function readLimited(body: ReadableStream<Uint8Array> | null, limit = 8 * 1024 * 1024): Promise<Buffer> {
  if (!body) return Buffer.alloc(0)
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) throw new Error('Body exceeds size limit')
      chunks.push(value)
    }
    return Buffer.concat(chunks)
  } catch (err) { await reader.cancel().catch(() => {}); throw err }
  finally { reader.releaseLock() }
}

async function gateway(raw: string): Promise<string> {
  const url = publicHttpsUrl(raw)
  if (!url.hostname.endsWith('.eth')) return url.href
  const resolved = await web3.resolve(url.hostname)
  if (!resolved || !/^(ipfs|ipns):\/\/[a-zA-Z0-9]+$/.test(resolved)) throw new Error('Unsupported Web3 target')
  const [kind, id] = resolved.split('://')
  return `https://dweb.link/${kind}/${id}${url.pathname}${url.search}`
}

async function handleRelay(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const controller = new AbortController()
  res.on('close', () => controller.abort())
  try {
    const request = new URL(req.url || '/', 'http://127.0.0.1')
    const token = request.pathname.match(/^\/r\/([a-f0-9]{64})$/)?.[1]
    const context = token ? contexts.get(token) : undefined
    if (!context || context.expires <= Date.now() || (req.headers.origin && req.headers.origin !== context.origin)) {
      res.writeHead(403).end('Invalid relay context'); return
    }
    const target = publicHttpsUrl(request.searchParams.get('u') || '')
    const method = req.method || 'GET'
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && target.origin !== context.source) {
      res.writeHead(403).end('Cross-origin mutations are not permitted'); return
    }
    res.setHeader('Access-Control-Allow-Origin', context.origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Cache-Control', 'no-store')
    if (method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, PATCH, DELETE')
      res.setHeader('Access-Control-Allow-Headers', 'content-type, range, if-range')
      res.writeHead(204).end(); return
    }
    const headers = new Headers()
    // The anonymous relay never imports native HTTPS session credentials.
    for (const key of ['accept', 'accept-language', 'content-type', 'range', 'if-range', 'user-agent']) {
      const value = req.headers[key]
      if (typeof value === 'string') headers.set(key, value)
    }
    headers.set('referer', context.source + '/')
    if (!['GET', 'HEAD'].includes(method)) headers.set('origin', context.source)
    let body: Buffer | undefined
    if (!['GET', 'HEAD'].includes(method)) {
      const chunks: Buffer[] = []; let length = 0
      for await (const chunk of req) {
        length += chunk.length
        if (length > 8 * 1024 * 1024) { res.writeHead(413).end(); return }
        chunks.push(chunk)
      }
      body = Buffer.concat(chunks)
    }
    const response = await GhostEngine.fetch(await gateway(target.href), { method, headers, body: body as BodyInit | undefined, signal: controller.signal })
    if (target.origin !== context.source && req.headers['sec-fetch-mode'] === 'cors') {
      const allowed = response.headers.get('access-control-allow-origin')
      if (allowed !== '*' && allowed !== context.source) {
        await response.body?.cancel(); res.writeHead(403).end('Upstream CORS denied'); return
      }
    }
    for (const key of ['content-type', 'content-range', 'accept-ranges', 'content-encoding', 'content-length',
      'content-security-policy', 'x-content-type-options']) {
      const value = response.headers.get(key)
      if (value) res.setHeader(key, value)
    }
    res.writeHead(response.status)
    if (!response.body || method === 'HEAD') { await response.body?.cancel(); res.end(); return }
    const stream = Readable.fromWeb(response.body as import('stream/web').ReadableStream)
    stream.on('error', () => res.destroy())
    res.on('close', () => stream.destroy())
    stream.pipe(res)
  } catch (err) {
    console.error('[GhostProtocol] Relay request failed:', err)
    if (res.headersSent) res.destroy()
    else res.writeHead(502, { 'Cache-Control': 'no-store' }).end('Relay request failed')
  }
}

export async function initializeGhostProtocol(): Promise<void> {
  if (relayServer) return
  relayServer = http.createServer((req, res) => { void handleRelay(req, res) })
  relayServer.requestTimeout = 30_000
  relayServer.headersTimeout = 10_000
  await new Promise<void>((resolve, reject) => {
    relayServer!.once('error', reject)
    relayServer!.listen(0, '127.0.0.1', () => {
      localRelayPort = (relayServer!.address() as { port: number }).port
      resolve()
    })
  })
  protocol.handle('ghost', async request => {
    try {
      const target = publicHttpsUrl(request.url.replace(/^ghost:/, 'https:'))
      const response = await GhostEngine.fetch(await gateway(target.href), {
        method: request.method, signal: request.signal,
        body: ['GET', 'HEAD'].includes(request.method) ? undefined : await readLimited(request.body) as unknown as BodyInit
      })
      const headers = new Headers(response.headers)
      headers.delete('set-cookie')
      headers.set('cache-control', 'no-store')
      if (!(headers.get('content-type') || '').includes('text/html')) return new Response(response.body, { status: response.status, headers })
      const html = (await readLimited(response.body)).toString('utf8')
      const prefix = relayUrlFor(target.href, request.url).split('?u=')[0] + '?u='
      const injector = `<script>(function(){const base=${JSON.stringify(prefix)};const original=window.fetch;window.fetch=function(input,options){if(typeof input==='string'){const u=new URL(input,${JSON.stringify(target.href)});if(u.protocol==='https:')input=base+encodeURIComponent(u.href);}return original.call(this,input,options);};})();</script>`
      // Preserve upstream CSP, Trusted Types and SRI. A site policy may deliberately block injection.
      const output = html.replace(/<head(?:\s[^>]*)?>/i, match => match + injector)
      headers.delete('content-length'); headers.delete('content-encoding')
      return new Response(output, { status: response.status, headers })
    } catch {
      return new Response('<h1>Connection failed</h1><p>The anonymous relay could not establish a verified HTTPS connection.</p>', {
        status: 502, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
      })
    }
  })
}

export function stopGhostProtocol(): void {
  clearRelayContexts()
  relayServer?.closeAllConnections()
  relayServer?.close()
  relayServer = null
  localRelayPort = 0
}
