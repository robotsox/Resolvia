import { dnssecValidator, probeDnssec } from './dnssec.mjs'
import { privateClients } from './client-networks.mjs'
import { zoneFor, zoneServer } from './zones.mjs'
import { cacheStore } from './cache-store.mjs'
import { upstreamPool } from './upstream-pool.mjs'
import { queryLog } from './query-log.mjs'
import { historyStore, interval } from './history.mjs'
import { outcomeOf } from './relations.mjs'
import { domainRanks, clientKey, topRows, mergeDetails } from './statistics.mjs'
import { rewriteReply, ptrReply } from './rewrites.mjs'
import { dnsTransport, forward } from './upstream.mjs'
import { parseQuery, makeQuery, localReply, errorReply, status, domain } from './wire.mjs'

export function resolver(settings, exchange = forward, now = () => performance.now(), dir) {
  const transport = exchange === forward ? dnsTransport(settings.allowPrivate) : undefined
  if (transport) exchange = transport.exchange
  const validator = dnssecValidator((source, body, q, options) =>
    exchange(source, body, q, { ...options, allowPrivate: settings.allowPrivate }),
  )
  const stats = historyStore(settings, dir)
  const { history, minutes, rankings } = stats
  const queries = queryLog(settings, dir)
  const cache = new Map()
  function top(category, cutoff, max, details, split) {
    const totals = new Map()
    for (const [time, groups] of rankings) {
      if (time < cutoff) continue
      for (const [label, n] of groups[category]) {
        totals.set(label, (totals.get(label) ?? 0) + (Array.isArray(n) ? n[0] : n))
        if (category === 'domains' && Array.isArray(n)) {
          split.add(0, label, n[7], n[8], n[9], n[10])
          split.add(1, label, n[2], 0, n[11] ?? 0, n[12] ?? 0)
        }
      }
    }
    const clients = category === 'clients'
    const rows = topRows(totals, max, clients)
    if (details)
      details.push(
        rows.map(([label, , alias]) => {
          const key = clients ? clientKey(label, alias) : label
          const summary = [0, 0, 0, 0, 0, 0]
          for (const [time, groups] of rankings) {
            if (time < cutoff) continue
            const value = groups[category].get(key)
            if (Array.isArray(value)) mergeDetails(summary, value, 1)
          }
          return summary
        }),
      )
    return rows
  }
  const currentRevision = () => settings.cacheRevision ?? settings.revision
  const limit = () => (settings.value.cache === false ? 0 : (settings.value.cacheLimit ?? 2048))
  const transfer = cacheStore(dir, cache, settings, now, limit)
  let generation = 0
  const scope = () =>
    JSON.stringify([
      settings.value.upstreams,
      settings.value.zones,
      settings.value.dnssec,
      settings.value.profiles,
      settings.value.fallbacks,
      settings.value.negative,
      settings.value.staleSeconds,
    ])
  let upstreams = scope()
  const mayServe = (item) =>
    settings.value.staleSeconds &&
    !item.signed &&
    !item.negative &&
    !item.dnssec &&
    !item.protected &&
    !item.zone &&
    item.code === 0
  function revalidateCache() {
    generation++
    const next = scope()
    if (next !== upstreams) {
      cache.clear()
      validator.clear()
    } else
      for (const [key, item] of cache)
        if (settings.rewrite(item.name) || settings.blocked(item.name) || item.aliases.some(settings.blocked))
          cache.delete(key)
    upstreams = next
    revision = currentRevision()
    prune()
  }
  function clearCache(name) {
    // Responses already in flight must not repopulate entries after a purge.
    generation++
    latestHit = undefined
    transfer?.discard()
    const before = cache.size
    if (name === undefined) {
      cache.clear()
      validator.clear()
    } else for (const [key, item] of cache) if (item.name === name) cache.delete(key)
    upstreams = scope()
    return before - cache.size
  }
  function reconcile() {
    if (revision !== currentRevision()) {
      clearCache()
      revision = currentRevision()
    }
    while (cache.size > limit()) {
      cache.delete(cache.keys().next().value)
      stats.slot().evictions++
    }
  }
  function prune() {
    const time = now()
    for (const [key, item] of cache)
      if (item.at + (item.ttl + (mayServe(item) ? settings.value.staleSeconds : 0)) * 1000 <= time)
        cache.delete(key)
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
        negative: !!item.negative,
        profile: item.profile,
        stale: time >= item.at + item.ttl * 1000,
        ttl: Math.max(0, Math.ceil(item.ttl - (time - item.at) / 1000)),
        expires: Date.now() + Math.ceil(item.ttl * 1000 - (time - item.at)),
      }))
    return {
      name: target,
      ...stats.summary().totals,
      total: cache.size,
      limit: limit(),
      bytes,
      matched: items.length,
      entries,
      page,
      pages,
    }
  }
  let revision = currentRevision(),
    active = 0
  const { timings, benchmark, request, closePool } = upstreamPool(settings, exchange)
  const pending = new Map()
  let latestHit
  function withoutGroups(row) {
    if (!row?.profiles) return row
    const { profiles, ...totals } = row
    return totals
  }
  function snapshot(max = 5, logLimit = 1000, detailed = false, period = 96, includeWindows = false) {
    prune()
    const { daily, storageError } = stats.summary()
    const now = Math.floor(Date.now() / interval)
    const series = Array.from({ length: 96 }, (_, i) => {
      const key = now - 95 + i
      return {
        time: key * interval,
        total: 0,
        blocked: 0,
        cached: 0,
        rewritten: 0,
        secure: 0,
        insecure: 0,
        bogus: 0,
        indeterminate: 0,
        eligible: 0,
        errors: 0,
        ms: 0,
        ...withoutGroups(history.get(key)),
      }
    })
    const minute = Math.floor(Date.now() / 60000)
    const perMinute = Array.from({ length: 60 }, (_, i) => ({
      time: (minute - 59 + i) * 60000,
      total: minutes.get(minute - 59 + i) ?? 0,
    }))
    const minuteTotals = Array.from({ length: 1440 }, (_, i) => {
      const key = minute - 1439 + i
      return key < stats.firstMinute ? null : (minutes.get(key) ?? 0)
    })
    // Build additional rank windows from the same clock, without re-reading the
    // cache, retention history or minute array for every cluster report.
    function windowStats(length) {
      const cutoff = now - length + 1
      const details = detailed ? [] : undefined
      const split = domainRanks()
      const leaders = ['clients', 'upstreams', 'domains'].map((category) =>
        top(category, cutoff, max, details, split),
      )
      return {
        leaders,
        domainRanks: split.top(max),
        profileTotals: stats.profileTotals(cutoff, now + 1),
        ...(details && { details }),
        shared: series.slice(-length).reduce((sum, p) => sum + (p.shared ?? 0), 0),
        upstreamTimings: timings(cutoff * interval),
      }
    }
    return {
      series,
      perMinute,
      minuteTotals,
      ...windowStats(period),
      ...(includeWindows && { windows: { 4: windowStats(4), 24: windowStats(24) } }),
      daily,
      storageError: storageError || queries.failed || !!transfer?.failed,
      log: queries.latest(logLimit).filter((row) => row.time >= (now - period + 1) * interval),
      cacheSize: cache.size,
    }
  }
  async function archive(range, max = 501, logLimit = 0, detailed = true) {
    prune()
    const data = await stats.archive(range)
    const cut = (rows) => rows.slice(0, max)
    return {
      ...data,
      leaders: data.leaders.map(cut),
      domainRanks: data.domainRanks.map(cut),
      details: detailed ? data.details.map(cut) : undefined,
      cacheSize: cache.size,
      upstreamTimings: timings(range.from, range.to),
      log: logLimit ? await queries.inRange(range, logLimit) : [],
      storageError: stats.summary().storageError || queries.failed || !!transfer?.failed,
    }
  }
  function record(event, eligible) {
    const groups = stats.record(event, eligible)
    if (groups) {
      function increment(group, label) {
        const value = group.get(label)
        if (value === undefined && group.size >= 1000) return
        // Keep legacy totals separate from samples with complete measurements.
        const row = Array.isArray(value) ? value : [value ?? 0, 0, 0, 0, 0, 0, 0]
        row[0]++
        row[1]++
        if (event.kind === 'blocked') row[2]++
        if (event.kind === 'cached') row[3]++
        if (event.kind === 'errors') row[4]++
        row[5] += Math.round(event.ms * 10)
        row[6] = event.time
        if (group === groups.domains) {
          // Extra fields are appended so older encrypted buckets still load.
          if (row.length === 7) row.push(0, 0, 0, 0, 0, 0)
          const outcome = outcomeOf(event)
          if (outcome === 'allowed') {
            row[7]++
            if (event.kind === 'cached') row[8]++
            row[9] += Math.round(event.ms * 10)
            row[10] = event.time
          } else if (outcome === 'blocked') {
            row[11] += Math.round(event.ms * 10)
            row[12] = event.time
          }
        }
        if (row !== value) group.set(label, row)
      }
      increment(groups.clients, clientKey(event.client, event.publicName))
      increment(groups.domains, event.domain)
      if (event.source && event.kind !== 'cached') increment(groups.upstreams, event.source)
      queries.add(event)
    }
  }
  async function answer(
    packet,
    protocol,
    client = 'Admin-Test',
    publicName = false,
    clientIP = ['UDP', 'TCP', 'DoT', 'DoQ'].includes(protocol) ? client : undefined,
    internal = false,
    deviceId,
    refresh = false,
  ) {
    const q = parseQuery(packet)
    const start = performance.now()
    reconcile()
    const version = currentRevision(),
      epoch = generation
    const checking = settings.value.dnssec
    const profile = settings.profile?.(clientIP, deviceId)
    const reasonFor = profile?.blockReason ?? settings.blockReason
    const lookup = (name) => profile?.lookup(name) ?? settings.rewrite(name, clientIP)
    let dnssec,
      usedTransport,
      stale = false,
      fallback = false
    const finish = (data, kind, code, source = '', addresses = [], block, rewrite, ede) => {
      const event = {
        time: Date.now(),
        domain: q.name || '.',
        type: q.label,
        protocol,
        client,
        ...(publicName ? { publicName: true } : {}),
        kind,
        ...(profile && { profile: profile.name, profileId: profile.id, deviceLabel: profile.label }),
        ...(stale && { stale }),
        ...(fallback && { fallback }),
        ...(dnssec && { dnssec }),
        ...(usedTransport && { transport: usedTransport }),
        ...(block && { block }),
        ...(q.edns && ede !== undefined && { ede }),
        ...(rewrite && { rewrite: { ...rewrite, addresses: addresses.slice(0, 16) } }),
        source,
        status: status(code),
        ms: Math.round((performance.now() - start) * 10) / 10,
      }
      if (!internal && !refresh)
        record(event, q.cacheable && limit() > 0 && kind !== 'blocked' && kind !== 'rewritten')
      if (protocol === 'UDP' && data.length > q.limit) data = localReply(packet, q, code & 15, true)
      return { data, event, addresses }
    }
    const block = (reason) =>
      finish(
        errorReply(packet, q, 3, 15, 'Blocked by Resolvia policy'),
        'blocked',
        3,
        '',
        [],
        reason,
        undefined,
        15,
      )
    const fail = (info = 0, server = '') =>
      finish(
        errorReply(
          packet,
          q,
          2,
          info,
          info === 6
            ? 'DNSSEC Bogus'
            : info === 5
              ? 'DNSSEC Indeterminate'
              : info === 22
                ? 'No reachable upstream'
                : 'Resolution failed',
        ),
        'errors',
        2,
        server,
        [],
        undefined,
        undefined,
        info,
      )
    const direct = reasonFor(q.name)
    if (direct) return block(direct)
    const zone = zoneFor(settings.value.zones, q.name)
    if (q.type === 12) {
      const ptr = profile?.local.reverse(q.name, clientIP, true) ?? settings.reverse?.(q.name, clientIP, zone)
      if (ptr !== undefined) {
        const rule = ptr && !reasonFor(ptr.name) ? ptr : null
        return finish(
          ptrReply(packet, q, rule),
          'rewritten',
          rule ? 0 : 3,
          '',
          rule ? [rule.name] : [],
          undefined,
          { name: q.name },
        )
      }
    }
    const rewrite = lookup(q.name)
    if (rewrite) {
      // The local chain is resolved by rewriteReply. Only its final external
      // address lookup uses the normal cache, concurrency limits and upstreams.
      if (internal) return fail()
      try {
        const result = await rewriteReply(
          packet,
          q,
          rewrite,
          { rewrite: lookup, blockReason: reasonFor },
          (name) => answer(makeQuery(name, q.type), 'Alias', client, publicName, clientIP, true, deviceId),
          clientIP,
        )
        if (version !== currentRevision()) return fail()
        if (result.block) return block(result.block)
        return finish(result.data, 'rewritten', result.code, '', result.addresses, undefined, result.rewrite)
      } catch {
        return fail()
      }
    }
    if (zone) {
      if (!zone.enabled || !privateClients.matches(clientIP))
        return finish(localReply(packet, q, 5), 'errors', 5)
      if (!settings.allowPrivate) return fail(22)
    }
    const prefix = profile ? profile.id + (profile.filters ? ':on:' : ':off:') : ''
    const key = q.cacheable ? prefix + packet.toString('base64', 2) : null
    const hit = !refresh && cache.get(key)
    if (hit) {
      const age = Math.floor((now() - hit.at) / 1000)
      if (age < hit.ttl && (!hit.expires || hit.expires > Date.now())) {
        dnssec = hit.dnssec
        hit.hits++
        if (hit.negative) stats.slot().negativeHits++
        // Refresh hot entries on demand. Share the flight with later misses.
        if (
          settings.value.prefetch &&
          !zone &&
          !hit.negative &&
          hit.hits >= 3 &&
          hit.ttl >= 5 &&
          hit.ttl - age <= Math.min(60, Math.ceil(hit.ttl / 5)) &&
          !pending.has(key) &&
          active < 16 &&
          (hit.nextRefresh ?? 0) <= now()
        ) {
          hit.nextRefresh = now() + 5000
          stats.slot().prefetches++
          void answer(
            Buffer.from(packet),
            protocol,
            client,
            publicName,
            clientIP,
            internal,
            deviceId,
            true,
          ).catch(() => {})
        }
        if (latestHit !== hit) {
          cache.delete(key)
          cache.set(key, hit)
          latestHit = hit
        }
        const data = Buffer.from(hit.data)
        data.writeUInt16BE(q.id)
        for (const pos of hit.offsets)
          data.writeUInt32BE(
            (hit.negative ? Math.min(hit.ttl, data.readUInt32BE(pos)) : data.readUInt32BE(pos)) - age,
            pos,
          )
        return finish(data, 'cached', hit.code ?? 0, hit.source, hit.addresses)
      }
      if (!mayServe(hit) || age >= hit.ttl + settings.value.staleSeconds) cache.delete(key)
    }
    const miss = !refresh && q.cacheable && limit() ? stats.slot() : null
    if (miss) miss.misses++
    // Exact wire question (including flags and EDNS), independent transaction IDs.
    const existing = key && pending.get(key)
    const reuse = existing && existing.epoch === epoch
    if (reuse && existing.waiters >= 256) return fail()
    if (!reuse && active >= 128) return fail()
    function routed() {
      if (!zone) {
        const send = profile?.upstreams.length
          ? (body, query) => request(body, query, profile.upstreams)
          : request
        return checking && !(q.flags & 16) ? validator.request(send, packet, q) : send(packet, q)
      }
      const source = zoneServer(zone)
      return exchange(source, packet, q, { allowPrivate: true, timeout: 1800 }).then(
        (reply) => ({ source, reply }),
        () => null,
      )
    }
    const job = reuse ? existing : { epoch, waiters: 0, work: routed() }
    if (reuse) {
      stats.slot().shared++
      job.waiters++
    } else {
      active++
      if (key) pending.set(key, job)
    }
    try {
      const result = await job.work
      if (version !== currentRevision()) {
        if (refresh) return
        return answer(packet, protocol, client, publicName, clientIP, internal, deviceId)
      }
      if (
        hit &&
        cache.get(key) === hit &&
        mayServe(hit) &&
        epoch === generation &&
        (!result || result.reply?.code === 2) &&
        now() < hit.at + (hit.ttl + settings.value.staleSeconds) * 1000
      ) {
        const data = Buffer.from(hit.data)
        data.writeUInt16BE(q.id)
        data[3] &= ~32
        for (const pos of hit.offsets) data.writeUInt32BE(1, pos)
        if (miss) miss.misses--
        stale = true
        stats.slot().staleHits++
        return finish(data, 'cached', 0, hit.source, hit.addresses)
      }
      if (!result) return fail(22)
      fallback = !!result.fallback
      if (fallback && !reuse) stats.slot().fallbacks++
      usedTransport = result.transport ?? result.reply?.transport
      if (result.dnssec) {
        dnssec = result.dnssec
        return fail(dnssec === 'bogus' ? 6 : 5, result.source ? new URL(result.source).hostname : '')
      }
      const { source, reply } = result
      // An upstream AD bit is never evidence of local validation.
      if (reply.dnssec !== 'secure') reply.data[3] &= ~32
      for (const alias of reply.aliases) {
        const reason = reasonFor(alias)
        if (reason) return block({ ...reason, alias })
      }
      dnssec = reply.dnssec
      if (reply.negative) {
        for (const pos of reply.offsets)
          reply.data.writeUInt32BE(Math.min(reply.ttl, reply.data.readUInt32BE(pos)), pos)
      }
      // A newer authoritative negative response or zero TTL supersedes stale data.
      if (
        !reuse &&
        epoch === generation &&
        key &&
        [0, 3].includes(reply.code) &&
        (!reply.ttl || (reply.negative && !settings.value.negative))
      )
        cache.delete(key)
      const hostname = zone?.server ?? new URL(source).hostname
      if (
        !reuse &&
        limit() > 0 &&
        q.cacheable &&
        epoch === generation &&
        version === currentRevision() &&
        reply.ttl &&
        (!reply.negative || settings.value.negative) &&
        reply.data.length <= 4096
      ) {
        latestHit = undefined
        if (refresh) stats.slot().refreshed++
        cache.set(key, {
          ...reply,
          protected: !!(checking || q.dnssec || q.flags & 16 || [43, 46, 47, 48, 50].includes(q.type)),
          zone: !!zone,
          profile: profile?.name,
          ...(dnssec && { expires: Date.now() + reply.ttl * 1000 }),
          name: q.name || '.',
          type: q.label,
          hits: 0,
          source: hostname,
          at: now(),
        })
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
    probeDnssec: (source) =>
      probeDnssec(source, (value, body, q, options) =>
        exchange(value, body, q, { ...options, allowPrivate: settings.allowPrivate }),
      ),
    snapshot,
    archive,
    clearLog() {
      queries.clear()
      stats.clearNames()
    },
    queryPage: queries.page,
    relations: queries.relations,
    revalidateCache,
    flushQueries: queries.flush,
    closePool() {
      closePool()
      transport?.close()
    },
    closeQueries: queries.close,
    dayRanks: stats.dayRanks,
    checkpoint(includeCache = true) {
      if (includeCache && transfer) {
        prune()
        transfer.save()
      }
      queries.checkpoint()
      stats.checkpoint()
    },
    clearCache,
    profileTotals: stats.profileTotals,
    inspect,
    reconcile,
  }
}
