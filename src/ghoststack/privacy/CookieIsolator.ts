import { session, webContents, type Session } from 'electron'
import { sameSite } from './SiteCookies'
import { readSettings, writeSettings } from '../../main/settingsStore'

export class CookieIsolator {
  private allowlist = new Set<string>()
  constructor() {
    const saved = readSettings('cookie-allowlist')
    if (Array.isArray(saved)) for (const host of saved) if (typeof host === 'string') this.allowlist.add(host)
  }
  apply(): void {}
  applyToSession(_ses: Session): void {}
  private isThirdParty(details: any): boolean {
    if (details.resourceType === 'mainFrame') return false
    try {
      const target = new URL(details.url)
      if (this.allowlist.has(target.hostname)) return false
      const top = webContents.fromId(details.webContentsId)?.getURL() ||
        details.referrer || details.requestHeaders?.Referer || details.requestHeaders?.referer
      // An absent initiator is not proof that a same-site response is third party.
      return !!top && !sameSite(top, details.url)
    } catch { return false }
  }
  handleBeforeSendHeaders(details: any): { requestHeaders: any } | null {
    if (!this.isThirdParty(details)) return null
    const headers = { ...details.requestHeaders }
    for (const key of Object.keys(headers)) if (key.toLowerCase() === 'cookie') delete headers[key]
    return { requestHeaders: headers }
  }
  handleHeadersReceived(details: any): { responseHeaders: any } | null {
    if (!this.isThirdParty(details) || !details.responseHeaders) return null
    const headers = { ...details.responseHeaders }
    for (const key of Object.keys(headers)) if (key.toLowerCase() === 'set-cookie') delete headers[key]
    return { responseHeaders: headers }
  }
  addToAllowlist(domain: string): void { this.allowlist.add(new URL('https://' + domain).hostname); this.save() }
  removeFromAllowlist(domain: string): void { this.allowlist.delete(domain); this.save() }
  isAllowlisted(domain: string): boolean { return this.allowlist.has(domain) }
  private save(): void { writeSettings('cookie-allowlist', [...this.allowlist]) }
  async clearSessionCookies(): Promise<void> {
    for (const cookie of await session.defaultSession.cookies.get({})) {
      if (!cookie.expirationDate) await session.defaultSession.cookies.remove(
        `${cookie.secure ? 'https' : 'http'}://${(cookie.domain || '').replace(/^\./, '')}${cookie.path}`, cookie.name)
    }
  }
  async clearAll(): Promise<void> { await session.defaultSession.clearStorageData() }
}
