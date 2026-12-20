import { mkdirSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { storage } from './storage.mjs'
import { inspectReply, parseQuery } from './wire.mjs'

// A one-use handoff between processes. Chunking bounds peak memory even for
// 65,536 large replies. Never put cache files in a signed application overlay.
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
  const policy = upstreams()
  let failed = false
  function warn() {
    if (!failed) console.warn('DNS-Cache konnte nicht übertragen werden. Datenvolume prüfen.')
    failed = true
  }
  function discard() {
    try {
      manifest.remove()
      for (const path of readdirSync(folder))
        if (/^(?:part-\d+\.enc(?:\.tmp)?|responses\.enc\.tmp)$/.test(path)) unlinkSync(join(folder, path))
    } catch {
      warn()
    }
  }
  function restore() {
    try {
      mkdirSync(folder, { recursive: true, mode: 0o700 })
      const meta = manifest.load()
      if (
        !limit() ||
        meta?.version !== 1 ||
        meta.policy !== policy ||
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
        for (const [key, wire, age, source, hits, dnssec, preloaded] of block.rows) {
          if (!Number.isFinite(age) || age < 0 || typeof key !== 'string' || typeof wire !== 'string')
            continue
          const data = Buffer.from(wire, 'base64')
          if (data.length > 4096) continue
          const q = parseQuery(
            Buffer.concat([data.subarray(0, 2), Buffer.from(key.split(':').at(-1), 'base64')]),
          )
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
            continue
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
          if (cache.size > limit()) cache.delete(cache.keys().next().value)
        }
      }
    } catch {
      cache.clear()
      warn()
    } finally {
      discard()
    }
  }
  function save() {
    discard()
    if (!cache.size || !limit()) return
    try {
      const start = now(),
        saved = clock()
      let rows = [],
        parts = 0
      function flush() {
        if (!rows.length) return
        part(parts).save({ index: parts, saved, rows })
        parts++
        rows = []
      }
      for (const [key, item] of cache) {
        const age = Math.ceil(start - item.at)
        if (age < 0 || age >= item.ttl * 1000) continue
        rows.push([
          key,
          item.data.toString('base64'),
          age,
          item.source,
          item.hits,
          item.dnssec,
          item.preloaded,
        ])
        if (rows.length === 256) flush()
      }
      flush()
      if (parts) manifest.save({ version: 1, policy: upstreams(), saved, parts })
    } catch {
      warn()
      discard()
    }
  }
  restore()
  return {
    save,
    discard,
    get failed() {
      return failed
    },
  }
}
