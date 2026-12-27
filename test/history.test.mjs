import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { makeQuery, localReply, inspectReply } from '../src/wire.mjs'
import { historyStore } from '../src/history.mjs'
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-stats-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { dir, cfg: settings(dir), folder: join(dir, 'statistics') }
}
test('Neustart erhält Cache-Zähler, Minuten, Verlauf und Ranglisten sowie Einzelabfragen und gültige DNS-Antworten', async (t) => {
  const { dir, cfg, folder } = setup(t)
  const dns = resolver(
    cfg,
    async (s, p, q) => {
      const data = Buffer.concat([
        localReply(p, q, 0),
        Buffer.from('c00c000100010000003c000401020304', 'hex'),
      ])
      data.writeUInt16BE(1, 6)
      return { data, ...inspectReply(data, q) }
    },
    undefined,
    dir,
  )
  for (let i = 0; i < 2; i++) await dns.answer(makeQuery('history.test'), 'DoH', 'iphone', true)
  dns.checkpoint()
  for (const f of readdirSync(folder)) assert(!readFileSync(join(folder, f)).includes('iphone'))
  const restored = resolver(cfg, undefined, undefined, dir)
  const snap = restored.snapshot()
  assert.deepEqual(snap.leaders, dns.snapshot().leaders)
  assert.deepEqual(snap.leaders[0], [['iphone', 2, true]])
  const detailed = restored.snapshot(500, 0, true)
  assert.deepEqual(detailed.details, dns.snapshot(500, 0, true).details)
  assert.deepEqual(detailed.details[0][0].slice(0, 4), [2, 0, 1, 0])
  assert.deepEqual(detailed.details[2][0], detailed.details[0][0])
  assert.equal(detailed.details[1][0][0], 1)
  assert.equal(detailed.details[0][0][5], snap.log[0].time)
  assert.equal(snap.daily[0].cached, 1)
  assert.equal(snap.log.length, 2)
  assert.equal(snap.log[0].client, 'iphone')
  assert.equal(snap.cacheSize, 1)
  const counts = restored.inspect({ action: 'inspect' })
  assert.equal(counts.hits, 1)
  assert.equal(counts.misses, 1)
  assert.equal(
    snap.perMinute.reduce((a, b) => a + b.total, 0),
    2,
  )
  restored.clearLog()
  const cleared = resolver(cfg, undefined, undefined, dir).snapshot()
  assert.deepEqual(cleared.leaders, [[], [], []])
  assert.equal(
    cleared.daily.reduce((a, b) => a + b.total, 0),
    2,
  )
})
test('Getrennte Fristen löschen Clients, Domains und Zähler auch ohne DNS-Verkehr und nach Neustart', async (t) => {
  const { dir, cfg, folder } = setup(t)
  const day = Date.UTC(2026, 1, 1)
  let now = day
  const config = { action: 'retention', retentionHours: 72, clientHours: 48, domainHours: 1 }
  await cfg.update(config)
  const load = () => historyStore(settings(dir), dir, () => now)
  const store = load()
  const row = store.record({ time: now, kind: 'blocked', ms: 1 }, false)
  row.clients.set('1iphone', 3)
  row.domains.set('test.org', 3)
  row.upstreams.set('test.net', 3)
  store.checkpoint()
  now += 3600000
  store.checkpoint()
  assert(!readdirSync(folder).some((f) => f.startsWith('domains-')))
  now += 24 * 3600000
  const later = load()
  assert.equal(later.rankings.size, 0)
  assert.deepEqual(await later.dayRanks(day), [[['iphone', 3, true]], [['test.net', 3]], []])
  assert.equal(later.summary().daily[0].total, 1)
  now += 23 * 3600000
  later.checkpoint()
  assert(!readdirSync(folder).some((f) => f.startsWith('clients-')))
  assert.deepEqual(await load().dayRanks(day), [[], [['test.net', 3]], []])
  now += 24 * 3600000
  later.checkpoint()
  assert.deepEqual(load().summary().daily, [])
  assert(!readdirSync(folder).some((f) => f.startsWith('upstreams-')))
})
test('Aufbewahrung wird synchronisiert, validiert und beim Kürzen direkt angewendet', async (t) => {
  const { dir, cfg } = setup(t)
  const input = { action: 'retention', retentionHours: 24, clientHours: 2160, domainHours: 168 }
  for (const v of [0, 1.5, 2161, '24', null]) await assert.rejects(cfg.update({ ...input, clientHours: v }))
  await cfg.update(input)
  const replica = settings(setup(t).dir)
  replica.install(cfg.exportData())
  assert.equal(replica.value.clientHours, 2160)
  assert.equal(replica.value.domainHours, 168)
  let time = Date.now()
  const stats = historyStore(cfg, dir, () => time)
  const row = stats.record({ time, kind: 'blocked', ms: 1 }, false)
  row.clients.set('1iphone', 1)
  stats.checkpoint()
  time += 7200000
  await cfg.update({ ...input, clientHours: 1 })
  stats.checkpoint()
  await cfg.update(input)
  assert.deepEqual(await stats.dayRanks(Math.floor((time - 7200000) / 86400000) * 86400000), [[], [], []])
})

test('Messverlauf bleibt verschlüsselt, Löschbereiche bleiben über den Neustart getrennt', async (t) => {
  const { dir, cfg, folder } = setup(t)
  const server = 'https://private-resolver.test/dns-query'
  await cfg.update({ action: 'upstreams', upstreams: [server] })
  const load = () =>
    resolver(
      cfg,
      async (s, p, q) => ({
        data: localReply(p, q, 0),
        code: 0,
        aliases: [],
        addresses: ['1.2.3.4'],
        transport: 'HTTP/2',
        ttl: 0,
        offsets: [],
      }),
      undefined,
      dir,
    )
  let dns = load()
  const restart = () => {
    dns.checkpoint()
    dns.closeQueries()
    dns.closePool()
    dns = load()
  }
  t.after(() => {
    dns.closeQueries()
    dns.closePool()
  })
  for (let i = 0; i < 55; i++) await dns.answer(makeQuery('history' + i + '.test'), 'DoH', 'phone')
  const [before] = dns.snapshot().upstreamTimings
  assert.equal(before.samples, 50)
  restart()
  for (const f of readdirSync(folder))
    assert(!readFileSync(join(folder, f)).includes('private-resolver.test'))
  assert.deepEqual(dns.snapshot().upstreamTimings[0].trace, before.trace)
  assert.equal(dns.snapshot().upstreamTimings[0].p95, before.p95)
  assert.equal(dns.snapshot().upstreamTimings[0].transport, 'HTTP/2')
  for (const parts of [[], ['oops'], ['history', 'history'], 'queries', null])
    assert.throws(() => dns.eraseRetention({ parts, from: 0 }))
  dns.eraseRetention({ parts: ['history', 'domains'], from: 0 })
  restart()
  let snap = dns.snapshot()
  assert.deepEqual(snap.daily, [])
  assert.deepEqual(snap.leaders[2], [])
  assert.equal(snap.leaders[0][0][1], 55)
  assert.equal(snap.log.length, 55)
  assert.equal(snap.upstreamTimings[0].samples, 50)
  dns.eraseRetention({ parts: ['clients', 'queries'], from: 0 })
  restart()
  snap = dns.snapshot()
  assert.deepEqual(snap.leaders[0], [])
  assert.equal(snap.leaders[1][0][1], 55)
  assert.equal((await dns.queryPage({})).rows.length, 0)
  assert.equal(snap.upstreamTimings[0].samples, 50)
  await dns.answer(makeQuery('fresh.test'), 'DoH', 'new')
  dns.eraseRetention({ parts: ['upstreams'], from: 0 })
  restart()
  snap = dns.snapshot()
  assert.deepEqual(snap.leaders[1], [])
  assert.equal(snap.upstreamTimings[0].samples, 0)
  assert.equal(snap.upstreamTimings[0].average, undefined)
  assert.equal(snap.daily[0].total, 1)
  await dns.answer(makeQuery('last.test'), 'DoH', 'new')
  dns.eraseRetention({ parts: ['history', 'clients', 'upstreams', 'domains', 'queries'], from: 0 })
  restart()
  snap = dns.snapshot()
  assert.deepEqual(snap.leaders, [[], [], []])
  assert.deepEqual(snap.log, [])
  assert.deepEqual(snap.daily, [])
  assert(!snap.perMinute.some((p) => p.total))
  assert.equal(snap.upstreamTimings[0].samples, 0)
  assert.deepEqual(cfg.value.upstreams, [server])
  await dns.answer(makeQuery('after.test'), 'DoH', 'after')
  assert.equal(dns.snapshot().daily[0].total, 1)
})

test('Löschgrenze trennt auch einen gemeinsamen Abfrageblock und erhält ältere Messungen', async (t) => {
  const { dir, cfg } = setup(t)
  const from = Date.UTC(2026, 1, 1, 12)
  let time = from - 1
  t.mock.method(Date, 'now', () => time)
  const load = () =>
    resolver(
      cfg,
      async (s, p, q) => ({
        data: localReply(p, q, 0),
        code: 0,
        aliases: [],
        addresses: ['1.2.3.4'],
        transport: 'HTTP/2',
        ttl: 0,
        offsets: [],
      }),
      undefined,
      dir,
    )
  const dns = load()
  await dns.answer(makeQuery('older.test'), 'DoH', 'Laptop')
  time = from
  await dns.answer(makeQuery('newer.test'), 'DoH', 'Tablet')
  const parts = ['clients', 'domains', 'upstreams', 'queries', 'history']
  for (const stamp of [undefined, from + 1, -1, from + 900000])
    assert.throws(() => dns.eraseRetention({ parts, from: stamp }))
  dns.eraseRetention({ parts, from })
  dns.checkpoint()
  dns.closeQueries()
  dns.closePool()
  const restored = load()
  t.after(() => {
    restored.closeQueries()
    restored.closePool()
  })
  const data = restored.snapshot()
  assert.deepEqual(
    data.log.map((r) => r.client),
    ['Laptop'],
  )
  assert.deepEqual(data.leaders[2], [['older.test', 1]])
  assert.equal(data.daily[0].total, 1)
  assert.equal(
    data.perMinute.reduce((n, r) => n + r.total, 0),
    1,
  )
  assert.equal(data.upstreamTimings[0].samples, 1)
  assert.equal(data.upstreamTimings[0].trace[0][0], from - 1)
  assert.equal((await restored.queryPage({})).rows.length, 1)
})
