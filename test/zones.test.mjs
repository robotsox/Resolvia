import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createSocket } from 'node:dgram'
import { createServer } from 'node:net'
import { setImmediate } from 'node:timers/promises'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { makeQuery, parseQuery, localReply, frame } from '../src/wire.mjs'
import { ptrReply } from '../src/rewrites.mjs'
import { clientNames } from '../src/client-names.mjs'
import { reverseName, reverseLabels, zoneFor } from '../src/zones.mjs'
import { dnsTransport } from '../src/upstream.mjs'
import { topRows, domainRanks } from '../src/statistics.mjs'

const zone = {
  action: 'zone',
  name: '192.168.50.0/24',
  server: '127.0.0.1',
  port: 53,
  protocol: 'udp',
  enabled: true,
}
const ip = '192.168.50.7',
  ptr = '7.50.168.192.in-addr.arpa'
test('Zonen normalisieren IPv4, IPv6 und ARPA, prüfen Eingaben und werden repliziert', async () => {
  const cfg = settings(null, true)
  assert.deepEqual(cfg.value.zones, [])
  await cfg.update(zone)
  await cfg.update({ ...zone, name: 'fd12:3456::/32', server: 'fd12:3456::1' })
  await cfg.update({ ...zone, name: '168.192.in-addr.arpa.' })
  const replica = settings(null, true)
  replica.install(cfg.exportData())
  assert.deepEqual(replica.value.zones, cfg.value.zones)
  assert.equal(zoneFor(replica.value.zones, reverseName(ip)).name, '50.168.192.in-addr.arpa')
  assert.equal(zoneFor(replica.value.zones, reverseName('fd12:3456::8')).name, '6.5.4.3.2.1.d.f.ip6.arpa')
  for (const name of [
    '192.168.50.7/24',
    '192.168.0.0/17',
    'fd12::/35',
    '50.168.192.in-addr.arpa',
    '256.in-addr.arpa',
    'in-addr.arpa',
    'foo.ip6.arpa',
    'test',
    'https://server.example',
  ])
    await assert.rejects(cfg.update({ ...zone, name }))
  await assert.rejects(cfg.update({ ...zone, name: 'other.example', server: '8.8.8.8' }))
  assert.throws(() =>
    replica.install({
      ...cfg.exportData(),
      config: { ...cfg.value, zones: [{ ...cfg.value.zones[0], port: -1 }] },
    }),
  )
  assert.deepEqual(replica.value.zones, cfg.value.zones)
})
test('Echte PTR-Weiterleitung und asynchrone LAN-Namen mit Vorrang, Suche und Cache-Schutz', async (t) => {
  const socket = createSocket('udp4')
  socket.bind(0, '127.0.0.1')
  await once(socket, 'listening')
  t.after(() => socket.close())
  let calls = 0
  socket.on('message', (packet, r) => {
    calls++
    const q = parseQuery(packet)
    assert.equal(q.name, ptr)
    assert.equal(q.type, 12)
    socket.send(ptrReply(packet, q, { name: 'nas.lan.example', ttl: 15 }), r.port, r.address)
  })
  const cfg = settings(null, true)
  await cfg.update({ ...zone, port: socket.address().port })
  const dns = resolver(cfg)
  t.after(() => dns.closePool())
  const ask = (client, proto = 'UDP') => dns.answer(makeQuery(ptr, 12), proto, client)
  const { decorate } = clientNames(cfg)
  assert.deepEqual((await ask(ip)).addresses, ['nas.lan.example'])
  assert.equal((await ask(ip)).event.kind, 'cached')
  assert.equal((await ask('198.51.100.1')).event.status, 'REFUSED')
  assert.equal((await ask(ip, 'DoH')).event.status, 'REFUSED')
  assert.equal(calls, 1)
  const view = () => decorate(dns.snapshot()).clientNames[ip]
  const pending = once(socket, 'message')
  assert.equal(view(), undefined)
  assert.equal(view(), undefined)
  await pending
  for (let i = 0; i < 50 && !view(); i++) await setImmediate()
  assert.equal(view(), 'nas.lan.example')
  assert.equal(calls, 2)
  assert.equal((await dns.queryPage({ search: 'nas.lan' })).rows.length, 3)
  assert.equal(decorate({ log: [{ client: ip, publicName: true }] }).clientNames[ip], undefined)
  await cfg.update({ action: 'clientLabels', clientLabels: [{ ip, name: 'NAS' }] })
  assert.equal(view(), 'NAS')
  await cfg.update({
    action: 'rewrite',
    name: 'local.example',
    value: ip,
    type: 'A',
    ttl: 100,
    enabled: true,
    networks: ['192.168.50.0/24'],
  })
  assert.deepEqual((await ask(ip)).addresses, ['local.example'])
  assert.equal((await ask('192.168.60.1')).event.status, 'NXDOMAIN')
  assert.equal(calls, 2)
})
test('Interne Zonen wechseln nie auf öffentliche Upstreams, auch bei Pause, Ausfall oder Netzsperre', async () => {
  const cfg = settings(null, true)
  await cfg.update({ ...zone, name: 'lan.example' })
  const rule = cfg.value.zones[0]
  let calls = 0
  const dns = resolver(cfg, async (url) => {
    calls++
    assert.equal(url, 'udp://127.0.0.1:53')
    throw Error('offline')
  })
  const ask = (server, name = 'foo.lan.example') => server.answer(makeQuery(name), 'UDP', ip)
  assert.equal((await ask(dns)).event.status, 'SERVFAIL')
  assert.equal(calls, 1)
  const restricted = settings(null, false)
  restricted.install(cfg.exportData())
  assert.equal(
    (
      await ask(
        resolver(restricted, async () => {
          calls++
        }),
      )
    ).event.status,
    'SERVFAIL',
  )
  await cfg.update({ ...rule, action: 'zone', enabled: false })
  assert.equal((await ask(dns)).event.status, 'REFUSED')
  assert.equal(calls, 1)
  assert.equal(zoneFor(cfg.value.zones, 'unrelatedlan.example'), undefined)
  await cfg.update({ action: 'removeZone', id: rule.id })
  assert.equal(cfg.value.zones.length, 0)
})
test('PTR-Anzeigenamen werden nach TTL erneuert, Ausfälle kurz zwischengespeichert', async () => {
  const cfg = settings(null, true)
  await cfg.update(zone)
  let time = 0,
    calls = 0
  const lookup = reverseLabels(
    cfg,
    async () => {
      calls++
      if (calls === 2) throw Error()
      return { code: 0, ttl: 3, addresses: ['pc.example'] }
    },
    () => time,
  )
  assert.equal(lookup(ip, true), undefined)
  await setImmediate()
  assert.equal(lookup(ip, true), 'pc.example')
  time = 3000
  assert.equal(lookup(ip, true), undefined)
  await setImmediate()
  time = 32000
  assert.equal(lookup(ip, true), undefined)
  assert.equal(calls, 2)
  time = 33000
  lookup(ip, true)
  await setImmediate()
  assert.equal(lookup(ip, false), 'pc.example')
  assert.equal(calls, 3)
})
test('TCP wiederverwenden, nach Abbruch neu aufbauen und DNS-IDs getrennt halten', async (t) => {
  let connections = 0,
    n = 0
  const server = createServer((socket) => {
    connections++
    socket.on('error', () => {})
    socket.on('data', (data) => {
      if (++n === 3) return socket.destroy()
      const packet = data.subarray(2)
      const reply = frame(localReply(packet, parseQuery(packet), 3))
      socket.write(reply.subarray(0, 1))
      socket.write(reply.subarray(1))
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const transport = dnsTransport(true)
  t.after(() => {
    transport.close()
    server.close()
  })
  async function ask(i) {
    const packet = makeQuery(i + '.example')
    const result = await transport.exchange(
      'tcp://127.0.0.1:' + server.address().port,
      packet,
      parseQuery(packet),
    )
    assert.equal(result.code, 3)
    assert.equal(result.data.readUInt16BE(), packet.readUInt16BE())
  }
  await ask(1)
  await ask(2)
  assert.equal(connections, 1)
  await ask(3)
  assert.equal(connections, 2)
  await Promise.all([4, 5, 6].map(ask))
  assert.equal(connections, 4)
})
test('Top-5 und vollständige sortierte Ranglisten stimmen auch bei Gleichstand überein', () => {
  const rows = new Map(),
    ranks = domainRanks()
  for (let i = 0; i < 10000; i++) {
    rows.set(String(i), 1 + (i % 29))
    ranks.add(0, String(i), 1 + (i % 29), 0, 0, i % 20)
  }
  assert.deepEqual(topRows(rows, 5), topRows(rows, 500).slice(0, 5))
  assert.deepEqual(ranks.top(5)[0], ranks.top(500)[0].slice(0, 5))
})
