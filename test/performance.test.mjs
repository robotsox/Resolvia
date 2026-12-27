import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createSocket } from 'node:dgram'
import { setImmediate as tick, setTimeout as sleep } from 'node:timers/promises'
import { settings } from '../src/settings.mjs'
import { statistics } from '../src/statistics.mjs'
import { resolver } from '../src/resolver.mjs'
import { makeQuery, parseQuery, localReply, inspectReply } from '../src/wire.mjs'
import { hedgeDelay, upstreamPool } from '../src/upstream-pool.mjs'
import { workerCount, dnsWorkers } from '../src/dns-workers.mjs'
import { capacity, cacheKey } from '../src/cache-policy.mjs'
import { dnsTransport } from '../src/upstream.mjs'
import { queryLog } from '../src/query-log.mjs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function reply(p, q, rr = 'c00c000100010000003c0004c0000201') {
  const data = Buffer.concat([localReply(p, q, 0), Buffer.from(rr, 'hex')])
  data.writeUInt16BE(1, 6)
  return { data, ...inspectReply(data, q) }
}
const upstream = async (s, p, q) => reply(p, q)
const ask = (dns, name) => dns.answer(makeQuery(name), 'UDP', '192.0.2.11')
const policy = { action: 'cachePolicy', prefetch: true, warmup: true, negative: true, staleSeconds: 0 }
test('Automatische Größe, begrenzter Schutz häufiger Einträge und manuelles Abschalten', async () => {
  assert.equal(capacity(96 * 1024 * 1024, 1e9), 1024)
  assert.equal(capacity(1e12, 1e12), 65536)
  const cfg = settings()
  await assert.rejects(cfg.update({ action: 'cacheLimit', cacheLimit: 4, autoCache: 'true' }))
  await cfg.update({ action: 'cacheLimit', cacheLimit: 4, autoCache: true })
  const dns = resolver(cfg, upstream)
  assert(dns.limit() >= 256)
  await cfg.update({ action: 'cacheLimit', cacheLimit: 4 })
  for (let i = 0; i < 5; i++) await ask(dns, 'hot.example')
  for (let i = 0; i < 12; i++) await ask(dns, i + '.example')
  assert.equal((await ask(dns, 'hot.example')).event.kind, 'cached')
  assert.equal(dns.performanceReport().evictions, 9)
  await cfg.update({ action: 'cacheLimit', cacheLimit: 0 })
  dns.maintain()
  assert.equal(dns.snapshot().cacheSize, 0)
})
test('Cache normalisiert nur die Schreibweise und erhält ID, Frage, Flags und EDNS', async () => {
  const cfg = settings(),
    dns = resolver(cfg, upstream)
  const a = makeQuery('example.org'),
    b = makeQuery('example.org')
  b[13] = 69
  await dns.answer(a, 'UDP')
  const { data, event } = await dns.answer(b, 'UDP')
  assert.equal(event.kind, 'cached')
  assert.equal(data.readUInt16BE(), b.readUInt16BE())
  assert.deepEqual(data.subarray(12, b.length), b.subarray(12))
  assert.equal((await dns.answer(a, 'UDP')).data[13], 101)
  b[3] |= 16
  assert.equal((await dns.answer(b, 'UDP')).event.kind, 'forward')
  const edns = Buffer.concat([a, Buffer.from('00002904d0000080000000', 'hex')])
  edns.writeUInt16BE(1, 10)
  assert.notEqual(cacheKey(a, parseQuery(a)), cacheKey(edns, parseQuery(edns)))
  assert.notEqual(cacheKey(a, parseQuery(a), 'g:on:'), cacheKey(a, parseQuery(a), 'g:off:'))
})
test('CNAME wird nur für den ursprünglichen Namen und die verbleibende TTL verwendet', async () => {
  let time = 0
  const dns = resolver(
    settings(),
    async (s, p, q) => reply(p, q, 'c00c000500010000003c001006746172676574076578616d706c6500'),
    () => time,
  )
  await ask(dns, 'alias.example')
  time = 3000
  const pkt = makeQuery('alias.example', 5)
  const result = await dns.answer(pkt, 'UDP')
  assert.equal(result.event.kind, 'cached')
  const info = inspectReply(result.data, parseQuery(pkt))
  assert.deepEqual(info.aliases, ['target.example'])
  assert.equal(info.ttl, 57)
  assert.equal((await ask(dns, 'target.example')).event.kind, 'forward')
})
test('Vorladen vor Ablauf läuft ohne neue Clientfrage und endet ohne neue Nutzung', async () => {
  let time = 0,
    calls = 0
  const dns = resolver(
    settings(),
    async (...args) => {
      calls++
      return upstream(...args)
    },
    () => time,
  )
  for (let i = 0; i < 4; i++) await ask(dns, 'popular.example')
  time = 50000
  dns.maintain()
  dns.maintain()
  await tick()
  assert.equal(calls, 2)
  time = 101000
  dns.maintain()
  assert.equal(calls, 2)
  assert.equal(dns.snapshot().series.at(-1).total, 4)
  assert.equal(dns.performanceReport().refreshed, 1)
})
test('Cluster teilt nur geeignete Namen. Jeder Knoten prüft lokal, Profile und Sperren bleiben wirksam', async () => {
  const cfg = settings(),
    other = settings()
  await cfg.update(policy)
  await other.update(policy)
  const main = resolver(cfg, upstream),
    peer = resolver(other, upstream)
  for (const name of ['good.example', 'private.home.arpa', 'blocked.example'])
    for (let i = 0; i < 5; i++) await ask(main, name)
  await other.update({ action: 'rules', allow: '', deny: 'blocked.example' })
  assert(!main.hints().some((row) => row[0].endsWith('arpa')))
  const master = statistics(
    { state: () => ({ name: 'one', role: 'primary', peers: [{ name: 'two' }] }) },
    main,
    cfg,
  )
  const slave = statistics(
    {
      state: () => ({ name: 'two', role: 'replica' }),
      stats: async (input, view) => master.receive('two', input, view),
    },
    peer,
    other,
  )
  await slave.publish()
  await tick()
  assert.equal(peer.snapshot().cacheSize, 1)
  assert.equal(peer.performanceReport().warmed, 1)
  assert.equal(peer.snapshot().series.at(-1).total, 0)
  assert.equal((await ask(peer, 'good.example')).event.kind, 'cached')
  assert.equal((await ask(peer, 'blocked.example')).event.kind, 'blocked')
  assert.equal(master.performanceRows().length, 2)
  await cfg.update({ ...policy, warmup: false })
  assert.deepEqual(main.hints(), [])
})
test('Adaptive Ersatzanfrage berücksichtigt P95, Grenzen und das Budget', async () => {
  assert.equal(hedgeDelay([]), 100)
  for (const [ms, expected] of [
    [1, 12],
    [12, 15],
    [500, 100],
  ])
    assert.equal(hedgeDelay(Array(10).fill({ ms })), expected)
  const cfg = settings()
  await cfg.update({
    action: 'upstreams',
    strategy: 'latency',
    upstreams: ['https://a.example/', 'https://b.example/'],
  })
  let slow = false
  const pool = upstreamPool(cfg, async (s, p, q) => {
    if (slow) await sleep(18)
    return reply(p, q)
  })
  for (let i = 0; i < 9; i++) await pool.benchmark()
  slow = true
  const p = makeQuery('host.example')
  await Promise.all(Array.from({ length: 16 }, () => pool.request(p, parseQuery(p))))
  assert(pool.hedges() > 0 && pool.hedges() <= 5)
  pool.closePool()
})
async function fixture(t) {
  const udp = createSocket('udp4')
  udp.bind(0, '127.0.0.1')
  await once(udp, 'listening')
  t.after(() => udp.close())
  const ports = new Set()
  udp.on('message', (p, r) => {
    ports.add(r.port)
    const data = reply(p, parseQuery(p)).data
    const wrong = Buffer.from(data)
    wrong[13] ^= 1
    udp.send(wrong, r.port, r.address)
    udp.send(data, r.port, r.address)
  })
  return { url: 'udp://127.0.0.1:' + udp.address().port, ports }
}
test('UDP-Pool wechselt Ports, verwirft falsche Fragen und verwendet Verbindungen wieder', async (t) => {
  const { url, ports } = await fixture(t)
  const tr = dnsTransport(true)
  t.after(() => tr.close())
  for (let i = 0; i < 40; i++) {
    const p = makeQuery('a' + i + '.example')
    const result = await tr.exchange(url, p, parseQuery(p))
    assert.equal(result.data.readUInt16BE(), p.readUInt16BE())
  }
  assert(ports.size >= 8 && ports.size < 40)
  assert(tr.metrics.udp.reused > 0)
})
test('DNS-Worker verarbeiten unabhängige Anfragen und teilen den Hauptcache', async (t) => {
  assert.equal(workerCount({ DNS_WORKERS: '4' }, true), 0)
  assert.equal(workerCount({ DNS_WORKERS: '0' }), 0)
  const { url } = await fixture(t)
  const cfg = settings(undefined, true)
  await cfg.update({ action: 'upstreams', upstreams: [url] })
  const dns = resolver(cfg, undefined, undefined, undefined, { workers: 2, forceWorkers: true })
  t.after(() => dns.closePool())
  const answers = await Promise.all(Array.from({ length: 12 }, (_, i) => ask(dns, i + '.example')))
  assert(answers.every((a) => a.event.kind === 'forward'))
  assert.equal(dns.performanceReport().workers.length, 2)
  assert.equal((await ask(dns, '1.example')).event.kind, 'cached')
  const pool = dnsWorkers(1, true)
  const packet = makeQuery('one.example')
  const pending = pool.run({ packet, source: url })
  pool.close()
  await assert.rejects(pending)
  assert.equal(pool.run({ packet, source: url }), undefined)
})
test('Schreibworker leert die Warteschlange vor Löschen und Neustart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-log-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cfg = settings(dir),
    log = queryLog(cfg, dir)
  for (let i = 0; i < 5000; i++)
    log.add({ time: Date.now(), client: 'LAN', domain: 'a.example', kind: 'cached' })
  log.flush(false)
  assert(log.status().queued <= 32)
  log.clear()
  log.add({ time: Date.now(), client: 'LAN', domain: 'new.example', kind: 'cached' })
  log.close()
  assert(!log.status().fallback)
  const reopened = queryLog(cfg, dir)
  assert.deepEqual(
    reopened.latest().map((e) => e.domain),
    ['new.example'],
  )
  reopened.close()
})

test('Vorgeladene Domains zählen A und AAAA einmal und nur bei erfolgreicher Speicherung', async () => {
  let time = 0
  const cfg = settings()
  await cfg.update(policy)
  const dns = resolver(
    cfg,
    async (s, p, q) => {
      if (q.name === 'empty.example') return reply(p, q, 'c00c00010001000000000004c0000201')
      if (q.type === 28) return reply(p, q, 'c00c001c00010000001e001020010db8000000000000000000000001')
      return reply(p, q)
    },
    () => time,
  )
  dns.warm([
    ['one.example', 'A'],
    ['one.example', 'AAAA'],
    ['empty.example', 'A'],
    ['two.example', 'A'],
  ])
  assert.equal(dns.performanceReport().preloaded, 0)
  await tick()
  const m = dns.performanceReport()
  assert.deepEqual([m.cache, m.preloaded, m.warmed], [3, 2, 4])
  dns.clearCache('two.example')
  assert.equal(dns.performanceReport().preloaded, 1)
  time = 31000
  assert.equal(dns.performanceReport().preloaded, 1)
  time = 61000
  assert.equal(dns.performanceReport().preloaded, 0)
  assert.equal(dns.performanceReport().warmed, 4)
  dns.warm([['two.example', 'A']])
  await tick()
  assert.equal(dns.performanceReport().preloaded, 1)
  dns.clearCache()
  assert.equal(dns.performanceReport().preloaded, 0)
})

test('Cache-Übergabe erhält die Herkunft vorgeladener Einträge bis zur Verdrängung', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-cache-view-'))
  let next
  t.after(() => {
    next?.closeQueries()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const cfg = settings(dir)
  await cfg.update(policy)
  await cfg.update({ action: 'cacheLimit', cacheLimit: 1 })
  const first = resolver(cfg, upstream, undefined, dir)
  first.warm([['warm.example', 'A']])
  await tick()
  first.checkpoint()
  first.closeQueries()
  next = resolver(settings(dir), upstream, undefined, dir)
  assert.equal(next.performanceReport().preloaded, 1)
  assert.equal(next.performanceReport().warmed, 0)
  await ask(next, 'replacement.example')
  assert.equal(next.performanceReport().preloaded, 0)
  assert.equal(next.performanceReport().evictions, 1)
})

test('Drei Knoten sehen dieselben Cache-Werte, alte und fehlende Berichte bleiben unterscheidbar', async () => {
  let time = Date.now(),
    legacy = false
  const now = () => time
  const cfg = settings()
  await cfg.update(policy)
  const primary = statistics(
    { state: () => ({ name: 'one', role: 'primary', peers: [{ name: 'two' }, { name: 'three' }] }) },
    resolver(cfg, upstream),
    cfg,
    now,
  )
  async function replica(name, limit) {
    const c = settings()
    await c.update(policy)
    await c.update({ action: 'cacheLimit', cacheLimit: limit })
    const dns = resolver(c, upstream)
    dns.warm([['warm.example', 'A']])
    await tick()
    return statistics(
      {
        state: () => ({ name, role: 'replica' }),
        stats: async (input, view) => {
          if (legacy && name === 'two')
            for (const k of ['cache', 'capacity', 'preloaded', 'warmed']) delete input.performance[k]
          return structuredClone(primary.receive(name, structuredClone(input), view))
        },
      },
      dns,
      c,
      now,
    )
  }
  const two = await replica('two', 8192),
    three = await replica('three', 32768)
  assert.deepEqual(primary.performanceRows()[1], { node: 'two' })
  await two.publish()
  await three.publish()
  await two.publish()
  for (const stats of [primary, two, three]) {
    const rows = stats.performanceRows()
    assert(!JSON.stringify(rows).includes('warm.example'))
    assert.deepEqual(rows.map((n) => [n.node, n.capacity, n.cache, n.preloaded, n.warmed]).sort(), [
      ['one', 2048, 0, 0, 0],
      ['three', 32768, 1, 1, 1],
      ['two', 8192, 1, 1, 1],
    ])
  }
  legacy = true
  await two.publish()
  await three.publish()
  const old = three.performanceRows().find((n) => n.node === 'two')
  assert.deepEqual([old.cache, old.capacity, old.preloaded, old.warmed], [1, 8192, undefined, undefined])
  time += 90001
  assert.deepEqual(primary.performanceRows().slice(1), [{ node: 'two' }, { node: 'three' }])
  assert.deepEqual(
    three.performanceRows().find((n) => n.node === 'two'),
    { node: 'two' },
  )
})
