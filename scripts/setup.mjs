import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'

const password = randomBytes(21).toString('base64url')
const token = randomBytes(32).toString('base64url')
try {
  writeFileSync('.env', `ADMIN_PASSWORD=${password}\nDOH_TOKEN=${token}\n`, { flag: 'wx', mode: 0o600 })
  console.log('Zugangsdaten in .env gespeichert. Bitte sicher aufbewahren.\nAdmin-Passwort:', password)
} catch (error) {
  if (error.code !== 'EEXIST') throw error
  console.error('Die Datei .env existiert bereits und wurde beibehalten.')
  process.exitCode = 1
}
