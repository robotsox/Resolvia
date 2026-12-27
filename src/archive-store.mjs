import { legacyCleanup } from './legacy-cleanup.mjs'
import { readdirSync } from 'node:fs'
import { storage } from './storage.mjs'
import { sqliteStore, transaction } from './sqlite-store.mjs'

export function archiveStore(folder, fields) {
  const { db, open, seal } = sqliteStore(
    folder,
    'archive',
    `
    CREATE TABLE IF NOT EXISTS quarters(slot INTEGER PRIMARY KEY,data BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS ranks(kind TEXT,slot INTEGER,data BLOB NOT NULL,PRIMARY KEY(kind,slot)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS upstream_timings(id INTEGER PRIMARY KEY,data BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS minutes(id INTEGER PRIMARY KEY,data BLOB NOT NULL);`,
  )
  const put = db.prepare('INSERT OR REPLACE INTO quarters VALUES(?,?)')
  const putRank = db.prepare('INSERT OR REPLACE INTO ranks VALUES(?,?,?)')
  const putMinutes = db.prepare('INSERT OR REPLACE INTO minutes VALUES(1,?)')
  const getRank = db.prepare('SELECT data FROM ranks WHERE kind=? AND slot=?')
  const remove = db.prepare('DELETE FROM ranks WHERE kind=? AND slot=?')
  function save(key, row) {
    put.run(key, seal('q:' + key, row))
  }
  function saveRank(key, kind, values) {
    putRank.run(kind, key, seal(kind + ':' + key, values))
  }
  function minutes(rows, firstMinute) {
    putMinutes.run(seal('minutes', { minutes: rows, firstMinute }))
  }
  // Only remove legacy files after the complete import commits. The marker
  // prevents a crash during cleanup from importing expired rows again.
  try {
    const cleanup = legacyCleanup(db, folder, 'statistics')
    const files = readdirSync(folder).filter((n) =>
      /^(statistics|(?:clients|domains|upstreams)-\d+)\.enc(?:\.tmp)?$/.test(n),
    )
    if (!db.prepare('PRAGMA user_version').get().user_version)
      transaction(db, () => {
        const data = storage(folder, undefined, 'statistics').load()
        if (data) {
          if (data.version !== 1) throw Error('Unbekanntes Statistikformat.')
          const profiles = new Map(data.profiles)
          for (const [key, ...counts] of data.history) {
            const row = Object.fromEntries(fields.map((f, i) => [f, counts[i] ?? 0]))
            if (profiles.has(key)) row.profiles = profiles.get(key)
            save(key, row)
          }
          minutes(data.minutes, data.firstMinute)
        }
        for (const path of files) {
          const m = /^(clients|domains|upstreams)-(\d+)\.enc$/.exec(path)
          if (!m) continue
          const row = storage(folder, undefined, path.slice(0, -4), 'statistics').load()
          if (
            row?.key !== Number(m[2]) ||
            row.kind !== m[1] ||
            !Array.isArray(row.values) ||
            row.values.length > 1000
          )
            throw Error('Ungültige Rangliste.')
          saveRank(row.key, row.kind, row.values)
        }
        for (const row of db.prepare('SELECT slot,data FROM quarters').iterate())
          open('q:' + row.slot, row.data)
        for (const row of db.prepare('SELECT kind,slot,data FROM ranks').iterate())
          open(row.kind + ':' + row.slot, row.data)
        const stored = db.prepare('SELECT data FROM minutes WHERE id=1').get()
        if (stored) open('minutes', stored.data)
        cleanup.register()
        db.exec('PRAGMA user_version=1')
      })
    cleanup.finish()
  } catch (error) {
    db.close()
    throw error
  }
  return {
    measurements() {
      const row = db.prepare('SELECT data FROM upstream_timings WHERE id=1').get()
      return row ? open('upstream_timings', row.data) : []
    },
    saveMeasurements(rows) {
      if (rows.length)
        db.prepare('INSERT OR REPLACE INTO upstream_timings VALUES(1,?)').run(seal('upstream_timings', rows))
      else db.exec('DELETE FROM upstream_timings')
    },
    erase(parts, slot, rows, firstMinute, measurements) {
      transaction(db, () => {
        if (parts.includes('history')) {
          db.prepare('DELETE FROM quarters WHERE slot>=?').run(slot)
          minutes(rows, firstMinute)
        }
        if (parts.includes('upstreams')) this.saveMeasurements(measurements)
        const del = db.prepare('DELETE FROM ranks WHERE kind=? AND slot>=?')
        for (const kind of parts) del.run(kind, slot)
      })
    },
    load(history, saved) {
      for (const { slot, data } of db.prepare('SELECT slot,data FROM quarters ORDER BY slot').iterate())
        history.set(slot, open('q:' + slot, data))
      for (const { kind, slot } of db.prepare('SELECT kind,slot FROM ranks').iterate()) {
        if (!saved.has(slot)) saved.set(slot, new Set())
        saved.get(slot).add(kind)
      }
      const row = db.prepare('SELECT data FROM minutes WHERE id=1').get()
      return row && open('minutes', row.data)
    },
    rank: (key, kind) => open(kind + ':' + key, getRank.get(kind, key).data),
    saveRank,
    remove: (key, kind) => remove.run(kind, key),
    checkpoint(limit, history, dirty, rows, firstMinute, ranks) {
      transaction(db, () => {
        db.prepare('DELETE FROM quarters WHERE slot<? OR slot>?').run(limit.history, limit.now)
        for (const key of dirty) if (history.has(key)) save(key, history.get(key))
        minutes([...rows], firstMinute)
        ranks()
      })
    },
    close: () => {
      if (db.isOpen) db.close()
    },
  }
}
