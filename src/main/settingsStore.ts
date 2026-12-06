import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

type Document = { version: 1; sections: Record<string, unknown> }
let state: Document | undefined
function read(): Document {
  if (state) return state
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8'))
    if (parsed.version === 1 && parsed.sections && typeof parsed.sections === 'object') return state = parsed
  } catch { /* Defaults are validated by each subsystem. */ }
  return state = { version: 1, sections: {} }
}
export function readSettings(section: string): unknown { return read().sections[section] }
export function writeSettings(section: string, value: unknown): void {
  const next: Document = { version: 1, sections: { ...read().sections, [section]: value } }
  const file = path.join(app.getPath('userData'), 'settings.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 })
  fs.renameSync(file + '.tmp', file)
  state = next
}
