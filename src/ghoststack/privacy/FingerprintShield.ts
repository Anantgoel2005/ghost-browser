import { booleanUpdates } from '../../shared/security'
import { readSettings, writeSettings } from '../../main/settingsStore'
export type PrivacyLevel = 'standard' | 'strict' | 'maximum' | 'custom'
export interface FingerprintSettings {
  level: PrivacyLevel
  canvasSpoofing: boolean; webglSpoofing: boolean; audioSpoofing: boolean; fontSpoofing: boolean
  screenSpoofing: boolean; userAgentRotation: boolean; webrtcProtection: boolean
  batterySpoofing: boolean; hardwareSpoofing: boolean; timezoneSpoofing: boolean
  timezoneOverride: string | null
}
export interface FingerprintTestResult {
  uniquenessScore: number | null; exposedAPIs: string[]; protectedAPIs: string[]; recommendations: string[]
}
const defaults: FingerprintSettings = {
  level: 'standard', canvasSpoofing: false, webglSpoofing: false, audioSpoofing: false,
  fontSpoofing: false, screenSpoofing: false, userAgentRotation: false, webrtcProtection: true,
  batterySpoofing: false, hardwareSpoofing: false, timezoneSpoofing: false, timezoneOverride: null
}
/** No experimental spoofing is advertised before document-start/page-world verification exists. */
export class FingerprintShield {
  private settings: FingerprintSettings = { ...defaults }
  constructor() { this.updateSettings(readSettings('privacy') as Partial<FingerprintSettings>) }
  getSpoofScript(): string { return '' }
  getSettings(): FingerprintSettings { return { ...this.settings } }
  updateSettings(updates: Partial<FingerprintSettings>): void {
    // Unsupported toggles stay off. Chromium's command-line WebRTC policy stays on.
    booleanUpdates(this.settings, updates)
    this.settings = { ...defaults }
    writeSettings('privacy', this.settings)
  }
  setLevel(_level: PrivacyLevel): void { this.updateSettings({}) }
  getUserAgent(): string { return '' }
  getTestResults(): FingerprintTestResult {
    return { uniquenessScore: null, protectedAPIs: ['WebRTC non-proxied UDP restriction'],
      exposedAPIs: ['Canvas', 'WebGL', 'Audio', 'Fonts', 'Screen', 'Timezone'],
      recommendations: ['Fingerprint uniqueness has not been measured. Experimental spoofing is unavailable.'] }
  }
}
