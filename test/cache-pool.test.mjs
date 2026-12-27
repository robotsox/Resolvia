import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { upstreamPool } from '../src/upstream-pool.mjs'
import { localReply, makeQuery, parseQuery } from '../src/wire.mjs'

const servers = ['https://one.test/dns-query', 'quic://two.test', 'tls://three.test']
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-cache-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { cfg: settings(dir), dir }
}
function response(p, q, code = 0) {
  return {
    data: localReply(p, q, code),
    addresses: [q.type === 28 ? '2001:db8::1' : '192.0.2.1'],
    aliases: [],
    ttl: 60,
    offsets: [],
    code,
  }
}
test('Cache zeigt IPv4 und IPv6, löscht exakt, berücksichtigt TTL und persistiert das Limit', async (t) => {
  const { cfg, dir } = setup(t)
  let time = 0,
    calls = 0
  const dns = resolver(
    cfg,
    async (s, p, q) => {
      calls++
      return response(p, q)
    },
    () => time,
  )
  const get = (name) => dns.inspect({ action: 'inspect', name })
  const query = (name, type) => dns.answer(makeQuery(name, type), 'DoH')
  await query('bücher.test')
  await query('bücher.test', 28)
  await query('www.bücher.test')
  assert.equal(get('BÜCHER.test.').matched, 2)
  assert.deepEqual(
    get('bücher.test').entries.flatMap((x) => x.addresses),
    ['2001:db8::1', '192.0.2.1'],
  )
  assert.equal(get('none.test').matched, 0)
  assert.equal(calls, 3)
  assert.throws(() => dns.inspect({ action: 'remove', name: '' }))
  assert.equal(dns.inspect({ action: 'remove', name: 'Bücher.TEST' }).removed, 2)
  assert.equal(get('www.bücher.test').total, 1)
  time = 3500
  assert.equal(get().entries[0].ttl, 57)
  await query('other.test')
  await query('www.bücher.test')
  await cfg.update({ action: 'cacheLimit', cacheLimit: 1 })
  assert.equal(get().entries[0].name, 'www.xn--bcher-kva.test')
  assert.equal(get().total, 1)
  assert.equal(settings(dir).value.cacheLimit, 1)
  await assert.rejects(cfg.update({ action: 'cacheLimit', cacheLimit: -1 }))
  time = 60000
  assert.equal(get().total, 0)
  await query('another.test')
  assert.equal(dns.inspect({ action: 'clear' }).removed, 1)
  await cfg.update({ action: 'cacheLimit', cacheLimit: 0 })
  await query('another.test')
  assert.equal(get().total, 0)
})
test('100 zeitgleiche DNS-Fragen verwenden eine Anfrage, behalten die ID und beachten Löschen während des Abrufs', async (t) => {
  const { cfg } = setup(t)
  let calls = 0
  const dns = resolver(cfg, async (s, p, q) => {
    calls++
    await delay(5)
    return response(p, q)
  })
  const work = Array.from({ length: 100 }, (_, i) => {
    const packet = makeQuery('example.test')
    packet.writeUInt16BE(i)
    return dns.answer(packet, 'UDP')
  })
  dns.clearCache()
  const replies = await Promise.all(work)
  assert.equal(calls, 1)
  replies.forEach(({ data }, i) => assert.equal(data.readUInt16BE(0), i))
  assert.equal(dns.snapshot().shared, 99)
  assert.equal(dns.snapshot().cacheSize, 0)
})
test('Ausfall überspringen, separat prüfen und nach erfolgreicher Prüfung wiederverwenden', async (t) => {
  const { cfg } = setup(t)
  await cfg.update({ action: 'upstreams', upstreams: servers, strategy: 'priority' })
  let down = true
  const seen = []
  const dns = resolver(cfg, async (s, p, q) => {
    seen.push(s)
    if (s === servers[0] && down) throw Error('offline')
    return response(p, q)
  })
  const ask = (n) => dns.answer(makeQuery(n + '.test'), 'DoH')
  assert.equal((await ask('a')).event.source, 'two.test')
  assert.equal((await ask('b')).event.source, 'two.test')
  assert.deepEqual(seen, [servers[0], servers[1], servers[1]])
  assert(dns.snapshot().upstreamTimings[0].retryAt)
  down = false
  await dns.benchmark()
  assert.equal(dns.snapshot().cacheSize, 2)
  assert.equal(dns.snapshot().log.length, 2)
  assert.equal((await ask('c')).event.source, 'one.test')
})
test('Automatische Wiederaufnahme, Round Robin und Auswahl nach Latenz', async (t) => {
  const { cfg, dir } = setup(t)
  const set = (strategy) => cfg.update({ action: 'upstreams', upstreams: servers.slice(0, 2), strategy })
  await set('priority')
  let down = true
  const pool = upstreamPool(
    cfg,
    async (s, p, q) => {
      if (s === servers[0]) {
        if (down) throw Error('down')
        await delay(8)
      }
      return response(p, q)
    },
    { retryMs: 5 },
  )
  const packet = makeQuery('abc.test'),
    q = parseQuery(packet)
  const ask = async () => (await pool.request(packet, q)).source
  assert.equal(await ask(), servers[1])
  down = false
  for (let i = 0; i < 60 && pool.timings()[0].retryAt; i++) await delay(5)
  assert.equal(await ask(), servers[0])
  await set('roundRobin')
  assert.equal(await ask(), servers[0])
  assert.equal(await ask(), servers[1])
  await set('latency')
  assert.equal(await ask(), servers[1])
  assert.equal(settings(dir).value.strategy, 'latency')
  await assert.rejects(set('unknown'))
})
test(
  'Parallele und verzögerte Ersatzanfragen warten nicht auf ein hängendes Ziel',
  { timeout: 3000 },
  async (t) => {
    const { cfg } = setup(t)
    for (const strategy of ['parallel', 'priority']) {
      await cfg.update({ action: 'upstreams', upstreams: servers, strategy })
      const calls = []
      const pool = upstreamPool(
        cfg,
        async (s, p, q) => {
          calls.push(s)
          if (s === servers[0]) return new Promise(() => {})
          return response(p, q, s === servers[1] ? 2 : 0)
        },
        { hedgeMs: 5 },
      )
      const p = makeQuery('xyz.test')
      assert.equal((await pool.request(p, parseQuery(p))).source, servers[2])
      assert.deepEqual(calls, servers)
    }
  },
)

test('Latenzvergleich begrenzt das Fenster und lässt fehlgeschlagene Messungen aus', async () => {
  let failed = false
  const pool = upstreamPool({ value: { upstreams: [servers[0]] } }, async (s, p, q) =>
    response(p, q, failed ? 2 : 0),
  )
  assert.equal(pool.timings()[0].samples, 0)
  for (let i = 0; i < 55; i++) await pool.benchmark()
  const [before] = pool.timings()
  assert.equal(before.samples, 50)
  assert.equal(before.trace.length, 50)
  assert(before.median >= 0 && before.p95 >= before.median)
  failed = true
  await pool.benchmark()
  const [after] = pool.timings()
  assert(after.retryAt)
  assert.deepEqual(after.trace, before.trace)
  assert.equal(after.p95, before.p95)
  assert.equal(after.median, before.median)
  pool.closePool()
})

test('Gespeicherte Messungen verfallen, entfernte Server und aktive Pausen werden nicht übernommen', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const cfg = { value: { upstreams: [servers[0]], retentionHours: 1 } }
  let fail = false
  const load = () => upstreamPool(cfg, async (s, p, q) => response(p, q, fail ? 2 : 0))
  const pool = load()
  await pool.benchmark()
  fail = true
  await pool.benchmark()
  assert(pool.timings()[0].retryAt)
  const saved = pool.measurements()
  pool.closePool()
  const restored = load()
  restored.restore(saved)
  assert(!restored.timings()[0].retryAt)
  assert.equal(restored.timings()[0].samples, 1)
  cfg.value.upstreams = [servers[1]]
  const changed = load()
  changed.restore(saved)
  assert.deepEqual(changed.measurements(), [])
  cfg.value.upstreams = [servers[0]]
  now += 3600001
  assert.deepEqual(restored.measurements(), [])
  assert.equal(restored.timings()[0].samples, 0)
  const expired = load()
  expired.restore(saved)
  assert.deepEqual(expired.measurements(), [])
})
