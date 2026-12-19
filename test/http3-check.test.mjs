import { test } from 'node:test'
import assert from 'node:assert/strict'
import { http3Checks, checkHttp3 } from '../src/http3-check.mjs'
import { makeQuery, parseQuery, localReply } from '../src/wire.mjs'
import { statistics } from '../src/statistics.mjs'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { http3, quicRequest } from '../src/quic.mjs'
import { web } from '../src/web.mjs'

const packet = makeQuery('example.org')
packet.writeUInt16BE(0)
const access = { mode: (k) => (k === 'DoH' ? 'private' : 'off') }
const local = { state: () => ({ name: 'one', role: 'single', origin: 'https://one.example' }) }

test('HTTP/3-Test erlaubt einmalig nur die vorgesehene Abfrage und beachtet die Zugriffsmodi', async () => {
  let t = 1000
  const c = http3Checks(local, access, undefined, () => t)
  const { id, proof } = c.send().permit
  assert(!c.redeem('wrong', packet, 'DoH'))
  assert(!c.redeem(id, packet, 'DoH3'))
  assert(!c.redeem(id, makeQuery('anything.example'), 'DoH'))
  assert.equal(c.redeem(id, packet, 'DoH'), 'proxy.' + proof)
  assert(!c.redeem(id, packet, 'DoH'))
  const next = c.send().permit
  t += 121000
  assert(!c.redeem(next.id, packet, 'DoH'))
  assert(!JSON.stringify(c.rows()).includes(proof))
  for (const origin of [
    'http://test.example',
    'https://127.0.0.1',
    'https://a@one.example',
    'https://one.example/private',
    'https://[::1]',
  ]) {
    assert.deepEqual(await checkHttp3({ origin, id }), { status: 'address' })
  }
})

test('HTTP/3 über den Statistikkanal prüft Knoten gegenseitig und verwirft veraltete Berichte', async (t) => {
  let time = 1000000
  const clock = () => time
  const nodes = ['one', 'two', 'three'].map((name, i) => ({ name, origin: 'https://dns-' + i + '.example' }))
  const cfg = settings()
  const checks = [],
    stats = [],
    calls = []
  const run = async (job) => {
    calls.push(job.origin)
    const index = nodes.findIndex((p) => p.origin === job.origin)
    const marker = checks[index].redeem(job.id, packet, index === 2 ? 'DoH3' : 'DoH')
    const [status, proof] = marker.split('.')
    return { status, proof }
  }
  for (const [i, p] of nodes.entries()) {
    const c = { state: () => ({ ...p, role: i ? 'replica' : 'primary', peers: nodes.slice(1) }) }
    if (i)
      c.stats = async (input, view, detailed) =>
        stats[0].receive(p.name, structuredClone(input), view, detailed)
    const dns = resolver(cfg)
    checks.push(http3Checks(c, i === 2 ? { mode: () => 'public' } : access, run, clock))
    stats.push(statistics(c, dns, cfg, clock, checks[i]))
    t.after(() => {
      stats[i].reset()
      dns.closePool()
    })
  }
  async function cycle() {
    for (const s of stats.slice(1)) await s.publish()
    await checks[0].tick()
    time += 20000
  }
  for (let n = 0; n < 4; n++) await cycle()
  for (const h of checks) {
    assert.deepEqual(
      h.rows().map((r) => r.status),
      ['proxy', 'proxy', 'native'],
    )
    assert(h.rows().every((r) => r.node !== r.by))
    assert(!JSON.stringify(h.rows()).includes('proof'))
  }
  assert.equal(calls.length, 3)
  time += 92000
  assert.equal(checks[0].rows()[1].status, 'missing')
  assert(checks[1].rows().every((r) => r.status === 'missing'))
  stats[0].reset()
  assert(!checks[0].rows().some((r) => r.status === 'native'))
})

test('Einzelknoten prüft nach fünf Minuten neu, falscher Knoten bleibt ungeprüft', async () => {
  let time = 1000,
    calls = 0,
    mode = 'public'
  const checks = http3Checks(
    local,
    { mode: () => mode },
    async ({ id }) => {
      calls++
      const marker = checks.redeem(id, packet, 'DoH3')
      return { status: 'native', proof: calls === 1 ? marker.split('.')[1] : 'invalid' }
    },
    () => time,
  )
  await checks.tick()
  assert.equal(checks.rows()[0].status, 'native')
  time += 299000
  await checks.tick()
  assert.equal(calls, 1)
  time += 1000
  await checks.tick()
  assert.equal(checks.rows()[0].status, 'wrongProof')
  time += 61000
  mode = 'off'
  await checks.tick()
  assert.equal(checks.rows()[0].status, 'off')
  assert.equal(calls, 2)
})

test(
  'Echte QUIC-Verbindungen zu nativem und weitergeleitetem DoH ohne Gerätezugang oder Abfragelog',
  { timeout: 20000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'resolvia-h3-'))
    t.after(() => rmSync(dir, { force: true, recursive: true }))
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
        'subjectAltName=DNS:localhost',
      ],
      { stdio: 'ignore' },
    )
    const ca = readFileSync(cert)
    const protocols = { mode: () => 'private' }
    const checks = http3Checks(local, protocols)
    const cfg = settings()
    let calls = 0
    const dns = {
      async answer(input, protocol, client, alias, ip, internal) {
        calls++
        assert(internal)
        const head = localReply(input, parseQuery(input), 0)
        head.writeUInt16BE(1, 6)
        return { data: Buffer.concat([head, Buffer.from('c00c000100010000003c0004c0000201', 'hex')]) }
      },
    }
    const app = web({
      origin: 'https://localhost',
      cluster: {},
      settings: cfg,
      protocols,
      stats: { http3: checks },
      dns,
      token: 'a'.repeat(43),
      password: 'a-test-password-here',
    })
    const backend = createServer(app)
    backend.listen(0, '127.0.0.1')
    await once(backend, 'listening')
    t.after(() => backend.close())
    let proxy = false,
      stripAuth = false
    const server = await http3({ key: readFileSync(key), cert: ca }, (req, res) => {
      if (!proxy) return app(req, res)
      const upstream = request(
        {
          hostname: '127.0.0.1',
          port: backend.address().port,
          path: req.url,
          method: req.method,
          headers: {
            ...(stripAuth
              ? { 'x-resolvia-check': req.headers['x-resolvia-check'] }
              : { authorization: req.headers.authorization }),
            'content-type': req.headers['content-type'],
          },
        },
        (r) => {
          if (r.headers['x-resolvia-http3']) res.setHeader('x-resolvia-http3', r.headers['x-resolvia-http3'])
          res.writeHead(r.statusCode, { 'content-type': r.headers['content-type'] })
          r.pipe(res)
        },
      )
      req.pipe(upstream)
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => server.close())
    const origin = 'https://localhost:' + server.address().port
    const resolve = async () => ({ address: '127.0.0.1', family: 4 })
    for (const status of ['native', 'proxy']) {
      proxy = status === 'proxy'
      const { id, proof } = checks.send().permit
      const result = await checkHttp3({ origin, id }, resolve, ca)
      assert.equal(result.status, status)
      assert.equal(result.proof, proof)
      assert.equal((await checkHttp3({ origin, id }, resolve, ca)).status, 'access')
    }
    stripAuth = true
    const permit = checks.send().permit
    const id = 'c.' + ['z'.repeat(32), permit.domain.id, 'y'.repeat(32)].join('.')
    const result = await checkHttp3({ origin, id }, resolve, ca)
    assert.equal(result.status, 'proxy')
    assert.equal(result.proof, permit.domain.proof)
    assert.equal(calls, 3)
  },
)

test('HTTP/3 sendet alle Pseudo-Header vor der Prüfberechtigung', async () => {
  const stop = Error('headers captured')
  let keys
  const pool = {
    acquire: async () => ({
      session: {
        on() {},
        request(fields) {
          keys = Object.keys(fields)
          throw stop
        },
      },
      release() {},
    }),
  }
  await assert.rejects(
    quicRequest(new URL('h3://dns.example/dns-query'), { family: 4, address: '127.0.0.1' }, packet, {
      media: 'application/dns-message',
      timeout: 1000,
      checkId: 'z'.repeat(32),
      pool,
    }),
    (e) => e === stop,
  )
  assert.deepEqual(keys.slice(0, 4), [':method', ':authority', ':scheme', ':path'])
  assert(keys.indexOf('authorization') >= 4)
  assert(keys.slice(4).every((k) => !k.startsWith(':')))
})

test('Gemeinsame Domain wird getrennt geprüft, manueller Start vom Replikat erreicht alle Knoten', async () => {
  let t = 1000000,
    answered = 2
  const domain = 'https://group.example'
  const members = ['one', 'two', 'three'].map((name) => ({ name, origin: 'https://' + name + '.example' }))
  const checks = [],
    calls = []
  const run = async (job) => {
    calls.push(job.origin)
    const target = job.origin === domain ? answered : members.findIndex((m) => m.origin === job.origin)
    if (target === -1) return { status: 'reset' }
    const marker = checks[target].redeem(job.id, packet, 'DoH')
    if (!marker) return { status: 'access' }
    const [status, proof] = marker.split('.')
    return { status, proof }
  }
  for (const [i, p] of members.entries()) {
    const c = {
      dohOrigin: domain,
      state: () => ({ ...p, role: i ? 'replica' : 'primary', peers: members.slice(1) }),
    }
    if (i)
      c.stats = async (input, view, detailed, operation) => {
        assert.equal(operation, 'http3')
        return { ...(await checks[0].trigger()), hosts: members.map((p) => p.name) }
      }
    checks.push(http3Checks(c, access, run, () => t, { resolve: async () => [] }))
  }
  async function cycle() {
    for (const i of [1, 2]) {
      const response = checks[0].receive(members[i].name, checks[i].send())
      checks[i].accept(
        response,
        members.map((p) => p.name),
      )
    }
    await checks[0].tick()
    await new Promise((resolve) => setImmediate(resolve))
    t += 20000
  }
  for (let i = 0; i < 5; i++) await cycle()
  for (const c of checks) {
    assert.deepEqual(
      c.rows().map((r) => r.status),
      Array(4).fill('proxy'),
    )
    assert.equal(c.rows()[3].responder, 'three')
    assert.equal(c.rows()[3].origin, domain)
    assert(!JSON.stringify(c.rows()).includes('proof'))
  }
  assert.equal(calls.length, 4)
  answered = 0
  const manual = await checks[1].trigger()
  assert.equal(manual.started, true)
  assert(manual.rows.every((r) => ['running', 'pending'].includes(r.status)))
  assert.equal((await checks[0].trigger()).started, false)
  for (let i = 0; i < 5; i++) await cycle()
  assert.equal(calls.length, 8)
  for (const c of checks) assert.equal(c.rows()[3].responder, 'one')
  answered = -1
  await checks[0].trigger()
  for (let i = 0; i < 3; i++) await cycle()
  assert.equal(checks[0].rows()[3].status, 'reset')
  assert(!checks[0].rows()[3].responder)
  assert(
    checks[0]
      .rows()
      .slice(0, 3)
      .every((r) => r.status === 'proxy'),
  )
})
test('Cluster-Test ist auf ein Paket beschränkt und ersetzt keine Knotenprüfung', () => {
  const service = http3Checks(local, access)
  const { id, proof, domain } = service.send().permit
  assert(!service.redeem('c.' + id, packet, 'DoH'))
  const check = 'c.' + domain.id
  assert(!service.redeem(check, makeQuery('example.com'), 'DoH'))
  assert(!service.redeem(check, packet, 'DoH3'))
  assert.equal(service.redeem(check, packet, 'DoH'), 'proxy.' + domain.proof)
  assert(!service.redeem(check, packet, 'DoH'))
  assert.equal(service.redeem(id, packet, 'DoH'), 'proxy.' + proof)
})

test('Festes HTTP/3-Ziel behält Domain und Port, ohne erneute Auswahl oder Fallback', async () => {
  const origin = 'https://group.example:7443'
  const id = 'a'.repeat(32)
  let lookups = 0
  const calls = []
  const run = (address) =>
    checkHttp3(
      { origin, id, address },
      async () => {
        lookups++
      },
      undefined,
      async (url, target) => {
        calls.push([url.href, target])
        throw Error('timeout')
      },
    )
  for (const a of [
    '127.0.0.1',
    '10.1.1.2',
    '::1',
    '::ffff:127.0.0.1',
    'fe80::1%eth0',
    'host.example',
    '',
    null,
  ])
    assert.equal((await run(a)).status, 'address')
  for (const address of ['1.1.1.1', '2606:4700:4700::1111'])
    assert.equal((await run(address)).status, 'timeout')
  assert.deepEqual(calls, [
    ['h3://group.example:7443/dns-query', { address: '1.1.1.1', family: 4 }],
    ['h3://group.example:7443/dns-query', { address: '2606:4700:4700::1111', family: 6 }],
  ])
  assert.equal(lookups, 0)
})

test('Cluster-Domain prüft alle DNS- und Failover-IPs separat und teilt die Ergebnisse mit Replikaten', async () => {
  let t = 1000000,
    failed = false
  const domain = 'https://group.example'
  const cfg = { host: 'GROUP.EXAMPLE.', addresses: ['1.1.1.1', '8.8.8.8', '2606:4700:4700:0:0:0:0:1111'] }
  const resolve = async (host, family) => {
    assert.equal(host, 'group.example')
    if (failed && family === 6) throw Error('timeout')
    return family === 4 ? ['1.1.1.1', '9.9.9.9', '10.1.1.1'] : ['2606:4700:4700::1111', '::1']
  }
  const members = ['alpha', 'beta', 'gamma'].map((name) => ({ name, origin: 'https://' + name + '.example' }))
  const checks = [],
    calls = []
  const run = async (job) => {
    if (job.address) {
      calls.push([job.address, job.origin])
      if (job.address === '9.9.9.9') return { status: 'timeout' }
    }
    const target =
      job.origin === domain
        ? job.address === '8.8.8.8'
          ? 1
          : 2
        : members.findIndex((m) => m.origin === job.origin)
    const marker = checks[target].redeem(job.id, packet, 'DoH')
    const [status, proof] = marker.split('.')
    if (checks[target].redeem(job.id, packet, 'DoH')) return { status: 'identity' }
    return { status, proof }
  }
  for (const [i, p] of members.entries()) {
    const c = {
      dohOrigin: domain,
      state: () => ({ ...p, role: i ? 'replica' : 'primary', peers: members.slice(1) }),
    }
    checks.push(http3Checks(c, access, run, () => t, { failover: () => cfg, resolve }))
  }
  async function cycle() {
    for (const i of [1, 2]) {
      const res = checks[0].receive(members[i].name, checks[i].send())
      checks[i].accept(
        structuredClone(res),
        members.map((m) => m.name),
      )
    }
    await checks[0].tick()
    await new Promise((resolve) => setImmediate(resolve))
    t += 20000
  }
  for (let n = 0; n < 5; n++) await cycle()
  assert.equal(calls.length, 4)
  assert(calls.every(([, origin]) => origin === domain))
  for (const c of checks) {
    const row = c.rows().at(-1)
    assert.equal(row.status, 'proxy')
    assert.deepEqual(
      row.addresses.map((a) => [a.address, a.configured, a.published, a.status, a.responder]),
      [
        ['1.1.1.1', true, true, 'proxy', 'gamma'],
        ['8.8.8.8', true, false, 'proxy', 'beta'],
        ['2606:4700:4700::1111', true, true, 'proxy', 'gamma'],
        ['9.9.9.9', false, true, 'timeout', undefined],
      ],
    )
    assert(!JSON.stringify(row).includes('proof'))
  }
  failed = true
  cfg.host = 'other.example'
  await checks[0].trigger()
  for (let n = 0; n < 4; n++) await cycle()
  const row = checks[0].rows().at(-1)
  assert(row.incomplete)
  assert.deepEqual(
    row.addresses.map((a) => a.address),
    ['1.1.1.1', '9.9.9.9'],
  )
  assert(row.addresses.every((a) => !a.configured))
  checks[0].reset()
  assert(!checks[0].rows().at(-1).addresses)
})

test('Ohne eigenes QUIC-Modul bleibt der Hauptserver über den Proxy prüfbar', async () => {
  let t = 1000000
  const master = { name: 'alpha', origin: 'https://alpha.example' }
  const peer = { name: 'beta', origin: 'https://beta.example' }
  const dohOrigin = 'https://group.example'
  const resolve = async (h, f) => (f === 4 ? ['1.1.1.1'] : [])
  let attempts = 0
  const primary = http3Checks(
    { dohOrigin, state: () => ({ ...master, role: 'primary', peers: [peer] }) },
    access,
    async () => {
      attempts++
    },
    () => t,
    { resolve, canProbe: false },
  )
  await primary.tick()
  assert.equal(primary.rows()[0].status, 'noTester')
  const replica = http3Checks(
    { dohOrigin, state: () => ({ ...peer, role: 'replica' }) },
    access,
    async (job) => {
      const target = job.origin === peer.origin ? replica : primary
      const [status, proof] = target.redeem(job.id, packet, 'DoH').split('.')
      return { status, proof }
    },
    () => t,
  )
  for (let i = 0; i < 6; i++) {
    replica.accept(primary.receive('beta', replica.send()), ['alpha', 'beta'])
    await primary.tick()
    t += 20000
  }
  for (const s of [primary, replica]) {
    const rows = s.rows()
    assert(rows[0].noModule)
    assert(!rows[1].noModule)
    assert(rows.every((row) => row.status === 'proxy' && row.by === 'beta'))
    assert.equal(rows[2].addresses[0].responder, 'alpha')
  }
  assert.equal(attempts, 0)
})
test('Fehler beim Laden des Moduls betrifft nur den Prüfer, die Aufgabe wird neu verteilt', async () => {
  let t = 1000000
  const peer = { name: 'beta', origin: 'https://beta.example' }
  const primary = http3Checks(
    { state: () => ({ ...local.state(), role: 'primary', peers: [peer] }) },
    access,
    async () => ({ status: 'module' }),
    () => t,
  )
  const replica = http3Checks(
    { state: () => ({ ...peer, role: 'replica' }) },
    access,
    async (job) => {
      const [status, proof] = (job.node === 'beta' ? replica : primary)
        .redeem(job.id, packet, 'DoH')
        .split('.')
      return { status, proof }
    },
    () => t,
  )
  for (let i = 0; i < 4; i++) {
    replica.accept(primary.receive('beta', replica.send()), ['one', 'beta'])
    await primary.tick()
    t += 20000
  }
  assert(primary.rows()[0].noModule)
  assert(primary.rows().every((r) => r.status === 'proxy' && r.by === 'beta'))
})
test('Diagnose meldet HTTP-Status und lokale Prüffehler ohne beliebige Fehlerdetails', async () => {
  const job = { origin: 'https://group.example', address: '1.1.1.1', id: 'a'.repeat(32) }
  const run = (message, code) =>
    checkHttp3(job, undefined, undefined, async () => {
      throw Object.assign(Error(message), { code })
    })
  assert.deepEqual(await run('HTTP/3 502'), { status: 'http', code: 'HTTP 502' })
  assert.deepEqual(await run('[h3:io|errno=1] IO error', 'GenericFailure'), {
    status: 'permission',
    code: 'EPERM',
  })
  assert.deepEqual(await run('restricted', 'EPERM'), { status: 'permission', code: 'EPERM' })
  assert.deepEqual(await run('blocked', 'ERR_HTTP3_SESSION_ERROR'), {
    status: 'session',
    code: 'ERR_HTTP3_SESSION_ERROR',
  })
  assert.deepEqual(await run('server details', 'private.value'), { status: 'network' })
})

test('QUIC mit unbrauchbarem System-Tempverzeichnis nutzt ein privates Verzeichnis im Datenvolume', () => {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-quic-'))
  try {
    const input = execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=DNS:localhost',
        '-keyout',
        '-',
        '-out',
        '-',
      ],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    )
    const fixture = readFileSync(new URL('../scripts/quic-fixture.mjs', import.meta.url), 'utf8')
    execFileSync(process.execPath, ['--input-type=module', '-e', fixture], {
      env: { ...process.env, TMPDIR: join(dir, 'missing'), DATA_DIR: dir },
      input,
      timeout: 15000,
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
test('Schreibgeschütztes Dateisystem ist ein lokaler Speicherfehler beim Prüfer', async () => {
  const result = await checkHttp3(
    { origin: 'https://group.example', address: '1.1.1.1', id: 'a'.repeat(32) },
    undefined,
    undefined,
    async () => {
      throw Object.assign(Error('read-only filesystem'), { code: 'EROFS' })
    },
  )
  assert.deepEqual(result, { status: 'storage', code: 'EROFS' })
})

test('Ein lokales EROFS eines älteren Replikats wird vom nächsten Prüfer übernommen', async () => {
  let t = 1000000,
    attempts = 0
  const p = { name: 'beta', origin: 'https://beta.example' }
  const primary = http3Checks(
    { state: () => ({ ...local.state(), role: 'primary', peers: [p] }) },
    access,
    async (job) => {
      const [status, proof] = (job.node === 'beta' ? replica : primary)
        .redeem(job.id, packet, 'DoH')
        .split('.')
      return { status, proof }
    },
    () => t,
  )
  const replica = http3Checks(
    { state: () => ({ ...p, role: 'replica' }) },
    access,
    async () => {
      attempts++
      return { status: 'network', code: 'EROFS' }
    },
    () => t,
  )
  for (let i = 0; i < 5; i++) {
    replica.accept(primary.receive('beta', replica.send()), ['one', 'beta'])
    await primary.tick()
    t += 20000
  }
  assert.equal(attempts, 1)
  for (const s of [primary, replica]) {
    const rows = s.rows()
    assert(rows.every((r) => r.status === 'proxy' && r.by === 'one'))
    assert.equal(rows[1].storage, 'EROFS')
    assert(!rows[1].noModule)
  }
  await primary.trigger()
  assert(!primary.rows()[1].storage)
})
test('Gültige HTTP/3-Antworten ohne Nachweis und echte DNS-Fehler bleiben getrennt', async () => {
  const job = { origin: 'https://group.example', address: '1.1.1.1', id: 'a'.repeat(32) }
  const run = (data, verification) =>
    checkHttp3(job, undefined, undefined, async () => ({ data, verification }))
  const header = localReply(packet, parseQuery(packet), 0)
  assert.deepEqual(await run(header), { status: 'dns', code: 'NODATA' })
  const proof = 'p'.repeat(32)
  assert.deepEqual(await run(localReply(packet, parseQuery(packet), 2), 'proxy.' + proof), {
    status: 'dns',
    code: 'SERVFAIL',
    proof,
  })
  header.writeUInt16BE(1, 6)
  const data = Buffer.concat([header, Buffer.from('c00c000100010000003c0004c0000201', 'hex')])
  assert.deepEqual(await run(data), { status: 'missingProof' })
  assert.deepEqual(await run(data, 'proxy.' + proof + '.bad'), { status: 'wrongProof' })
  assert.deepEqual(await run(data, 'proxy.' + proof), { status: 'proxy', proof })
})
