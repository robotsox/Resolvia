import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { queryLog } from '../src/query-log.mjs'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { relationBroker } from '../src/relations.mjs'
import { makeQuery, localReply, inspectReply } from '../src/wire.mjs'
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-link-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('Verknüpfungen gruppieren exakt, trennen öffentliche Namen und beachten Protokollfristen', async (t) => {
  const dir = folder(t)
  const cfg = settings(dir)
  await cfg.update({
    action: 'retention',
    queryLimit: 1,
    queryHours: 48,
    domainHours: 48,
    clientHours: 48,
    retentionHours: 48,
  })
  const day = Date.UTC(2026, 1, 1)
  let now = day
  let log = queryLog(cfg, dir, () => now)
  const add = (client, domain, kind = 'forward', publicName = false) =>
    log.add({ time: now, client, domain, kind, publicName, ms: 1.5 })
  const client = { field: 'client', name: 'phone' },
    domain = { field: 'domain', name: 'a.test' }
  add('phone', 'old.test')
  now += 90000000
  for (let i = 0; i < 270; i++) add('phone', 'a.test', 'cached')
  add('phone', 'a.test', 'blocked')
  add('phone', 'b.test', 'errors')
  add('phone', 'a.test', 'forward', true)
  add('phone 2', 'a.test')
  log.close()
  log = queryLog(cfg, dir, () => now)
  add('phone', 'a.test')
  const rows = (await log.relations(client)).rows
  assert.deepEqual(
    rows.map((r) => r.name),
    ['a.test', 'b.test'],
  )
  assert.deepEqual(rows[0], {
    name: 'a.test',
    alias: false,
    total: 272,
    cached: 270,
    blocked: 1,
    errors: 0,
    elapsed: 4080,
    last: now,
  })
  assert.equal(rows[1].errors, 1)
  assert.equal((await log.relations({ ...client, alias: true })).rows[0].total, 1)
  assert.equal((await log.relations(domain)).rows.length, 3)
  assert.equal((await log.relations({ ...client, range: 'log' })).rows.length, 3)
  assert.equal((await log.relations({ ...client, range: day })).rows[0].name, 'old.test')
  await assert.rejects(log.relations({ ...domain, field: 'source' }))
  assert((await log.relations(client, 1)).truncated)
  now += 86400000
  assert.equal((await log.relations({ ...client, range: day })).rows.length, 0)
  const ongoing = log.relations({ ...client, range: 'log' })
  log.clear()
  await assert.rejects(ongoing)
  assert.deepEqual((await log.relations(client)).rows, [])
  log.close()
})
test('Cluster akzeptiert nur angeforderte Antworten des passenden Knotens und kennzeichnet fehlende Berichte', async () => {
  const item = {
    name: 'a.test',
    alias: false,
    total: 1,
    blocked: 0,
    cached: 1,
    errors: 0,
    elapsed: 1,
    last: 123,
  }
  const broker = relationBroker(
    { state: () => ({ name: 'one' }) },
    { relations: async () => ({ rows: [item] }) },
    () => ['one', 'two', 'old'],
    (n) => n === 'two',
  )
  const input = { field: 'client', name: 'phone', view: '*' }
  const pending = broker.lookup(input)
  const [task] = broker.tasks('two')
  assert.deepEqual(broker.tasks('two'), [])
  const answer = { id: task.id, data: { rows: [{ ...item, secret: 'unwanted' }] } }
  broker.deliver('old', answer)
  broker.deliver('two', answer)
  broker.deliver('two', answer)
  assert.deepEqual(await pending, {
    rows: [{ ...item, total: 2, cached: 2, elapsed: 2 }],
    truncated: false,
    missing: ['old'],
  })
  const revoked = broker.lookup({ ...input, view: 'two' })
  broker.forget('two')
  assert.deepEqual((await revoked).missing, ['two'])
  await assert.rejects(broker.lookup({ ...input, view: 'unregistered' }))
})
function reply(s, p, q) {
  const data = Buffer.concat([localReply(p, q, 0), Buffer.from('c00c000100010000003c000401020304', 'hex')])
  data.writeUInt16BE(1, 6)
  return { data, ...inspectReply(data, q) }
}
test('Verschlüsselte DNS-Antworten behalten Restlaufzeit, ID, Treffer und LRU über Neustarts', async (t) => {
  const dir = folder(t),
    cfg = settings(dir)
  let time = 0,
    calls = 0
  const open = () =>
    resolver(
      cfg,
      async (...args) => {
        calls++
        return reply(...args)
      },
      () => time,
      dir,
    )
  let dns = open()
  const ask = (name) => dns.answer(makeQuery(name), 'DoH')
  await ask('first.test')
  await ask('second.test')
  await ask('first.test')
  time += 12000
  dns.checkpoint()
  dns.closeQueries()
  const raw = readFileSync(join(dir, 'cache', 'answers.sqlite'))
  assert(!raw.includes('first') && !raw.includes('1.2.3.4'))
  await cfg.update({ action: 'cacheLimit', cacheLimit: 1 })
  dns = open()
  assert.equal(dns.snapshot().cacheSize, 1)
  const entry = dns.inspect({ action: 'inspect' }).entries[0]
  assert.equal(entry.name, 'first.test')
  assert.equal(entry.hits, 1)
  const packet = makeQuery('first.test')
  const result = await dns.answer(packet, 'UDP')
  assert.equal(result.event.kind, 'cached')
  const info = inspectReply(result.data, {
    id: packet.readUInt16BE(),
    name: 'first.test',
    type: 1,
    cacheable: true,
  })
  assert.deepEqual(info.addresses, ['1.2.3.4'])
  assert(info.ttl <= 48 && info.ttl > 0)
  assert.equal(calls, 2)
  time += 50000
  dns.checkpoint()
  dns.closeQueries()
  dns = open()
  assert.equal(dns.snapshot().cacheSize, 0)
  assert.equal((await ask('first.test')).event.kind, 'forward')
  dns.checkpoint()
  dns.clearCache('first.test')
  dns.closeQueries()
  dns = open()
  assert.equal(dns.snapshot().cacheSize, 0)
  dns.closeQueries()
})
test('Beschädigter Cache, geänderte Upstreams und neue Blockregeln liefern keine alten Antworten', async (t) => {
  const dir = folder(t),
    cfg = settings(dir)
  const open = () => resolver(cfg, async (...args) => reply(...args), undefined, dir)
  for (const action of ['damage', 'policy', 'blocked']) {
    const dns = open()
    assert.equal(dns.snapshot().cacheSize, 0)
    await dns.answer(makeQuery('first.test'), 'DoH')
    dns.checkpoint()
    dns.closeQueries()
    if (action === 'damage') {
      const db = new DatabaseSync(join(dir, 'cache', 'answers.sqlite'))
      db.exec("UPDATE answers SET data=x'001122'")
      db.close()
    }
    if (action === 'policy') await cfg.update({ action: 'upstreams', upstreams: ['tls://new.test'] })
    if (action === 'blocked') await cfg.update({ action: 'rules', deny: 'first.test', allow: '' })
  }
  const dns = open()
  assert.equal(dns.snapshot().cacheSize, 0)
  assert.equal((await dns.answer(makeQuery('first.test'), 'DoH')).event.kind, 'blocked')
  dns.closeQueries()
})

test('Erster Abgleich eines Replikats lässt weiterhin zulässige Antworten im Cache', async (t) => {
  const dir = folder(t),
    cfg = settings(dir, false, undefined, true)
  const primary = settings(folder(t))
  cfg.install(primary.exportData())
  const dns = resolver(cfg, async (...args) => reply(...args), undefined, dir)
  await dns.answer(makeQuery('safe.test'), 'DoH')
  await dns.answer(makeQuery('blocked.test'), 'DoH')
  dns.checkpoint()
  dns.closeQueries()
  const next = settings(dir, false, undefined, true)
  const replica = resolver(
    next,
    async () => {
      throw Error('offline')
    },
    undefined,
    dir,
  )
  next.install(primary.exportData())
  replica.revalidateCache()
  assert.equal(replica.snapshot().cacheSize, 2)
  await primary.update({ action: 'rules', deny: 'blocked.test', allow: '' })
  next.install(primary.exportData())
  replica.revalidateCache()
  assert.equal(replica.snapshot().cacheSize, 1)
  assert.equal((await replica.answer(makeQuery('safe.test'), 'DoH')).event.kind, 'cached')
  assert.equal((await replica.answer(makeQuery('blocked.test'), 'DoH')).event.kind, 'blocked')
  replica.closeQueries()
})

test('Clientdiagramme zählen alle Domains und behalten neue Anfragen während der Löschung', async (t) => {
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const dir = folder(t)
  const cfg = settings(dir)
  const log = queryLog(cfg, dir)
  t.after(() => log.close())
  const event = {
    client: 'phone',
    time: Date.now(),
    type: 'A',
    kind: 'cached',
    status: 'NOERROR',
    source: 'cache.test',
    protocol: 'DoH',
    ms: 1.5,
  }
  for (let i = 0; i < 1100; i++) log.add({ ...event, domain: i + '.test' })
  log.add({ ...event, domain: 'news.test', kind: 'forward', source: 'ns.test' })
  const input = { field: 'client', name: 'phone', alias: false, clientStats: true }
  const { stats, rows, truncated } = await log.relations(input)
  assert(truncated)
  assert.equal(rows.length, 500)
  assert.equal(stats.series.at(-1).total, 1101)
  assert.equal(stats.series.at(-1).cached, 1100)
  assert.equal(stats.series.at(-1).ms, 1651.5)
  assert.deepEqual(stats.upstreams, [['ns.test', 1]])
  const pending = log.eraseClient(input)
  log.add({ ...event, domain: 'new.test' })
  await pending
  assert.deepEqual(
    (await log.page({})).rows.map((r) => r.domain),
    ['new.test'],
  )
})
