import { sourceAddress } from './public-ip.mjs'
import { transaction } from './sqlite-store.mjs'
import { clientNames } from './client-names.mjs'
import { clientIdentity, relationFilter, relationRows } from './relations.mjs'
import { DatabaseSync } from 'node:sqlite'
import { logWriter, pack, unpack } from './log-writer.mjs'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { clientIndex } from './client-stats.mjs'
import { setImmediate } from 'node:timers/promises'

// Client index keys are opaque. Compress and
// encrypt small batches instead of doing a disk transaction per DNS reply.
export function queryLog(settings, dir, clock = Date.now) {
  const { find } = clientNames(settings)
  const recent = [],
    pending = []
  let db,
    key,
    writer,
    index,
    erasing = 0,
    select,
    head = 0,
    serial = 0,
    epoch = 0,
    failed = false,
    readers = 0
  const limit = () => settings.value.queryLimit ?? 250
  // One extra entry tells the live view whether an older page exists.
  const tailSize = () => limit() + (db ? 1 : 0)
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
  const encode = (rows) => pack(rows, key)
  const decode = (data) => unpack(data, key)
  const reports = new Map()
  const identity = (name, alias) => (alias ? '1' : '0') + name
  function invalidate(id) {
    clearTimeout(reports.get(id)?.timer)
    reports.delete(id)
  }
  function invalidateAll() {
    for (const id of reports.keys()) invalidate(id)
  }
  async function report(filter, max) {
    const id = identity(filter.name, filter.alias)
    const range = JSON.stringify([filter.period.from, filter.period.to, max])
    const now = clock(),
      first = cutoff()
    const hit = reports.get(id)
    if (
      hit &&
      hit.range === range &&
      hit.config === settings.value &&
      now < hit.expires &&
      first <= hit.validUntil
    )
      return structuredClone(await hit.promise)
    const entry = {
      range,
      config: settings.value,
      expires: now + 15000,
      validUntil: Math.max(first, filter.period.from),
      promise: index.read(filter, first, max),
    }
    invalidate(id)
    if (reports.size >= 24) invalidate(reports.keys().next().value)
    entry.timer = setTimeout(() => reports.delete(id), 15000).unref()
    reports.set(id, entry)
    const data = await entry.promise
    if (!data && reports.get(id) === entry) invalidate(id)
    return structuredClone(data)
  }
  function trim() {
    const first = cutoff()
    head = Math.max(head, recent.length - tailSize())
    while (head < recent.length && recent[head].time < first) head++
    if (head) recent.splice(0, head)
    head = 0
    return first
  }
  function flush(sync = true) {
    if (!db) return
    try {
      if (pending.length) {
        const first = trim()
        const rows = pending.filter((row) => row.time >= first)
        if (rows.length) writer.send(rows)
        pending.length = 0
      }
      if (sync) writer.drain()
    } catch {
      warn()
    }
  }
  function clear(strict = false) {
    if (strict && dir && !db) throw Error('Abfrageprotokoll nicht verfügbar.')
    writer?.drain()
    epoch++
    invalidateAll()
    head = recent.length = pending.length = 0
    if (db)
      try {
        db.exec('DELETE FROM batches; PRAGMA wal_checkpoint(TRUNCATE)')
      } catch (error) {
        warn()
        if (strict) throw error
      }
  }
  function eraseSince(from) {
    if (from === 0) return clear(true)
    flush()
    if (failed || pending.length || (dir && !db)) throw Error('Abfrageprotokoll nicht verfügbar.')
    const keep = (row) => row.time < from
    if (db)
      transaction(db, () => {
        // Discard whole batches directly. Only decrypt those crossing the cutoff.
        db.prepare('DELETE FROM batches WHERE first>=?').run(from)
        const update = db.prepare('UPDATE batches SET last=?,data=? WHERE id=?')
        for (const row of db.prepare('SELECT id,data FROM batches WHERE last>=?').all(from)) {
          const kept = decode(row.data).filter(keep)
          update.run(Math.max(...kept.map((r) => r.time)), encode(kept), row.id)
        }
      })
    epoch++
    invalidateAll()
    trim()
    recent.splice(0, recent.length, ...recent.filter(keep))
  }
  async function eraseClient({ name, alias }) {
    flush()
    if (failed || pending.length) throw Error('Abfrageprotokoll nicht verfügbar.')
    const keep = (row) => row.client !== name || !!row.publicName !== alias
    invalidateAll()
    const version = ++epoch
    trim()
    recent.splice(0, recent.length, ...recent.filter(keep))
    if (!db) return
    // Drain first and freeze the upper cursor. Requests arriving during the scan
    // belong to the new statistics, even when the client is still online.
    let id = serial
    const scan = db.prepare('SELECT id,data FROM batches WHERE id<=? ORDER BY id DESC LIMIT 8')
    const update = db.prepare('UPDATE batches SET first=?,last=?,data=? WHERE id=?')
    const remove = db.prepare('DELETE FROM batches WHERE id=?')
    erasing++
    try {
      while (id > 0) {
        const batch = scan.all(id)
        if (!batch.length) break
        for (const item of batch) {
          id = item.id - 1
          const rows = decode(item.data)
          const kept = rows.filter(keep)
          if (kept.length === rows.length) continue
          if (!kept.length) remove.run(item.id)
          else {
            const times = kept.map((row) => row.time)
            update.run(Math.min(...times), Math.max(...times), encode(kept), item.id)
          }
        }
        await setImmediate()
        if (version !== epoch || !db) throw Error('Protokoll geändert.')
      }
    } finally {
      erasing--
      invalidateAll()
      epoch++
    }
  }
  function checkpoint() {
    for (const [id, entry] of reports)
      if (entry.config !== settings.value || cutoff() > entry.validUntil) invalidate(id)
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
      db.exec(`PRAGMA busy_timeout=1000; PRAGMA auto_vacuum=INCREMENTAL;
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=NORMAL;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS batches(id INTEGER PRIMARY KEY,first INTEGER NOT NULL,last INTEGER NOT NULL,data BLOB NOT NULL);
      CREATE INDEX IF NOT EXISTS expiry ON batches(last);
      CREATE INDEX IF NOT EXISTS prefix ON batches(first)`)
      writer = logWriter(path, key, db.prepare('INSERT OR IGNORE INTO batches VALUES(?,?,?,?)'), warn)
      select = db.prepare('SELECT id,data FROM batches WHERE id<=? AND last>=? ORDER BY id DESC LIMIT 16')
      serial = db.prepare('SELECT coalesce(max(id),0) AS id FROM batches').get().id
      checkpoint()
      if (settings.value.logging) {
        let id = serial
        while (id && recent.length < tailSize()) {
          const rows = select.all(id, cutoff())
          if (!rows.length) break
          for (const row of rows) {
            recent.push(...decode(row.data).reverse())
            id = row.id - 1
            if (recent.length >= tailSize()) break
          }
        }
        recent.reverse()
        trim()
      }
      try {
        index = clientIndex(db, path, key)
      } catch {
        if (db.isTransaction) db.exec('ROLLBACK')
        console.warn('Clientindex nicht verfügbar. Resolvia liest das Abfrageprotokoll direkt.')
      }
    } catch {
      warn()
      db?.close()
      db = null
    }
  function add(event) {
    if (!settings.value.logging) return
    if (reports.size) invalidate(identity(event.client, event.publicName))
    const row = { ...event, seq: ++serial }
    // Append in arrival order. Move old entries in batches, never shift the whole log per query.
    recent.push(row)
    head = Math.max(head, recent.length - tailSize())
    if (head >= 256) {
      recent.splice(0, head)
      head = 0
    }
    if (!db) return
    if (pending.length >= 128 && !failed) flush(false)
    if (pending.length < 128) pending.push(row)
  }
  async function relations(input, max = 20000) {
    const filter = relationFilter(input),
      summary = relationRows(filter, settings.value.logging ? cutoff() : filter.period?.to)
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
      if ((filter.clientStats || filter.field === 'domain') && index) {
        if (erasing) throw Error('Client wird gelöscht.')
        const data = filter.clientStats
          ? await report(filter, max)
          : await index.read(filter, first, max, Number.isFinite(end) ? end : Number.MAX_SAFE_INTEGER)
        if (version !== epoch || config !== settings.value || !db)
          throw Error('Protokoll geändert. Bitte erneut suchen.')
        if (data) return data
      }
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
  const instance = randomBytes(12).toString('hex')
  async function page({ before = 0, search = '', kind = '', ipVersion = '', client, live, watch }) {
    const selected = client === undefined ? null : clientIdentity(client)
    if (
      !Number.isSafeInteger(before) ||
      before < 0 ||
      typeof search !== 'string' ||
      search.length > 255 ||
      !['', '4', '6', 'unknown', 'missing'].includes(ipVersion) ||
      !['', 'cached', 'blocked', 'errors', 'forward', 'rewritten'].includes(kind)
    )
      throw Error('Ungültiger Suchfilter.')
    if (!settings.value.logging) return { rows: [], next: 0 }
    if (readers >= 2) throw Error('Weitere Suche läuft bereits.')
    const version = epoch,
      config = settings.value
    const rows = [],
      raw = search.trim().toLowerCase(),
      term = sourceAddress(raw) ?? raw,
      family = Number(ipVersion),
      size = limit(),
      first = trim()
    let id = serial
    const accept = (event) =>
      (!before || event.seq < before) &&
      event.time >= first &&
      (!selected || (event.client === selected.name && !!event.publicName === selected.alias)) &&
      (!kind || event.kind === kind) &&
      (!ipVersion ||
        (ipVersion === 'missing'
          ? !event.publicIP
          : ipVersion === 'unknown'
            ? !event.ipVersion
            : event.ipVersion === family)) &&
      (!term ||
        event.domain.toLowerCase().includes(term) ||
        event.client.toLowerCase().includes(raw) ||
        (raw !== term && event.client.toLowerCase().includes(term)) ||
        event.publicIP?.includes(term) ||
        event.profile?.toLowerCase().includes(term) ||
        event.deviceLabel?.toLowerCase().includes(term) ||
        find(event.client, event.publicName)?.toLowerCase().includes(term) ||
        event.rewrite?.name?.includes(term) ||
        event.rewrite?.target?.includes(term) ||
        event.rewrite?.addresses?.some((address) => address.toLowerCase().includes(term)) ||
        event.block?.lists.some((name) => name.toLowerCase().includes(term)) ||
        event.block?.alias?.toLowerCase().includes(term) ||
        (event.block?.manual && 'manuelle sperrregel'.includes(term)))
    // The browser keeps the first page until a matching entry arrives. When
    // the in-memory tail no longer covers the cursor, read the page from SQLite.
    const stamp = live && JSON.stringify([instance, epoch, selected, raw, kind, ipVersion, size])
    const watching = live === true && !before
    const cursor = { stamp, seq: serial, oldest: watch?.oldest }
    if (
      watching &&
      watch?.stamp === stamp &&
      Number.isSafeInteger(watch.seq) &&
      watch.seq <= serial &&
      watch.seq >= (recent[0]?.seq ?? serial + 1) - 1 &&
      Number.isSafeInteger(watch.oldest) &&
      watch.oldest >= first &&
      !recent.some((event) => event.seq > watch.seq && accept(event))
    )
      return { rows: [], unchanged: true, watch: cursor }
    function result(rows, next) {
      if (!watching) return { rows, next }
      cursor.oldest = rows.reduce((time, row) => Math.min(time, row.time), clock())
      return { rows, next, watch: cursor }
    }
    if (!db) return result(recent.filter(accept).reverse().slice(0, size), 0)
    // Keep repeated first-page reads off the SQLite writer and the DNS hot path.
    if (!before && !erasing && !failed) {
      const matches = recent.filter(accept).reverse()
      if (matches.length > size) return result(matches.slice(0, size), matches[size - 1].seq)
      if (recent.length === serial) return result(matches, 0)
    }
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
            if (rows.length === size) return result(rows, rows.at(-1).seq)
            rows.push(event)
          }
          scanned += entries.length
          if (scanned >= 25000 && id > 0) return result(rows, entries[0].seq)
        }
        await setImmediate()
        if (version !== epoch || config !== settings.value)
          throw Error('Protokoll geändert. Bitte erneut suchen.')
      }
      return result(rows, 0)
    } finally {
      readers--
    }
  }
  return {
    add,
    flush,
    checkpoint,
    clear,
    eraseClient,
    eraseSince,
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
    status: () => ({
      ...writer?.status(),
      clientPartsPending: index?.status(),
      domainBatchesPending: index?.domains(),
      pending: pending.length,
      failed,
    }),
    close() {
      flush()
      epoch++
      invalidateAll()
      index?.close()
      writer?.close()
      db?.close()
      db = null
    },
  }
}
