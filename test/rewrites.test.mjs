import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { clientNames } from '../src/client-names.mjs'
import { dohClient } from '../src/client-networks.mjs'
import { readName, inspectReply, makeQuery, parseQuery, localReply } from '../src/wire.mjs'
import { report } from '../src/statistics.mjs'

const rule = (name, value, type = 'A', ttl = 120) => ({
  action: 'rewrite',
  networks: 'all',
  name,
  type,
  value,
  ttl,
  enabled: true,
})
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-rewrite-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  return dir
}
async function ask(dns, name, type = 1, protocol = 'DoH') {
  const packet = makeQuery(name, type)
  const { data, event } = await dns.answer(packet, protocol)
  return { ...inspectReply(data, parseQuery(packet)), event }
}
function addressReply(packet, q) {
  const data = Buffer.concat([
    localReply(packet, q, 0),
    Buffer.from('c00c000100010000003c000401020304', 'hex'),
  ])
  data.writeUInt16BE(1, 6)
  return { data, ...inspectReply(data, q) }
}

test('Lokale DNS-Antworten, IDN, TTL, mehrere Ziele und getrennte Familien ohne Weiterleitung', async (t) => {
  let restored
  t.after(() => restored?.closeQueries())
  const dir = folder(t)
  const cfg = settings(dir)
  await cfg.update(rule('Bücher.home.arpa.', '10.42.42.53'))
  await cfg.update(rule('bücher.home.arpa', '10.42.42.54'))
  await cfg.update(rule('bücher.home.arpa', 'fdcc:ad94:bacf:61a3::2', 'AAAA', 60))
  let calls = 0
  const dns = resolver(
    settings(dir),
    async () => {
      calls++
    },
    undefined,
    dir,
  )
  const a = await ask(dns, 'BÜCHER.home.arpa')
  assert.deepEqual(a.addresses, ['10.42.42.53', '10.42.42.54'])
  assert.equal(a.ttl, 120)
  assert.equal(a.event.ttl, 120)
  const v6 = await ask(dns, 'bücher.home.arpa', 28)
  assert.deepEqual(v6.addresses, ['fdcc:ad94:bacf:61a3:0:0:0:2'])
  assert.equal(v6.ttl, 60)
  assert.equal(v6.event.ttl, 60)
  const nodata = await ask(dns, 'bücher.home.arpa', 65)
  assert.equal(nodata.code, 0)
  assert.equal(nodata.offsets.length, 0)
  assert.equal(nodata.event.ttl, undefined)
  assert.equal(calls, 0)
  const snapshot = dns.snapshot()
  assert.equal(snapshot.cacheSize, 0)
  assert.deepEqual(snapshot.leaders[1], [])
  assert.equal(snapshot.daily[0].rewritten, 3)
  assert.equal(report({ ...snapshot, cacheLimit: 2048 }).daily[0].rewritten, 3)
  dns.checkpoint()
  dns.closeQueries()
  restored = resolver(settings(dir), undefined, undefined, dir)
  assert.equal(restored.snapshot().daily[0].rewritten, 3)
  const { rows } = await restored.queryPage({ kind: 'rewritten' })
  assert.deepEqual(rows.map((row) => row.ttl), [undefined, 60, 120])
})

test('Genauester Name gewinnt, danach längstes Wildcard-Suffix. Pausen und Löschungen werden übernommen', async () => {
  const cfg = settings(null),
    replica = settings(null)
  await cfg.update(rule('*.example.test', '10.0.0.1'))
  await cfg.update(rule('*.lab.example.test', '10.0.0.2'))
  const exact = rule('nas.lab.example.test', '10.0.0.3')
  await cfg.update(exact)
  const dns = resolver(replica)
  const refresh = () => {
    replica.install(structuredClone(cfg.exportData()))
    dns.revalidateCache()
  }
  refresh()
  assert.equal(replica.rewrite('example.test'), undefined)
  assert.equal(replica.rewrite('notexample.test'), undefined)
  assert.deepEqual((await ask(dns, exact.name)).addresses, ['10.0.0.3'])
  assert.deepEqual((await ask(dns, 'a.b.lab.example.test')).addresses, ['10.0.0.2'])
  assert.deepEqual((await ask(dns, 'lab.example.test')).addresses, ['10.0.0.1'])
  const id = cfg.value.rewrites[2].id
  await cfg.update({ ...exact, id, enabled: false })
  refresh()
  assert.deepEqual((await ask(dns, exact.name)).addresses, ['10.0.0.2'])
  await cfg.update({ ...exact, id, value: '10.0.0.4' })
  refresh()
  assert.deepEqual((await ask(dns, exact.name)).addresses, ['10.0.0.4'])
  await cfg.update({ action: 'removeRewrite', id })
  assert.equal(cfg.value.rewrites.length, 2)
  const prior = structuredClone(cfg.exportData())
  delete prior.config.rewrites
  replica.install(prior)
  assert.deepEqual(replica.value.rewrites, [])
})

test('CNAME-Ketten, direkte CNAME-Abfragen und Sperrregeln für Alias und Ziel', async () => {
  const cfg = settings(null)
  const dns = resolver(cfg)
  await cfg.update(rule('one.test', 'two.test', 'CNAME'))
  await cfg.update(rule('two.test', 'three.test', 'CNAME'))
  await cfg.update(rule('three.test', '192.0.2.1', 'A', 12))
  const result = await ask(dns, 'one.test')
  assert.deepEqual(result.addresses, ['192.0.2.1'])
  assert.deepEqual(result.aliases, ['two.test', 'three.test'])
  assert.equal(result.ttl, 12)
  assert.equal(result.event.ttl, 12)
  assert.deepEqual((await ask(dns, 'one.test', 5)).aliases, ['two.test'])
  assert.deepEqual((await ask(dns, 'one.test', 28)).addresses, [])
  await cfg.update({ action: 'rules', allow: '', deny: 'two.test' })
  const via = await ask(dns, 'one.test')
  assert.equal(via.event.block.alias, 'two.test')
  assert.equal(via.code, 3)
  await cfg.update({ action: 'rules', allow: '', deny: 'one.test' })
  assert.equal((await ask(dns, 'one.test')).event.kind, 'blocked')
})

test('Externe CNAME-Ziele verwenden den Cache und lassen fremde Antwortdaten weg', async () => {
  const cfg = settings(null)
  await cfg.update(rule('alias.test', 'target.test', 'CNAME'))
  let calls = 0
  const dns = resolver(cfg, async (_, packet, q) => {
    calls++
    const data = Buffer.concat([
      localReply(packet, q, 0),
      Buffer.from('c00c000500010000002d000603777777c00c', 'hex'),
      Buffer.from('03777777c00c000100010000001e000401020304', 'hex'),
      Buffer.from('03626164c00c000100010000001e000409090909', 'hex'),
    ])
    data.writeUInt16BE(3, 6)
    return { data, ...inspectReply(data, q) }
  })
  for (let i = 0; i < 2; i++) {
    const result = await ask(dns, 'alias.test')
    assert.deepEqual(result.aliases, ['target.test', 'www.target.test'])
    assert.deepEqual(result.addresses, ['1.2.3.4'])
    assert.equal(result.ttl, 30)
    assert.equal(result.event.ttl, 30)
  }
  assert.equal(calls, 1)
  assert.equal(dns.snapshot().log.length, 2)
  assert.equal(dns.snapshot().daily[0].total, 2)
})

test('Ungültige Regeln und Alias-Schleifen verändern den letzten gültigen Stand nicht', async () => {
  const cfg = settings(null)
  await cfg.update(rule('app.test', 'nas.test', 'CNAME'))
  for (const entry of [
    rule('nas.test', 'app.test', 'CNAME'),
    rule('app.test', '1.2.3.4'),
    rule('*.test', 'local.test', 'CNAME'),
    rule('bad.*.test', '1.2.3.4'),
    rule('ip.test', '127.0.0.1', 'AAAA'),
    rule('v6.test', '::1'),
    rule('ip.test', '127.0.0.1', 'A', -1),
    rule('a.test', 'https://bad.test', 'CNAME'),
    rule('invalid.test', '::1%net', 'AAAA'),
    rule('app.test', 'nas.test', 'CNAME'),
  ])
    await assert.rejects(cfg.update(entry))
  assert.equal(cfg.value.rewrites.length, 1)
  const corrupt = structuredClone(cfg.exportData())
  corrupt.config.rewrites[0].value = 'app.test'
  await assert.rejects(async () => cfg.install(corrupt))
  assert.equal(cfg.rewrite('app.test')[0].value, 'nas.test')
})

test('Neue Regel verdrängt alte Cache-Antwort und laufende Upstream-Abfrage', async () => {
  const cfg = settings(null)
  let release
  const dns = resolver(cfg, async (_, packet, q) => {
    if (q.name === 'inflight.test')
      await new Promise((r) => {
        release = r
      })
    return addressReply(packet, q)
  })
  await ask(dns, 'cached.test')
  const pending = ask(dns, 'inflight.test')
  await cfg.update(rule('*.test', '10.42.42.53'))
  release()
  assert.deepEqual((await pending).addresses, ['10.42.42.53'])
  assert.deepEqual((await ask(dns, 'cached.test')).addresses, ['10.42.42.53'])
  assert.equal(dns.snapshot().cacheSize, 0)
})

test('Quellnetze schützen auch vor Cache-Treffern, öffentlichen Gerätenamen und CNAME-Umwegen', async (t) => {
  const dir = folder(t)
  const cfg = settings(dir)
  const networks = ['10.42.42.0/24', 'fdcc:ad94:bacf:61a3::/64', '192.168.10.1']
  await cfg.update({ ...rule('nas.test', '10.42.42.20'), networks })
  await cfg.update({ ...rule('nas.test', '10.42.42.21'), networks: ['10.0.1.0/24'] })
  await cfg.update(rule('alias.test', 'nas.test', 'CNAME'))
  await cfg.update({ ...rule('*.vpn.test', '10.42.42.30'), networks })
  const snap = cfg.exportData()
  assert.equal(snap.config.rewrites[0].enabled, false)
  const replica = settings(null)
  replica.install(snap)
  for (const config of [settings(dir), replica]) {
    const dns = resolver(config, async (_, packet, q) => addressReply(packet, q))
    const get = async (ip, name = 'nas.test', transport = 'UDP') =>
      (await dns.answer(makeQuery(name), transport, ip)).addresses
    assert.deepEqual(await get('198.51.100.1'), ['1.2.3.4'])
    for (const ip of [
      '10.42.42.42',
      '::ffff:10.42.42.42',
      '::ffff:a2a:2a2a',
      'fdcc:ad94:bacf:61a3::f',
      '192.168.10.1',
    ]) {
      assert.deepEqual(await get(ip), ['10.42.42.20'])
      assert.deepEqual(await get(ip, 'alias.test', 'DoQ'), ['10.42.42.20'])
      assert.deepEqual(await get(ip, 'abc.vpn.test', 'DoT'), ['10.42.42.30'])
    }
    assert.deepEqual(await get('10.0.1.33'), ['10.42.42.21'])
    assert.deepEqual(await get('10.42.43.1', 'alias.test'), ['1.2.3.4'])
    assert.deepEqual(await get('192.168.10.2'), ['1.2.3.4'])
    assert.deepEqual((await dns.answer(makeQuery('nas.test'), 'DoH', '10.42.42.42', true)).addresses, [
      '1.2.3.4',
    ])
    assert.deepEqual(
      (await dns.answer(makeQuery('nas.test'), 'DoH3', 'iPhone', true, '10.42.42.42')).addresses,
      ['10.42.42.20'],
    )
    assert.deepEqual(await get('198.51.100.1'), ['1.2.3.4'])
  }
})
test('Alte Regeln werden privat, ungültige Netze werden atomar abgewiesen', async () => {
  const cfg = settings(null)
  const entry = rule('host.test', '10.0.0.1')
  delete entry.networks
  await cfg.update(entry)
  const snap = cfg.exportData()
  delete snap.config.rewrites[0].networkEnabled
  delete snap.config.rewrites[0].networks
  snap.config.rewrites[0].enabled = true
  cfg.install(snap)
  assert.equal(cfg.value.rewrites[0].networks, 'private')
  for (const ip of ['10.0.0.1', '192.168.1.1', '172.31.0.1', 'fd00::1', '::1'])
    assert(cfg.rewrite(entry.name, ip))
  for (const ip of ['172.32.0.1', '2001:db8::1', '203.0.113.1', undefined])
    assert(!cfg.rewrite(entry.name, ip))
  for (const networks of [
    null,
    [],
    [''],
    ['10.0.0.0/33'],
    ['fd00::/129'],
    ['::/0'],
    ['10.0.0.1/8/x'],
    'invalid',
    ['a'],
    ['::1%lo0'],
    ['1.1.1.1/'],
    Array(65).fill('10.0.0.1'),
  ])
    await assert.rejects(cfg.update({ ...entry, id: cfg.value.rewrites[0].id, networks }))
  assert.equal(cfg.value.rewrites[0].networks, 'private')
})
test('DoH vertraut ausschließlich der konfigurierten Proxykette von rechts', () => {
  const peer = (remoteAddress, header) => ({
    socket: { remoteAddress },
    headers: { 'x-forwarded-for': header },
  })
  const proxy = dohClient('172.16.0.9,fd00::ff')
  const good = peer('::ffff:172.16.0.9', '10.42.42.53, 198.51.100.1, fd00::ff')
  assert.equal(dohClient()(good), undefined)
  assert.equal(dohClient('direct')(good), '::ffff:172.16.0.9')
  assert.equal(proxy(good), '198.51.100.1')
  assert.equal(proxy(peer('172.16.0.9', '10.42.42.42')), '10.42.42.42')
  for (const req of [
    peer('172.16.0.8', '10.0.0.1'),
    peer('172.16.0.9'),
    peer('172.16.0.9', '10.0.0.1,unknown'),
    peer('172.16.0.9', 'fd00::ff'),
  ])
    assert.equal(proxy(req), undefined)
})
test('Private PTR über beide ARPA-Zonen bleiben lokal. Anzeigenamen ändern nur Statistiken', async () => {
  const cfg = settings(null)
  await cfg.update({ ...rule('nas.test', '10.42.42.42'), networks: 'private' })
  await cfg.update({ ...rule('nas.test', 'fd00::42', 'AAAA'), networks: ['10.42.42.0/24'] })
  const v4 = '42.42.42.10.in-addr.arpa',
    v6 = ('fd00' + '0'.repeat(26) + '42').split('').reverse().join('.') + '.ip6.arpa'
  let calls = 0
  const dns = resolver(cfg, async () => {
    calls++
  })
  const ptr = async (name, ip) => {
    const packet = makeQuery(name, 12),
      q = parseQuery(packet)
    const { data, event } = await dns.answer(packet, 'UDP', ip)
    const { code } = inspectReply(data, q)
    assert.equal(event.ttl, code === 3 ? undefined : 120)
    return code === 3 ? null : readName(data, q.end + 12).name
  }
  for (const addr of [v4, v6]) {
    assert.equal(await ptr(addr, '::ffff:10.42.42.42'), 'nas.test')
    assert.equal(await ptr(addr, '192.0.2.20'), null)
  }
  assert.equal(await ptr('111.42.42.10.in-addr.arpa', '10.42.42.42'), null)
  const { decorate } = clientNames(cfg)
  assert.equal(decorate(dns.snapshot()).clientNames['::ffff:10.42.42.42'], 'nas.test')
  await cfg.update({ action: 'clientLabels', clientLabels: [{ ip: '10.42.42.42', name: 'Mein NAS' }] })
  assert.equal(decorate(dns.snapshot()).clientNames['::ffff:10.42.42.42'], 'Mein NAS')
  assert.equal(
    decorate({ log: [{ client: '10.42.42.42', publicName: true }] }).clientNames['10.42.42.42'],
    undefined,
  )
  assert.equal((await dns.queryPage({ search: 'MEIN nas' })).rows.length, 3)
  assert.equal(await ptr(v4, '10.42.42.42'), 'nas.test')
  assert.equal(calls, 0)
})
test('EDNS(0) überträgt EDE 15 ohne Listennamen und 22 bei fehlendem Upstream', async () => {
  const cfg = settings(null)
  await cfg.update({ action: 'rules', allow: '', deny: 'block.test' })
  await cfg.update(rule('alias.test', 'block.test', 'CNAME'))
  const dns = resolver(cfg, async () => {
    throw Error('offline')
  })
  for (const name of ['block.test', 'alias.test', 'offline.test']) {
    const plain = makeQuery(name)
    const { data: legacy } = await dns.answer(plain, 'UDP')
    assert.equal(legacy.readUInt16BE(10), 0)
    const edns = Buffer.concat([plain, Buffer.from('00002904d0000080000000', 'hex')])
    edns.writeUInt16BE(1, 10)
    const { data, event } = await dns.answer(edns, 'DoH')
    const opt = data.subarray(plain.length)
    assert.equal(inspectReply(data, parseQuery(edns)).code, name === 'offline.test' ? 2 : 3)
    assert.equal(data.readUInt16BE(10), 1)
    assert.equal(opt.readUInt16BE(1), 41)
    assert.equal(opt[7], 128)
    assert.equal(opt.readUInt16BE(9), opt.length - 11)
    assert.equal(opt.readUInt16BE(11), 15)
    assert.equal(opt.readUInt16BE(13), opt.length - 15)
    assert.equal(opt.readUInt16BE(15), name === 'offline.test' ? 22 : 15)
    assert.equal(event.ede, opt.readUInt16BE(15))
    assert.equal(
      opt.subarray(17).toString(),
      name === 'offline.test' ? 'No reachable upstream' : 'Blocked by Resolvia policy',
    )
  }
  dns.closePool()
})

test('Getrennte Domain-Ranglisten zählen Erfolge und Sperren vor dem Limit und nach Neustart', async (t) => {
  let restored
  t.after(() => restored?.closeQueries())
  const dir = folder(t)
  const cfg = settings(dir)
  const dns = resolver(
    cfg,
    async (_, packet, q) =>
      q.name === 'missing.test'
        ? { ...addressReply(packet, q), data: localReply(packet, q, 3), code: 3, ttl: 0 }
        : addressReply(packet, q),
    undefined,
    dir,
  )
  const ask = (name, client) => dns.answer(makeQuery(name), 'UDP', client)
  await ask('mixed.test', '10.0.0.1')
  await ask('mixed.test', '10.0.0.1')
  await cfg.update(rule('local.test', '10.42.42.42'))
  await ask('local.test', '10.0.0.2')
  await ask('missing.test', '10.0.0.2')
  await cfg.update({ action: 'rules', allow: '', deny: 'mixed.test\nblocked.test' })
  await ask('mixed.test', '10.0.0.3')
  for (let i = 0; i < 5; i++) await ask('blocked.test', '10.0.0.4')
  const ranks = dns.snapshot(1).domainRanks
  assert.deepEqual(
    ranks.map((r) => r[0].slice(0, 3)),
    [
      ['mixed.test', 2, 1],
      ['blocked.test', 5, 0],
    ],
  )
  assert.deepEqual(
    dns.snapshot().domainRanks[0].map((row) => row[0]),
    ['mixed.test', 'local.test'],
  )
  dns.checkpoint()
  dns.closeQueries()
  restored = resolver(settings(dir), undefined, undefined, dir)
  assert.deepEqual(restored.snapshot(1).domainRanks, ranks)
  const get = (outcome) => restored.relations({ field: 'domain', name: 'mixed.test', outcome })
  assert.deepEqual(
    (await get('allowed')).rows.map((r) => [r.name, r.total]),
    [['10.0.0.1', 2]],
  )
  assert.deepEqual(
    (await get('blocked')).rows.map((r) => [r.name, r.total]),
    [['10.0.0.3', 1]],
  )
  await assert.rejects(get('other'))
})

test('Einzelne Clients erhalten lokale Antworten auch über CNAME und PTR auf allen Knoten', async (t) => {
  const dir = folder(t),
    cfg = settings(dir)
  for (const name of ['Tablet', 'Telefon']) await cfg.update({ action: 'device', name })
  const [yes, no] = cfg.value.devices.map((d) => d.id)
  const clients = { ips: ['192.0.2.11', '2001:0db8::11'], devices: [yes] }
  await cfg.update({ ...rule('nas.test', '10.0.0.9'), networks: 'clients', clients })
  await cfg.update(rule('alias.test', 'nas.test', 'CNAME'))
  const snapshot = cfg.exportData()
  const stored = snapshot.config.rewrites[0]
  assert.equal(stored.enabled, false)
  assert.equal(stored.networkEnabled, undefined)
  assert.equal(stored.clientEnabled, true)
  const replica = settings(null)
  replica.install(structuredClone(snapshot))
  for (const config of [settings(dir), replica]) {
    const dns = resolver(config, async (_, packet, q) => addressReply(packet, q))
    const get = async (name, ip, id, type = 1) =>
      (await dns.answer(makeQuery(name, type), 'DoH3', 'Tablet', !id, ip, false, id)).addresses
    for (const name of ['nas.test', 'alias.test']) {
      assert.deepEqual(await get(name, '192.0.2.12', no), ['1.2.3.4'])
      assert.deepEqual(await get(name, undefined, yes), ['10.0.0.9'])
      assert.deepEqual(await get(name, '::ffff:192.0.2.11'), ['10.0.0.9'])
      assert.deepEqual(await get(name, '2001:db8::11'), ['10.0.0.9'])
      assert.deepEqual(await get(name, undefined), ['1.2.3.4'])
      assert.deepEqual(await get(name, '2001:db8::12'), ['1.2.3.4'])
    }
    const ptr = '9.0.0.10.in-addr.arpa'
    assert.deepEqual(await get(ptr, undefined, yes, 12), ['nas.test'])
    assert.deepEqual(await get(ptr, '192.0.2.12', no, 12), [])
    assert.deepEqual(await get(ptr, '192.0.2.11', no, 12), ['nas.test'])
    assert.deepEqual((await dns.answer(makeQuery('nas.test'), 'UDP', '192.0.2.11')).addresses, ['10.0.0.9'])
  }
})

test('Ungültige Auswahlen, Änderungen und Widerruf geben nie weitere Clients frei', async (t) => {
  const dir = folder(t),
    cfg = settings(dir)
  await cfg.update({ action: 'device', name: 'Tablet' })
  const device = cfg.value.devices[0].id
  const restricted = {
    ...rule('*.lan.test', '10.0.0.8'),
    networks: 'clients',
    clients: { ips: [], devices: [device] },
  }
  await cfg.update(restricted)
  const id = cfg.value.rewrites[0].id
  for (const clients of [
    undefined,
    null,
    {},
    { ips: [], devices: [] },
    { ips: ['10.0.0.1/8'], devices: [] },
    { ips: ['Tablet'], devices: [] },
    { ips: [], devices: ['Tablet'] },
  ]) {
    await assert.rejects(cfg.update({ ...restricted, id, clients }))
  }
  await assert.rejects(cfg.update({ ...rule('*.lan.test', '10.0.0.8'), id }))
  const corrupt = structuredClone(cfg.exportData())
  delete corrupt.config.rewrites[0].clients
  assert.throws(() => cfg.install(corrupt))
  assert.equal(cfg.rewrite('host.lan.test', '10.0.0.1'), undefined)
  assert.equal(cfg.rewrite('host.lan.test', undefined, false, device)[0].id, id)
  await cfg.update({ action: 'revoke', id: device })
  await cfg.update({ action: 'device', name: 'Tablet' })
  const loaded = settings(dir)
  assert.equal(loaded.value.rewrites[0].enabled, false)
  assert.deepEqual(loaded.value.rewrites[0].clients.devices, [])
  assert.equal(loaded.rewrite('host.lan.test', undefined, false, loaded.value.devices[0].id), undefined)
  await loaded.update({ ...restricted, id, clients: { ips: ['10.0.0.7'], devices: [] } })
  assert.equal(loaded.rewrite('host.lan.test', '10.0.0.7')[0].id, id)
  await loaded.update({ ...restricted, id, networks: 'private', clients: null })
  assert.equal(loaded.rewrite('host.lan.test', '10.0.0.8')[0].id, id)
})

test('Öffentliche Pfade bleiben von Schlüsseln getrennt und gelten für Aliase und PTR im Cluster', async (t) => {
  const dir = folder(t),
    cfg = settings(dir)
  await cfg.update({ action: 'device', name: 'iphone' })
  const device = cfg.value.devices[0].id
  const restricted = {
    ...rule('nas.test', '10.0.0.7'),
    networks: 'clients',
    clients: { ips: [], devices: [device], paths: ['iphone', 'buero/phone'] },
  }
  for (const paths of [
    'iphone',
    [''],
    ['a'.repeat(43)],
    ['probe.test'],
    ['ipad\n'],
    [null],
    Array(101).fill('foo'),
  ])
    await assert.rejects(cfg.update({ ...restricted, clients: { ...restricted.clients, paths } }))
  await cfg.update(restricted)
  await cfg.update(rule('alias.test', 'nas.test', 'CNAME'))
  await cfg.update({ action: 'revoke', id: device })
  const snap = cfg.exportData()
  assert.equal(snap.config.rewrites[0].enabled, false)
  assert.equal(snap.config.rewrites[0].clientEnabled, false)
  assert.equal(snap.config.rewrites[0].pathEnabled, true)
  const replica = settings(null)
  replica.install(structuredClone(snap))
  for (const conf of [settings(dir), replica]) {
    const dns = resolver(conf, async (_, packet, q) => addressReply(packet, q))
    const get = async (label, alias = true, name = 'alias.test', type = 1) =>
      (await dns.answer(makeQuery(name, type), 'DoH3', label, alias)).addresses
    assert.deepEqual(await get('iphone', false), ['1.2.3.4'])
    assert.deepEqual(await get('iphone'), ['10.0.0.7'])
    assert.deepEqual(await get('buero/phone'), ['10.0.0.7'])
    assert.deepEqual(await get('buero'), ['1.2.3.4'])
    assert.deepEqual(await get('iphone', true, '7.0.0.10.in-addr.arpa', 12), ['nas.test'])
    assert.deepEqual(await get('iphone', false, '7.0.0.10.in-addr.arpa', 12), [])
  }
})
