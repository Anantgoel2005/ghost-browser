import { safeStorage } from 'electron'

function available(): void {
  if (!safeStorage.isEncryptionAvailable() ||
      (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text'))
    throw new Error('OS secret storage is unavailable; secure history will not be persisted')
}
export function seal(value: unknown): string {
  available()
  if (typeof value !== 'string' || Buffer.byteLength(value) > 4 * 1024 * 1024) throw new Error('Invalid vault input')
  return safeStorage.encryptString(value).toString('base64')
}
export function open(value: unknown): string {
  available()
  if (typeof value !== 'string' || value.length > 6 * 1024 * 1024) throw new Error('Invalid vault input')
  return safeStorage.decryptString(Buffer.from(value, 'base64'))
}
