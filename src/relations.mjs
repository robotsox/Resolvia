import { checkedAddress, latestAddress } from './public-ip.mjs'
import { follow } from './stat-channel.mjs'
import { bounds, grid, interval } from './period.mjs'
import { randomUUID } from 'node:crypto'

function check(ok) {
  if (!ok) throw Error('Ungültige Verknüpfungsabfrage.')
}
export function outcomeOf(event) {
  if (event.kind === 'blocked') return 'blocked'
  if (event.status === 'NOERROR' && ['forward', 'cached', 'rewritten'].includes(event.kind)) return 'allowed'
}
export function relationFilter({
  field,
  name,
  alias = false,
  range = 'dashboard',
  outcome,
  period = 96,
  clientStats = false,
}) {
  if (clientStats) {
    check(clientStats === true && field === 'client' && range === 'dashboard' && outcome === undefined)
    if ([4, 24, 96].includes(period)) {
      const to = (Math.floor(Date.now() / interval) + 1) * interval
      period = { from: to - period * interval, to }
    }
  }
  if (![4, 24, 96].includes(period)) {
    check(range === 'dashboard')
    period = bounds(period)
  }
  check(outcome === undefined || ['allowed', 'blocked'].includes(outcome))
  check(
    ['client', 'domain'].includes(field) &&
      typeof name === 'string' &&
      name.length > 0 &&
      name.length <= 1024 &&
      typeof alias === 'boolean' &&
      (field === 'client' || !alias),
  )
  check(
    ['dashboard', 'log'].includes(range) ||
      (Number.isSafeInteger(range) && range > 0 && range % 86400000 === 0),
  )
  return {
    field,
    name,
    alias,
    range,
    ...(period !== 96 && { period }),
    ...(outcome && { outcome }),
    ...(clientStats && { clientStats }),
  }
}
// Only the dedicated admin action can issue a deletion. Ordinary lookup filters
// are reconstructed above and never forward job commands supplied by a caller.
export function clientIdentity({ name, alias }) {
  check(typeof alias === 'boolean')
  relationFilter({ field: 'client', name, alias })
  return { name, alias }
}
const limit = 500
const fields = ['total', 'blocked', 'cached', 'errors', 'elapsed', 'last']
// Aggregate before limiting the domain ranking. A busy client can have thousands of domains.
function clientSeries(period, cutoff) {
  const keys = ['total', 'cached', 'blocked', 'rewritten', 'errors', 'ms']
  const series = grid(period).map((range) => ({
    ...range,
    total: 0,
    ipv4: 0,
    ipv6: 0,
    knownQueries: 0,
    publicQueries: 0,
    cached: 0,
    blocked: 0,
    rewritten: 0,
    errors: 0,
    ms: 0,
  }))
  const byTime = new Map()
  for (const point of series) for (let t = point.time; t < point.until; t += interval) byTime.set(t, point)
  let publicAddress
  let available = cutoff ?? period.to
  let partial = false
  const ranks = { upstreams: new Map(), protocols: new Map(), types: new Map() }
  function add(map, name, count) {
    if (name && (map.size < 100 || map.has(name))) map.set(name, (map.get(name) ?? 0) + count)
  }
  function record(event) {
    const point = byTime.get(Math.floor(event.time / interval) * interval)
    if (!point) return
    if (event.publicIP)
      publicAddress = latestAddress(publicAddress, { ip: event.publicIP, time: event.time, seq: event.seq })
    point.total++
    if (event.ipVersion === 4) point.ipv4++
    if (event.ipVersion === 6) point.ipv6++
    if (event.access === 'known') point.knownQueries++
    if (event.access === 'public') point.publicQueries++
    if (['blocked', 'cached', 'rewritten', 'errors'].includes(event.kind)) point[event.kind]++
    point.ms += event.ms ?? 0
    if (event.kind !== 'cached') add(ranks.upstreams, event.source, 1)
    add(ranks.protocols, event.protocol, 1)
    add(ranks.types, event.type, 1)
  }
  function validate(data) {
    check(
      typeof data?.partial === 'boolean' &&
        data.from === period.from &&
        data.to === period.to &&
        Number.isSafeInteger(data.available),
    )
    check(Array.isArray(data.series) && data.series.length === series.length)
    data.series.forEach((point, i) => {
      check(point.time === series[i].time && point.until === series[i].until)
      check(
        keys.every(
          (k) => point[k] >= 0 && (k === 'ms' ? Number.isFinite(point[k]) : Number.isSafeInteger(point[k])),
        ),
      )
      check(['ipv4', 'ipv6', 'knownQueries', 'publicQueries'].every(
        (k) => Number.isSafeInteger(point[k] ?? 0) && (point[k] ?? 0) >= 0,
      ))
      check((point.knownQueries ?? 0) + (point.publicQueries ?? 0) <= point.total)
      check((point.ipv4 ?? 0) + (point.ipv6 ?? 0) <= point.total)
      check(point.cached + point.blocked + point.rewritten + point.errors <= point.total)
    })
    for (const k of Object.keys(ranks)) {
      check(Array.isArray(data[k]) && data[k].length <= 100)
      for (const [name, n] of data[k])
        check(typeof name === 'string' && name.length <= 2048 && Number.isSafeInteger(n) && n > 0)
    }
  }
  function merge(data, fragment) {
    const address = fragment ? data.publicAddress : checkedAddress(data.publicAddress)
    if (address && address.time >= period.from && address.time < period.to)
      publicAddress = latestAddress(publicAddress, address)
    if (!fragment) {
      available = Math.min(available, data.available)
      partial ||= data.partial || data.available > period.from
    }
    for (const k of Object.keys(ranks)) for (const [name, n] of data[k]) add(ranks[k], name, n)
    data.series.forEach((point, i) => {
      const target = fragment ? byTime.get(point.time) : series[i]
      for (const k of keys) target[k] += point[k]
      target.ipv4 += point.ipv4 ?? 0
      target.ipv6 += point.ipv6 ?? 0
      target.knownQueries += point.knownQueries ?? 0
      target.publicQueries += point.publicQueries ?? 0
    })
  }
  function result(fragment) {
    return {
      ...period,
      ...(publicAddress && { publicAddress: fragment ? publicAddress : checkedAddress(publicAddress) }),
      available,
      partial: partial || available > period.from,
      series,
      ...Object.fromEntries(
        Object.entries(ranks).map(([k, map]) => [k, [...map].sort((a, b) => b[1] - a[1])]),
      ),
    }
  }
  return { record, validate, merge, result }
}
export function relationRows(filter, cutoff) {
  const stats = filter?.clientStats && clientSeries(filter.period, cutoff)
  const entries = new Map()
  let truncated = false
  function group(name, alias) {
    const key = (alias ? '1' : '0') + name
    if (!entries.has(key)) {
      if (entries.size >= 20000) {
        truncated = true
        return
      }
      entries.set(key, {
        name,
        alias,
        total: 0,
        blocked: 0,
        cached: 0,
        errors: 0,
        elapsed: 0,
        last: 0,
        ...(stats && { allowed: 0 }),
      })
    }
    return entries.get(key)
  }
  function record(event, filter) {
    if (filter.outcome && outcomeOf(event) !== filter.outcome) return
    const client = filter.field === 'client'
    if (event[filter.field] !== filter.name || (client && !!event.publicName !== filter.alias)) return
    if (stats) stats.record(event)
    const row = group(client ? event.domain : event.client, !client && !!event.publicName)
    if (!row) return
    if (!client && event.publicIP)
      row.publicAddress = latestAddress(row.publicAddress, {
        ip: event.publicIP,
        time: event.time,
        seq: event.seq,
      })
    row.total++
    if (stats && outcomeOf(event) === 'allowed') row.allowed++
    if (['blocked', 'cached', 'errors'].includes(event.kind)) row[event.kind]++
    row.elapsed += Math.round((event.ms ?? 0) * 10)
    row.last = Math.max(row.last, event.time)
  }
  function merge(data, fragment = false) {
    if (!fragment) {
      check(Array.isArray(data.rows) && data.rows.length <= limit)
      if (stats) stats.validate(data.stats)
      for (const item of data.rows) {
        check(
          typeof item.name === 'string' &&
            item.name.length <= 1024 &&
            typeof item.alias === 'boolean' &&
            fields.every((k) => Number.isSafeInteger(item[k]) && item[k] >= 0) &&
            item.blocked + item.cached + item.errors <= item.total &&
            (!stats ||
              (item.alias === false &&
                Number.isSafeInteger(item.allowed) &&
                item.allowed >= 0 &&
                item.allowed + item.blocked <= item.total)),
        )
      }
    }
    if (stats) stats.merge(data.stats, fragment)
    for (const item of data.rows) {
      const row = group(item.name, item.alias)
      if (!row) continue
      if (filter?.field === 'domain' && item.publicAddress) {
        const address = checkedAddress(item.publicAddress)
        if (address && address.time <= item.last)
          row.publicAddress = latestAddress(row.publicAddress, address)
      }
      if (stats) row.allowed += item.allowed
      for (const k of fields)
        if (k === 'last') row.last = Math.max(row.last, item.last)
        else row[k] += item[k]
    }
    truncated ||= !!data.truncated
  }
  function result(max = limit, fragment = false) {
    if (stats && !fragment) max = Math.min(max, limit)
    const rows = [...entries.values()].sort((a, b) => b.total - a.total || b.last - a.last).slice(0, max)
    return {
      rows:
        filter?.field === 'domain'
          ? rows.map((row) =>
              row.publicAddress ? { ...row, publicAddress: checkedAddress(row.publicAddress) } : row,
            )
          : rows,
      truncated: truncated || rows.length < entries.size,
      ...(stats && { stats: stats.result(fragment) }),
    }
  }
  return { record, merge, result }
}

// Replicas connect outbound only. Deliver one-time filters and upstream tests
// over their authenticated statistics exchange. Only explicit log jobs return rows.
const streamed = (filter) => filter.clientStats || filter.queries
export function relationBroker(cluster, dns, hosts, available, archive, probe, snapshot, queries) {
  const pending = new Map()
  const streams = new Map()
  let channel
  function connect(exchange) {
    if (channel?.exchange === exchange) return
    channel?.stop()
    channel = exchange?.stream ? follow(exchange, (jobs) => runJobs(exchange, jobs)) : null
  }
  function subscribe(node, notify, close) {
    streams.get(node)?.disconnect()
    function disconnect() {
      if (streams.get(node)?.disconnect !== disconnect) return
      streams.delete(node)
      for (const task of pending.values()) if (streamed(task.filter)) task.sent.delete(node)
      close()
    }
    streams.set(node, { notify, disconnect })
    notify()
    return disconnect
  }
  let followUp,
    generation = 0
  function stop() {
    connect(null)
    ++generation
    clearTimeout(followUp)
    forget()
  }
  function forget(node) {
    if (node) streams.get(node)?.disconnect()
    else for (const stream of streams.values()) stream.disconnect()
    for (const task of pending.values()) if (!node || task.nodes.has(node)) task.finish(node)
  }
  function tasks(node, canProbe = true, streaming = false) {
    const jobs = []
    for (const [id, task] of pending) {
      if (streaming && !streamed(task.filter)) continue
      if (task.filter.probe && !canProbe) continue
      if (task.nodes.has(node) && !task.sent.has(node)) {
        task.sent.add(node)
        const filter = task.filter.queries ? { queries: task.filter.queries(node) } : task.filter
        jobs.push({ id, filter })
      }
    }
    return jobs
  }
  function deliver(node, { id, data }) {
    const task = pending.get(id)
    if (task?.sent.has(node)) task.finish(node, data)
    return { ok: true }
  }
  async function runJobs(exchange, jobs) {
    if (!Array.isArray(jobs) || !jobs.length || jobs.length > 4) return
    const before = generation
    clearTimeout(followUp)
    for (const { id, filter } of jobs) {
      if (typeof id !== 'string' || id.length !== 36 || exchange !== cluster.stats) return
      let data
      try {
        if (filter?.queries) data = await queries(filter.queries)
        else if (filter?.eraseRetention) {
          const result = await dns.eraseRetention(filter.eraseRetention)
          data = { ...result, report: snapshot() }
        } else if (filter?.eraseClient) data = await dns.eraseClient(clientIdentity(filter.eraseClient))
        else
          data = filter?.probe
            ? await probe(filter.probe)
            : filter?.archive
              ? await archive(bounds(filter.archive))
              : await dns.relations(relationFilter(filter), limit)
      } catch {}
      if (before !== generation || exchange !== cluster.stats) return
      await exchange({ id, data }, '', false, filter?.queries ? 'query-result' : 'result')
    }
    // Follow-up clicks should not have to wait for another full report.
    // Only poll while a user is actively exploring relationships.
    let remaining = 15
    async function poll() {
      if (before !== generation || exchange !== cluster.stats) return
      try {
        const answer = await exchange({}, '', false, 'poll')
        if (before !== generation || exchange !== cluster.stats) return
        if (answer.jobs?.length) return void runJobs(exchange, answer.jobs).catch(() => {})
        if (--remaining) followUp = setTimeout(poll, 2000).unref()
      } catch {
        /* The regular report retries pending requests. */
      }
    }
    if (before === generation && (!channel?.ready() || jobs.some((job) => !streamed(job.filter))))
      followUp = setTimeout(poll, 2000).unref()
  }
  async function lookup(input, progress) {
    const filter = relationFilter(input)
    const view = input.view ?? ''
    const local = cluster.state().name
    if (!view) return dns.relations(filter)
    if (view === local) return { ...(await dns.relations(filter, limit)), missing: [] }
    check(['dashboard', 'log'].includes(filter.range) && (view === '*' || hosts().includes(view)))
    const summary = relationRows(filter)
    const exchange = cluster.stats
    if (exchange) {
      // Render this replica immediately while the primary gathers the cluster.
      let complete = false
      if (progress && view === '*' && filter.clientStats)
        void dns
          .relations(filter, limit)
          .then((result) => {
            if (!complete && cluster.stats === exchange)
              progress({ ...result, pending: hosts().filter((n) => n !== local) })
          })
          .catch(() => {})
      let answer
      try {
        answer = await exchange({ ...filter, view }, '', false, 'lookup')
      } finally {
        complete = true
      }
      check(exchange === cluster.stats)
      summary.merge(answer)
      check(
        Array.isArray(answer.missing) &&
          answer.missing.length <= 101 &&
          answer.missing.every((n) => typeof n === 'string' && n.length <= 60),
      )
      return { ...summary.result(), missing: answer.missing }
    }
    const selected = hosts().filter((n) => view === '*' || n === view)
    const missing = selected.filter((n) => n !== local && !available(n, filter.period))
    const nodes = new Set(selected.filter((n) => n !== local && available(n, filter.period)))
    const outstanding = new Set(selected.filter((n) => !missing.includes(n)))
    let last = -Infinity
    function merge(node, data) {
      summary.merge(data)
      outstanding.delete(node)
      if (
        progress &&
        view === '*' &&
        filter.clientStats &&
        outstanding.size &&
        performance.now() - last >= 100
      ) {
        last = performance.now()
        progress({ ...summary.result(), missing: [...missing], pending: [...outstanding] })
      }
    }
    await gather(nodes, missing, filter, merge, async () => {
      if (selected.includes(local)) merge(local, await dns.relations(filter, limit))
    })
    return { ...summary.result(), missing }
  }
  async function gather(nodes, missing, filter, merge, prepare, timeout = 25000) {
    check(pending.size < 4)
    const id = randomUUID()
    const waiting = new Promise((resolve) => {
      if (!nodes.size) return resolve()
      const timer = setTimeout(() => finish(), timeout)
      function finish(node, data) {
        if (!node) {
          missing.push(...nodes)
          nodes.clear()
        } else if (nodes.delete(node)) {
          try {
            merge(node, data)
          } catch {
            missing.push(node)
          }
        }
        if (!nodes.size) {
          clearTimeout(timer)
          pending.delete(id)
          resolve()
        }
      }
      pending.set(id, { nodes, filter, sent: new Set(), finish })
      if (streamed(filter)) for (const node of nodes) streams.get(node)?.notify()
    })
    try {
      await prepare()
      await waiting
    } finally {
      pending.get(id)?.finish()
    }
  }
  return { connect, subscribe, gather, lookup, forget, tasks, deliver, runJobs, stop }
}
