import { failoverAdmin } from '../src/failover-admin.mjs'
import { probeSignature } from '../src/failover.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer as httpsServer } from 'node:https'
import { createSecureServer, connect } from 'node:http2'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { protocolManager } from '../src/protocols.mjs'
import { listeners } from '../src/listeners.mjs'
import { makeQuery, parseQuery, localReply } from '../src/wire.mjs'
import { dnsTransport, forward, media, httpsData } from '../src/upstream.mjs'
import { resolver } from '../src/resolver.mjs'
import { settings } from '../src/settings.mjs'
import { cluster } from '../src/cluster.mjs'
import { web } from '../src/web.mjs'

async function freePort() {
  const temp = createServer()
  temp.listen(0, '127.0.0.1')
  await once(temp, 'listening')
  const number = temp.address().port
  temp.close()
  return number
}

test(
  'Lokale Endpunkte für UDP, TCP, DoT, HTTPS, HTTP/2, Admin und Cluster',
  { timeout: 20000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'resolvia-net-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const cert = join(dir, 'cert.pem'),
      key = join(dir, 'key.pem')
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-keyout',
        key,
        '-out',
        cert,
        '-days',
        '1',
        '-nodes',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=IP:127.0.0.1,DNS:localhost',
      ],
      { stdio: 'ignore' },
    )
    const ca = readFileSync(cert)
    const opts = { ca, allowPrivate: true, timeout: 3000 }
    const cfg = settings(dir)
    await cfg.update({ action: 'rules', deny: 'block.test', allow: '' })
    const dns = resolver(cfg)
    const DNS_PORT = await freePort(),
      DOT_PORT = await freePort()
    const services = await listeners(
      { DNS_PORT, DOT_PORT, TLS_CERT: cert, TLS_KEY: key },
      async (packet, protocol, client) => {
        if (protocol === 'UDP' && parseQuery(packet).name === 'retry.test')
          return { data: localReply(packet, parseQuery(packet), 0, true) }
        if (protocol === 'TCP' && parseQuery(packet).name === 'retry.test')
          return { data: localReply(packet, parseQuery(packet), 5) }
        return dns.answer(packet, protocol, client)
      },
    )
    t.after(() => services.forEach((s) => s.close()))
    const packet = makeQuery('block.test')
    for (const address of [
      'tcp://127.0.0.1:' + DNS_PORT,
      'udp://127.0.0.1:' + DNS_PORT,
      'tls://127.0.0.1:' + DOT_PORT,
    ]) {
      const reply = await forward(address, packet, parseQuery(packet), opts)
      assert.equal(reply.code, 3)
      assert.equal(reply.data.readUInt16BE(), packet.readUInt16BE())
    }
    const retry = makeQuery('retry.test')
    assert.equal((await forward('udp://127.0.0.1:' + DNS_PORT, retry, parseQuery(retry), opts)).code, 5)
    await assert.rejects(
      forward('tls://127.0.0.1:' + DOT_PORT, packet, parseQuery(packet), { allowPrivate: true }),
    )
    const token = 't'.repeat(40),
      password = 'test-only-password',
      secret = 's'.repeat(40)
    const port = await freePort(),
      origin = 'https://127.0.0.1:' + port
    const master = cluster({ NODE_NAME: 'first', CLUSTER_TOKEN: secret, PUBLIC_ORIGIN: origin }, cfg, dns)
    const failover = failoverAdmin({ dir, dohToken: token })
    t.after(failover.close)
    const handler = web({
      settings: cfg,
      dns,
      origin,
      password,
      token,
      services: {},
      cluster: master,
      failover,
    })
    const server = createSecureServer({ cert: ca, key: readFileSync(key), allowHTTP1: true }, handler)
    server.listen(port, '127.0.0.1')
    await once(server, 'listening')
    const session = connect(origin, { ca })
    t.after(() => {
      session.destroy()
      server.close()
    })
    async function send(path, body, headers = {}) {
      const req = session.request({ ':path': path, ':method': body ? 'POST' : 'GET', ...headers })
      const parts = []
      req.on('data', (chunk) => parts.push(chunk))
      const result = once(req, 'response')
      req.end(body)
      const [head] = await result
      await once(req, 'end')
      return { status: head[':status'], head, body: Buffer.concat(parts) }
    }
    const url = origin + '/dns-query'
    assert.equal((await forward(url, packet, parseQuery(packet), { ...opts, token })).code, 3)
    const path = '/dns-query/' + token
    const legacy = httpsServer({ cert: ca, key: readFileSync(key) }, handler)
    legacy.listen(0, '127.0.0.1')
    await once(legacy, 'listening')
    t.after(() => legacy.close())
    const pooled = dnsTransport(true, ca)
    try {
      const h1 = 'https://localhost:' + legacy.address().port + path
      assert.equal((await pooled.exchange(h1, packet, parseQuery(packet))).transport, 'HTTP/1.1')
      const h2 = 'https://localhost:' + port + path
      const concurrent = await Promise.all(
        Array.from({ length: 6 }, () => pooled.exchange(h2, packet, parseQuery(packet))),
      )
      assert.ok(concurrent.every((r) => r.transport === 'HTTP/2' && r.code === 3))
      const fallback = await pooled.exchange(h2.replace('https:', 'h3:'), packet, parseQuery(packet))
      assert.equal(fallback.transport, 'HTTP/2')
      assert.equal(fallback.code, 3)
      for (const address of ['https://localhost:' + port + path, 'tls://127.0.0.1:' + DOT_PORT]) {
        for (let i = 0; i < 3; i++)
          assert.equal((await pooled.exchange(address, packet, parseQuery(packet))).code, 3)
      }
    } finally {
      pooled.close()
    }
    assert.equal((await send('/dns-query', packet)).status, 403)
    assert.equal((await send(path, packet)).status, 415)
    assert.equal((await send(path + '?dns=garbage')).status, 400)
    const get = await send(path + '?dns=' + packet.toString('base64url'))
    assert.equal(get.head['content-type'], media)
    assert.deepEqual(get.body, localReply(packet, parseQuery(packet), 3))
    const post = await send(path, packet, { 'content-type': media })
    assert.deepEqual(post.body, get.body)
    // Include realistic network delay between signing the packet and verifying it.
    const signature = probeSignature(token, packet, Date.now() - 1500)
    const signed = async (key, body) =>
      send('/dns-query', body, { 'content-type': media, authorization: 'Bearer ' + key })
    assert.equal((await signed(signature, packet)).status, 200)
    assert.equal((await signed(signature, makeQuery('other.test'))).status, 403)
    assert.equal((await signed(probeSignature(token, packet, Date.now() - 120000), packet)).status, 403)
    const headers = { 'x-resolvia': '1', origin }
    assert.equal((await send('/api/failover', '{}', headers)).status, 401)
    assert.equal((await send('/api/state', null, headers)).status, 401)
    const privateProbe = JSON.stringify({ server: 'https://127.0.0.1/dns-query' })
    assert.equal((await send('/api/upstream-dnssec', privateProbe, headers)).status, 401)
    const login = await send('/api/login', JSON.stringify({ password }), headers)
    assert.equal(login.status, 200)
    headers.cookie = login.head['set-cookie'][0].split(';')[0]
    assert.equal((await send('/api/state', null, headers)).status, 200)
    assert.equal((await send('/api/upstream-dnssec', privateProbe, headers)).status, 400)
    const fakeToken = 'private-token-test-only'
    const form = {
      action: 'save',
      automatic: true,
      zone: 'example.org',
      host: 'dns.example.org',
      addresses: '1.1.1.1,8.8.8.8',
      mode: 'off',
      token: fakeToken,
    }
    assert.equal((await send('/api/failover', JSON.stringify(form), headers)).status, 200)
    const snapshot = (await send('/api/state', null, headers)).body
    assert.equal(JSON.parse(snapshot).failover.hasToken, true)
    assert(!snapshot.includes(fakeToken))
    assert(!master.snapshot('test-replica', '').includes(fakeToken))
    assert.equal((await send('/api/failover', JSON.stringify({ action: 'reset' }), headers)).status, 200)
    assert.equal((await send('/api/state', null, { ...headers, origin: 'https://other.test' })).status, 403)
    assert.equal(
      (await send('/api/settings', JSON.stringify({ action: 'device', name: 'test' }), headers)).status,
      200,
    )
    const id = cfg.value.devices[0].id
    const device = JSON.parse((await send('/api/endpoint', JSON.stringify({ id }), headers)).body)
    assert.equal((await send(new URL(device.url).pathname, packet, { 'content-type': media })).status, 200)
    assert.equal(dns.snapshot().log[0].client, 'test')
    await cfg.update({ action: 'revoke', id })
    assert.equal((await send(new URL(device.url).pathname, packet, { 'content-type': media })).status, 403)
    assert.equal((await send('/cluster/v1/settings?node=other')).status, 403)
    const replica = settings(join(dir, 'replica'), false, undefined, true)
    const child = cluster(
      {
        CLUSTER_TOKEN: secret,
        NODE_NAME: 'other',
        CLUSTER_PRIMARY: origin,
        CLUSTER_PRIVATE: '1',
        PUBLIC_ORIGIN: 'https://other.test',
      },
      replica,
      resolver(replica),
      (url, opts) => httpsData(url, { ...opts, ca }),
    )
    await child.sync()
    assert(replica.blocked('block.test'))
    await child.sync()
    assert(master.state().peers.some((p) => p.name === 'other' && p.current))
    await send('/api/logout', '{}', headers)
    assert.equal((await send('/api/state', null, headers)).status, 401)
  },
)

test('DNS over QUIC und DoH über HTTP/3 mit Zertifikatsprüfung', { timeout: 15000 }, async (t) => {
  const { connectAsync, connectQuicAsync } = await import('@currentspace/http3')
  const { http3, doq } = await import('../src/quic.mjs')
  const { frame } = await import('../src/wire.mjs')
  const { buffer } = await import('node:stream/consumers')
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-quic-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cert = join(dir, 'cert.pem'),
    key = join(dir, 'key.pem')
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '1',
      '-nodes',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1,DNS:localhost',
    ],
    { stdio: 'ignore' },
  )
  const ca = readFileSync(cert)
  const credentials = { key: readFileSync(key), cert: ca }
  const cfg = settings(dir)
  await cfg.update({ action: 'rules', deny: 'block.test', allow: '' })
  const dns = resolver(cfg)
  const packet = makeQuery('block.test')
  packet.writeUInt16BE(0)
  const expected = localReply(packet, parseQuery(packet), 3)
  const host = '127.0.0.1',
    port = await freePort()
  const quic = await doq(credentials, port, host, (addr) => addr === host, dns.answer)
  t.after(() => quic.close())
  const options = { ca, servername: 'localhost' }
  const client = await connectQuicAsync(host + ':' + port, { ...options, alpn: ['doq'] })
  t.after(() => client.close())
  const stream = client.openStream()
  stream.end(frame(packet))
  assert.deepEqual(await buffer(stream), frame(expected))
  const token = 'x'.repeat(44)
  const h3port = await freePort()
  const protocols = protocolManager({ HTTP3: '1', DATA_DIR: dir }, dns.answer)
  const app = web({
    protocols,
    settings: cfg,
    dns,
    origin: 'https://localhost:' + h3port,
    token,
    password: 'password-test-long',
    cluster: {},
  })
  const h3 = await http3(credentials, app)
  h3.listen(h3port, host)
  await once(h3, 'listening')
  t.after(() => h3.close())
  const h3client = await connectAsync(host + ':' + h3port, options)
  t.after(() => h3client.close())
  const response = await h3client.requestAsync(
    {
      ':method': 'GET',
      ':scheme': 'https',
      ':authority': 'localhost:' + h3port,
      ':path': '/dns-query/' + token + '?dns=' + packet.toString('base64url'),
    },
    { endStream: true },
  )
  assert.deepEqual(await buffer(response), expected)
  assert.equal(dns.snapshot().log[0].protocol, 'DoH3')
  for (const address of ['quic://localhost:' + port, 'h3://localhost:' + h3port + '/dns-query/' + token]) {
    const original = makeQuery('block.test')
    const reply = await forward(address, original, parseQuery(original), { allowPrivate: true, ca })
    assert.equal(reply.code, 3)
    assert.equal(reply.data.readUInt16BE(), original.readUInt16BE())
  }
  const transport = dnsTransport(true, ca)
  try {
    for (const url of ['quic://localhost:' + port, 'h3://localhost:' + h3port + '/dns-query/' + token]) {
      for (let i = 0; i < 2; i++)
        await Promise.all(
          Array.from({ length: 3 }, async () => {
            const query = makeQuery('block.test')
            const reply = await transport.exchange(url, query, parseQuery(query))
            if (url.startsWith('h3:')) assert.equal(reply.transport, 'HTTP/3')
            assert.equal(reply.code, 3)
            assert.equal(reply.data.readUInt16BE(), query.readUInt16BE())
          }),
        )
    }
  } finally {
    transport.close()
  }
  const h3Query = () =>
    forward('h3://localhost:' + h3port + '/dns-query', packet, parseQuery(packet), { allowPrivate: true, ca })
  await assert.rejects(h3Query())
  const modes = { ...protocols.state().modes, DoH: 'off', DoH3: 'public' }
  await protocols.update({ modes, confirmed: true })
  assert.equal((await h3Query()).code, 3)
  assert.equal(
    (
      await forward('h3://localhost:' + h3port + '/dns-query/test/handy', packet, parseQuery(packet), {
        allowPrivate: true,
        ca,
      })
    ).code,
    3,
  )
  assert.equal(dns.snapshot().log[0].client, 'test/handy')
  assert.equal(dns.snapshot().log[0].publicName, true)
  await protocols.update({ modes: { ...modes, DoH3: 'off' } })
  await assert.rejects(h3Query())
})

test(
  'Gemeinsame Domain verteilt DoH, bindet Admin an Hauptserver und wechselt bei Ausfall',
  { timeout: 10000 },
  async (t) => {
    const { createServer } = await import('node:https')
    const { createServer: plain } = await import('node:http')
    const { router } = await import('../src/router.mjs')
    const dir = mkdtempSync(join(tmpdir(), 'resolvia-edge-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const cert = join(dir, 'cert.pem'),
      key = join(dir, 'key.pem')
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-keyout',
        key,
        '-out',
        cert,
        '-days',
        '1',
        '-nodes',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=IP:127.0.0.1,DNS:localhost',
      ],
      { stdio: 'ignore' },
    )
    const ca = readFileSync(cert)
    let down = false
    const addresses = []
    for (const id of [1, 2]) {
      const node = createServer({ cert: ca, key: readFileSync(key) }, (req, res) => {
        if (down && id === 1) res.writeHead(503)
        else res.writeHead(200, { 'content-type': media })
        const data = Buffer.alloc(12)
        data[0] = id
        res.end(data)
      })
      node.listen(0, '127.0.0.1')
      await once(node, 'listening')
      addresses.push('https://127.0.0.1:' + node.address().port)
      t.after(() => node.close())
    }
    const proxy = plain(router({ PUBLIC_ORIGIN: 'https://dns.test', EDGE_NODES: addresses.join(',') }, ca))
    proxy.listen(0, '127.0.0.1')
    await once(proxy, 'listening')
    t.after(() => proxy.close())
    const base = 'http://127.0.0.1:' + proxy.address().port
    const query = async (path) => new Uint8Array(await (await fetch(base + path)).arrayBuffer())[0]
    assert.equal(await query('/dns-query'), 1)
    assert.equal(await query('/api/state'), 1)
    assert.equal(await query('/dns-query'), 2)
    down = true
    assert.equal(await query('/dns-query'), 2)
    assert.equal((await fetch(base + '/cluster/v1/settings')).status, 404)
  },
)
