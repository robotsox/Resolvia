import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { parseList, settings } from '../src/settings.mjs'
import { parseQuery, makeQuery, inspectReply, localReply } from '../src/wire.mjs'
import { publicIP, endpoint } from '../src/upstream.mjs'
import { resolver } from '../src/resolver.mjs'
import { access } from '../src/listeners.mjs'
import { cluster } from '../src/cluster.mjs'

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('Blocklisten, IDN, Ausnahmen und gespeicherter Stand bei Abruffehler', async (t) => {
  assert.deepEqual(
    parseList(
      '# Kommentar\n0.0.0.0 ads.test analytics.test\n||ads.test^\n! ignored\nBücher.at\n@@||other.test^',
    ),
    ['ads.test', 'analytics.test', 'xn--bcher-kva.at'],
  )
  const dir = folder(t)
  let data = Buffer.from('0.0.0.0 ads.test')
  const s = settings(dir, false, async () => ({ data }))
  await s.update({ action: 'add', url: 'https://example.org/hosts', name: 'test' })
  assert(s.blocked('a.ads.test'))
  await s.update({ action: 'rules', deny: 'block.test', allow: 'a.ads.test' })
  assert(!s.blocked('b.a.ads.test'))
  assert(s.blocked('block.test'))
  data = Buffer.from('<html>error</html>')
  const id = s.value.lists[0].id
  await assert.rejects(s.update({ action: 'refresh', id }))
  const restored = settings(dir)
  assert(restored.blocked('ads.test'))
  assert(restored.value.lists[0].error)
  await restored.update({ action: 'toggle', id })
  assert(!restored.blocked('ads.test'))
  await restored.update({ action: 'remove', id })
  assert.equal(restored.value.lists.length, 0)
})
test('DNS-Pakete validieren und EDNS-Limit beachten', () => {
  const data = makeQuery('Bücher.at', 28)
  assert.equal(parseQuery(data).name, 'xn--bcher-kva.at')
  assert.throws(() => parseQuery(Buffer.alloc(12)))
  const edns = Buffer.concat([data, Buffer.from('0000291000000080000000', 'hex')])
  edns.writeUInt16BE(1, 10)
  assert.equal(parseQuery(edns).limit, 1232)
  assert.throws(() => parseQuery(edns.subarray(0, -1)))
  const reply = localReply(data, parseQuery(data), 3)
  assert.equal(inspectReply(reply, parseQuery(data)).code, 3)
  reply[0] ^= 1
  assert.throws(() => inspectReply(reply, parseQuery(data)))
  data[12] = 192
  assert.throws(() => parseQuery(data))
})
test('Adressfilter und Clientnetze', () => {
  for (const ip of [
    '10.0.0.1',
    '127.0.0.1',
    '192.168.10.2',
    '169.254.169.254',
    '::1',
    '::ffff:127.0.0.1',
    'fc00::1',
    'fe80::1',
  ])
    assert(!publicIP(ip))
  assert(publicIP('1.1.1.1'))
  assert(publicIP('2606:4700:4700::1111'))
  assert.throws(() => endpoint('https://127.1'))
  assert.throws(() => endpoint('http://example.org'))
  assert.throws(() => endpoint('https://example.org:8443', true))
  assert(!access()('10.0.0.1'))
  assert(access('10.0.0.0/8')('10.0.0.1'))
  assert.throws(() => access('0.0.0.0/0'))
})
test('Failover, Cache, Statistiken, Blockierung von CNAME und Protokollierung', async (t) => {
  const config = settings(folder(t))
  await config.update({
    action: 'upstreams',
    upstreams: ['tls://resolver.test', 'https://second.test/dns-query'],
  })
  let calls = 0
  const dns = resolver(config, async (source, packet, q) => {
    calls++
    if (source.startsWith('tls:')) throw Error('timeout')
    const data = Buffer.concat([
      localReply(packet, q, 0),
      Buffer.from('c00c000100010000003c000401020304', 'hex'),
    ])
    data.writeUInt16BE(1, 6)
    return { data, ...inspectReply(data, q), aliases: ['bad.test'] }
  })
  const a = await dns.answer(makeQuery('a.test'), 'DoH', 'Laptop')
  assert.deepEqual(a.addresses, ['1.2.3.4'])
  const packet = makeQuery('a.test')
  const b = await dns.answer(packet, 'UDP', 'Laptop')
  assert.equal(b.event.kind, 'cached')
  assert.equal(b.data.readUInt16BE(), packet.readUInt16BE())
  assert.equal(calls, 2)
  assert.deepEqual(dns.snapshot().leaders, [[['Laptop', 2]], [['second.test', 1]], [['a.test', 2]]])
  assert.equal(
    dns.snapshot().perMinute.reduce((n, r) => n + r.total, 0),
    2,
  )
  await config.update({ action: 'rules', deny: 'bad.test', allow: '' })
  assert.equal((await dns.answer(packet, 'TCP')).event.kind, 'blocked')
  dns.clearLog()
  await config.update({ action: 'logging', enabled: false })
  await dns.answer(packet, 'DoT')
  assert.deepEqual(dns.snapshot().leaders, [[], [], []])
  assert.equal(dns.snapshot().log.length, 0)
})
test('Cluster verteilt Regeln, Geräte und Listendaten und behält letzten Stand offline', async (t) => {
  const main = settings(folder(t), false, async () => ({ data: Buffer.from('ads.test') }))
  const dir = folder(t)
  const replica = () => settings(dir, false, undefined, true)
  const child = replica()
  const env = { CLUSTER_TOKEN: 'x'.repeat(32), PUBLIC_ORIGIN: 'https://dns.test', NODE_NAME: 'first' }
  const primary = cluster(env, main, resolver(main))
  const peer = cluster(
    { ...env, NODE_NAME: 'second', CLUSTER_PRIMARY: env.PUBLIC_ORIGIN, PUBLIC_ORIGIN: 'https://second.test' },
    child,
    resolver(child),
    async (url, { token }) => {
      assert.equal(token, env.CLUSTER_TOKEN)
      return { data: primary.snapshot(url.searchParams.get('node'), url.searchParams.get('known')) }
    },
  )
  assert(!child.ready)
  await main.update({ action: 'device', name: 'Laptop' })
  await main.update({ action: 'add', name: 'Hosts', url: 'https://example.org/hosts' })
  await peer.sync()
  assert(child.blocked('ads.test'))
  assert.equal(child.value.devices[0].name, 'Laptop')
  await peer.sync()
  assert(primary.state().peers[0].current)
  await main.update({ action: 'rules', deny: 'new.test', allow: '' })
  await peer.sync()
  assert(replica().blocked('new.test'))
  assert.throws(() => child.install({ version: 0 }))
  assert(replica().blocked('ads.test'))
})

test('Versionsmeldung und Bestätigung erst nach erfolgreicher Übernahme, auch bei verlorener Quittung', async (t) => {
  const main = settings(folder(t))
  const other = settings(folder(t), false, undefined, true)
  const env = { CLUSTER_TOKEN: 'x'.repeat(43), NODE_NAME: 'one', PUBLIC_ORIGIN: 'https://one.example.org' }
  let clock = 100000,
    reject = false,
    drop = false,
    changeDuringAck = false
  const master = cluster(env, main, resolver(main), undefined, { version: '0.4.6', now: () => clock })
  const peer = cluster(
    {
      ...env,
      NODE_NAME: 'two',
      CLUSTER_PRIMARY: env.PUBLIC_ORIGIN,
      PUBLIC_ORIGIN: 'https://two.example.org',
    },
    other,
    resolver(other),
    async (url, options) => {
      const params = url.searchParams
      assert.equal(options.token, env.CLUSTER_TOKEN)
      if (params.has('ack')) {
        if (drop) throw Error('offline')
        if (changeDuringAck) {
          changeDuringAck = false
          await main.update({ action: 'cacheLimit', cacheLimit: 1337 })
        }
      }
      return { data: master.snapshot(params.get('node'), params.get('known'), params) }
    },
    {
      version: '0.4.7',
      validate() {
        if (reject) throw Error('sensitive details')
      },
    },
  )
  const status = () => master.state().peers[0]
  await peer.sync()
  assert.equal(status().version, '0.4.7')
  assert.equal(status().status, 'synced')
  assert.equal(status().confirmedAt, clock)
  clock += 1000
  await main.update({ action: 'rules', allow: '', deny: 'block.example.org' })
  assert.equal(status().status, 'pending')
  reject = true
  await assert.rejects(peer.sync())
  assert.equal(status().status, 'error')
  assert.equal(status().failure, 'validation')
  assert(!JSON.stringify(status()).includes('sensitive details'))
  assert(!other.blocked('block.example.org'))
  reject = false
  drop = true
  await peer.sync()
  assert(other.blocked('block.example.org'))
  assert.notEqual(status().status, 'synced')
  drop = false
  await peer.sync()
  assert.equal(status().status, 'synced')
  await main.update({ action: 'cacheLimit', cacheLimit: 99 })
  changeDuringAck = true
  await peer.sync()
  assert.equal(status().status, 'pending')
  await peer.sync()
  assert.equal(status().status, 'synced')
  assert.equal(other.value.cacheLimit, 1337)
  clock += 90001
  assert.equal(status().status, 'offline')
  assert(!status().current)
  await peer.sync()
  assert.equal(status().status, 'synced')
})

test('Alte Versionsstände und lokal fehlende Listener werden getrennt angezeigt', async (t) => {
  const main = settings(folder(t))
  const env = { CLUSTER_TOKEN: 'x'.repeat(43), NODE_NAME: 'one', PUBLIC_ORIGIN: 'https://one.example.org' }
  const master = cluster(env, main, resolver(main))
  const data = master.snapshot('legacy', '')
  const { createHash } = await import('node:crypto')
  const hash = createHash('sha256').update(data).digest('hex')
  master.snapshot('legacy', hash)
  assert.equal(master.state().peers[0].status, 'legacy')
  const params = new URLSearchParams({ version: '0.4.6', missing: 'DoQ,DoT,<invalid>' })
  master.snapshot('two', hash, params)
  const partial = master.state().peers[1]
  assert.equal(partial.status, 'partial')
  assert.deepEqual(partial.unavailable, ['DoT', 'DoQ'])
  master.snapshot('invalid', hash, new URLSearchParams({ version: '<script>', result: '<bad>' }))
  assert.equal(master.state().peers.at(-1).version, null)
  assert(!JSON.stringify(master.state()).includes('<'))
})

test('Protokoll erfasst die kürzeste ausgelieferte Antwort-TTL, unabhängig von Cache und Zusatzdaten', async () => {
  let now = 0
  const dns = resolver(settings(null), async (_, p, q) => {
    const header = localReply(p, q, 0)
    const count = q.name === 'large.test' ? 40 : 2
    header.writeUInt16BE(count, 6)
    header.writeUInt16BE(1, 10)
    const address = (seconds) => {
      const row = Buffer.from('c00c00010001000000000004c0000201', 'hex')
      row.writeUInt32BE(seconds, 6)
      return row
    }
    const data = Buffer.concat([
      header,
      ...Array.from({ length: count - 1 }, () => address(86400)),
      address(q.name === 'zero.test' ? 0 : 7200),
      address(100),
    ])
    return { data, ...inspectReply(data, q) }
  }, () => now)
  const ask = (name, protocol = 'UDP') => dns.answer(makeQuery(name), protocol)
  assert.equal((await ask('ttl.test')).event.ttl, 7200)
  now += 3700
  const cached = await ask('ttl.test')
  assert.equal(cached.event.kind, 'cached')
  assert.equal(cached.event.ttl, 7197)
  assert.equal((await ask('zero.test')).event.ttl, 0)
  const truncated = await ask('large.test')
  assert.ok(truncated.data[2] & 2)
  assert.equal(truncated.event.ttl, undefined)
  assert.equal((await ask('large.test', 'TCP')).event.ttl, 7200)
  assert.deepEqual((await dns.queryPage({})).rows.map((r) => r.ttl), [7200, undefined, 0, 7197, 7200])
})
