import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

/** Keep product display-name changes independent of profile identity. */
export function initializeProfile(): void {
  const root = app.getPath('appData')
  const stable = path.join(root, 'chakravyuh')
  if (!fs.existsSync(stable)) {
    const legacy = path.join(root, 'ghost-browser')
    if (fs.existsSync(legacy)) {
      const temporary = stable + '-migration'
      if (fs.existsSync(temporary)) throw new Error('Incomplete profile migration: preserve and inspect ' + temporary)
      fs.cpSync(legacy, temporary, { recursive: true, errorOnExist: true })
      fs.renameSync(temporary, stable)
    }
  }
  fs.mkdirSync(stable, { recursive: true })
  app.setPath('userData', stable)
}
