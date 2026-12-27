import { clusterLog, logFragment } from './cluster-log.mjs'
import { checkedAddress, rememberAddress } from './public-ip.mjs'
import { clusterProbes } from './cluster-probes.mjs'
import { grid, bounds, interval } from './period.mjs'
import { relationBroker, clientIdentity } from './relations.mjs'
const fields = [
  'total',
  'blocked',
  'cached',
  'eligible',
  'errors',
  'ms',
  'rewritten',
  'secure',
  'insecure',
  'bogus',
  'indeterminate',
  'ipv4',
  'ipv6',
  'knownQueries',
  'publicQueries',
]
const maxRanks = 500
const rankingKinds = ['clients', 'upstreams', 'domains']
export function retentionParts(parts) {
  const valid = [...rankingKinds, 'queries', 'history']
  if (
    !Array.isArray(parts) ||
    !parts.length ||
    parts.length > valid.length ||
    new Set(parts).size !== parts.length ||
    !parts.every((kind) => valid.includes(kind))
  )
    throw Error('Wähle die zu löschenden Daten aus.')
  return parts
}
// Keep the two top lists independent of the overall top-N cut. One domain
// can have both outcomes after a policy change or on different hosts.
function leaders(rows, limit, compare) {
  // The dashboard needs five rows. Keep ties in insertion order without sorting
  // tens of thousands of names on every poll. Larger detail views use native sort.
  if (limit > 16 || limit === undefined) return [...rows].sort(compare).slice(0, limit)
  if (!limit) return []
  const best = []
  for (const row of rows) {
    if (best.length === limit && compare(row, best[limit - 1]) >= 0) continue
    let i = best.length
    while (i && compare(row, best[i - 1]) < 0) i--
    best.splice(i, 0, row)
    if (best.length > limit) best.pop()
  }
  return best
}
export function domainRanks() {
  const groups = [new Map(), new Map()]
  function add(i, label, count, cached, elapsed, last) {
    if (!count) return
    const map = groups[i]
    const row = map.get(label) ?? [label, 0, 0, 0, 0]
    row[1] += count
    row[2] += cached
    row[3] += elapsed
    row[4] = Math.max(row[4], last)
    map.set(label, row)
  }
  return {
    add,
    top: (limit) =>
      groups.map((group) => leaders(group.values(), limit, (a, b) => b[1] - a[1] || b[4] - a[4])),
    truncated: () => groups.some((group) => group.size > maxRanks),
  }
}
// Separate user-chosen aliases from authenticated names even when the text matches.
// The optional fourth field keeps the last public address alongside the alias flag.
export function clientKey(name, publicName) {
  return (publicName ? '1' : '0') + name
}
export function topRows(counts, limit, clients, addresses) {
  const rows = leaders(counts, limit, (a, b) => b[1] - a[1])
  if (!clients) return rows
  return rows.map(([key, n]) => {
    const alias = key[0] === '1'
    const address = addresses?.get(key)
    if (address) return [key.slice(1), n, alias, address]
    return alias ? [key.slice(1), n, true] : [key.slice(1), n]
  })
}
// Ranked samples: measured, blocked, cache hits, errors, elapsed tenths of ms, last activity.
export function mergeDetails(target, source, offset = 0) {
  for (let i = 0; i < 5; i++) target[i] += source[i + offset]
  target[5] = Math.max(target[5], source[5 + offset])
}
function check(value) {
  if (!value) throw Error('Ungültiger Statistikbericht')
}
function number(value) {
  check(Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER)
  return value
}
function name(value) {
  check(typeof value === 'string' && /^[\w.-]{1,60}$/.test(value))
  return value
}
function list(values, max, project) {
  check(Array.isArray(values) && values.length <= max)
  return values.map(project)
}
function buckets(values, length, step, keys) {
  check(values.length === length)
  return list(values, length, (v, i) => {
    check(v.time % step === 0 && (!i || v.time === values[i - 1].time + step))
    return Object.fromEntries(
      ['time', ...keys].map((k) => [k, number(fields.indexOf(k) >= 6 ? (v[k] ?? 0) : v[k])]),
    )
  })
}
// Whitelist fields in both directions. Never transfer logs, access keys or upstream paths.
export function report(data, aggregate = false, detailed = false) {
  if (data.minuteTotals !== undefined) check(data.minuteTotals.length === 1440)
  const minuteTotals = data.minuteTotals
    ? list(data.minuteTotals, 1440, (n) => (n === null ? null : number(n)))
    : undefined
  return {
    series: buckets(data.series, 96, 900000, fields),
    perMinute: buckets(data.perMinute, 60, 60000, ['total']),
    daily: list(data.daily ?? [], 91, (day) => {
      check(day.time % 86400000 === 0)
      return Object.fromEntries(
        ['time', ...fields].map((k) => [k, number(fields.indexOf(k) >= 6 ? (day[k] ?? 0) : day[k])]),
      )
    }),
    ...windowReport(data, aggregate, detailed),
    minuteTotals,
    cacheSize: number(data.cacheSize),
    cacheLimit: number(data.cacheLimit),
  }
}
function windowReport(data, aggregate = false, detailed = false) {
  check(data.leaders.length === 3)
  if (data.domainRanks !== undefined) check(data.domainRanks.length === 2)
  const limit = aggregate && !detailed ? 5 : maxRanks
  if (data.details) check(data.details.length === 3)
  const details =
    data.details &&
    list(data.details, 3, (rows, i) => {
      check(rows.length === data.leaders[i].length)
      return list(rows, limit, (values, j) => {
        check(
          values.length === 6 &&
            values[0] <= data.leaders[i][j][1] &&
            values[1] + values[2] + values[3] <= values[0],
        )
        return list(values, 6, number)
      })
    })
  return {
    shared: number(data.shared),
    truncated: !!data.truncated,
    ...(details && { details }),
    domainRanks: list(data.domainRanks ?? [[], []], 2, (rows) =>
      list(rows, limit, ([label, total, cached, elapsed, last]) => {
        check(typeof label === 'string' && label.length <= 256 && cached <= total)
        return [label, number(total), number(cached), number(elapsed), number(last)]
      }),
    ),
    ...(data.profileTotals && {
      profileTotals: Object.fromEntries(
        list(Object.entries(data.profileTotals), aggregate ? 3232 : 32, ([id, row]) => {
          check(/^[0-9a-f-]{36}$/.test(id))
          return [
            id,
            Object.fromEntries(
              ['total', 'blocked', 'cached', 'ms', 'errors'].map((k) => [k, number(row[k])]),
            ),
          ]
        }),
      ),
    }),
    leaders: list(data.leaders, 3, (rows, i) =>
      list(rows, limit, (pair) => {
        check(Array.isArray(pair) && typeof pair[0] === 'string' && pair[0].length <= 256)
        const row = [pair[0], number(pair[1])]
        if (i === 0) {
          const address = checkedAddress(pair[3])
          if (address) row.push(pair[2] === true, address)
          else if (pair[2] === true) row.push(true)
        }
        return row
      }),
    ),
    upstreamTimings: list(data.upstreamTimings, aggregate ? 404 : 4, (m) => {
      if (m.samples != null)
        check(
          Number.isInteger(m.samples) &&
            m.samples >= 0 &&
            m.samples <= 50 &&
            (!m.samples || m.median <= m.p95),
        )
      // Older peers sent a boolean instead of a timestamp and no timeline.
      const timestamp = (t) => {
        check(Number.isSafeInteger(t) && t > 0 && t <= 8640000000000000)
        return t
      }
      const trace =
        m.trace === undefined
          ? undefined
          : list(m.trace, 50, (point, i) => {
              check(Array.isArray(point) && point.length === 2 && (!i || point[0] >= m.trace[i - 1][0]))
              return [timestamp(point[0]), number(point[1])]
            })
      if (trace) check(trace.length === (m.samples ?? 0))
      const url = new URL(m.server)
      check(
        ['h3:', 'https:', 'tls:', 'udp:', 'tcp:', 'quic:'].includes(url.protocol) && url.host.length <= 256,
      )
      return {
        ...(typeof m.dnssecActive === 'boolean' && { dnssecActive: m.dnssecActive }),
        server: url.protocol + '//' + url.host,
        checked: typeof m.checked === 'number' && m.checked ? timestamp(m.checked) : !!m.checked,
        ...(trace && { trace }),
        ...(['HTTP/1.1', 'HTTP/2', 'HTTP/3'].includes(m.transport) && { transport: m.transport }),
        retryAt: !!m.retryAt,
        ms: number(m.ms ?? 0),
        ...(m.samples && { samples: number(m.samples), median: number(m.median), p95: number(m.p95) }),
        result: String(m.result ?? '').slice(0, 40),
        ...(aggregate ? { node: name(m.node) } : {}),
      }
    }),
  }
}
function archiveReport(data, period, aggregate = false, detailed = false) {
  const shape = grid(period)
  check(data.series.length === shape.length)
  return {
    ...windowReport(data, aggregate, detailed),
    series: list(data.series, shape.length, (p, i) => {
      const { time, until } = shape[i]
      check(p.time === time && p.until === until && p.available >= time && p.available <= until)
      return {
        time,
        until,
        available: number(p.available),
        ...Object.fromEntries(fields.map((k) => [k, number(fields.indexOf(k) >= 6 ? (p[k] ?? 0) : p[k])])),
      }
    }),
    cacheSize: number(data.cacheSize),
    cacheLimit: number(data.cacheLimit),
  }
}
function combine(rows, template, detailed, archive = false) {
  const split = domainRanks()
  const addresses = new Map()
  const metrics = [new Map(), new Map(), new Map()]
  const result = {
    leaders: [],
    shared: 0,
    cacheSize: 0,
    cacheLimit: 0,
    upstreamTimings: [],
    truncated: false,
  }
  const days = new Map()
  const counts = [new Map(), new Map(), new Map()]
  if (archive) {
    result.series = template.series.map(({ time, until }, i) => {
      const p = { time, until, available: Math.min(...rows.map((r) => r.data.series[i].available)) }
      for (const k of fields) p[k] = rows.reduce((sum, r) => sum + r.data.series[i][k], 0)
      return p
    })
  } else {
    for (const [key, step, keys] of [
      ['series', 900000, fields],
      ['perMinute', 60000, ['total']],
    ]) {
      const base = template[key][0].time
      result[key] = template[key].map(({ time }) => ({
        time,
        ...Object.fromEntries(keys.map((k) => [k, 0])),
      }))
      for (const { data } of rows)
        for (const slot of data[key]) {
          const target = result[key][(slot.time - base) / step]
          if (target) for (const k of keys) target[k] += slot[k]
        }
    }
    // Minute arrays end at the last timestamp in the legacy one-hour report.
    result.minuteTotals = Array(1440).fill(null)
    const end = template.perMinute.at(-1).time
    for (const { data } of rows) {
      const totals = data.minuteTotals ?? data.perMinute.map((p) => p.total)
      const offset = 1440 - totals.length + (data.perMinute.at(-1).time - end) / 60000
      totals.forEach((value, i) => {
        const j = i + offset
        if (value !== null && j >= 0 && j < 1440)
          result.minuteTotals[j] = (result.minuteTotals[j] ?? 0) + value
      })
    }
  }
  for (const { node, data } of rows) {
    if (data.profileTotals) {
      result.profileTotals ??= {}
      for (const [id, totals] of Object.entries(data.profileTotals)) {
        const dest = (result.profileTotals[id] ??= {})
        for (const [key, value] of Object.entries(totals)) dest[key] = (dest[key] ?? 0) + value
      }
    }
    for (const k of ['shared', 'cacheSize', 'cacheLimit']) result[k] += data[k]
    result.upstreamTimings.push(...data.upstreamTimings.map((m) => ({ ...m, node })))
    result.truncated ||= data.truncated
    for (const day of data.daily ?? []) {
      if (!days.has(day.time)) days.set(day.time, { time: day.time })
      const row = days.get(day.time)
      for (const key of fields) row[key] = (row[key] ?? 0) + day[key]
    }
    data.domainRanks.forEach((group, i) => {
      for (const row of group) split.add(i, ...row)
    })
    data.leaders.forEach((group, i) => {
      for (const [j, [label, n, publicName, address]] of group.entries()) {
        const key = i === 0 ? clientKey(label, publicName) : label
        if (i === 0) rememberAddress(addresses, key, address)
        counts[i].set(key, (counts[i].get(key) || 0) + n)
        const extra = data.details?.[i]?.[j]
        if (detailed && extra) {
          if (!metrics[i].has(key)) metrics[i].set(key, [0, 0, 0, 0, 0, 0])
          mergeDetails(metrics[i].get(key), extra)
        }
      }
    })
  }
  result.daily = [...days.values()].sort((a, b) => b.time - a.time).slice(0, 91)
  result.domainRanks = split.top(detailed ? maxRanks : 5)
  result.leaders = counts.map((m, i) => topRows(m, detailed ? maxRanks : 5, i === 0, addresses))
  if (detailed) {
    result.truncated ||= split.truncated() || counts.some((m) => m.size > maxRanks)
    result.details = result.leaders.map((group, i) =>
      group.map(
        ([label, , alias]) => metrics[i].get(i === 0 ? clientKey(label, alias) : label) ?? [0, 0, 0, 0, 0, 0],
      ),
    )
  }
  return result
}
function warmList(input) {
  if (!Array.isArray(input)) return []
  return input
    .slice(0, 16)
    .filter(
      (row) =>
        Array.isArray(row) &&
        row.length === 3 &&
        typeof row[0] === 'string' &&
        row[0].length <= 253 &&
        ['A', 'AAAA'].includes(row[1]) &&
        Number.isSafeInteger(row[2]) &&
        row[2] >= 3,
    )
}
// Older nodes already report occupancy with the dashboard statistics.
// Never infer successful preloads from the number of attempted requests.
function cacheMetrics(input, legacy) {
  const capacity = input?.capacity ?? legacy?.cacheLimit
  const cache = input?.cache ?? legacy?.cacheSize
  if (
    !Number.isSafeInteger(capacity) ||
    capacity < 0 ||
    capacity > 65536 ||
    !Number.isSafeInteger(cache) ||
    cache < 0 ||
    cache > capacity
  )
    return {}
  const result = { cache, capacity }
  if (Number.isSafeInteger(input?.preloaded) && input.preloaded >= 0 && input.preloaded <= cache)
    result.preloaded = input.preloaded
  if (Number.isSafeInteger(input?.warmed) && input.warmed >= 0) result.warmed = input.warmed
  return result
}
function performanceRow(input) {
  if (!input) return
  try {
    return {
      qps: number(input.qps),
      peak: number(input.peak),
      ...cacheMetrics(input),
      p95: input.p95 == null ? null : number(input.p95),
      upstreams: list(input.upstreams, 4, (u) => {
        check(typeof u.name === 'string' && u.name.length < 270)
        return { name: u.name, p95: u.p95 == null ? null : number(u.p95) }
      }),
    }
  } catch {
    return
  }
}
export function statistics(cluster, dns, config, now = Date.now, http3) {
  const peers = new Map()
  let others = [],
    remote = [],
    busy = false
  function limitRanks(data) {
    data.truncated ||= [...data.leaders, ...data.domainRanks].some(
      (rows) => rows.length > maxRanks || rows.some(([key]) => key.length > 256),
    )
    data.domainRanks = data.domainRanks.map((rows) =>
      rows.filter(([label]) => label.length <= 256).slice(0, maxRanks),
    )
    data.leaders = data.leaders.map((rows, i) => {
      if (data.details)
        data.details[i] = data.details[i].filter((_, j) => rows[j][0].length <= 256).slice(0, maxRanks)
      return rows.filter(([key]) => key.length <= 256).slice(0, maxRanks)
    })
    return data
  }
  function local(detailed = true, period = 96, publish = false) {
    const data = dns.snapshot(maxRanks + 1, 0, detailed, period, publish)
    data.cacheLimit = dns.limit?.() ?? (config.value.cache === false ? 0 : config.value.cacheLimit)
    const result = report(limitRanks(data))
    if (publish)
      result.windows = {
        4: windowReport(limitRanks(data.windows[4])),
        24: windowReport(limitRanks(data.windows[24])),
      }
    return result
  }
  function hosts() {
    const c = cluster.state()
    return c.role === 'replica'
      ? [...new Set([c.name, ...remote])]
      : [c.name, ...(c.peers ?? []).map((p) => p.name)]
  }
  async function archived(period) {
    const data = await dns.archive(period)
    data.cacheLimit = dns.limit?.() ?? (config.value.cache === false ? 0 : config.value.cacheLimit)
    return archiveReport(limitRanks(data), period)
  }
  function available(node, period = 96) {
    const item = peers.get(node)
    return (
      item?.relations &&
      (typeof period === 'object' ? item.archive : period === 96 || item.windows?.[period]) &&
      now() - item.seen <= 90000
    )
  }
  const broker = relationBroker(
    cluster,
    dns,
    hosts,
    available,
    archived,
    (servers) => probes.local(servers),
    () => local(true, 96, true),
    async (input) => logFragment(await dns.queryPage(input)),
  )
  const queries = clusterLog(cluster, dns, config, hosts, (node) => peers.get(node)?.queries && available(node), broker)
  const probes = clusterProbes(cluster, config, dns, hosts, broker, (node) => {
    const peer = peers.get(node)
    if (!peer) return
    if (now() - peer.seen > 90000) return 'missing'
    if (!peer.probe) return 'legacy'
    return 'ready'
  })
  const tasks = (node, streaming = false) => broker.tasks(node, peers.get(node)?.probe === true, streaming)
  // Reuse the outbound job channel for historical queries. Only the requested
  // window travels over the wire, never the underlying log or full archive.
  async function historical(view, detailed, period, requester, supplied) {
    period = bounds(period, now())
    const all = hosts(),
      local = all[0]
    check(view === '*' || all.includes(view))
    const selected = all.filter((n) => view === '*' || n === view)
    const nodes = new Set(),
      missing = [],
      reports = new Map()
    for (const n of selected) {
      if (n === local) continue
      if (n === requester) reports.set(n, archiveReport(supplied, period))
      else if (available(n, period)) nodes.add(n)
      else missing.push(n)
    }
    await broker.gather(
      nodes,
      missing,
      { archive: period },
      (node, data) => reports.set(node, archiveReport(data, period)),
      async () => {
        if (selected.includes(local)) reports.set(local, await archived(period))
      },
    )
    const rows = selected.filter((n) => reports.has(n)).map((node) => ({ node, data: reports.get(node) }))
    return {
      period,
      missing,
      rows: rows.map(({ node, data }) => ({
        node,
        seen: now(),
        total: data.series.reduce((a, b) => a + b.total, 0),
        cacheSize: data.cacheSize,
      })),
      data: rows.length ? combine(rows, rows[0].data, detailed, true) : null,
    }
  }
  async function eraseClient(input) {
    return erase(input, { eraseClient: clientIdentity(input) })
  }
  async function eraseRetention(input) {
    const { view, period } = input
    check(view !== '' && ['all', 4, 24, 96, 672, 2880].includes(period))
    // Use the same quarters as the dashboard, even if a replica polls after a boundary.
    const from = period === 'all' ? 0 : (Math.floor(now() / interval) + 1 - period) * interval
    return erase(input, { eraseRetention: { parts: retentionParts(input.parts), from } })
  }
  async function erase(input, job) {
    const client = job.eraseClient
    const capability = client ? 'canErase' : 'canEraseRetention'
    const all = hosts()
    const { view } = input
    check(
      !cluster.stats &&
        cluster.state().role !== 'replica' &&
        (view === '' || view === '*' || all.includes(view)),
    )
    const selected = view === '*' ? all : [view || all[0]]
    const remoteNodes = selected.filter((node) => node !== all[0])
    const nodes = new Set(
      remoteNodes.filter((node) => peers.get(node)?.[capability] && now() - peers.get(node).seen <= 90000),
    )
    const missing = remoteNodes.filter((node) => !nodes.has(node))
    await broker.gather(
      nodes,
      missing,
      job,
      (node, result) => {
        check(result?.erased === true)
        // The next full report may be twenty seconds away. Remove the matching
        // row and its aligned detail tuple from each cached report immediately.
        const peer = peers.get(node)
        if (!peer) return
        if (!client) {
          const updated = result.report
          peer.data = report(updated)
          peer.windows = { 4: windowReport(updated.windows[4]), 24: windowReport(updated.windows[24]) }
          peer.hints = []
          return
        }
        for (const window of [peer.data, ...Object.values(peer.windows)]) {
          const rows = window.leaders[0]
          for (let i = rows.length - 1; i >= 0; i--) {
            if (rows[i][0] !== client.name || !!rows[i][2] !== client.alias) continue
            rows.splice(i, 1)
            window.details?.[0]?.splice(i, 1)
          }
        }
      },
      async () => {
        if (selected.includes(all[0])) {
          try {
            if (client) await dns.eraseClient(client)
            else await dns.eraseRetention(job.eraseRetention)
          } catch {
            missing.push(all[0])
          }
        }
      },
    )
    return { missing }
  }
  function forget(node) {
    http3?.forget(node)
    broker.forget(node)
    peers.delete(node)
  }
  function primary(view, detailed, period = 96) {
    check([4, 24, 96].includes(period))
    const all = hosts(),
      time = now()
    for (const [key, item] of peers) if (!all.includes(key) || time - item.seen > 90000) forget(key)
    if (!view) return { hosts: all }
    const data = local(detailed === true, period),
      rows = [],
      missing = []
    if (view !== '*') check(all.includes(view))
    for (const node of all) {
      if (view !== '*' && node !== view) continue
      const item = node === all[0] ? { seen: time, data } : peers.get(node)
      if (item && (node === all[0] || period === 96 || item.windows?.[period])) {
        const selected =
          node === all[0] || period === 96 ? item.data : { ...item.data, ...item.windows[period] }
        rows.push({ node, seen: item.seen, data: selected })
      } else missing.push(node)
    }
    return {
      hosts: all,
      period,
      missing,
      rows: rows.map(({ node, seen, data }) => ({
        node,
        seen,
        total: data.series.slice(-period).reduce((a, b) => a + b.total, 0),
        cacheSize: data.cacheSize,
      })),
      data: rows.length ? combine(rows, data, detailed) : null,
    }
  }
  function brief(m = dns.performanceReport?.()) {
    return m && { qps: m.qps, peak: m.peak, p95: m.latency.p95, upstreams: m.upstreams, ...cacheMetrics(m) }
  }
  function performanceRows(localReport) {
    const primary = !cluster.stats
    const time = now(),
      self = cluster.state().name
    return hosts().map((node) => {
      if (node === self) return { node, ...brief(localReport), seen: time }
      const item = primary ? peers.get(node) : others.find((r) => r.node === node)
      return item && item.performance && time - item.seen <= 90000
        ? { node, seen: item.seen, ...item.performance, ...cacheMetrics(item.performance, item.data) }
        : { node }
    })
  }
  function warming() {
    const totals = new Map()
    const add = (entries) => {
      for (const [name, type, count] of entries) {
        const id = type + ':' + name
        if (!totals.has(id)) totals.set(id, [name, type, 0])
        totals.get(id)[2] += Math.min(100000, count)
      }
    }
    add(dns.hints?.() ?? [])
    for (const node of hosts().slice(1)) {
      const peer = peers.get(node)
      if (peer && now() - peer.seen < 90000) add(peer.hints)
    }
    return [...totals.values()].sort((a, b) => b[2] - a[2]).slice(0, 32)
  }
  function receive(node, input, view, detailed = false) {
    const all = hosts()
    check(node !== all[0] && all.includes(node))
    const relations = input.relations === 1
    const windows = {}
    if (input.windows) for (const period of [4, 24]) windows[period] = windowReport(input.windows[period])
    check([4, 24, 96].includes(input.period ?? 96))
    peers.set(node, {
      seen: now(),
      data: report(input),
      performance: performanceRow(input.performance),
      hints: config.value.warmup ? warmList(input.hints) : [],
      archive: input.archive === 1,
      probe: input.probe === 1,
      queries: relations && input.queries === 1,
      canEraseRetention: relations && input.eraseRetention === 1,
      canErase: relations && input.eraseClient === 1,
      relations,
      windows,
    })
    const response = primary(view, detailed, input.period)
    if (input.performance) response.performance = performanceRows()
    if (config.value.warmup && input.hints) response.hints = warming()
    if (relations && input.jobStream === 1) response.jobStream = 1
    if (relations) response.jobs = tasks(node)
    if (http3 && input.http3) response.http3 = http3.receive(node, input.http3)
    return response
  }
  async function exchange(view, detailed, period = 96) {
    const exchangeStats = cluster.stats
    // Keep the 24-hour report readable by older masters. Short windows have
    // independent top-N rankings, never inferred from the last activity.
    const result = await exchangeStats(
      {
        ...local(true, 96, true),
        performance: brief(),
        ...(config.value.warmup && { hints: dns.hints() }),
        relations: 1,
        queries: 1,
        ...(exchangeStats.stream && { jobStream: 1 }),
        eraseClient: 1,
        eraseRetention: 1,
        archive: 1,
        probe: 1,
        period,
        ...(http3 && { http3: http3.send() }),
      },
      view,
      detailed,
    )
    if (view) check((result.period ?? 96) === period)
    check(cluster.stats === exchangeStats)
    remote = list(result.hosts, 101, name)
    if (Array.isArray(result.performance))
      others = result.performance
        .slice(0, 101)
        .filter((r) => r && remote.includes(r.node) && Number.isSafeInteger(r.seen))
        .map((r) => ({ node: r.node, seen: r.seen, performance: performanceRow(r) }))
    if (config.value.warmup) dns.warm(result.hints)
    http3?.accept(result.http3, remote)
    broker.connect(result.jobStream === 1 ? exchangeStats : null)
    if (result.jobs?.length) void broker.runJobs(exchangeStats, result.jobs).catch(() => {})
    if (!view) return
    return validateView(result, detailed)
  }
  function validateView(result, detailed, period) {
    return {
      missing: list(result.missing, 101, name),
      rows: list(result.rows, 101, (r) => ({
        node: name(r.node),
        seen: number(r.seen),
        total: number(r.total),
        cacheSize: number(r.cacheSize),
      })),
      data: result.data
        ? period
          ? archiveReport(result.data, period, true, detailed)
          : report(result.data, true, detailed)
        : null,
    }
  }
  async function publish() {
    if (!cluster.stats && config.value.warmup && hosts().length > 1) dns.warm(warming())
    if (!cluster.stats || busy) return
    busy = true
    try {
      await exchange('')
    } catch {
      /* An unreachable primary must never interrupt DNS or settings sync. */
    } finally {
      busy = false
    }
  }
  async function view(scope, detailed = false, period = 96) {
    if (!scope) return
    try {
      if (scope !== '*') name(scope)
      if (![4, 24, 96].includes(period)) {
        const range = bounds(period, now())
        const exchangeStats = cluster.stats
        if (!exchangeStats) return await historical(scope, detailed, range)
        const data = scope === '*' || scope === cluster.state().name ? await archived(range) : undefined
        const result = await exchangeStats({ period: range, data }, scope, detailed, 'history')
        check(
          exchangeStats === cluster.stats &&
            result.period?.from === range.from &&
            result.period?.to === range.to,
        )
        return validateView(result, detailed, range)
      }
      return cluster.stats ? await exchange(scope, detailed, period) : primary(scope, detailed, period)
    } catch {
      return { error: true }
    }
  }
  return {
    publish,
    performanceRows,
    hosts,
    receive,
    historical,
    view,
    forget,
    lookup: broker.lookup,
    queries,
    subscribe: broker.subscribe,
    eraseClient,
    eraseRetention,
    tasks,
    probes,
    http3,
    deliver: broker.deliver,
    reset() {
      http3?.reset()
      broker.stop()
      others = []
      peers.clear()
      remote = []
    },
  }
}
