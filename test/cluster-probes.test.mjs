import { test } from 'node:test'
import assert from 'node:assert/strict'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { statistics } from '../src/statistics.mjs'
import { probeDnssec } from '../src/dnssec.mjs'

const servers = ['h3://dns.example/a?key=test-only', 'tls://resolver.example']
function fixture(t) {
  let now = Date.now()
  const config = settings()
  const names = ['one', 'two', 'three']
  const requests = []
  const run = (node) => {
    const dns = resolver(config)
    dns.probeDnssec = async (server) => {
      requests.push([node, server])
      return {
        ms: 12,
        status: 'supported',
        ...(server.startsWith('h3:') && { transport: node === 'two' ? 'HTTP/2' : 'HTTP/3' }),
        extra: 'ignore',
      }
    }
    t.after(() => dns.closePool())
    return dns
  }
  const mainDns = run('one')
  const primary = statistics(
    { state: () => ({ name: 'one', role: 'primary', peers: names.slice(1).map((name) => ({ name })) }) },
    mainDns,
    config,
    () => now,
  )
  const members = names.slice(1).map((node) => {
    const dns = run(node)
    const stats = statistics(
      {
        state: () => ({ name: node, role: 'replica' }),
        stats: async (body, view, detail, operation) => {
          const value = structuredClone(body)
          if (operation === 'result') return primary.deliver(node, value)
          if (operation === 'poll') return { jobs: primary.tasks(node) }
          if (operation === 'dnssec') return primary.probes.requested(value.fingerprints)
          return primary.receive(node, value, view, detail)
        },
      },
      dns,
      config,
      () => now,
    )
    t.after(() => stats.reset())
    return { dns, stats }
  })
  t.after(() => primary.reset())
  const publish = () => Promise.all(members.map((m) => m.stats.publish()))
  return {
    primary,
    members,
    publish,
    config,
    requests,
    names,
    expire: () => {
      now += 91000
    },
  }
}

test('Prüft pro Clusterknoten alle Upstreams, meldet tatsächlichen Transport und übernimmt keine fremden Felder', async (t) => {
  const { primary, members, publish, config, requests } = fixture(t)
  await publish()
  const job = primary.probes.probe(servers)
  await publish()
  const nodes = await job
  assert.deepEqual(
    nodes.map((n) => [n.node, n.results[0].transport, n.results[1].transport]),
    [
      ['one', 'HTTP/3', undefined],
      ['two', 'HTTP/2', undefined],
      ['three', 'HTTP/3', undefined],
    ],
  )
  assert.equal(new Set(requests.map((r) => JSON.stringify(r))).size, 6)
  assert(!JSON.stringify(nodes).includes('test-only'))
  assert(!JSON.stringify(nodes).includes('ignore'))
  const check = primary.probes.activation(servers)
  await publish()
  const guard = await check
  await config.update({ action: 'upstreams', upstreams: servers, dnssec: true }, guard)
  assert.equal(config.value.dnssec, true)
  assert.throws(() => guard('https://different.example'))
  const fromReplica = members[0].stats.probes.probe(servers)
  await publish()
  assert(nodes.every((n) => n.results.every((r) => !r.dnssecActive)))
  const after = await fromReplica
  assert(after.every((n) => n.results.every((r) => r.dnssecActive === true)))
  assert.deepEqual(
    after,
    nodes.map((n) => ({ ...n, results: n.results.map((r) => ({ ...r, dnssecActive: true })) })),
  )
  await assert.rejects(members[0].stats.probes.probe(['https://other.example']))
  await assert.rejects(primary.probes.requested(['unknown']))
})
test('Fehler auf einem einzigen Replikat verhindert Aktivierung, auch beim erneuten Speichern', async (t) => {
  const { primary, members, publish, config } = fixture(t)
  await publish()
  members[1].dns.probeDnssec = async (s) =>
    s === servers[1]
      ? { status: 'unknown', reason: 'timeout' }
      : { status: 'supported', transport: 'HTTP/2', ms: 14 }
  const job = primary.probes.activation(servers)
  await publish()
  await assert.rejects(job, /three.*Server 2/)
  assert.equal(config.value.dnssec, false)
  members[0].dns.probeDnssec = async () => ({ status: 'supported', transport: 'bad', ms: 1 })
  const view = primary.probes.probe(servers)
  await publish()
  const nodes = await view
  assert.equal(nodes[1].results[0].status, 'missing')
  assert.equal(nodes[2].results[1].reason, 'timeout')
})
test('Bei Mischversionen, fehlenden Berichten oder Mitgliedschaftswechsel bleibt DNSSEC gesperrt', async (t) => {
  const { primary, publish, names, members, expire } = fixture(t)
  await publish()
  primary.receive('two', { ...members[0].dns.snapshot(), cacheLimit: 2048, relations: 1 })
  const legacy = primary.probes.probe(servers)
  assert.equal(primary.tasks('two').length, 0)
  await members[1].stats.publish()
  assert.equal((await legacy)[1].results[0].status, 'legacy')
  expire()
  await assert.rejects(primary.probes.activation(servers), /two/)
  await publish()
  const changed = primary.probes.activation(servers)
  names.push('new')
  await publish()
  await assert.rejects(changed, /Cluster geändert/)
})
test('Die Diagnose unterscheidet Verbindungsfehler ohne rohe Fehlermeldung im Clusterbericht', async () => {
  for (const [code, reason] of [
    ['ECONNREFUSED', 'refused'],
    ['ETIMEDOUT', 'timeout'],
    ['CERT_HAS_EXPIRED', 'tls'],
    ['EAI_AGAIN', 'lookup'],
  ]) {
    const result = await probeDnssec(servers[1], async () => {
      throw Object.assign(Error('private'), { code })
    })
    assert.equal(result.status, 'unknown')
    assert.equal(result.reason, reason)
    assert(!JSON.stringify(result).includes('private'))
  }
})

test('Ein Replikat meldet bei nicht erreichbarem Master nur sein eigenes lokales Ergebnis', async (t) => {
  const cfg = settings()
  const dns = resolver(cfg)
  t.after(() => dns.closePool())
  dns.probeDnssec = async () => ({ status: 'supported', ms: 19, transport: 'HTTP/2' })
  const cluster = {
    state: () => ({ name: 'two', role: 'replica', peers: [{ name: 'one' }] }),
    stats: async () => {
      throw Error('offline')
    },
  }
  const stats = statistics(cluster, dns, cfg)
  const rows = await stats.probes.probe(cfg.value.upstreams)
  assert.deepEqual(
    rows.map((n) => [n.node, n.results[0].status]),
    [
      ['two', 'supported'],
      ['one', 'missing'],
    ],
  )
})
