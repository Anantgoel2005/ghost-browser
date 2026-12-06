import { Reader } from '@maxmind/geoip2-node'
import fs from 'fs'
import path from 'path'
import { app } from 'electron'

export interface GeoResult {
  ip: string
  region: string
  country: string
  countryCode: string
  city: string
  isp: string
  asn: string
  cdn: string
}

// Maps known CDN/cloud ASNs to friendly names
const CDN_ASN_MAP: Record<string, string> = {
  AS13335: 'Cloudflare',
  AS209242: 'Cloudflare',
  AS16509: 'Amazon CloudFront',
  AS14618: 'Amazon CloudFront',
  AS20940: 'Akamai',
  AS16625: 'Akamai',
  AS54113: 'Fastly',
  AS15169: 'Google CDN',
  AS396982: 'Google Cloud',
  AS8075: 'Microsoft Azure CDN',
  AS8068: 'Microsoft Azure CDN',
  AS60068: 'CDN77',
  AS46489: 'Twitch/Amazon',
  AS32934: 'Meta/Facebook',
  AS63293: 'Meta/Facebook',
  AS2906: 'Netflix',
  AS55095: 'StackPath CDN'
}

function asnToCdn(asField: string): string {
  const match = asField.match(/^(AS\d+)/)
  if (!match) return ''
  return CDN_ASN_MAP[match[1]] || ''
}

const EMPTY: GeoResult = {
  ip: '',
  region: 'Unknown',
  country: 'Unknown',
  countryCode: '',
  city: 'Unknown',
  isp: 'Unknown',
  asn: '',
  cdn: ''
}

export class IpGeolocationService {
  private cityReader: Reader | null = null
  private asnReader: Reader | null = null
  private hasLocalDb = false
  private remoteCache = new Map<string, GeoResult>()

  constructor() {
    this.init()
  }

  private init() {
    try {
      const dataPath = path.join(app.getPath('userData'), 'databases')
      const cityDbPath = path.join(dataPath, 'GeoLite2-City.mmdb')
      const asnDbPath = path.join(dataPath, 'GeoLite2-ASN.mmdb')

      if (fs.existsSync(cityDbPath))
        this.cityReader = Reader.openBuffer(fs.readFileSync(cityDbPath))
      if (fs.existsSync(asnDbPath)) this.asnReader = Reader.openBuffer(fs.readFileSync(asnDbPath))

      this.hasLocalDb = !!(this.cityReader || this.asnReader)
    } catch (e) {
      console.error('[IpGeolocationService] Init failed:', e)
    }
  }

  // Synchronous local-only lookup (used when MaxMind DBs are present)
  public lookupIp(ipAddress: string): GeoResult {
    const result: GeoResult = { ...EMPTY, ip: ipAddress }
    if (!ipAddress) return result

    try {
      if (this.cityReader) {
        // @ts-ignore
        const r = this.cityReader.city(ipAddress)
        result.region = r.subdivisions?.[0]?.names?.en || 'Unknown'
        result.country = r.country?.names?.en || 'Unknown'
        result.countryCode = r.country?.isoCode || ''
        result.city = r.city?.names?.en || 'Unknown'
      }
      if (this.asnReader) {
        // @ts-ignore
        const r = this.asnReader.asn(ipAddress)
        const asnStr = r.autonomousSystemNumber ? `AS${r.autonomousSystemNumber}` : ''
        result.isp = r.autonomousSystemOrganization || 'Unknown'
        result.asn = asnStr
        result.cdn = asnToCdn(asnStr + ' ' + (r.autonomousSystemOrganization || ''))
      }
    } catch {}

    return result
  }

  // Local DB lookup only — external HTTP geo APIs disabled to preserve anonymity
  public async lookupIpFull(ipAddress: string): Promise<GeoResult> {
    if (!ipAddress) return { ...EMPTY }
    if (ipAddress.includes(':')) return { ...EMPTY, ip: ipAddress }
    if (this.remoteCache.has(ipAddress)) return this.remoteCache.get(ipAddress)!
    if (this.hasLocalDb) {
      const res = this.lookupIp(ipAddress)
      this.remoteCache.set(ipAddress, res)
      return res
    }
    return { ...EMPTY, ip: ipAddress }
  }

  // Disabled outbound user IP / location probing to preserve anonymity
  public async fetchUserGeo(): Promise<GeoResult> {
    return { ...EMPTY }
  }
}

export const ipGeolocationService = new IpGeolocationService()
