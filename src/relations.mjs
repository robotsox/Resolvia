import { bounds } from './period.mjs'
import { randomUUID } from 'node:crypto'

function check(ok) {
  if (!ok) throw Error('Ungültige Verknüpfungsabfrage.')
}
export function outcomeOf(event) {
  if (event.kind === 'blocked') return 'blocked'
  if (event.status === 'NOERROR' && ['forward', 'cached', 'rewritten'].includes(event.kind)) return 'allowed'
}
export function relationFilter({ field, name, alias = false, range = 'dashboard', outcome, period = 96 }) {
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
  return { field, name, alias, range, ...(period !== 96 && { period }), ...(outcome && { outcome }) }
}
const limit = 500
const fields = ['total', 'blocked', 'cached', 'errors', 'elapsed', 'last']
export function relationRows() {
  const entries = new Map()
  let truncated = false
  function group(name, alias) {
    const key = (alias ? '1' : '0') + name
    if (!entries.has(key)) {
      if (entries.size >= 20000) {
        truncated = true
        return
      }
      entries.set(key, { name, alias, total: 0, blocked: 0, cached: 0, errors: 0, elapsed: 0, last: 0 })
    }
    return entries.get(key)
  }
  function record(event, filter) {
    if (filter.outcome && outcomeOf(event) !== filter.outcome) return
    const client = filter.field === 'client'
    if (event[filter.field] !== filter.name || (client && !!event.publicName !== filter.alias)) return
    const row = group(client ? event.domain : event.client, !client && !!event.publicName)
    if (!row) return
    row.total++
    if (['blocked', 'cached', 'errors'].includes(event.kind)) row[event.kind]++
    row.elapsed += Math.round((event.ms ?? 0) * 10)
    row.last = Math.max(row.last, event.time)
  }
  function merge(data) {
    check(Array.isArray(data.rows) && data.rows.length <= limit)
    for (const item of data.rows) {
      check(
        typeof item.name === 'string' &&
          item.name.length <= 1024 &&
          typeof item.alias === 'boolean' &&
          fields.every((k) => Number.isSafeInteger(item[k]) && item[k] >= 0) &&
          item.blocked + item.cached + item.errors <= item.total,
      )
    }
    for (const item of data.rows) {
      const row = group(item.name, item.alias)
      if (!row) continue
      for (const k of fields)
        if (k === 'last') row.last = Math.max(row.last, item.last)
        else row[k] += item[k]
    }
    truncated ||= !!data.truncated
  }
  function result(max = limit) {
    const rows = [...entries.values()].sort((a, b) => b.total - a.total || b.last - a.last).slice(0, max)
    return { rows, truncated: truncated || rows.length < entries.size }
  }
  return { record, merge, result }
}

// Replicas connect outbound only. Deliver one-time filters and upstream tests
// over their authenticated statistics exchange. Never return individual queries.
export function relationBroker(cluster, dns, hosts, available, archive, probe) {
  const pending = new Map()
  let followUp,
    generation = 0
  function stop() {
    ++generation
    clearTimeout(followUp)
    forget()
  }
  function forget(node) {
    for (const task of pending.values()) if (!node || task.nodes.has(node)) task.finish(node)
  }
  function tasks(node, canProbe = true) {
    const jobs = []
    for (const [id, task] of pending) {
      if (task.filter.probe && !canProbe) continue
      if (task.nodes.has(node) && !task.sent.has(node)) {
        task.sent.add(node)
        jobs.push({ id, filter: task.filter })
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
        data = filter?.probe
          ? await probe(filter.probe)
          : filter?.archive
            ? await archive(bounds(filter.archive))
            : await dns.relations(relationFilter(filter), limit)
      } catch {}
      if (before !== generation || exchange !== cluster.stats) return
      await exchange({ id, data }, '', false, 'result')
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
    if (before === generation) followUp = setTimeout(poll, 2000).unref()
  }
  async function lookup(input) {
    const filter = relationFilter(input)
    const view = input.view ?? ''
    const local = cluster.state().name
    if (!view) return dns.relations(filter)
    if (view === local) return { ...(await dns.relations(filter, limit)), missing: [] }
    check(filter.range === 'dashboard' && (view === '*' || hosts().includes(view)))
    const summary = relationRows()
    const exchange = cluster.stats
    if (exchange) {
      const answer = await exchange({ ...filter, view }, '', false, 'lookup')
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
    await gather(
      nodes,
      missing,
      filter,
      (_, data) => summary.merge(data),
      async () => {
        if (selected.includes(local)) summary.merge(await dns.relations(filter, limit))
      },
    )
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
    })
    try {
      await prepare()
      await waiting
    } finally {
      pending.get(id)?.finish()
    }
  }
  return { gather, lookup, forget, tasks, deliver, runJobs, stop }
}
