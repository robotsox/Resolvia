import { endpoint } from './upstream.mjs'
import { createHash } from 'node:crypto'

const id = (value) => createHash('sha256').update(value).digest('hex')
const protocols = ['HTTP/1.1', 'HTTP/2', 'HTTP/3']
const reasons = ['timeout', 'refused', 'tls', 'lookup', 'network', 'policy', 'proof', 'response']

function check(ok) {
  if (!ok) throw Error('Ungültiger DNSSEC-Prüfbericht.')
}
function validate(values) {
  check(Array.isArray(values) && values.length > 0 && values.length <= 4)
}
function clean(results, servers) {
  check(Array.isArray(results) && results.length === servers.length)
  return results.map(({ status, ms, transport, reason, dnssecActive }, i) => {
    check(['supported', 'unknown', 'failed', 'missing', 'legacy'].includes(status))
    const http = /^(https|h3):/.test(servers[i])
    if (transport !== undefined) check(http && protocols.includes(transport))
    if (ms !== undefined) check(Number.isFinite(ms) && ms >= 0 && ms <= 120000)
    if (status === 'supported') check(ms !== undefined && (!http || transport !== undefined) && !reason)
    return {
      status,
      ms,
      transport,
      ...(dnssecActive === true && { dnssecActive: true }),
      ...(reasons.includes(reason) && { reason }),
    }
  })
}

// The primary may test a draft before saving it. A replica can request a
// cluster test only for existing endpoints, referenced by fingerprint.
export function clusterProbes(cluster, config, dns, hosts, broker, capability) {
  const active = new Map()
  async function local(servers) {
    validate(servers)
    return Promise.all(
      servers.map(async (server) => {
        let target
        try {
          target = endpoint(server, false, config.allowPrivate).href
        } catch {
          return { status: 'unknown', reason: 'policy' }
        }
        if (!active.has(target)) {
          if (active.size >= 16) return { status: 'unknown' }
          active.set(
            target,
            Promise.resolve()
              .then(() => dns.probeDnssec(target))
              .catch(() => ({ status: 'unknown', reason: 'network' }))
              .finally(() => active.delete(target)),
          )
        }
        const result = await active.get(target)
        return { ...result, dnssecActive: config.value.dnssec && config.value.upstreams.includes(target) }
      }),
    )
  }
  function topology() {
    const state = cluster.state()
    return JSON.stringify([state.role, state.instance, hosts()])
  }
  async function primary(servers) {
    const members = hosts(),
      before = topology()
    check(!cluster.stats && cluster.state().role !== 'replica')
    const waiting = new Set(),
      reports = new Map()
    const unavailable = (status) => servers.map(() => ({ status }))
    for (const node of members.slice(1)) {
      const mode = capability(node)
      if (mode === 'legacy' || mode === 'missing') reports.set(node, unavailable(mode))
      else waiting.add(node)
    }
    await broker.gather(
      waiting,
      [],
      { probe: servers },
      (node, data) => {
        const results = clean(data, servers)
        check(results.every((r) => ['supported', 'unknown', 'failed'].includes(r.status)))
        reports.set(node, results)
      },
      async () => reports.set(members[0], clean(await local(servers), servers)),
      36000,
    )
    if (before !== topology()) throw Error('Cluster geändert. Bitte die Prüfung wiederholen.')
    return members.map((node) => ({ node, results: reports.get(node) ?? unavailable('missing') }))
  }
  function sources(input) {
    validate(input)
    return input.map((value) => endpoint(value, false, config.allowPrivate).href)
  }
  async function requested(fingerprints) {
    validate(fingerprints)
    const allowed = new Map(config.value.upstreams.map((s) => [id(s), s]))
    check(fingerprints.every((f) => allowed.has(f)))
    return { nodes: await primary(fingerprints.map((f) => allowed.get(f))) }
  }
  async function probe(input) {
    const servers = sources(input)
    const exchange = cluster.stats
    if (cluster.state().role !== 'replica') return primary(servers)
    check(servers.every((s) => config.value.upstreams.includes(s)))
    const me = cluster.state().name
    try {
      check(exchange)
      const { nodes } = await exchange({ fingerprints: servers.map(id) }, '', false, 'dnssec')
      check(
        exchange === cluster.stats &&
          Array.isArray(nodes) &&
          nodes.length <= 101 &&
          nodes.some((n) => n.node === me),
      )
      const names = new Set()
      return nodes.map(({ node, results }) => {
        check(typeof node === 'string' && /^[\w.-]{1,60}$/.test(node) && !names.has(node))
        names.add(node)
        return { node, results: clean(results, servers) }
      })
    } catch {
      // A broken control channel says nothing about this replica's DNS path.
      const here = clean(await local(servers), servers)
      return [...new Set([me, ...hosts(), ...(cluster.state().peers ?? []).map((p) => p.name)])].map(
        (node) => ({ node, results: node === me ? here : servers.map(() => ({ status: 'missing' })) }),
      )
    }
  }
  // The result is bound to this save, this topology and the exact endpoints.
  // Never consume a saved browser result as proof of availability.
  async function activation(input) {
    const servers = sources(input),
      before = topology()
    const nodes = await primary(servers)
    for (const { node, results } of nodes) {
      const index = results.findIndex((r) => r.status !== 'supported')
      if (index !== -1)
        throw Error(
          'DNSSEC-Test nicht bestanden auf ' +
            node +
            ' für Server ' +
            (index + 1) +
            '. Alle Knoten müssen die Prüfung bestätigen.',
        )
    }
    return (server) => {
      check(before === topology() && servers.includes(server))
      return { status: 'supported' }
    }
  }
  return { local, requested, probe, activation }
}
