/** Privacy Settings Screen */
import { useState, useEffect } from 'react'
import StatusCard from '../GhostStack/StatusCard'
import ToggleRow from '../GhostStack/ToggleRow'
import { useBrowser } from '../../context/BrowserContext'

const LEVELS = ['standard'] as const

export default function PrivacySettings() {
  const { dispatch } = useBrowser()
  const [settings, setSettings] = useState<any>(null)
  const [testResult, setTestResult] = useState<any>(null)

  useEffect(() => {
    window.api?.ghoststackGetPrivacySettings?.().then(setSettings)
  }, [])

  const update = (key: string, value: any) => {
    const ns = { ...settings, [key]: value, level: 'custom' }
    setSettings(ns)
    window.api?.ghoststackUpdatePrivacySettings?.(ns)
  }

  const setLevel = (level: string) => {
    window.api?.ghoststackSetPrivacyLevel?.(level)
    window.api?.ghoststackGetPrivacySettings?.().then(setSettings)
  }

  const testFP = () => {
    window.api?.ghoststackTestFingerprint?.().then(setTestResult)
  }
  const clearAll = () => {
    window.api?.ghoststackClearAllData?.()
    dispatch({ type: 'CLEAR_HISTORY' })
  }

  if (!settings)
    return (
      <div className="settings-loading" style={{ color: '#888' }}>
        Loading...
      </div>
    )

  return (
    <div className="settings-section">
      <div className="settings-section-intro">
        <div>
          <h2>Privacy profile</h2>
          <p>
            Balance compatibility against fingerprint resistance with a preset or custom controls.
          </p>
        </div>
      </div>

      <div className="settings-segmented">
        {LEVELS.map((l) => (
          <button
            key={l}
            onClick={() => setLevel(l)}
            className={settings.level === l ? 'active' : ''}
          >
            {l}
          </button>
        ))}
      </div>

      <StatusCard id="gs-fp-toggles" title="Fingerprint Protection">
        <div className="flex flex-col gap-0.5">
          <ToggleRow
            id="gs-canvas"
            disabled
            description="Unavailable pending page-world validation"
            label="Canvas spoofing"
            checked={settings.canvasSpoofing}
            onChange={(v) => update('canvasSpoofing', v)}
          />
          <ToggleRow
            id="gs-webgl"
            disabled
            description="Unavailable pending page-world validation"
            label="WebGL spoofing"
            checked={settings.webglSpoofing}
            onChange={(v) => update('webglSpoofing', v)}
          />
          <ToggleRow
            id="gs-audio"
            disabled
            description="Unavailable pending page-world validation"
            label="Audio spoofing"
            checked={settings.audioSpoofing}
            onChange={(v) => update('audioSpoofing', v)}
          />
          <ToggleRow
            id="gs-font"
            disabled
            description="Unavailable pending page-world validation"
            label="Font spoofing"
            checked={settings.fontSpoofing}
            onChange={(v) => update('fontSpoofing', v)}
          />
          <ToggleRow
            id="gs-screen"
            disabled
            description="Unavailable pending page-world validation"
            label="Screen resolution spoofing"
            checked={settings.screenSpoofing}
            onChange={(v) => update('screenSpoofing', v)}
          />
          <ToggleRow
            id="gs-ua"
            disabled
            description="Unavailable pending page-world validation"
            label="User agent rotation"
            checked={settings.userAgentRotation}
            onChange={(v) => update('userAgentRotation', v)}
          />
          <ToggleRow
            id="gs-webrtc"
            disabled
            description="Enforced by Chromium"
            label="WebRTC IP leak prevention"
            checked={settings.webrtcProtection}
            onChange={(v) => update('webrtcProtection', v)}
          />
          <ToggleRow
            id="gs-battery"
            disabled
            description="Unavailable pending page-world validation"
            label="Battery API spoofing"
            checked={settings.batterySpoofing}
            onChange={(v) => update('batterySpoofing', v)}
          />
          <ToggleRow
            id="gs-hw"
            disabled
            description="Unavailable pending page-world validation"
            label="Hardware concurrency spoofing"
            checked={settings.hardwareSpoofing}
            onChange={(v) => update('hardwareSpoofing', v)}
          />
          <ToggleRow
            id="gs-tz"
            disabled
            description="Unavailable pending page-world validation"
            label="Timezone spoofing"
            checked={settings.timezoneSpoofing}
            onChange={(v) => update('timezoneSpoofing', v)}
          />
        </div>
      </StatusCard>

      <button
        onClick={testFP}
        style={{
          padding: '10px',
          borderRadius: 10,
          background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
          border: 'none',
          color: '#fff',
          fontSize: 13,
          fontWeight: 600,
          cursor: 'pointer'
        }}
      >
        Show Protection Availability
      </button>

      {testResult && (
        <StatusCard
          id="gs-fp-result"
          title="Protection Availability"
          accent={false ? '#4ade80' : '#eab308'}
        >
          <p
            style={{
              fontSize: 24,
              fontWeight: 700,
              color: false ? '#4ade80' : '#eab308'
            }}
          >
            Not measured
          </p>
          <p style={{ fontSize: 12, color: '#888', marginBottom: 8 }}>
            Availability checklist; uniqueness is not measured
          </p>
          <p style={{ fontSize: 12, color: '#4ade80' }}>
            Enforced policy: {testResult.protectedAPIs.join(', ')}
          </p>
          {testResult.exposedAPIs.length > 0 && (
            <p style={{ fontSize: 12, color: '#ef4444', marginTop: 4 }}>
              Exposed: {testResult.exposedAPIs.join(', ')}
            </p>
          )}
        </StatusCard>
      )}

      <StatusCard id="gs-cookie-storage" title="Cookie & Storage">
        <ToggleRow
          id="gs-3pcookies"
          label="Block third-party cookies"
          description="Enforced by GhostStack"
          checked={true}
          onChange={() => {}}
          disabled
        />
        <ToggleRow
          id="gs-partition"
          label="Origin isolation"
          description="Chromium origin isolation; tabs share a browser profile"
          checked={true}
          onChange={() => {}}
          disabled
        />
        <ToggleRow
          id="gs-autoclear"
          label="Auto-clear on close"
          description="Use Clear All Data to erase this profile"
          checked={false}
          onChange={() => {}}
          disabled
        />
        <button
          onClick={clearAll}
          style={{
            marginTop: 8,
            padding: '8px 16px',
            borderRadius: 8,
            background: '#2a1a1a',
            border: '1px solid #4a2a2a',
            color: '#ef4444',
            fontSize: 12,
            cursor: 'pointer',
            width: '100%'
          }}
        >
          Clear All Data Now
        </button>
      </StatusCard>
    </div>
  )
}
