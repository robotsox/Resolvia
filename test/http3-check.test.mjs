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
  assert.equal(checks.rows()[0].status, 'identity')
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
    let proxy = false
    const server = await http3({ key: readFileSync(key), cert: ca }, (req, res) => {
      if (!proxy) return app(req, res)
      const upstream = request(
        {
          hostname: '127.0.0.1',
          port: backend.address().port,
          path: req.url,
          method: req.method,
          headers: { authorization: req.headers.authorization, 'content-type': req.headers['content-type'] },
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
    checks.push(http3Checks(c, access, run, () => t))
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
