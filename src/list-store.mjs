import { existsSync, readFileSync, renameSync, writeFileSync, lstatSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { sqliteStore, transaction } from './sqlite-store.mjs'

// A configuration or quorum commit selects immutable versions. Commit new
// chunks before publishing that pointer. A failed publish keeps the old list.
const schema = `
 CREATE TABLE IF NOT EXISTS chunks(version TEXT,part INTEGER,data BLOB NOT NULL,PRIMARY KEY(version,part)) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS versions(owner TEXT,id TEXT,version TEXT,PRIMARY KEY(owner,id,version)) WITHOUT ROWID;`
const valid = (id) => /^[a-f0-9-]{36}$/i.test(id)
const chunkSize = 8192
function using(dir, fn) {
  const store = sqliteStore(dir, 'blocklists', schema)
  try {
    return fn(store)
  } finally {
    store.db.close()
  }
}
function digest(tag, entries) {
  const hash = createHash('sha256')
  for (let i = 0; i < entries.length; i += chunkSize)
    hash.update(JSON.stringify(entries.slice(i, i + chunkSize)))
  return tag(hash.digest())
}
function load({ db, open, tag }, ref) {
  const result = []
  for (const { part, data } of db
    .prepare('SELECT part,data FROM chunks WHERE version=? ORDER BY part')
    .iterate(ref)) {
    const rows = open(ref + ':' + part, data)
    if (!Array.isArray(rows) || rows.length > chunkSize) throw Error('Ungültiger Listenabschnitt.')
    result.push(...rows)
  }
  if (!result.length || digest(tag, result) !== ref) throw Error('Blockliste fehlt oder ist beschädigt.')
  return result
}
function prune(db, owner, refs) {
  transaction(db, () => {
    const drop = db.prepare('DELETE FROM versions WHERE owner=? AND id=? AND version=?')
    for (const { id, version } of db.prepare('SELECT id,version FROM versions WHERE owner=?').all(owner))
      if (refs[id] !== version) drop.run(owner, id, version)
    db.exec('DELETE FROM chunks WHERE version NOT IN (SELECT version FROM versions)')
  })
  db.exec('PRAGMA incremental_vacuum(128)')
}
export function removeLists(dir, owner) {
  if (dir && existsSync(join(dir, 'blocklists.sqlite'))) using(dir, ({ db }) => prune(db, owner, {}))
}
export function saveLists(dir, owner, entries, commit) {
  if (!dir) return
  if (!Object.keys(entries).length && !existsSync(join(dir, 'blocklists.sqlite'))) return commit({})
  return using(dir, (store) => {
    const { db, tag, seal } = store
    const refs = {}
    const add = db.prepare('INSERT INTO chunks VALUES(?,?,?)')
    const known = db.prepare('SELECT 1 FROM chunks WHERE version=? LIMIT 1')
    const link = db.prepare('INSERT OR IGNORE INTO versions VALUES(?,?,?)')
    transaction(db, () => {
      for (const [id, rows] of Object.entries(entries)) {
        if (!valid(id) || !Array.isArray(rows) || !rows.length) throw Error('Ungültige Blockliste.')
        const ref = (refs[id] = digest(tag, rows))
        if (!known.get(ref)) {
          for (let i = 0, part = 0; i < rows.length; i += chunkSize, part++)
            add.run(ref, part, seal(ref + ':' + part, rows.slice(i, i + chunkSize)))
        }
        link.run(owner, id, ref)
      }
    })
    // Verify a staged version before replacing a working configuration.
    for (const ref of new Set(Object.values(refs))) load(store, ref)
    commit(refs)
    try {
      prune(db, owner, refs)
    } catch {
      console.warn('Alte Blocklisten konnten nicht bereinigt werden.')
    }
  })
}
function readLists(dir, owner, refs) {
  if (!Object.keys(refs).length) {
    removeLists(dir, owner)
    return {}
  }
  return using(dir, (store) => {
    const entries = Object.fromEntries(Object.entries(refs).map(([id, ref]) => [id, load(store, ref)]))
    prune(store.db, owner, refs)
    return entries
  })
}
export function writeSnapshot(dir, owner, snapshot, write) {
  const { entries, ...rest } = snapshot
  saveLists(dir, owner, entries, (listRefs) => write({ ...rest, listRefs }))
}
export function readSnapshot(dir, owner, snapshot, write) {
  const { listRefs, ...rest } = snapshot
  if (listRefs) return { ...rest, entries: readLists(dir, owner, listRefs) }
  if (snapshot.entries && Object.keys(snapshot.entries).length) {
    if (
      !Array.isArray(snapshot.config?.lists) ||
      snapshot.config.lists.some((l) => snapshot.entries[l.id]?.length !== l.count)
    )
      throw Error('Ungültiger Listenstand.')
    writeSnapshot(dir, owner, snapshot, write)
  }
  return snapshot
}
export function localLists(dir, configFile) {
  if (!configFile || !existsSync(configFile)) return { refs: {}, entries: {} }
  const config = JSON.parse(readFileSync(configFile, 'utf8'))
  const lists = config.lists ?? []
  let refs = config.listRefs,
    entries = {}
  const path = (id) => join(dir, id + '.json')
  if (refs) {
    entries = readLists(dir, 'local', refs)
  } else if (lists.length) {
    for (const { id, count } of lists) {
      if (!valid(id) || !lstatSync(path(id)).isFile()) throw Error('Ungültige Listendatei.')
      const rows = (entries[id] = JSON.parse(readFileSync(path(id), 'utf8')))
      if (!Array.isArray(rows) || rows.length !== count || !rows.every((r) => typeof r === 'string'))
        throw Error('Ungültige Listendatei.')
    }
    saveLists(dir, 'local', entries, (versions) => {
      refs = versions
      writeFileSync(configFile + '.tmp', JSON.stringify({ ...config, listRefs: refs }), {
        mode: 0o600,
        flush: true,
      })
      renameSync(configFile + '.tmp', configFile)
    })
  }
  for (const { id, count } of lists) {
    if (!valid(id) || entries[id]?.length !== count) throw Error('Blockliste prüfen.')
    // Also finish cleanup after a crash between pointer publication and unlink.
    for (const file of [path(id), path(id) + '.tmp']) {
      if (!existsSync(file) || !lstatSync(file).isFile()) continue
      try {
        const rows = JSON.parse(readFileSync(file, 'utf8'))
        if (Array.isArray(rows) && rows.length === count && rows.every((r, i) => r === entries[id][i]))
          unlinkSync(file)
      } catch {
        console.warn('Alte Listendatei bleibt zur Prüfung erhalten.')
      }
    }
  }
  return { refs: refs ?? {}, entries }
}
