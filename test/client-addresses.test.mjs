import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { queryLog } from '../src/query-log.mjs'
import { makeQuery } from '../src/wire.mjs'
import { report } from '../src/statistics.mjs'
import { bounds } from '../src/period.mjs'
import { dohClient } from '../src/client-networks.mjs'

const v6 = '2606:4700:4700::1111'
const filter = { field: 'client', name: 'tablet', alias: false, clientStats: true, period: 96 }
function dir(t) {
  const path = mkdtempSync(join(tmpdir(), 'resolvia-ip-'))
  t.after(() => rmSync(path, { recursive: true, force: true, maxRetries: 3 }))
  return path
}
test('Quelladresse folgt der Proxykette. Private IPs zählen nur für die IP-Version', async (t) => {
  const cfg = settings(null)
  await cfg.update({ action: 'rules', deny: 'block.test', allow: '' })
  const dns = resolver(cfg)
  t.after(() => dns.closePool())
  const via = dohClient('10.0.0.1/32')
  const request = {
    socket: { remoteAddress: '10.0.0.1' },
    headers: { 'x-forwarded-for': '9.9.9.9, ::ffff:1.1.1.1' },
  }
  const ask = (ip, protocol = 'DoH', client = 'tablet') =>
    dns.answer(makeQuery('block.test', 28), protocol, client, false, ip).then((r) => r.event)
  assert.equal((await ask(via(request))).publicIP, '1.1.1.1')
  assert.equal((await ask(v6, 'DoH3')).publicIP, v6)
  const lan = await ask('192.168.10.11')
  assert.equal(lan.ipVersion, 4)
  assert.equal(lan.publicIP, undefined)
  assert.equal((await ask('fc00::1')).ipVersion, 6)
  assert.equal((await ask('8.8.8.8', 'Test')).ipVersion, undefined)
  request.socket.remoteAddress = '10.0.0.2'
  assert.equal((await ask(via(request), 'DoH', '8.8.8.8')).publicIP, undefined)
  const snap = dns.snapshot()
  assert.equal(snap.series.at(-1).ipv4, 2)
  assert.equal(snap.series.at(-1).ipv6, 2)
  assert.equal(snap.leaders[0][0][3].ip, v6)
  assert.equal((await dns.relations(filter)).stats.publicAddress.ip, v6)
  const data = report({ ...snap, cacheLimit: 1 })
  data.leaders[0][0][3].ip = '127.0.0.1'
  assert.equal(report(data).leaders[0][0][3], undefined)
  await cfg.update({ action: 'logging', enabled: false })
  assert.equal((await ask('1.1.1.1')).publicIP, undefined)
  assert.equal(dns.snapshot().series.at(-1).ipv4, 3)
  assert.equal(dns.snapshot().series.at(-1).knownQueries, 6)
  assert.equal(dns.snapshot().series.at(-1).publicQueries, 0)
  for (const point of data.series) {
    delete point.knownQueries
    delete point.publicQueries
  }
  const legacy = report(data).series.at(-1)
  assert.equal(legacy.knownQueries + legacy.publicQueries, 0)
})
test('Öffentliche IP bleibt in Archiv und Clientstatistik über Neustarts erhalten und wird mit dem Client gelöscht', async (t) => {
  const path = dir(t),
    cfg = settings(path)
  await cfg.update({ action: 'rules', deny: 'block.test', allow: '' })
  const open = () => resolver(cfg, undefined, undefined, path)
  const first = open()
  await first.answer(makeQuery('block.test'), 'DoH', 'tablet', false, v6)
  await first.answer(makeQuery('block.test'), 'DoH', 'tablet', true, '1.1.1.1')
  first.checkpoint()
  first.closeQueries()
  first.closePool()
  const dns = open()
  try {
    const period = bounds(672)
    const archive = await dns.archive(period)
    assert.equal(archive.leaders[0].find((r) => !r[2])[3].ip, v6)
    assert.equal(archive.series.at(-1).ipv6, 1)
    assert.equal(archive.series.at(-1).ipv4, 1)
    assert.equal(archive.series.at(-1).knownQueries, 1)
    assert.equal(archive.series.at(-1).publicQueries, 1)
    assert.equal((await dns.relations({ ...filter, alias: true })).stats.series.at(-1).publicQueries, 1)
    const stats = (await dns.relations(filter)).stats
    assert.equal(stats.publicAddress.ip, v6)
    assert.equal(stats.series.at(-1).ipv6, 1)
    const domain = await dns.relations({ field: 'domain', name: 'block.test' })
    assert.equal(domain.rows.find((r) => !r.alias).publicAddress.ip, v6)
    assert.equal((await dns.queryPage({ search: v6 })).rows.length, 1)
    for (const db of ['archive', 'queries'])
      assert(!readFileSync(join(path, 'statistics', db + '.sqlite')).includes(v6))
    await dns.eraseClient(filter)
    assert.equal((await dns.relations(filter)).stats.publicAddress, undefined)
    assert.equal((await dns.archive(period)).leaders[0][0][3].ip, '1.1.1.1')
    assert.equal((await dns.queryPage({ search: v6 })).rows.length, 0)
  } finally {
    dns.closeQueries()
    dns.closePool()
  }
})
test('Live-Protokoll trennt Namen und Pfade, filtert genau und erkennt Löschungen und neue Abfragen', async (t) => {
  const path = dir(t)
  const log = queryLog({ value: { logging: true, queryLimit: 2 } }, path)
  const add = (name, alias = false, kind = 'blocked') =>
    log.add({ time: Date.now(), client: name, publicName: alias, domain: 'tablet.test', kind, ms: 0 })
  const selection = { client: { name: 'tablet', alias: false }, live: true, kind: 'blocked', search: 'test' }
  try {
    for (let n = 0; n < 3; n++) add('tablet')
    add('tablet2')
    add('tablet', true)
    const page = await log.page(selection)
    assert.equal(page.rows.length, 2)
    assert(page.rows.every((r) => !r.publicName && r.client === 'tablet'))
    assert.equal((await log.page({ ...selection, before: page.next })).rows.length, 1)
    add('tablet', false, 'cached')
    const still = await log.page({ ...selection, watch: page.watch })
    assert(still.unchanged)
    add('tablet')
    const live = await log.page({ ...selection, watch: still.watch })
    assert(live.rows[0].seq > page.rows[0].seq)
    await log.eraseClient(selection.client)
    assert.deepEqual((await log.page({ ...selection, watch: live.watch })).rows, [])
    assert.equal((await log.page({ ...selection, client: { name: 'tablet', alias: true } })).rows.length, 1)
    await assert.rejects(log.page({ client: { name: 'tablet', alias: 'true' } }))
  } finally {
    log.close()
  }
})

test('IP-Filter trennt Verbindungsart und DNS-Typ im Live-Protokoll und nach Neustart', async (t) => {
  const path = dir(t)
  const cfg = settings(path)
  await cfg.update({ action: 'rules', deny: 'block.test', allow: '' })
  const dns = resolver(cfg, undefined, undefined, path)
  try {
    await dns.answer(makeQuery('block.test', 28), 'DoH', 'phone', false, '::ffff:1.1.1.1')
    await dns.answer(makeQuery('block.test', 1), 'DoH', 'phone', false, v6)
    await dns.answer(makeQuery('block.test', 28), 'UDP', 'fd00::1')
    await dns.answer(makeQuery('block.test', 28), 'DoH', v6, true)
    const page = await dns.queryPage({ live: true, ipVersion: '4' })
    assert.deepEqual(
      page.rows.map((e) => e.type),
      ['AAAA'],
    )
    const changed = await dns.queryPage({ live: true, ipVersion: '6', watch: page.watch })
    assert.deepEqual(
      changed.rows.map((e) => e.protocol),
      ['UDP', 'DoH'],
    )
    assert.equal((await dns.queryPage({ ipVersion: 'unknown' })).rows[0].publicName, true)
    assert.equal((await dns.queryPage({ ipVersion: 'missing' })).rows.length, 2)
    await assert.rejects(dns.queryPage({ ipVersion: '5' }))
  } finally {
    dns.closeQueries()
    dns.closePool()
  }
  const log = queryLog(cfg, path)
  try {
    const rows = (
      await log.page({
        ipVersion: '6',
        kind: 'blocked',
        client: { name: 'phone', alias: false },
        search: '2606:4700:4700:0000:0000:0000:0000:1111',
      })
    ).rows
    assert.deepEqual(
      rows.map((e) => e.publicIP),
      [v6],
    )
  } finally {
    log.close()
  }
})
