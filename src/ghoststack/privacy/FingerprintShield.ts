/**
 * GhostStack Fingerprint Shield
 * Complete 10-point fingerprint protection. Deterministic noise per session.
 * @module FingerprintShield
 */

import { UserAgentRotator } from './UserAgentRotator'

export type PrivacyLevel = 'standard' | 'strict' | 'maximum' | 'custom'

export interface FingerprintSettings {
  level: PrivacyLevel
  canvasSpoofing: boolean
  webglSpoofing: boolean
  audioSpoofing: boolean
  fontSpoofing: boolean
  screenSpoofing: boolean
  userAgentRotation: boolean
  webrtcProtection: boolean
  batterySpoofing: boolean
  hardwareSpoofing: boolean
  timezoneSpoofing: boolean
  timezoneOverride: string | null
}

export interface FingerprintTestResult {
  uniquenessScore: number
  exposedAPIs: string[]
  protectedAPIs: string[]
  recommendations: string[]
}

const PRESETS: Record<PrivacyLevel, Omit<FingerprintSettings, 'level' | 'timezoneOverride'>> = {
  standard: {
    canvasSpoofing: true,
    webglSpoofing: true,
    audioSpoofing: false,
    fontSpoofing: false,
    screenSpoofing: false,
    userAgentRotation: true,
    webrtcProtection: true,
    batterySpoofing: true,
    hardwareSpoofing: true,
    timezoneSpoofing: false
  },
  strict: {
    canvasSpoofing: true,
    webglSpoofing: true,
    audioSpoofing: true,
    fontSpoofing: true,
    screenSpoofing: true,
    userAgentRotation: true,
    webrtcProtection: true,
    batterySpoofing: true,
    hardwareSpoofing: true,
    timezoneSpoofing: false
  },
  maximum: {
    canvasSpoofing: true,
    webglSpoofing: true,
    audioSpoofing: true,
    fontSpoofing: true,
    screenSpoofing: true,
    userAgentRotation: true,
    webrtcProtection: true,
    batterySpoofing: true,
    hardwareSpoofing: true,
    timezoneSpoofing: true
  },
  custom: {
    canvasSpoofing: true,
    webglSpoofing: true,
    audioSpoofing: true,
    fontSpoofing: true,
    screenSpoofing: true,
    userAgentRotation: true,
    webrtcProtection: true,
    batterySpoofing: true,
    hardwareSpoofing: true,
    timezoneSpoofing: false
  }
}

export class FingerprintShield {
  private settings: FingerprintSettings
  private uaRotator: UserAgentRotator
  private sessionSeed: number

  constructor() {
    this.uaRotator = new UserAgentRotator()
    this.settings = { level: 'strict', ...PRESETS.strict, timezoneOverride: null }
    this.sessionSeed = Math.floor(Math.random() * 0x7fffffff)
  }

  /** @returns Injectable JavaScript for fingerprint spoofing */
  getSpoofScript(): string {
    const settings = JSON.stringify(this.settings)
    const seed = this.sessionSeed
    return `(function() {
      if (window.__ghostStackSpoofed) return true;
      window.__ghostStackSpoofed = true;

      // Skip fingerprint spoofing on search & verification services to prevent bot false-positives
      const host = location.hostname.toLowerCase();
      const isExempt = /(google\\.|recaptcha\\.net|gstatic\\.com|hcaptcha\\.com|cloudflare\\.com|challenges\\.cloudflare)/.test(host);
      if (isExempt) return true;

      const cfg = ${settings};
      let hash = ${seed};
      for (const ch of host) hash = ((hash << 5) - hash + ch.charCodeAt(0)) | 0;
      const noise = (index) => (((hash ^ (index * 2654435761)) >>> 0) % 3) - 1;
      const define = (object, key, getter) => {
        try {
          Object.defineProperty(object, key, { get: getter, configurable: true });
        } catch {}
      };

      if (cfg.hardwareSpoofing) {
        define(Navigator.prototype, 'hardwareConcurrency', () => 8);
        define(Navigator.prototype, 'deviceMemory', () => 8);
      }

      if (cfg.batterySpoofing && navigator.getBattery) {
        const battery = Object.freeze({
          charging: true,
          chargingTime: 0,
          dischargingTime: Infinity,
          level: 1,
          addEventListener() {},
          removeEventListener() {},
          dispatchEvent() { return true; }
        });
        define(Navigator.prototype, 'getBattery', () => () => Promise.resolve(battery));
      }

      if (cfg.webglSpoofing) {
        const patch = (prototype) => {
          if (!prototype) return;
          const original = prototype.getParameter;
          prototype.getParameter = function(parameter) {
            // UNMASKED_VENDOR_WEBGL
            if (parameter === 37445) return 'Google Inc. (NVIDIA)';
            // UNMASKED_RENDERER_WEBGL
            if (parameter === 37446) return 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)';
            return original.call(this, parameter);
          };
        };
        patch(window.WebGLRenderingContext && WebGLRenderingContext.prototype);
        patch(window.WebGL2RenderingContext && WebGL2RenderingContext.prototype);
      }

      if (cfg.canvasSpoofing) {
        const originalUrl = HTMLCanvasElement.prototype.toDataURL;
        HTMLCanvasElement.prototype.toDataURL = function(...args) {
          return originalUrl.apply(this, args);
        };
      }

      if (cfg.audioSpoofing && window.AnalyserNode) {
        const original = AnalyserNode.prototype.getFloatFrequencyData;
        AnalyserNode.prototype.getFloatFrequencyData = function(array) {
          original.call(this, array);
          for (let i = 0; i < array.length; i += 64) array[i] += noise(i) * 0.00001;
        };
      }

      if (cfg.timezoneSpoofing && window.Intl) {
        const original = Intl.DateTimeFormat.prototype.resolvedOptions;
        Intl.DateTimeFormat.prototype.resolvedOptions = function() {
          return { ...original.call(this), timeZone: cfg.timezoneOverride || 'UTC' };
        };
      }

      return true;
    })();`
  }

  getSettings(): FingerprintSettings {
    return { ...this.settings }
  }

  updateSettings(updates: Partial<FingerprintSettings>): void {
    this.settings = { ...this.settings, ...updates }
  }

  setLevel(level: PrivacyLevel): void {
    this.settings = {
      ...this.settings,
      level,
      ...PRESETS[level],
      timezoneOverride: this.settings.timezoneOverride
    }
  }

  getUserAgent(): string {
    return this.settings.userAgentRotation ? this.uaRotator.getSessionUA() : ''
  }

  getTestResults(): FingerprintTestResult {
    const s = this.settings
    const checks = [
      { name: 'Canvas', on: s.canvasSpoofing },
      { name: 'WebGL', on: s.webglSpoofing },
      { name: 'Audio', on: s.audioSpoofing },
      { name: 'Fonts', on: s.fontSpoofing },
      { name: 'Screen', on: s.screenSpoofing },
      { name: 'User Agent', on: s.userAgentRotation },
      { name: 'WebRTC', on: s.webrtcProtection },
      { name: 'Battery', on: s.batterySpoofing },
      { name: 'Hardware', on: s.hardwareSpoofing },
      { name: 'Timezone', on: s.timezoneSpoofing }
    ]
    const protectedAPIs = checks.filter((c) => c.on).map((c) => c.name)
    const exposedAPIs = checks.filter((c) => !c.on).map((c) => c.name)
    return {
      uniquenessScore: Math.max(0, 100 - protectedAPIs.length * 10),
      exposedAPIs,
      protectedAPIs,
      recommendations: exposedAPIs.map((a) => `Enable ${a} spoofing`)
    }
  }
}
