import http from 'node:http'
import { Readable, Transform } from 'node:stream'
import { createUnzip } from 'node:zlib'
import { GhostHandshake } from './GhostHandshake'
import { publicHttpsUrl } from '../../../shared/security'

export function redirectRequest(current: URL, location: string, status: number, init: RequestInit): { url: URL; init: RequestInit } {
  const url = publicHttpsUrl(new URL(location, current).href)
  const headers = new Headers(init.headers)
  if (url.origin !== current.origin) {
    for (const key of ['authorization', 'cookie', 'proxy-authorization', 'origin', 'referer']) headers.delete(key)
  }
  let method = (init.method || 'GET').toUpperCase()
  let body = init.body
  if ((status === 303 && method !== 'HEAD') || ([301, 302].includes(status) && method === 'POST')) {
    method = 'GET'; body = undefined
    headers.delete('content-length'); headers.delete('content-type')
  }
  return { url, init: { ...init, method, body, headers } }
}

/** Authenticated HTTPS transport. Each redirect is revalidated before connecting. */
export class GhostEngine {
  static async fetch(raw: string, init: RequestInit = {}, redirectCount = 0): Promise<Response> {
    const url = publicHttpsUrl(raw)
    if (redirectCount >= 10) throw new Error('Too many redirects')
    init.signal?.throwIfAborted()
    const socket = await GhostHandshake.establishTrustedConnection(url.hostname, Number(url.port || 443))
    if (init.signal?.aborted) { socket.destroy(); init.signal.throwIfAborted() }
    return new Promise((resolve, reject) => {
      const headers = new Headers(init.headers)
      for (const key of ['host', 'connection', 'proxy-authorization', 'transfer-encoding', 'upgrade']) headers.delete(key)
      headers.set('host', url.host)
      headers.set('accept-encoding', 'identity')
      const agent = new http.Agent({ keepAlive: false })
      agent.createConnection = () => socket
      const request = http.request({ agent, method: init.method || 'GET', path: url.pathname + url.search,
        headers: Object.fromEntries(headers), setHost: false }, response => {
        const status = response.statusCode || 502
        if ([301, 302, 303, 307, 308].includes(status) && response.headers.location && init.redirect !== 'manual') {
          response.destroy()
          if (init.redirect === 'error') { reject(new Error('Redirect rejected')); return }
          try {
            const next = redirectRequest(url, response.headers.location, status, init)
            void GhostEngine.fetch(next.url.href, next.init, redirectCount + 1).then(resolve, reject)
          } catch (err) { reject(err) }
          return
        }
        const outputHeaders = new Headers()
        for (const [key, value] of Object.entries(response.headers)) {
          if (value && !['connection', 'transfer-encoding', 'set-cookie'].includes(key))
            outputHeaders.set(key, Array.isArray(value) ? value.join(', ') : value)
        }
        if (init.method === 'HEAD' || [204, 205, 304].includes(status)) {
          response.destroy(); resolve(new Response(null, { status, headers: outputHeaders })); return
        }
        let source: Readable = response
        if (/^(gzip|deflate)$/.test(outputHeaders.get('content-encoding') || '')) {
          source = response.pipe(createUnzip())
          outputHeaders.delete('content-encoding'); outputHeaders.delete('content-length')
        }
        let size = 0
        const limited = new Transform({ transform(chunk, _encoding, callback) {
          size += chunk.length
          callback(size > 256 * 1024 * 1024 ? new Error('Response exceeds size limit') : null, chunk)
        } })
        response.on('error', err => limited.destroy(err))
        source.on('error', err => limited.destroy(err))
        limited.on('close', () => { response.destroy(); socket.destroy() })
        source.pipe(limited)
        resolve(new Response(Readable.toWeb(limited) as ReadableStream<Uint8Array>, { status, headers: outputHeaders }))
      })
      const abort = () => request.destroy(new Error('Request aborted'))
      init.signal?.addEventListener('abort', abort, { once: true })
      const deadline = setTimeout(() => request.destroy(new Error('Request deadline exceeded')), 120_000)
      socket.once('close', () => {
        clearTimeout(deadline); init.signal?.removeEventListener('abort', abort); agent.destroy()
      })
      request.setTimeout(30_000, () => request.destroy(new Error('Request idle timeout')))
      request.on('error', err => { socket.destroy(); reject(err) })
      if (init.body != null) {
        if (typeof init.body !== 'string' && !Buffer.isBuffer(init.body) && !(init.body instanceof Uint8Array)) {
          request.destroy(new Error('Unsupported request body')); return
        }
        request.write(init.body)
      }
      request.end()
    })
  }
}
