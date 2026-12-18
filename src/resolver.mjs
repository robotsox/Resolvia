import { upstreamPool } from './upstream-pool.mjs'
import { forward } from './upstream.mjs'
import { parseQuery, localReply, status, domain } from './wire.mjs'

export function resolver(settings, exchange = forward, now = () => performance.now()) {
  const history = new Map(),
    log = [],
    cache = new Map()
  const minutes = new Map(),
    rankings = new Map()
  function top(category, cutoff, max) {
    const totals = new Map()
    for (const [time, groups] of rankings) {
      if (time < cutoff) continue
      for (const [label, n] of groups[category]) totals.set(label, (totals.get(label) ?? 0) + n)
    }
    return [...totals].sort((a, b) => b[1] - a[1]).slice(0, max)
  }
  const currentRevision = () => settings.cacheRevision ?? settings.revision
  const limit = () => (settings.value.cache === false ? 0 : (settings.value.cacheLimit ?? 2048))
  let generation = 0,
    hits = 0,
    misses = 0,
    evictions = 0
  function clearCache(name) {
    // Responses already in flight must not repopulate entries after a purge.
    generation++
    const before = cache.size
    if (name === undefined) cache.clear()
    else for (const [key, item] of cache) if (item.name === name) cache.delete(key)
    return before - cache.size
  }
  function reconcile() {
    if (revision !== currentRevision()) {
      clearCache()
      revision = currentRevision()
    }
    while (cache.size > limit()) {
      cache.delete(cache.keys().next().value)
      evictions++
    }
  }
  function prune() {
    const time = now()
    for (const [key, item] of cache) if (item.at + item.ttl * 1000 <= time) cache.delete(key)
    reconcile()
    return time
  }
  function inspect({ action, name = '', page = 0 }) {
    if (typeof name !== 'string' || !Number.isSafeInteger(page) || page < 0 || page > 65536)
      throw Error('Ungültige Cache-Abfrage.')
    const target = name === '.' ? '.' : domain(name.trim())
    if ((name.trim() || action === 'remove') && !target) throw Error('Bitte eine gültige Domain eingeben.')
    const time = prune()
    if (action === 'remove') return { removed: clearCache(target) }
    if (action === 'clear') return { removed: clearCache() }
    if (action !== 'inspect') throw Error('Unbekannte Cache-Aktion.')
    const items = []
    let bytes = 0
    for (const item of cache.values()) {
      bytes += item.data.length
      if (!target || target === item.name) items.push(item)
    }
    const size = 25
    const pages = Math.max(1, Math.ceil(items.length / size))
    page = Math.min(page, pages - 1)
    const end = items.length - page * size
    const entries = items
      .slice(Math.max(0, end - size), end)
      .reverse()
      .map((item) => ({
        name: item.name,
        type: item.type,
        addresses: item.addresses,
        aliases: item.aliases,
        source: item.source,
        hits: item.hits,
        bytes: item.data.length,
        ttl: Math.ceil(item.ttl - (time - item.at) / 1000),
        expires: Date.now() + Math.ceil(item.ttl * 1000 - (time - item.at)),
      }))
    return {
      name: target,
      shared,
      total: cache.size,
      limit: limit(),
      hits,
      misses,
      evictions,
      bytes,
      matched: items.length,
      entries,
      page,
      pages,
    }
  }
  let revision = currentRevision(),
    active = 0
  const interval = 15 * 60000
  const { timings, benchmark, request } = upstreamPool(settings, exchange)
  const pending = new Map()
  let shared = 0
  function snapshot(max = 5) {
    prune()
    const now = Math.floor(Date.now() / interval)
    const series = Array.from({ length: 96 }, (_, i) => {
      const key = now - 95 + i
      return {
        time: key * interval,
        total: 0,
        blocked: 0,
        cached: 0,
        eligible: 0,
        errors: 0,
        ms: 0,
        ...history.get(key),
      }
    })
    const minute = Math.floor(Date.now() / 60000)
    const perMinute = Array.from({ length: 60 }, (_, i) => ({
      time: (minute - 59 + i) * 60000,
      total: minutes.get(minute - 59 + i) ?? 0,
    }))
    const leaders = ['clients', 'upstreams', 'domains'].map((category) => top(category, now - 95, max))
    return {
      series,
      perMinute,
      leaders,
      shared,
      upstreamTimings: timings(),
      log: settings.value.logging ? log : [],
      cacheSize: cache.size,
    }
  }
  function record(event, eligible) {
    const key = Math.floor(event.time / interval)
    const slot = history.get(key) ?? { total: 0, blocked: 0, cached: 0, eligible: 0, errors: 0, ms: 0 }
    slot.total++
    if (eligible) slot.eligible++
    slot.ms += event.ms
    if (event.kind !== 'forward') slot[event.kind]++
    history.set(key, slot)
    if (history.size > 96) history.delete(history.keys().next().value)
    const minute = Math.floor(event.time / 60000)
    minutes.set(minute, (minutes.get(minute) ?? 0) + 1)
    if (minutes.size > 60) minutes.delete(minutes.keys().next().value)
    if (settings.value.logging) {
      const groups = rankings.get(key) ?? { clients: new Map(), upstreams: new Map(), domains: new Map() }
      function increment(group, label) {
        if (group.has(label) || group.size < 1000) group.set(label, (group.get(label) ?? 0) + 1)
      }
      increment(groups.clients, event.client)
      increment(groups.domains, event.domain)
      if (event.source && event.kind !== 'cached') increment(groups.upstreams, event.source)
      rankings.set(key, groups)
      if (rankings.size > 96) rankings.delete(rankings.keys().next().value)
      log.unshift(event)
      if (log.length > 250) log.pop()
    }
  }
  async function answer(packet, protocol, client = 'Admin-Test') {
    const q = parseQuery(packet)
    const start = performance.now()
    reconcile()
    const version = currentRevision(),
      epoch = generation
    const finish = (data, kind, code, source = '', addresses = []) => {
      const event = {
        time: Date.now(),
        domain: q.name || '.',
        type: q.label,
        protocol,
        client,
        kind,
        source,
        status: status(code),
        ms: Math.round((performance.now() - start) * 10) / 10,
      }
      record(event, q.cacheable && limit() > 0 && kind !== 'blocked')
      if (protocol === 'UDP' && data.length > q.limit) data = localReply(packet, q, code & 15, true)
      return { data, event, addresses }
    }
    const block = () => finish(localReply(packet, q, 3), 'blocked', 3)
    const fail = () => finish(localReply(packet, q, 2), 'errors', 2)
    if (settings.blocked(q.name)) return block()
    const key = q.cacheable ? packet.subarray(2).toString('base64') : null
    const hit = cache.get(key)
    if (hit) {
      const age = Math.floor((now() - hit.at) / 1000)
      if (age < hit.ttl) {
        hits++
        hit.hits++
        cache.delete(key)
        cache.set(key, hit)
        const data = Buffer.from(hit.data)
        data.writeUInt16BE(q.id)
        for (const pos of hit.offsets) data.writeUInt32BE(data.readUInt32BE(pos) - age, pos)
        return finish(data, 'cached', 0, hit.source, hit.addresses)
      }
      cache.delete(key)
    }
    if (q.cacheable && limit()) misses++
    // Exact wire question (including flags and EDNS), independent transaction IDs.
    const existing = key && pending.get(key)
    const reuse = existing && existing.epoch === epoch
    if (reuse && existing.waiters >= 256) return fail()
    if (!reuse && active >= 128) return fail()
    const job = reuse ? existing : { epoch, waiters: 0, work: request(packet, q) }
    if (reuse) {
      shared++
      job.waiters++
    } else {
      active++
      if (key) pending.set(key, job)
    }
    try {
      const result = await job.work
      if (!result) return fail()
      const { source, reply } = result
      if (settings.blocked(q.name) || reply.aliases.some(settings.blocked)) return block()
      const hostname = new URL(source).hostname
      if (
        !reuse &&
        limit() > 0 &&
        q.cacheable &&
        epoch === generation &&
        version === currentRevision() &&
        reply.ttl &&
        reply.data.length <= 4096
      ) {
        cache.delete(key)
        cache.set(key, { ...reply, name: q.name || '.', type: q.label, hits: 0, source: hostname, at: now() })
        reconcile()
      }
      const data = reuse ? Buffer.from(reply.data) : reply.data
      if (reuse) data.writeUInt16BE(q.id)
      return finish(
        data,
        [0, 3].includes(reply.code) ? 'forward' : 'errors',
        reply.code,
        hostname,
        reply.addresses,
      )
    } finally {
      if (!reuse) {
        active--
        if (key && pending.get(key) === job) pending.delete(key)
      }
    }
  }
  return {
    answer,
    benchmark,
    snapshot,
    clearLog: () => {
      log.length = 0
      rankings.clear()
    },
    clearCache,
    inspect,
    reconcile,
  }
}
