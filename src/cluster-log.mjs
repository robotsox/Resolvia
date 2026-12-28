import { createHash } from 'node:crypto'
import { clientIdentity } from './relations.mjs'

// A query page is requested explicitly. No log entries go into periodic reports.
const maxBytes = 900 * 1024
const validSeq = (n) => Number.isSafeInteger(n) && n >= 0
function check(ok) {
  if (!ok) throw Error('Ungültige Protokollabfrage.')
}
function filter({ search = '', kind = '', ipVersion = '', client }) {
  check(typeof search === 'string' && search.length <= 255)
  check(['', 'cached', 'blocked', 'errors', 'forward', 'rewritten'].includes(kind))
  check(['', '4', '6', 'missing', 'unknown'].includes(ipVersion))
  return { search, kind, ipVersion, ...(client !== undefined && { client: clientIdentity(client) }) }
}

// Only the fields used by the log belong on the statistics channel.
const labels = ['type', 'protocol', 'profile', 'deviceLabel', 'dnssec', 'transport', 'status', 'source', 'publicIP', 'ipReason']
const strings = (list) => Array.isArray(list) && list.every((s) => typeof s === 'string')

// Bound both replica results and the merged response to fit the statistics transport.
export function logFragment({ rows, next }, node = '') {
  check(Array.isArray(rows) && rows.length <= 1000 && validSeq(next))
  const result = []
  let bytes = 0
  for (const row of rows) {
    check(validSeq(row.seq) && row.seq > 0 && validSeq(row.time) && row.time <= 8640000000000000)
    check(typeof row.client === 'string' && typeof row.domain === 'string' && Number.isFinite(row.ms))
    check(['cached', 'blocked', 'errors', 'forward', 'rewritten'].includes(row.kind))
    const { seq, time, domain, client, kind, ms, block, rewrite } = row
    const entry = { seq, time, domain, client, kind, ms, node }
    for (const key of labels) if (typeof row[key] === 'string') entry[key] = row[key]
    for (const key of ['publicName', 'stale', 'fallback']) if (row[key] === true) entry[key] = true
    if ([4, 6].includes(row.ipVersion)) entry.ipVersion = row.ipVersion
    for (const key of ['ttl', 'negativeTtl'])
      if (validSeq(row[key]) && row[key] <= 0xffffffff) entry[key] = row[key]
    if (validSeq(row.ede)) entry.ede = row.ede
    if (block) {
      check(strings(block.lists ?? []))
      entry.block = { manual: !!block.manual, lists: block.lists ?? [] }
      if (typeof block.alias === 'string') entry.block.alias = block.alias
    }
    if (rewrite) {
      check(strings(rewrite.addresses ?? []))
      entry.rewrite = { addresses: rewrite.addresses ?? [] }
      for (const key of ['name', 'target']) if (typeof rewrite[key] === 'string') entry.rewrite[key] = rewrite[key]
    }
    bytes += Buffer.byteLength(JSON.stringify(entry)) + 1
    if (bytes > maxBytes) {
      check(result.length)
      return { rows: result, next: result.at(-1).seq }
    }
    result.push(entry)
  }
  return { rows: result, next }
}

export function clusterLog(cluster, dns, config, hosts, ready, broker) {
  return async function queries(input, forwarded = false) {
    const { view, before = 0, live, watch } = input
    const local = cluster.state().name
    if (!forwarded && (!view || view === local)) return dns.queryPage(input)
    const all = hosts()
    check(view === '*' || all.includes(view))
    const selected = all.filter((node) => view === '*' || node === view)
    const query = filter(input)
    check(before === 0 || (Array.isArray(before) && before.length <= 101))
    const cursors = new Map()
    for (const pair of before || []) {
      check(Array.isArray(pair) && pair.length === 2 && selected.includes(pair[0]) && validSeq(pair[1]))
      cursors.set(pair[0], pair[1])
    }
    if (!config.value.logging) return { rows: [], next: 0, missing: [] }
    const exchange = cluster.stats
    if (exchange) {
      check(!forwarded)
      try {
        const request = {
          ...query, view, before, live: live === true,
          watch: typeof watch === 'string' ? watch.slice(0, 64) : undefined,
        }
        const result = await exchange(request, '', false, 'queries')
        check(exchange === cluster.stats && Array.isArray(result.missing) && Array.isArray(result.rows))
        check(result.rows.length <= 1000 && result.rows.every((row) => selected.includes(row.node)))
        check(result.missing.every((node) => typeof node === 'string' && node.length <= 60))
        return result
      } catch {
        // Keep local live queries visible if the primary is unreachable or too old.
        const missing = selected.filter((node) => node !== local)
        if (!selected.includes(local) || (before && !cursors.has(local))) return { rows: [], next: 0, missing }
        const { rows, next } = await dns.queryPage({ ...query, before: cursors.get(local) })
        return { rows: rows.map((row) => ({ ...row, node: local })), next: next ? [[local, next]] : 0, missing }
      }
    }
    const active = selected.filter((node) => !before || cursors.has(node))
    const missing = active.filter((node) => node !== local && !ready(node))
    const nodes = new Set(active.filter((node) => node !== local && !missing.includes(node)))
    const pages = new Map()
    const request = (node) => ({ ...query, before: cursors.get(node) ?? 0 })
    const merge = (node, data) => pages.set(node, logFragment(data, node))
    await broker.gather(nodes, missing, { queries: request }, merge, async () => {
      if (active.includes(local)) merge(local, await dns.queryPage(request(local)))
    }, 3500)
    check(!cluster.stats && cluster.state().name === local && config.value.logging)

    // Each node owns its own sequence. A time alone would skip simultaneous replies.
    const candidates = [...pages.values()].flatMap((p) => p.rows)
    candidates.sort((a, b) => b.time - a.time || a.node.localeCompare(b.node) || b.seq - a.seq)
    const rows = candidates.slice(0, config.value.queryLimit ?? 250)
    let bytes = 0
    const used = new Map()
    for (const [i, row] of rows.entries()) {
      bytes += Buffer.byteLength(JSON.stringify(row)) + 1
      if (bytes > maxBytes) {
        rows.length = i
        break
      }
      used.set(row.node, (used.get(row.node) ?? 0) + 1)
    }
    const next = []
    for (const node of active) {
      const page = pages.get(node)
      if (!page) continue
      const rest = page.rows[used.get(node) ?? 0]
      if (rest || page.next) next.push([node, rest ? rest.seq + 1 : page.next])
    }
    const result = { rows, next: next.length ? next : 0, missing: missing.sort() }
    if (!before && live === true) {
      result.watch = createHash('sha256').update(JSON.stringify(result)).digest('base64url')
      if (result.watch === watch) return { rows: [], missing, watch, unchanged: true }
    }
    return result
  }
}
