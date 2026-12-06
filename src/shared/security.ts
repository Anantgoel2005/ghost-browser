import { timingSafeEqual } from 'node:crypto'
import { isIP, BlockList } from 'node:net'

const denied = new BlockList()
for (const [ip, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]
] as const) denied.addSubnet(ip, prefix, 'ipv4')
for (const [ip, prefix] of [
  ['::', 128], ['::1', 128], ['::ffff:0:0', 96], ['64:ff9b::', 96],
  ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 32], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]
] as const) denied.addSubnet(ip, prefix, 'ipv6')

export function isPublicAddress(raw: string): boolean {
  const ip = raw.replace(/^\[|\]$/g, '')
  const family = isIP(ip)
  return family !== 0 && !denied.check(ip, family === 4 ? 'ipv4' : 'ipv6')
}

export function publicHttpsUrl(raw: string): URL {
  const url = new URL(raw)
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (url.protocol !== 'https:' || url.username || url.password ||
      host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
      (isIP(host) && !isPublicAddress(host))) throw new Error('Destination is not public HTTPS')
  return url
}

export function sameSecret(actual: string | undefined, expected: string): boolean {
  if (!actual || !expected) return false
  const a = Buffer.from(actual)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function booleanUpdates<T extends object>(current: T, updates: unknown): Partial<T> {
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) return {}
  return Object.fromEntries(Object.keys(current).filter(key =>
    typeof current[key as keyof T] === 'boolean' &&
    typeof (updates as Record<string, unknown>)[key] === 'boolean'
  ).map(key => [key, (updates as Record<string, unknown>)[key]])) as Partial<T>
}
