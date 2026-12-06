import { getDomain } from 'tldts'

export function sameSite(a: string, b: string): boolean {
  try {
    const left = new URL(a), right = new URL(b)
    return left.protocol === right.protocol &&
      (getDomain(left.hostname, { allowPrivateDomains: true }) || left.hostname) ===
      (getDomain(right.hostname, { allowPrivateDomains: true }) || right.hostname)
  } catch { return false }
}
