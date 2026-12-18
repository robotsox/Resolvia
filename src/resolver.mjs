import { forward } from './upstream.mjs'
import { parseQuery, localReply, status } from './wire.mjs'

export function resolver(settings, exchange = forward) {
  const history = new Map(),
    log = [],
    cache = new Map()
  const minutes = new Map(),
    rankings = new Map()
  function top(category, cutoff) {
    const totals = new Map()
    for (const [time, groups] of rankings) {
      if (time < cutoff) continue
      for (const [label, n] of groups[category]) totals.set(label, (totals.get(label) ?? 0) + n)
    }
    return [...totals].sort((a, b) => b[1] - a[1]).slice(0, 5)
  }
  let revision = settings.revision,
    active = 0
  const interval = 15 * 60000
  function snapshot() {
    const now = Math.floor(Date.now() / interval)
    const series = Array.from({ length: 96 }, (_, i) => {
      const key = now - 95 + i
      return { time: key * interval, total: 0, blocked: 0, cached: 0, errors: 0, ms: 0, ...history.get(key) }
    })
    const minute = Math.floor(Date.now() / 60000)
    const perMinute = Array.from({ length: 60 }, (_, i) => ({
      time: (minute - 59 + i) * 60000,
      total: minutes.get(minute - 59 + i) ?? 0,
    }))
    const leaders = ['clients', 'upstreams', 'domains'].map((category) => top(category, now - 95))
    return { series, perMinute, leaders, log: settings.value.logging ? log : [], cacheSize: cache.size }
  }
  function record(event) {
    const key = Math.floor(event.time / interval)
    const slot = history.get(key) ?? { total: 0, blocked: 0, cached: 0, errors: 0, ms: 0 }
    slot.total++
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
    const version = settings.revision
    if (version !== revision) {
      cache.clear()
      revision = version
    }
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
      record(event)
      if (protocol === 'UDP' && data.length > q.limit) data = localReply(packet, q, code & 15, true)
      return { data, event, addresses }
    }
    const block = () => finish(localReply(packet, q, 3), 'blocked', 3)
    const fail = () => finish(localReply(packet, q, 2), 'errors', 2)
    if (settings.blocked(q.name)) return block()
    const key = packet.subarray(2).toString('base64')
    const hit = cache.get(key)
    if (hit) {
      const age = Math.floor((performance.now() - hit.at) / 1000)
      if (age < hit.ttl) {
        const data = Buffer.from(hit.data)
        data.writeUInt16BE(q.id)
        for (const pos of hit.offsets) data.writeUInt32BE(data.readUInt32BE(pos) - age, pos)
        return finish(data, 'cached', 0, hit.source, hit.addresses)
      }
      cache.delete(key)
    }
    if (active >= 128) return fail()
    active++
    try {
      for (const source of settings.value.upstreams) {
        let reply
        try {
          reply = await exchange(source, packet, q, { allowPrivate: settings.allowPrivate })
        } catch {
          continue
        }
        if ([2, 5].includes(reply.code) && source !== settings.value.upstreams.at(-1)) continue
        if (settings.blocked(q.name) || reply.aliases.some(settings.blocked)) return block()
        if (
          settings.value.cache !== false &&
          version === settings.revision &&
          reply.ttl &&
          reply.data.length <= 4096
        ) {
          if (cache.size >= 2048) cache.delete(cache.keys().next().value)
          cache.set(key, { ...reply, source: new URL(source).hostname, at: performance.now() })
        }
        return finish(
          reply.data,
          [0, 3].includes(reply.code) ? 'forward' : 'errors',
          reply.code,
          new URL(source).hostname,
          reply.addresses,
        )
      }
      return fail()
    } finally {
      active--
    }
  }
  return {
    answer,
    snapshot,
    clearLog: () => {
      log.length = 0
      rankings.clear()
    },
    clearCache: () => cache.clear(),
  }
}
