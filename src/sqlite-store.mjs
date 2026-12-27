import { DatabaseSync } from 'node:sqlite'
import { createCipheriv, createDecipheriv, randomBytes, createHmac } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

// Separate keys keep a backup of one store independent of all other stores.
// Bind each encrypted record to its table and primary key.
export function sqliteStore(folder, name, schema) {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const path = join(folder, name + '.sqlite'),
    file = join(folder, name + '.key')
  if (!existsSync(file) && !existsSync(path))
    writeFileSync(file, randomBytes(32), { flag: 'wx', mode: 0o600, flush: true })
  const key = readFileSync(file)
  if (key.length !== 32) throw Error('Ungültiger Speicherschlüssel.')
  if (!existsSync(path)) writeFileSync(path, '', { flag: 'wx', mode: 0o600 })
  const db = new DatabaseSync(path, { allowExtension: false })
  try {
    db.exec(
      'PRAGMA busy_timeout=2000; PRAGMA auto_vacuum=INCREMENTAL; PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON; PRAGMA synchronous=FULL;' +
        schema,
    )
  } catch (error) {
    db.close()
    throw error
  }
  function seal(id, value) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(Buffer.from(id))
    return Buffer.concat([iv, cipher.update(JSON.stringify(value)), cipher.final(), cipher.getAuthTag()])
  }
  function open(id, bytes) {
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
    cipher.setAAD(Buffer.from(id))
    cipher.setAuthTag(bytes.subarray(-16))
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString())
  }
  return { db, open, seal, tag: (value) => createHmac('sha256', key).update(value).digest('hex') }
}
