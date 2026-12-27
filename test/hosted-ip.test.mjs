import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync } from 'node:fs'
import { clientAddresses } from '../src/hosted-ip.mjs'
import { hostedApp } from '../src/hosted.mjs'
import { web } from '../src/web.mjs'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { makeQuery } from '../src/wire.mjs'

const origin = 'https://node.example.org'
const ipv6 = '2606:4700:4700::1111'
const local = { server: { address: () => '/private/socket' } }
function via(value, socket = local, extra = {}) {
  return { socket, headers: { 'x-forwarded-for': value, ...extra } }
}
test('konsoleH prüft den letzten Hop einmal je Instanz und trennt Statistik und Freigabe', async () => {
  let count = 0
  const sender = async (url, id, tag) => {
    assert.equal(url, origin)
    count++
    const req = via(tag ? '192.0.2.173, 1.1.1.1' : '1.1.1.1')
    assert.equal(service.receive(req, 'wrong'), false)
    assert.equal(service.receive(via('1.1.1.1', {}), id), false)
    assert.equal(service.receive(req, id), true)
    assert.equal(service.receive(req, id), false)
  }
  const service = clientAddresses('127.0.0.1/32', true, origin, sender)
  const req = via('10.0.0.1, ' + ipv6)
  assert.equal(service.statistics(req), undefined)
  await Promise.all([service.diagnose(req), service.diagnose(req)])
  assert.equal(count, 2)
  assert.equal(service.statistics(req), ipv6)
  assert.equal(service.policy(req), undefined)
  assert.equal(service.statistics(via('::ffff:8.8.8.8')), '8.8.8.8')
  assert.equal(service.policy(via('10.0.0.1', { remoteAddress: '127.0.0.1' })), '10.0.0.1')
  for (const v of [
    '1.1.1.1, 10.1.0.1',
    'foo, 8.8.8.8',
    '::1',
    '::ffff:127.0.0.1',
    ',8.8.8.8',
    '1'.repeat(1025),
    undefined,
  ])
    assert.equal(service.statistics(via(v)), undefined)
  for (const socket of [{}, { remoteAddress: '1.1.1.1' }, { server: { address: () => ({ port: 8080 }) } }])
    assert.equal(service.statistics(via(ipv6, socket)), undefined)
})
test('Ohne bestätigte Weiterleitung bleibt die Adresse unbekannt', async () => {
  assert.throws(() => clientAddresses('konsoleh', false, origin))
  for (const [mode, hosted] of [
    ['', true],
    ['direct', true],
    ['127.0.0.1', false],
    ['10.0.0.1', true],
    ['konsoleh', true],
  ]) {
    let n = 0
    const service = clientAddresses(mode, hosted, origin, async (url, id, tag) => {
      n++
      service.receive(via(tag ? '192.0.2.173' : '1.1.1.1'), id)
    })
    assert.equal((await service.diagnose(via(ipv6))).ip, null)
    assert.equal(n, mode === 'konsoleh' ? 2 : 0)
  }
  const fail = clientAddresses('konsoleh', true, origin, async () => {
    throw Error()
  })
  assert.equal((await fail.diagnose(via(ipv6))).ip, null)
  const real = clientAddresses('konsoleh', true, origin, async (url, id, tag) => {
    real.receive(via(tag ? '192.0.2.173' : '1.1.1.1', local, { 'x-real-ip': '1.1.1.1' }), id)
  })
  const req = via('8.8.8.8', local, { 'x-real-ip': ipv6 })
  assert.equal((await real.diagnose(req)).source, 'x-real-ip')
  assert.equal(real.statistics(req), ipv6)
})
test('Unix-Socket im Wrapper, Diagnose nur mit Anmeldung, keine IP-Regel aus der Statistik', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'res-ip-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const socketPath = join(dir, 'dns.sock')
  const cfg = settings(dir)
  await cfg.update({
    action: 'rewrite',
    name: 'local.test',
    value: '192.0.2.1',
    type: 'A',
    ttl: 300,
    enabled: true,
    networks: 'all',
  })
  await cfg.update({
    action: 'rewrite',
    name: 'local.test',
    value: '10.0.0.1',
    type: 'A',
    ttl: 300,
    enabled: true,
    networks: ['1.1.1.1/32'],
  })
  const dns = resolver(cfg)
  const password = 'local-admin-password'
  const app = web({
    settings: cfg,
    dns,
    origin,
    password,
    token: 'z'.repeat(43),
    cluster: {},
    services: { hosted: true },
    clientIPMode: 'konsoleh',
    protocols: { mode: () => 'public', admit: () => true },
  })
  const wrapper = await hostedApp({}, {}, async () => ({ app }))
  const server = createServer(wrapper.handle)
  server.listen(socketPath)
  await once(server, 'listening')
  t.after(() => server.close())
  const original = globalThis.PhusionPassenger
  globalThis.PhusionPassenger = {}
  t.after(() => {
    if (original === undefined) delete globalThis.PhusionPassenger
    else globalThis.PhusionPassenger = original
  })
  function post(path, body, headers = {}) {
    return new Promise((resolve, reject) => {
      const out = request(
        {
          socketPath,
          path,
          method: 'POST',
          headers: {
            origin,
            'x-resolvia': '1',
            'content-type': 'application/json',
            '!~passenger-client-address': '1.1.1.1',
            'x-forwarded-for': 'untrusted-text',
            ...headers,
          },
        },
        (res) => {
          const data = []
          res.on('data', (d) => data.push(d))
          res.on('end', () =>
            resolve({ code: res.statusCode, headers: res.headers, bytes: Buffer.concat(data) }),
          )
        },
      )
      out.on('error', reject)
      out.end(body)
    })
  }
  const path = '/api/client-ip'
  assert.equal((await post(path, '{}')).code, 401)
  const lookup = '/api/ip-info'
  const body = JSON.stringify({ ip: 'fd00::1' })
  assert.equal((await post(lookup, body)).code, 401)
  const login = await post('/api/login', JSON.stringify({ password }))
  const cookie = login.headers['set-cookie'][0].split(';')[0]
  assert.deepEqual(JSON.parse((await post(lookup, body, { cookie })).bytes), { ip: 'fd00::1', public: false })
  assert.equal((await post(lookup, '{}', { cookie })).code, 400)
  const result = await post(path, '{}', { cookie, authorization: 'Bearer hidden' })
  assert.equal(result.code, 200)
  assert.doesNotMatch(result.bytes.toString(), /untrusted-text|hidden|resolvia=|dns\.sock/)
  const info = JSON.parse(result.bytes)
  assert.equal(info.unix, true)
  assert.equal(info.ip, '1.1.1.1')
  assert.equal(info.policy, false)
  const answer = await post('/dns-query/phone', makeQuery('local.test'), {
    'content-type': 'application/dns-message',
  })
  assert.equal(answer.code, 200)
  assert.equal(answer.bytes.subarray(-4).join('.'), '192.0.2.1')
  assert.equal((await dns.queryPage({})).rows[0].publicIP, '1.1.1.1')
  await post('/dns-query/phone', makeQuery('local.test'), {
    'content-type': 'application/dns-message',
    '!~passenger-client-address': 'invalid',
  })
  const log = await post('/api/queries', JSON.stringify({ ipVersion: 'missing' }), { cookie })
  const { rows } = JSON.parse(log.bytes)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].ipReason, 'invalid')
  assert.equal(rows[0].publicIP, undefined)
})

test('konsoleH erneuert die Prüfung bei laufendem Betrieb, abgelaufene Nachweise gelten nicht', async (t) => {
  let now = 1000000,
    count = 0
  t.mock.method(Date, 'now', () => now)
  const service = clientAddresses('konsoleh', true, origin, async (url, id) => {
    count++
    service.receive(via('1.1.1.1'), id)
  })
  const req = via(ipv6)
  assert.equal(service.statistics(req), undefined)
  assert.equal(service.missing(req), 'verifying')
  await service.diagnose(req)
  assert.equal(count, 2)
  now += 850000
  assert.equal(service.statistics(req), ipv6)
  await service.diagnose(req)
  assert.equal(count, 4)
  now += 51000
  assert.equal(service.statistics(req), ipv6)
  now += 900000
  assert.equal(service.statistics(req), undefined)
  await service.diagnose(req)
  assert.equal(service.missing(via('10.0.0.1')), 'nonPublic')
  assert.equal(service.missing(via(undefined)), 'absent')
  assert.equal(clientAddresses('', false, origin).missing(req), 'disabled')
})
