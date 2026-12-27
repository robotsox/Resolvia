import { Worker, workerData, parentPort } from 'node:worker_threads'
import { DatabaseSync } from 'node:sqlite'
import { createHmac } from 'node:crypto'
import { interval } from './period.mjs'
import { relationRows } from './relations.mjs'
import { pack, unpack } from './log-writer.mjs'

// A part covers at most 4096 sequence numbers. Each batch belongs wholly
// to the part containing its final sequence number, even across a boundary.
function install(db) {
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='client_parts'").get()) return
  const mark = (row) => `INSERT INTO client_dirty VALUES(${row}.id/4096,randomblob(16))
    ON CONFLICT(part) DO UPDATE SET revision=excluded.revision;`
  db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE client_parts(tag BLOB, slot INTEGER, part INTEGER, data BLOB NOT NULL,
      PRIMARY KEY(tag,slot,part)) WITHOUT ROWID;
    CREATE INDEX client_part_number ON client_parts(part);
    CREATE TABLE client_dirty(part INTEGER PRIMARY KEY,revision BLOB NOT NULL);
    INSERT INTO client_dirty SELECT id/4096,randomblob(16) FROM batches GROUP BY id/4096;
    CREATE TRIGGER client_insert AFTER INSERT ON batches BEGIN ${mark('new')} END;
    CREATE TRIGGER client_update AFTER UPDATE ON batches BEGIN
      DELETE FROM client_parts WHERE part=old.id/4096;
      ${mark('old')} END;
    CREATE TRIGGER client_delete AFTER DELETE ON batches BEGIN
      DELETE FROM client_parts WHERE part=old.id/4096;
      ${mark('old')} END;
    COMMIT;`)
}
// Index only opaque domain tags and batch numbers. Keep the queue separate
// from client_parts so upgrading does not rebuild existing client summaries.
function installDomains(db) {
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='domain_refs'").get()) return
  db.exec(`BEGIN IMMEDIATE;
  CREATE TABLE domain_refs(tag BLOB,batch INTEGER,PRIMARY KEY(tag,batch)) WITHOUT ROWID;
  CREATE INDEX domain_batch ON domain_refs(batch);
  CREATE TABLE domain_dirty(batch INTEGER PRIMARY KEY,revision BLOB NOT NULL);
  INSERT INTO domain_dirty SELECT id,randomblob(16) FROM batches;
  CREATE TRIGGER domain_insert AFTER INSERT ON batches BEGIN
    INSERT INTO domain_dirty VALUES(new.id,randomblob(16))
      ON CONFLICT(batch) DO UPDATE SET revision=excluded.revision;
  END;
  CREATE TRIGGER domain_update AFTER UPDATE ON batches BEGIN
    DELETE FROM domain_refs WHERE batch=old.id;
    INSERT INTO domain_dirty VALUES(new.id,randomblob(16))
      ON CONFLICT(batch) DO UPDATE SET revision=excluded.revision;
  END;
  CREATE TRIGGER domain_delete AFTER DELETE ON batches BEGIN
    DELETE FROM domain_refs WHERE batch=old.id;
    DELETE FROM domain_dirty WHERE batch=old.id;
  END;
  COMMIT;`)
}
export function clientIndex(db, path, key) {
  install(db)
  installDomains(db)
  const worker = new Worker(new URL('./client-stats.mjs', import.meta.url), {
    workerData: { job: 'client-stats', path, key },
    execArgv: [],
  })
  let id = 0,
    stopped = false
  const requests = new Map()
  function stop() {
    stopped = true
    for (const resolve of requests.values()) resolve(null)
    requests.clear()
  }
  worker
    .on('error', stop)
    .on('exit', stop)
    .on('message', ({ id, result }) => {
      requests.get(id)?.(result)
      requests.delete(id)
      if (!requests.size) worker.unref()
    })
  worker.unref()
  const domainCount = db.prepare('SELECT count(*) AS n FROM domain_dirty')
  const count = db.prepare('SELECT count(*) AS n FROM client_dirty')
  return {
    domains: () => (stopped ? null : domainCount.get().n),
    status: () => (stopped ? null : count.get().n),
    read(filter, cutoff, max, end) {
      if (stopped) return null
      return new Promise((resolve) => {
        requests.set(++id, resolve)
        worker.ref()
        worker.postMessage({ id, filter, cutoff, max, end })
      })
    },
    close() {
      stop()
      worker.terminate()
    },
  }
}

if (parentPort && workerData?.job === 'client-stats') {
  const { path, key } = workerData
  const db = new DatabaseSync(path, { allowExtension: false })
  db.exec('PRAGMA busy_timeout=1000; PRAGMA synchronous=NORMAL; PRAGMA secure_delete=ON')
  const derive = (s) =>
    createHmac('sha256', key)
      .update('Resolvia/client-stats/v1/' + s)
      .digest()
  const indexKey = derive('data')
  const tag = (f) => derive(JSON.stringify([f.name, f.alias]))
  // Prefer finished parts so continuous traffic cannot starve the migration.
  const dirty = db.prepare('SELECT part, revision FROM client_dirty ORDER BY part LIMIT 1')
  const batches = db.prepare(
    'SELECT data FROM batches WHERE id BETWEEN ? AND ? AND last>=? AND first<? ORDER BY id DESC',
  )
  const remove = db.prepare('DELETE FROM client_dirty WHERE part=? AND revision=?')
  const discard = db.prepare('DELETE FROM client_parts WHERE part=?')
  const write = db.prepare('INSERT INTO client_parts VALUES(?,?,?,?)')
  const fragments = db.prepare(`SELECT data FROM client_parts WHERE tag=? AND slot>=? AND slot<?
    AND part NOT IN (SELECT part FROM client_dirty) ORDER BY slot DESC,part DESC`)
  const pending = db.prepare('SELECT part FROM client_dirty ORDER BY part DESC')
  const edge = db.prepare('SELECT data FROM batches WHERE last>=? AND first<? ORDER BY id DESC')
  function partRows(part, from = 0, to = Number.MAX_SAFE_INTEGER) {
    return batches.iterate(part * 4096, part * 4096 + 4095, from, to)
  }
  function build() {
    const next = dirty.get()
    if (!next) return false
    const { part, revision } = next
    const groups = new Map()
    for (const batch of partRows(part)) {
      for (const row of unpack(batch.data, key)) {
        const slot = Math.floor(row.time / interval) * interval
        const k = JSON.stringify([row.client, !!row.publicName, slot])
        if (!groups.has(k)) {
          const filter = {
            field: 'client',
            name: row.client,
            alias: !!row.publicName,
            clientStats: true,
            period: { from: slot, to: slot + interval },
          }
          groups.set(k, { filter, summary: relationRows(filter, slot) })
        }
        const { summary, filter } = groups.get(k)
        summary.record(row, filter)
      }
    }
    const rows = [...groups.values()].map(({ filter, summary }) => [
      tag(filter),
      filter.period.from,
      part,
      pack(summary.result(4096, true), indexKey),
    ])
    // Never hold the write lock during decryption or aggregation. A concurrent
    // append, purge or client deletion invalidates our snapshot atomically.
    db.exec('BEGIN IMMEDIATE')
    const valid = remove.run(part, revision).changes
    if (valid) {
      discard.run(part)
      for (const row of rows) write.run(...row)
    }
    db.exec('COMMIT')
    return valid
  }
  const domainTag = (name) => derive('domain/' + name).subarray(0, 16)
  const nextDomains = db.prepare(
    'SELECT d.batch,d.revision,b.data FROM domain_dirty d JOIN batches b ON b.id=d.batch ORDER BY d.batch LIMIT 8',
  )
  const complete = db.prepare('DELETE FROM domain_dirty WHERE batch=? AND revision=?')
  const addDomain = db.prepare('INSERT INTO domain_refs VALUES(?,?)')
  const matches = db.prepare(`SELECT data FROM batches WHERE id IN
    (SELECT batch FROM domain_refs WHERE tag=? UNION ALL SELECT batch FROM domain_dirty)
    AND last>=? AND first<? ORDER BY id DESC`)
  function buildDomains() {
    const rows = nextDomains.all()
    if (!rows.length) return false
    const tags = rows.map(({ data }) =>
      Array.from(new Set(unpack(data, key).map((e) => e.domain)), domainTag),
    )
    db.exec('BEGIN IMMEDIATE')
    rows.forEach(({ batch, revision }, i) => {
      if (complete.run(batch, revision).changes) for (const tag of tags[i]) addDomain.run(tag, batch)
    })
    db.exec('COMMIT')
    return true
  }
  function read({ filter, cutoff, max, end }) {
    if (filter.field === 'domain') {
      const summary = relationRows(filter)
      // One SQLite snapshot includes unfinished batches. Always check the
      // original name, outcome and timestamps inside the authenticated data.
      for (const row of matches.iterate(domainTag(filter.name), cutoff, end)) {
        for (const event of unpack(row.data, key))
          if (event.time >= cutoff && event.time < end) summary.record(event, filter)
      }
      return summary.result(max)
    }
    const summary = relationRows(filter, cutoff)
    const from = Math.max(filter.period.from, cutoff),
      to = filter.period.to
    const aligned = Math.ceil(from / interval) * interval
    function scan(rows, start, end) {
      for (const batch of rows)
        for (const e of unpack(batch.data, key))
          if (e.time >= start && e.time < end) summary.record(e, filter)
    }
    db.exec('BEGIN')
    if (from < to) {
      if (from < aligned) scan(edge.iterate(from, aligned), from, aligned)
      for (const row of fragments.iterate(tag(filter), aligned, to))
        summary.merge(unpack(row.data, indexKey, 8 * 1024 * 1024), true)
      for (const { part } of pending.all()) scan(partRows(part, aligned, to), aligned, to)
    }
    db.exec('COMMIT')
    return summary.result(max)
  }
  function rollback() {
    if (db.isTransaction) db.exec('ROLLBACK')
  }
  parentPort.on('message', (job) => {
    let result = null
    try {
      result = read(job)
    } catch {
      rollback()
    }
    parentPort.postMessage({ id: job.id, result })
  })
  function step() {
    try {
      const more = buildDomains()
      if (build() || more) return setImmediate(step)
    } catch {
      rollback()
    }
    setTimeout(step, 1500)
  }
  step()
}
