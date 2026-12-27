import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createHash, createHmac, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { passkeys } from '../src/passkeys.mjs'
import { protocolManager } from '../src/protocols.mjs'
import { statistics, report } from '../src/statistics.mjs'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { web } from '../src/web.mjs'
import { makeQuery, parseQuery } from '../src/wire.mjs'
import { media, forward } from '../src/upstream.mjs'

function folder(t) {
  const path = mkdtempSync(join(tmpdir(), 'resolvia-access-'))
  t.after(() => rmSync(path, { force: true, recursive: true }))
  return path
}
const origin = 'https://admin.example.org'
const password = 'local-admin-password'
test('Passkey mit ES256, Origin, Benutzerprüfung, Sitzungsbindung, Ablauf, Wiederholung und Widerruf', async (t) => {
  const dir = folder(t)
  let time = Date.now()
  const keys = passkeys(dir, origin, () => time)
  const sid = 'registration-session'
  await assert.rejects(keys.begin('https://other.example.org', sid, 'Phone'))
  const options = await keys.begin(origin, sid, 'Phone')
  assert.equal(options.authenticatorSelection.residentKey, 'required')
  const hash = (value) => createHash('sha256').update(value).digest()
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const jwk = publicKey.export({ format: 'jwk' })
  const id = randomBytes(32)
  const id64 = id.toString('base64url')
  const hex = (s) => Buffer.from(s, 'hex')
  const rp = hash(new URL(origin).hostname)
  const client = (challenge, type, originValue = origin) =>
    Buffer.from(JSON.stringify({ challenge, type, origin: originValue, crossOrigin: false }))
  // Attestation format "none" with a COSE EC2 public key and UV + UP flags.
  const auth = Buffer.concat([
    rp,
    hex('4500000000'),
    Buffer.alloc(16),
    hex('0020'),
    id,
    hex('a5010203262001215820'),
    Buffer.from(jwk.x, 'base64url'),
    hex('225820'),
    Buffer.from(jwk.y, 'base64url'),
  ])
  const attestationObject = Buffer.concat([
    hex('a363666d74646e6f6e656761747453746d74a068617574684461746158'),
    Buffer.from([auth.length]),
    auth,
  ]).toString('base64url')
  const common = { type: 'public-key', id: id64, rawId: id64, clientExtensionResults: {} }
  const registration = {
    challenge: options.challenge,
    response: {
      ...common,
      response: {
        attestationObject,
        clientDataJSON: client(options.challenge, 'webauthn.create').toString('base64url'),
      },
    },
  }
  await assert.rejects(keys.finish(origin, registration, 'other'))
  await keys.finish(origin, registration, sid)
  assert.equal(keys.state().keys[0].name, 'Phone')
  assert.equal(keys.state().keys[0].publicKey, undefined)
  const request = async (flags = 5, site = origin, counter = 1) => {
    const { challenge } = await keys.begin(origin)
    const bytes = client(challenge, 'webauthn.get', site)
    const data = Buffer.concat([rp, Buffer.from([flags, 0, 0, 0, counter])])
    const signature = sign('sha256', Buffer.concat([data, hash(bytes)]), privateKey)
    return {
      challenge,
      response: {
        ...common,
        response: {
          clientDataJSON: bytes.toString('base64url'),
          authenticatorData: data.toString('base64url'),
          signature: signature.toString('base64url'),
          userHandle: options.user.id,
        },
      },
    }
  }
  const stale = await request()
  time += 120001
  await assert.rejects(keys.finish(origin, stale))
  await assert.rejects(keys.finish(origin, await request(1)))
  await assert.rejects(keys.finish(origin, await request(5, 'https://other.example.org')))
  const valid = await request()
  assert.equal(await keys.finish(origin, valid), id64)
  await assert.rejects(keys.finish(origin, valid))
  await assert.rejects(keys.finish(origin, await request()))
  const restored = passkeys(dir, origin)
  assert.equal(restored.state().keys[0].last, time)
  restored.remove(id64)
  assert.equal(passkeys(dir, origin).state().keys.length, 0)
})
test('Öffentliches DoH mit beliebigen Unterpfaden, private Zugänge und Admin bleiben geschützt', async (t) => {
  const dir = folder(t),
    cfg = settings(dir),
    dns = resolver(cfg)
  await cfg.update({ action: 'rules', deny: 'block.test', allow: '' })
  const env = { DATA_DIR: dir },
    protocols = protocolManager(env, dns.answer)
  const cluster = { state: () => ({ name: 'one', role: 'single' }) }
  const token = 'x'.repeat(43)
  const server = createServer(
    web({
      settings: cfg,
      dns,
      cluster,
      services: { dohOrigin: 'https://192.0.2.1:8443' },
      origin,
      password,
      token,
      protocols,
      updates: { state: () => ({ version: '1.2.3' }) },
      passkeys: passkeys(dir, origin),
    }),
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const home = await fetch(base)
  assert.equal(home.headers.get('cache-control'), 'no-store')
  const html = await home.text()
  for (const name of ['app.js', 'style.css', 'logo.svg', 'tabler.js', 'tabler.css'])
    assert(html.includes('/' + name + '?v=1.2.3'))
  assert((await (await fetch(base + '/tabler.css?v=1.2.3')).text()).includes('--tblr-primary'))
  assert.equal((await fetch(base + '/tabler.js?v=1.2.3')).status, 200)
  assert.equal((await fetch(base + '/api/state')).headers.get('x-resolvia-version'), '1.2.3')
  const packet = makeQuery('block.test')
  const get = (path = '/dns-query') => fetch(base + path + '?dns=' + packet.toString('base64url'))
  const post = (path, input, cookie = '') =>
    fetch(base + '/api/' + path, {
      method: 'POST',
      headers: { origin, 'x-resolvia': '1', cookie },
      body: JSON.stringify(input),
    })
  assert.equal((await get()).status, 403)
  assert.equal((await get('/dns-query/test')).status, 403)
  const input = { modes: { ...protocols.state().modes, DoH: 'public' } }
  assert.equal((await post('settings', { action: 'clientLabels', clientLabels: [] })).status, 401)
  assert.equal((await post('protocols', input)).status, 401)
  assert.equal((await post('passkey', { action: 'begin', name: 'Phone' })).status, 401)
  const session = (await post('login', { password })).headers.get('set-cookie').split(';')[0]
  assert.equal((await post('passkey', { action: 'begin', name: 'Phone' }, session)).status, 200)
  assert.equal((await post('protocols', input, session)).status, 400)
  input.confirmed = true
  assert.equal((await post('protocols', input, session)).status, 200)
  assert.equal(protocolManager(env, dns.answer).mode('DoH'), 'public')
  assert.equal((await get()).status, 200)
  assert.equal(
    (await fetch(base + '/dns-query', { method: 'POST', headers: { 'content-type': media }, body: packet }))
      .status,
    200,
  )
  const fallback = 'Öffentlich · 127.0.0.1'
  assert.equal(dns.snapshot().log[0].client, fallback)
  for (const [path, name] of [
    ['/dns-query/', fallback],
    ['/dns-query/iphone', 'iphone'],
    ['/dns-query/test/phone', 'test/phone'],
    ['/dns-query/probe.test', fallback],
    ['/dns-query/test/a%20b', 'test/a b'],
    ['/dns-query/Bu%CC%88ro', 'Büro'],
    ['/dns-query/bad%0Aname', fallback],
    ['/dns-query/%FF', fallback],
    ['/dns-query/' + 'a'.repeat(43), fallback],
    ['/dns-query/' + 'ab.'.repeat(22), fallback],
  ]) {
    const response = await get(path)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), media)
    assert.equal(Buffer.from(await response.arrayBuffer()).readUInt16BE(2) & 15, 3)
    assert.equal(dns.snapshot().log[0].client, name)
    assert.equal(
      (await fetch(base + path, { method: 'POST', headers: { 'content-type': media }, body: packet })).status,
      200,
    )
    assert.equal(dns.snapshot().log[0].client, name)
  }
  assert.deepEqual(
    dns.snapshot().leaders[0].find(([name]) => name === 'iphone'),
    ['iphone', 2, true],
  )
  assert.equal((await get('/dns-query-test')).status, 404)
  assert.equal((await fetch(base + '/dns-query/test')).status, 400)
  assert.equal(
    (await fetch(base + '/dns-query', { headers: { authorization: 'Bearer invalid' } })).status,
    403,
  )
  await cfg.update({ action: 'device', name: 'Mobile' })
  const endpoint = await (await post('endpoint', { id: cfg.value.devices[0].id }, session)).json()
  const devicePath = new URL(endpoint.url).pathname
  const request = { id: cfg.value.devices[0].id, stamps: true }
  assert.equal((await post('endpoint', request)).status, 401)
  assert.equal((await post('endpoint', { stamps: true }, session)).status, 400)
  const response = await post('endpoint', request, session)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const { host, stamps } = await response.json()
  assert.equal(host, '192.0.2.1:8443')
  assert.equal(stamps.length, 1)
  assert(Buffer.from(stamps[0].stamp.slice(7), 'base64url').toString().endsWith(devicePath))
  const standalone = cluster.state
  cluster.state = () => ({
    role: 'primary',
    name: 'one',
    origin: 'https://one.example',
    peers: [{ name: 'two', origin: 'https://192.0.2.2' }],
  })
  const list = await (await post('endpoint', request, session)).json()
  assert.deepEqual(
    list.nodes.map((n) => n.host),
    ['one.example', '192.0.2.2'],
  )
  const nodeRequest = { ...request, node: 'two' }
  assert.equal((await post('endpoint', nodeRequest)).status, 401)
  const pinned = await (await post('endpoint', nodeRequest, session)).json()
  assert.equal(pinned.host, '192.0.2.2')
  assert(Buffer.from(pinned.stamps[0].stamp.slice(7), 'base64url').toString().endsWith(devicePath))
  cluster.state = standalone
  assert.equal((await post('endpoint', nodeRequest, session)).status, 400)
  assert.equal(
    (
      await post(
        'settings',
        { action: 'profile', profile: { name: 'Schule', devices: [cfg.value.devices[0].id] } },
        session,
      )
    ).status,
    200,
  )
  assert.equal((await get('/dns-query/Mobile')).status, 200)
  assert.equal(dns.snapshot().log[0].profile, undefined)
  assert.equal((await get(devicePath)).status, 200)
  assert.equal(dns.snapshot().log[0].profile, 'Schule')
  assert.equal(dns.snapshot().log[0].client, 'Mobile')
  const accessLog = dns.snapshot().log
  assert.equal(accessLog[0].access, 'known')
  assert.equal(accessLog[1].access, 'public')
  assert.equal(accessLog.find((e) => e.client === fallback).access, 'public')
  const counts = dns.snapshot().series
  assert.equal(counts.reduce((n, p) => n + p.publicQueries, 0), accessLog.length - 1)
  assert.equal(counts.reduce((n, p) => n + p.knownQueries, 0), 1)
  assert.deepEqual(
    dns.snapshot(20).leaders[0].filter(([name]) => name === 'Mobile'),
    [
      ['Mobile', 1, true],
      ['Mobile', 1],
    ],
  )
  const suggestions = (cookie = '') =>
    fetch(base + '/api/rankings?only=publicNames', { headers: { cookie, 'x-resolvia': '1' } })
  assert.equal((await suggestions()).status, 401)
  const { names } = await (await suggestions(session)).json()
  assert.deepEqual(names.sort(), ['Büro', 'Mobile', 'iphone', 'test/a b', 'test/phone'])
  await cfg.update({ action: 'revoke', id: cfg.value.devices[0].id })
  assert.equal((await post('endpoint', request, session)).status, 404)
  assert.equal((await get(devicePath)).status, 200)
  assert.match(dns.snapshot().log[0].client, /^Öffentlich/)
  assert(!JSON.stringify(dns.snapshot(20)).includes(devicePath.split('/').at(-1)))
  cluster.managedReplica = true
  assert.equal((await post('endpoint', request, session)).status, 403)
  cluster.authenticateDoh = () => null
  assert.equal((await get('/dns-query/test/phone')).status, 200)
  assert.equal(dns.snapshot().log[0].client, 'test/phone')
  cluster.managedReplica = false
  assert.equal((await get('/dns-query/' + token)).status, 200)
  assert.equal(dns.snapshot().log[0].client, 'Standardzugang')
  assert.equal((await post('protocols', input)).status, 401)
  input.modes.DoH = 'off'
  assert.equal((await post('protocols', input, session)).status, 200)
  assert.equal((await get('/dns-query/' + token)).status, 404)
  assert.equal((await get('/dns-query/test')).status, 404)
  assert.equal((await post('login', { password })).status, 200)
})
test('UDP und TCP im Betrieb neu binden, öffentliche Limits und Rückfall auf TCP', async (t) => {
  const dir = folder(t)
  const socket = createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const port = socket.address().port
  await new Promise((resolve) => socket.close(resolve))
  const cfg = settings(dir),
    dns = resolver(cfg)
  await cfg.update({ action: 'rules', deny: 'block.test', allow: '' })
  const manager = protocolManager({ DATA_DIR: dir, DNS_PORT: String(port) }, async (...args) => {
    const result = await dns.answer(...args)
    if (args[1] === 'UDP') result.data = Buffer.concat([result.data, Buffer.alloc(520)])
    return result
  })
  await manager.start()
  t.after(() => manager.close())
  const set = (UDP, TCP) => manager.update({ confirmed: true, modes: { ...manager.state().modes, UDP, TCP } })
  const packet = makeQuery('block.test')
  const send = (kind) =>
    forward(kind + '://127.0.0.1:' + port, packet, parseQuery(packet), { allowPrivate: true, timeout: 1500 })
  await set('off', 'private')
  assert.equal((await send('tcp')).code, 3)
  await set('off', 'off')
  await assert.rejects(send('tcp'))
  await set('public', 'public')
  assert.equal((await send('udp')).code, 3)
  assert.deepEqual(
    dns
      .snapshot()
      .log.slice(0, 2)
      .map((e) => e.protocol),
    ['TCP', 'UDP'],
  )
  assert.deepEqual(dns.snapshot().log.map((e) => e.access), ['public', 'public', 'known'])
  assert.equal(Array.from({ length: 61 }, () => manager.admit('test')).filter(Boolean).length, 60)
})
test('Cluster zählt pro Host einmal, entfernt Pfade und schließt alte Berichte aus', async (t) => {
  const cfg = settings(folder(t)),
    dns = resolver(cfg)
  await cfg.update({ action: 'rules', deny: 'block.test', allow: '' })
  await dns.answer(makeQuery('block.test'), 'DoH', 'Laptop')
  let time = Date.now()
  const main = statistics(
    { state: () => ({ role: 'primary', name: 'one', peers: [{ name: 'two' }] }) },
    dns,
    cfg,
    () => time,
  )
  const raw = dns.snapshot()
  raw.cacheLimit = 2048
  raw.upstreamTimings = [{ server: 'https://example.org/private?token=xyz' }]
  const data = report(raw)
  assert(!JSON.stringify(data).includes('xyz'))
  assert(!data.log)
  assert.throws(() => main.receive('other', data))
  assert.throws(() => main.receive('two', { ...data, shared: '<svg>' }))
  main.receive('two', data)
  main.receive('two', data)
  const total = await main.view('*')
  assert.equal(total.data.cacheLimit, 4096)
  assert.deepEqual(total.data.domainRanks[0], [])
  assert.deepEqual(total.data.domainRanks[1][0].slice(0, 2), ['block.test', 2])
  assert.equal((await main.view('two')).data.domainRanks[1][0][1], 1)
  assert.throws(() => main.receive('two', { ...data, domainRanks: [[]] }))
  assert.equal(
    total.data.series.reduce((a, b) => a + b.total, 0),
    2,
  )
  assert.equal(
    total.data.perMinute.reduce((a, b) => a + b.total, 0),
    2,
  )
  assert.deepEqual(total.data.leaders[0], [['Laptop', 2]])
  assert.deepEqual((await main.view('two')).data.leaders[0], [['Laptop', 1]])
  await dns.answer(makeQuery('block.test'), 'DoH', 'Laptop', true)
  const named = dns.snapshot()
  named.cacheLimit = 2048
  main.receive('two', report(named))
  assert.deepEqual(report((await main.view('*')).data, true).leaders[0], [
    ['Laptop', 2],
    ['Laptop', 2, true],
  ])
  const detailed = { ...dns.snapshot(500, 0, true), cacheLimit: 2048 }
  main.receive('two', detailed)
  const full = report((await main.view('*', true)).data, true, true)
  assert.deepEqual(
    full.details[0].map((row) => row.slice(0, 4)),
    [
      [2, 2, 0, 0],
      [2, 2, 0, 0],
    ],
  )
  assert.deepEqual(full.details[2][0].slice(0, 4), [4, 4, 0, 0])
  assert(!('log' in full))
  assert.throws(() =>
    main.receive('two', {
      ...detailed,
      details: [
        [
          [1, 2, 3, 4, 5, 6],
          [1, 0, 0, 0, 0, 0],
        ],
        ...detailed.details.slice(1),
      ],
    }),
  )
  main.receive('two', data)
  assert.equal((await main.view('*', true)).data.details[0][0][0], 1)
  time += 90001
  assert.deepEqual((await main.view('*')).missing, ['two'])
  assert.equal((await main.view('two')).data, null)
})

test('Öffentliches DoH verwendet die bestätigte Quell-IP, nie Gerätenamen, Token oder gefälschte Header', async (t) => {
  const cfg = settings(null)
  await cfg.update({
    action: 'rewrite',
    name: '*.lab.test',
    value: '192.0.2.1',
    type: 'A',
    ttl: 300,
    enabled: true,
    networks: 'all',
  })
  await cfg.update({
    action: 'rewrite',
    name: 'host.lab.test',
    value: '10.0.0.5',
    type: 'A',
    ttl: 300,
    enabled: true,
    networks: ['10.42.42.0/24'],
  })
  const dns = resolver(cfg)
  const token = 'z'.repeat(43)
  const server = createServer(
    web({
      settings: cfg,
      dns,
      origin,
      password,
      token,
      clientIPMode: '127.0.0.1',
      cluster: {},
      protocols: { mode: () => 'public', admit: () => true },
    }),
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const addr = 'http://127.0.0.1:' + server.address().port + '/dns-query/'
  await cfg.update({ action: 'device', name: 'Tablet' })
  const device = cfg.value.devices[0].id
  const secret = device + '.' + createHmac('sha256', token).update(device).digest('base64url')
  await cfg.update({
    action: 'rewrite',
    name: 'tablet.lab.test',
    type: 'A',
    value: '10.0.0.7',
    ttl: 60,
    enabled: true,
    networks: 'clients',
    clients: { ips: [], devices: [device] },
  })
  const check = async (suffix, ip) => {
    const res = await fetch(addr + suffix, {
      method: 'POST',
      headers: { 'content-type': media, ...(ip && { 'x-forwarded-for': ip }) },
      body: makeQuery('tablet.lab.test'),
    })
    assert.equal(res.status, 200)
    return Buffer.from(await res.arrayBuffer())
      .subarray(-4)
      .join('.')
  }
  assert.equal(await check(secret), '10.0.0.7')
  assert.equal(await check(secret, '9.9.9.9, ::ffff:1.1.1.1'), '10.0.0.7')
  assert.equal(await check('Tablet', '2606:4700:4700::1111'), '192.0.2.1')
  const deviceLog = await dns.queryPage({ client: { name: 'Tablet', alias: false } })
  assert.equal(deviceLog.rows[0].publicIP, '1.1.1.1')
  assert.equal(deviceLog.rows[1].publicIP, undefined)
  const pathLog = await dns.queryPage({ client: { name: 'Tablet', alias: true } })
  assert.equal(pathLog.rows[0].publicIP, '2606:4700:4700::1111')
  assert(!JSON.stringify(deviceLog).includes(secret))
  for (const suffix of ['Tablet', device, device + '.bogus', token])
    assert.equal(await check(suffix, '10.0.0.7'), '192.0.2.1')
  const entry = cfg.value.rewrites.find((r) => r.name === 'tablet.lab.test')
  await cfg.update({
    ...entry,
    action: 'rewrite',
    clients: { ips: [], devices: [], paths: ['Tablet', 'test/Büro'] },
  })
  assert.equal(await check('Tablet'), '10.0.0.7')
  assert.equal(await check('test/Bu%CC%88ro'), '10.0.0.7')
  for (const suffix of ['tablet', 'Tablet/other', 'test', secret, token, ''])
    assert.equal(await check(suffix), '192.0.2.1')
  await cfg.update({ action: 'revoke', id: device })
  assert.equal(await check(secret), '192.0.2.1')
  const packet = makeQuery('host.lab.test')
  for (const [suffix, ip, expected] of [
    ['10.42.42.42', undefined, '192.0.2.1'],
    [token, '10.42.42.42, 203.0.113.1', '192.0.2.1'],
    ['iphone', '10.42.42.42', '10.0.0.5'],
    [token, '10.42.42.7', '10.0.0.5'],
    ['', '203.0.113.3', '192.0.2.1'],
  ]) {
    const res = await fetch(addr + suffix, {
      method: 'POST',
      headers: { 'content-type': media, ...(ip && { 'x-forwarded-for': ip }) },
      body: packet,
    })
    assert.equal(res.status, 200)
    assert.equal(
      Buffer.from(await res.arrayBuffer())
        .subarray(-4)
        .join('.'),
      expected,
    )
    assert.equal(res.headers.get('cache-control'), 'no-store')
  }
})
