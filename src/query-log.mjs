import { clientNames } from './client-names.mjs'
import { relationFilter, relationRows } from './relations.mjs'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { setImmediate } from 'node:timers/promises'

// The database index contains only sequence numbers and times. Compress and
// encrypt small batches instead of doing a disk transaction per DNS reply.
export function queryLog(settings, dir, clock = Date.now) {
  const { find } = clientNames(settings)
  const recent = [],
    pending = []
  let db,
    key,
    insert,
    select,
    head = 0,
    serial = 0,
    epoch = 0,
    failed = false,
    readers = 0
  const limit = () => settings.value.queryLimit ?? 250
  const cutoff = () =>
    clock() -
    3600000 *
      Math.min(
        settings.value.queryHours ?? 24,
        settings.value.clientHours ?? 24,
        settings.value.domainHours ?? 24,
      )
  function warn() {
    if (!failed) console.warn('Abfrageprotokoll nicht verfügbar. Freien Speicher und Zugriffsrechte prüfen.')
    failed = true
  }
  function encode(rows) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const data = cipher.update(deflateRawSync(JSON.stringify(rows), { level: 1 }))
    return Buffer.concat([iv, data, cipher.final(), cipher.getAuthTag()])
  }
  function decode(data) {
    const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
    cipher.setAuthTag(data.subarray(-16))
    const packed = Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()])
    // A batch can include 128 queries with up to 16 escaped list names and an alias each.
    return JSON.parse(inflateRawSync(packed, { maxOutputLength: 2 * 1024 * 1024 }).toString())
  }
  function trim() {
    const first = cutoff()
    head = Math.max(head, recent.length - limit())
    while (head < recent.length && recent[head].time < first) head++
    if (head) recent.splice(0, head)
    head = 0
    return first
  }
  function flush() {
    if (!db || !pending.length) return
    try {
      const first = trim()
      const rows = pending.filter((row) => row.time >= first)
      if (rows.length)
        insert.run(
          rows.at(-1).seq,
          Math.min(...rows.map((r) => r.time)),
          Math.max(...rows.map((r) => r.time)),
          encode(rows),
        )
      pending.length = 0
    } catch {
      warn()
    }
  }
  function clear() {
    epoch++
    head = recent.length = pending.length = 0
    if (db)
      try {
        db.exec('DELETE FROM batches; PRAGMA wal_checkpoint(TRUNCATE)')
      } catch {
        warn()
      }
  }
  function checkpoint() {
    if (!settings.value.logging) return clear()
    flush()
    const first = trim()
    if (!db) return
    try {
      const deleted = db.prepare('DELETE FROM batches WHERE last < ?').run(first)
      if (deleted.changes) db.exec('PRAGMA incremental_vacuum(128)')
      // Erase the expired prefix of a batch straddling the cutoff.
      for (const row of db.prepare('SELECT id,data FROM batches WHERE first < ?').all(first)) {
        const rows = decode(row.data).filter((r) => r.time >= first)
        db.prepare('UPDATE batches SET first=?,data=? WHERE id=?').run(
          Math.min(...rows.map((r) => r.time)),
          encode(rows),
          row.id,
        )
      }
    } catch {
      warn()
    }
  }
  if (dir)
    try {
      const folder = join(dir, 'statistics')
      mkdirSync(folder, { recursive: true, mode: 0o700 })
      const path = join(folder, 'queries.sqlite'),
        keyPath = join(folder, 'queries.key')
      if (!existsSync(keyPath) && !existsSync(path))
        writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 })
      key = readFileSync(keyPath)
      if (key.length !== 32) throw Error()
      db = new DatabaseSync(path)
      db.exec(`PRAGMA auto_vacuum=INCREMENTAL;
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=NORMAL;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS batches(id INTEGER PRIMARY KEY,first INTEGER NOT NULL,last INTEGER NOT NULL,data BLOB NOT NULL);
      CREATE INDEX IF NOT EXISTS expiry ON batches(last);
      CREATE INDEX IF NOT EXISTS prefix ON batches(first)`)
      insert = db.prepare('INSERT INTO batches VALUES(?,?,?,?)')
      select = db.prepare('SELECT id,data FROM batches WHERE id<=? AND last>=? ORDER BY id DESC LIMIT 16')
      serial = db.prepare('SELECT coalesce(max(id),0) AS id FROM batches').get().id
      checkpoint()
      if (settings.value.logging) {
        let id = serial
        while (id && recent.length < limit()) {
          const rows = select.all(id, cutoff())
          if (!rows.length) break
          for (const row of rows) {
            recent.push(...decode(row.data).reverse())
            id = row.id - 1
            if (recent.length >= limit()) break
          }
        }
        recent.reverse()
        trim()
      }
    } catch {
      warn()
      db?.close()
      db = null
    }
  function add(event) {
    if (!settings.value.logging) return
    const row = { ...event, seq: ++serial }
    // Append in arrival order. Move old entries in batches, never shift the whole log per query.
    recent.push(row)
    head = Math.max(head, recent.length - limit())
    if (head >= 256) {
      recent.splice(0, head)
      head = 0
    }
    if (!db) return
    if (pending.length >= 128 && !failed) flush()
    if (pending.length < 128) pending.push(row)
  }
  async function relations(input, max = 20000) {
    const filter = relationFilter(input),
      summary = relationRows()
    const config = settings.value,
      version = epoch
    if (!config.logging) return summary.result()
    if (readers >= 2) throw Error('Weitere Suche läuft bereits.')
    const end = filter.period?.to ?? (typeof filter.range === 'number' ? filter.range + 86400000 : Infinity)
    const first = Math.max(
      trim(),
      filter.range === 'dashboard'
        ? (filter.period?.from ?? (Math.floor(clock() / 900000) - (filter.period ?? 96) + 1) * 900000)
        : filter.range === 'log'
          ? 0
          : filter.range,
    )
    const accept = (event) => {
      if (event.time >= first && event.time < end) summary.record(event, filter)
    }
    if (!db) {
      if (failed) throw Error('Abfrageprotokoll nicht verfügbar.')
      recent.slice().reverse().forEach(accept)
      return summary.result(max)
    }
    flush()
    if (pending.length) throw Error('Abfrageprotokoll konnte nicht gespeichert werden.')
    let id = serial
    readers++
    try {
      const scan = db.prepare(
        'SELECT id,data FROM batches WHERE id<=? AND last>=? AND first<? ORDER BY id DESC LIMIT 8',
      )
      while (id > 0) {
        const batches = scan.all(id, first, Number.isFinite(end) ? end : Number.MAX_SAFE_INTEGER)
        if (!batches.length) break
        for (const batch of batches) {
          for (const row of decode(batch.data)) accept(row)
          id = batch.id - 1
        }
        await setImmediate()
        if (version !== epoch || config !== settings.value || !db)
          throw Error('Protokoll geändert. Bitte erneut suchen.')
      }
      return summary.result(max)
    } finally {
      readers--
    }
  }
  async function page({ before = 0, search = '', kind = '' }) {
    if (
      !Number.isSafeInteger(before) ||
      before < 0 ||
      typeof search !== 'string' ||
      search.length > 255 ||
      !['', 'cached', 'blocked', 'errors', 'forward', 'rewritten'].includes(kind)
    )
      throw Error('Ungültiger Suchfilter.')
    if (!settings.value.logging) return { rows: [], next: 0 }
    if (readers >= 2) throw Error('Weitere Suche läuft bereits.')
    const version = epoch,
      config = settings.value
    const rows = [],
      term = search.trim().toLowerCase(),
      size = limit(),
      first = trim()
    let id = serial
    const accept = (event) =>
      (!before || event.seq < before) &&
      event.time >= first &&
      (!kind || event.kind === kind) &&
      (!term ||
        event.domain.toLowerCase().includes(term) ||
        event.client.toLowerCase().includes(term) ||
        event.profile?.toLowerCase().includes(term) ||
        event.deviceLabel?.toLowerCase().includes(term) ||
        find(event.client, event.publicName)?.toLowerCase().includes(term) ||
        event.rewrite?.name?.includes(term) ||
        event.rewrite?.target?.includes(term) ||
        event.rewrite?.addresses?.some((address) => address.toLowerCase().includes(term)) ||
        event.block?.lists.some((name) => name.toLowerCase().includes(term)) ||
        event.block?.alias?.toLowerCase().includes(term) ||
        (event.block?.manual && 'manuelle sperrregel'.includes(term)))
    if (!db) return { rows: recent.filter(accept).reverse().slice(0, size), next: 0 }
    flush()
    if (pending.length) throw Error('Abfrageprotokoll konnte nicht gespeichert werden.')
    // A cursor can point into the middle of a batch.
    if (before)
      id = db.prepare('SELECT coalesce(min(id),?) AS id FROM batches WHERE id>=?').get(id, before).id
    readers++
    try {
      let scanned = 0
      while (id > 0) {
        const batches = select.all(id, first)
        if (!batches.length) break
        for (const batch of batches) {
          const entries = decode(batch.data)
          id = batch.id - 1
          for (let i = entries.length - 1; i >= 0; i--) {
            const event = entries[i]
            if (!accept(event)) continue
            if (rows.length === size) return { rows, next: rows.at(-1).seq }
            rows.push(event)
          }
          scanned += entries.length
          if (scanned >= 25000 && id > 0) return { rows, next: entries[0].seq }
        }
        await setImmediate()
        if (version !== epoch || config !== settings.value)
          throw Error('Protokoll geändert. Bitte erneut suchen.')
      }
      return { rows, next: 0 }
    } finally {
      readers--
    }
  }
  return {
    add,
    flush,
    checkpoint,
    clear,
    page,
    relations,
    async inRange({ from, to }, max) {
      if (!settings.value.logging) return []
      const start = Math.max(trim(), from)
      const matches = (r) => r.time >= start && r.time < to
      if (!db) return recent.filter(matches).reverse().slice(0, max)
      flush()
      const batches = db.prepare(
        'SELECT data FROM batches WHERE last>=? AND first<? ORDER BY id DESC LIMIT ?',
      )
      const rows = pending.filter(matches).reverse()
      for (const batch of batches.all(start, to, max)) {
        rows.push(...decode(batch.data).reverse().filter(matches))
        if (rows.length >= max) break
      }
      return rows.slice(0, max)
    },
    latest(max = limit()) {
      trim()
      return settings.value.logging && max ? recent.slice(-max).reverse() : []
    },
    get failed() {
      return failed
    },
    close() {
      flush()
      db?.close()
      db = null
    },
  }
}
