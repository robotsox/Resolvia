const fields = ['total', 'blocked', 'cached', 'eligible', 'errors', 'ms']
const maxRanks = 500
// Separate user-chosen aliases from authenticated names even when the text matches.
// Only public aliases add a third field to the existing [label, count] wire format.
export function clientKey(name, publicName) {
  return (publicName ? '1' : '0') + name
}
export function topRows(counts, limit, clients) {
  const rows = [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit)
  if (!clients) return rows
  return rows.map(([key, n]) => (key[0] === '1' ? [key.slice(1), n, true] : [key.slice(1), n]))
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
    return Object.fromEntries(['time', ...keys].map((k) => [k, number(v[k])]))
  })
}
// Whitelist fields in both directions. Never transfer logs, access keys or upstream paths.
export function report(data, aggregate = false) {
  check(data.leaders.length === 3)
  return {
    series: buckets(data.series, 96, 900000, fields),
    perMinute: buckets(data.perMinute, 60, 60000, ['total']),
    daily: list(data.daily ?? [], 91, (day) => {
      check(day.time % 86400000 === 0)
      return Object.fromEntries(['time', ...fields].map((k) => [k, number(day[k])]))
    }),
    shared: number(data.shared),
    cacheSize: number(data.cacheSize),
    cacheLimit: number(data.cacheLimit),
    truncated: !!data.truncated,
    leaders: list(data.leaders, 3, (rows, i) =>
      list(rows, aggregate ? 5 : maxRanks, (pair) => {
        check(Array.isArray(pair) && typeof pair[0] === 'string' && pair[0].length <= 256)
        const row = [pair[0], number(pair[1])]
        if (i === 0 && pair[2] === true) row.push(true)
        return row
      }),
    ),
    upstreamTimings: list(data.upstreamTimings, aggregate ? 404 : 4, (m) => {
      const url = new URL(m.server)
      check(
        ['h3:', 'https:', 'tls:', 'udp:', 'tcp:', 'quic:'].includes(url.protocol) && url.host.length <= 256,
      )
      return {
        server: url.protocol + '//' + url.host,
        checked: !!m.checked,
        retryAt: !!m.retryAt,
        ms: number(m.ms ?? 0),
        result: String(m.result ?? '').slice(0, 40),
        ...(aggregate ? { node: name(m.node) } : {}),
      }
    }),
  }
}
function combine(rows, template) {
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
  for (const [key, step, keys] of [
    ['series', 900000, fields],
    ['perMinute', 60000, ['total']],
  ]) {
    const base = template[key][0].time
    result[key] = template[key].map(({ time }) => ({ time, ...Object.fromEntries(keys.map((k) => [k, 0])) }))
    for (const { data } of rows)
      for (const slot of data[key]) {
        const target = result[key][(slot.time - base) / step]
        if (target) for (const k of keys) target[k] += slot[k]
      }
  }
  for (const { node, data } of rows) {
    for (const k of ['shared', 'cacheSize', 'cacheLimit']) result[k] += data[k]
    result.upstreamTimings.push(...data.upstreamTimings.map((m) => ({ ...m, node })))
    result.truncated ||= data.truncated
    for (const day of data.daily) {
      if (!days.has(day.time)) days.set(day.time, { time: day.time })
      const row = days.get(day.time)
      for (const key of fields) row[key] = (row[key] ?? 0) + day[key]
    }
    data.leaders.forEach((group, i) => {
      for (const [label, n, publicName] of group) {
        const key = i === 0 ? clientKey(label, publicName) : label
        counts[i].set(key, (counts[i].get(key) || 0) + n)
      }
    })
  }
  result.daily = [...days.values()].sort((a, b) => b.time - a.time).slice(0, 91)
  result.leaders = counts.map((m, i) => topRows(m, 5, i === 0))
  return result
}
export function statistics(cluster, dns, config, now = Date.now) {
  const peers = new Map()
  let remote = [],
    busy = false
  function local() {
    const data = dns.snapshot(maxRanks + 1)
    data.cacheLimit = config.value.cache === false ? 0 : config.value.cacheLimit
    data.truncated = data.leaders.some(
      (rows) => rows.length > maxRanks || rows.some(([key]) => key.length > 256),
    )
    data.leaders = data.leaders.map((rows) => rows.filter(([key]) => key.length <= 256).slice(0, maxRanks))
    return report(data)
  }
  function hosts() {
    const c = cluster.state()
    return c.role === 'replica'
      ? [...new Set([c.name, ...remote])]
      : [c.name, ...(c.peers ?? []).map((p) => p.name)]
  }
  function forget(node) {
    peers.delete(node)
  }
  function primary(view) {
    const all = hosts(),
      time = now()
    for (const [key, item] of peers) if (!all.includes(key) || time - item.seen > 90000) forget(key)
    if (!view) return { hosts: all }
    const data = local(),
      rows = [],
      missing = []
    if (view !== '*') check(all.includes(view))
    for (const node of all) {
      if (view !== '*' && node !== view) continue
      const item = node === all[0] ? { seen: time, data } : peers.get(node)
      if (item) rows.push({ node, ...item })
      else missing.push(node)
    }
    return {
      hosts: all,
      missing,
      rows: rows.map(({ node, seen, data }) => ({
        node,
        seen,
        total: data.series.reduce((a, b) => a + b.total, 0),
        cacheSize: data.cacheSize,
      })),
      data: rows.length ? combine(rows, data) : null,
    }
  }
  function receive(node, input, view) {
    const all = hosts()
    check(node !== all[0] && all.includes(node))
    peers.set(node, { seen: now(), data: report(input) })
    return primary(view)
  }
  async function exchange(view) {
    const exchangeStats = cluster.stats
    const result = await exchangeStats(local(), view)
    check(cluster.stats === exchangeStats)
    remote = list(result.hosts, 101, name)
    if (!view) return
    return {
      missing: list(result.missing, 101, name),
      rows: list(result.rows, 101, (r) => ({
        node: name(r.node),
        seen: number(r.seen),
        total: number(r.total),
        cacheSize: number(r.cacheSize),
      })),
      data: result.data ? report(result.data, true) : null,
    }
  }
  async function publish() {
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
  async function view(scope) {
    if (!scope) return
    try {
      if (scope !== '*') name(scope)
      return cluster.stats ? await exchange(scope) : primary(scope)
    } catch {
      return { error: true }
    }
  }
  return {
    publish,
    hosts,
    receive,
    view,
    forget,
    reset() {
      peers.clear()
      remote = []
    },
  }
}
