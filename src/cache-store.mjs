import { legacyCleanup } from './legacy-cleanup.mjs'
import { join } from 'node:path'
import { sqliteStore, transaction } from './sqlite-store.mjs'
import { storage } from './storage.mjs'
import { inspectReply, parseQuery } from './wire.mjs'

// The lookup path only marks changed keys. Persist encrypted deltas in small
// transactions and flush the remainder before a graceful shutdown.
export function cacheStore(dir, cache, settings, now, limit, clock = Date.now) {
  if (!dir) return
  const folder = join(dir, 'cache')
  const manifest = storage(folder, undefined, 'responses')
  const part = (index) => storage(folder, undefined, 'part-' + index, 'responses')
  const upstreams = () =>
    (settings.value.profiles?.length || settings.value.fallbacks?.length
      ? JSON.stringify([settings.value.profiles, settings.value.fallbacks])
      : '') +
    (settings.value.dnssec ? 'dnssec-v1:' : '') +
    JSON.stringify(
      settings.value.zones?.length
        ? [settings.value.upstreams, settings.value.zones]
        : settings.value.upstreams,
    )
  let vault,
    policy,
    put,
    remove,
    failed = false,
    order = 0,
    timer,
    closed = false
  const persisted = new Map(),
    dirty = new Set()
  function warn() {
    if (!failed) console.warn('DNS-Cache konnte nicht übertragen werden. Datenvolume prüfen.')
    failed = true
  }
  function accept(row, start, downtime) {
    const [key, wire, age, source, hits, dnssec, preloaded] = row
    if (!Number.isFinite(age) || age < 0 || typeof key !== 'string' || typeof wire !== 'string') return
    const data = Buffer.from(wire, 'base64')
    if (data.length > 4096) return
    const q = parseQuery(Buffer.concat([data.subarray(0, 2), Buffer.from(key.split(':').at(-1), 'base64')]))
    const reply = inspectReply(data, q)
    if (dnssec !== 'secure') data[3] &= ~32
    const elapsed = age + downtime
    if (
      !reply.ttl ||
      (reply.negative && !settings.value.negative) ||
      elapsed >= reply.ttl * 1000 ||
      settings.rewrite(q.name) ||
      settings.blocked(q.name) ||
      reply.aliases.some(settings.blocked)
    )
      return
    cache.set(key, {
      ...reply,
      preloaded:
        preloaded === true && [1, 28].includes(q.type) && !reply.negative && reply.addresses.length > 0,
      profile: key.includes(':')
        ? settings.value.profiles?.find((p) => key.startsWith(p.id + ':'))?.name
        : undefined,
      protected: !!(
        settings.value.dnssec ||
        q.dnssec ||
        q.flags & 16 ||
        [43, 46, 47, 48, 50].includes(q.type)
      ),
      zone: settings.value.zones?.some((z) => q.name === z.name || q.name.endsWith('.' + z.name)),
      dnssec,
      ...(dnssec && { expires: clock() + reply.ttl * 1000 - elapsed }),
      data,
      name: q.name || '.',
      type: q.label,
      source,
      hits,
      at: start - elapsed,
    })

    return key
  }
  function legacy() {
    const meta = manifest.load()
    if (
      !limit() ||
      meta?.version !== 1 ||
      meta.policy !== upstreams() ||
      !Number.isInteger(meta.parts) ||
      meta.parts < 1 ||
      meta.parts > 256 ||
      !Number.isSafeInteger(meta.saved)
    )
      return
    const start = now(),
      downtime = clock() - meta.saved
    if (downtime < 0 || downtime >= 3600000) return
    for (let i = 0; i < meta.parts; i++) {
      const block = part(i).load()
      if (block.index !== i || block.saved !== meta.saved || block.rows.length > 256) throw Error()
      for (const row of block.rows) {
        accept(row, start, downtime)
        if (cache.size > limit()) cache.delete(cache.keys().next().value)
      }
    }
  }
  function changed(key) {
    if (cache.has(key) || persisted.has(key)) {
      dirty.delete(key)
      dirty.add(key)
    } else dirty.delete(key)
  }
  function reset() {
    dirty.clear()
    for (const key of persisted.keys()) dirty.add(key)
  }
  function discard() {
    if (!vault || closed) return
    try {
      vault.db.exec('DELETE FROM answers')
      persisted.clear()
      dirty.clear()
      for (const key of cache.keys()) dirty.add(key)
      order = 0
    } catch {
      warn()
      reset()
    }
  }
  function save(batch = false, remaining = dirty.size) {
    if (closed || !vault) return
    clearImmediate(timer)
    try {
      const current = vault.tag(upstreams())
      if (policy !== current) {
        discard()
        policy = current
      }
      if (!dirty.size) return
      for (;;) {
        const start = now(),
          saved = clock()
        const changes = []
        for (const key of dirty) {
          const item = cache.get(key),
            tag = persisted.get(key) ?? vault.tag(key)
          const age = item ? Math.ceil(start - item.at) : 0
          if (
            !item ||
            !limit() ||
            age < 0 ||
            age >= item.ttl * 1000 ||
            (item.expires && item.expires <= saved)
          ) {
            changes.push({ key, tag })
          } else {
            const seq = ++order
            const row = [
              key,
              item.data.toString('base64'),
              age,
              item.source,
              item.hits,
              item.dnssec,
              item.preloaded,
              saved,
            ]
            changes.push({ key, tag, seq, data: vault.seal(policy + ':' + tag + ':' + seq, row) })
          }
          if (changes.length >= 256) break
        }
        transaction(vault.db, () => {
          for (const { tag, seq, data } of changes) {
            if (data) put.run(tag, seq, policy, data)
            else remove.run(tag)
          }
        })
        for (const { key, tag, data } of changes) {
          dirty.delete(key)
          if (data) persisted.set(key, tag)
          else persisted.delete(key)
        }
        remaining -= changes.length
        if (!dirty.size || (batch && remaining <= 0)) break
        if (batch) {
          timer = setImmediate(() => save(true, remaining))
          break
        }
      }
    } catch {
      warn()
    }
  }
  function restore() {
    vault = sqliteStore(
      folder,
      'answers',
      `
      CREATE TABLE IF NOT EXISTS answers(tag TEXT PRIMARY KEY,seq INTEGER,policy TEXT,data BLOB NOT NULL) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS recency ON answers(seq);`,
    )
    const { db } = vault
    const cleanup = legacyCleanup(db, folder, 'responses')
    policy = vault.tag(upstreams())
    put = db.prepare('INSERT OR REPLACE INTO answers VALUES(?,?,?,?)')
    remove = db.prepare('DELETE FROM answers WHERE tag=?')
    if (!db.prepare('PRAGMA user_version').get().user_version) {
      db.exec('DELETE FROM answers')
      legacy()
      for (const key of cache.keys()) dirty.add(key)
      save()
      if (failed) return
      transaction(db, () => {
        for (const row of db.prepare('SELECT * FROM answers').iterate())
          vault.open(policy + ':' + row.tag + ':' + row.seq, row.data)
        cleanup.register()
        db.exec('PRAGMA user_version=1')
      })
    } else {
      const start = now(),
        wall = clock(),
        stale = []
      for (const row of db.prepare('SELECT * FROM answers ORDER BY seq').iterate()) {
        if (!limit() || policy !== row.policy) {
          stale.push(row.tag)
          continue
        }
        let data
        try {
          data = vault.open(policy + ':' + row.tag + ':' + row.seq, row.data)
        } catch {
          stale.push(row.tag)
          warn()
          continue
        }
        const downtime = wall - data[7]
        const key = downtime >= 0 && downtime < 3600000 && accept(data, start, downtime)
        if (!key) {
          stale.push(row.tag)
          continue
        }
        persisted.set(key, row.tag)
        order = row.seq
        if (cache.size > limit()) {
          const oldest = cache.keys().next().value
          stale.push(persisted.get(oldest))
          persisted.delete(oldest)
          cache.delete(oldest)
        }
      }
      if (stale.length)
        transaction(db, () => {
          for (const tag of stale) remove.run(tag)
        })
    }
    cleanup.finish()
  }
  try {
    restore()
  } catch {
    cache.clear()
    vault?.db.close()
    vault = undefined
    persisted.clear()
    dirty.clear()
    warn()
  }
  if (vault) {
    cache.changed = changed
    cache.resetChanges = reset
  }
  return {
    save,
    discard,
    close() {
      if (closed) return
      closed = true
      clearImmediate(timer)
      vault?.db.close()
    },
    get failed() {
      return failed
    },
  }
}
