import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { existsSync, lstatSync, readFileSync, readdirSync, unlinkSync } from 'node:fs'
import { transaction } from './sqlite-store.mjs'
import { storage } from './storage.mjs'

const fingerprint = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')

// Journal the exact files verified during the import. Replaying a cleanup
// after a crash must never delete a replacement file with the same name.
export function legacyCleanup(db, folder, kind) {
  const archive = kind === 'statistics'
  const pattern = archive
    ? /^(statistics|(?:clients|domains|upstreams)-\d+)\.enc(?:\.tmp)?$/
    : /^(responses|part-\d+)\.enc(?:\.tmp)?$/
  const key = kind + '.key'
  db.exec('CREATE TABLE IF NOT EXISTS legacy_cleanup(name TEXT PRIMARY KEY,hash TEXT NOT NULL)')
  function register() {
    const insert = db.prepare('INSERT OR REPLACE INTO legacy_cleanup VALUES(?,?)')
    const path = join(folder, key)
    if (!existsSync(path) || !lstatSync(path).isFile() || lstatSync(path).size !== 32) return
    for (const name of readdirSync(folder)) {
      const match = pattern.exec(name)
      if (!match) continue
      const file = join(folder, name)
      if (!lstatSync(file).isFile()) continue
      // Ignore unrelated files and damaged, uncommitted writes. Only
      // authenticated legacy files are eligible for removal.
      try {
        const row = storage(folder, undefined, match[1], kind).load(name.endsWith('.tmp'))
        if (
          !row ||
          (match[1] === kind
            ? row.version !== 1
            : archive
              ? match[1] !== row.kind + '-' + row.key || !Array.isArray(row.values)
              : match[1] !== 'part-' + row.index || !Array.isArray(row.rows))
        )
          continue
        insert.run(name, fingerprint(file))
      } catch {
        continue
      }
    }
    insert.run(key, fingerprint(path))
  }
  function finish() {
    try {
      const rows = db.prepare('SELECT name,hash FROM legacy_cleanup ORDER BY name=?').all(key)
      if (!rows.length) return
      const remove = db.prepare('DELETE FROM legacy_cleanup WHERE name=?')
      transaction(db, () => {
        for (const { name, hash } of rows) {
          if (name !== key && !pattern.test(name)) continue
          if (name === key && readdirSync(folder).some((n) => pattern.test(n))) continue
          const file = join(folder, name)
          if (existsSync(file)) {
            if (!lstatSync(file).isFile() || fingerprint(file) !== hash) continue
            unlinkSync(file)
          }
          remove.run(name)
        }
      })
      db.exec('PRAGMA incremental_vacuum(128)')
    } catch {
      console.warn('Resolvia setzt die Bereinigung beim nächsten Start fort.')
    }
  }
  return { register, finish }
}
