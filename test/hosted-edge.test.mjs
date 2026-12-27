import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createServer, request } from 'node:http'
import { createServer as httpsServer } from 'node:https'
import { once } from 'node:events'
import { relaySigner, relayVerifier, relayHeader } from '../src/relay-ip.mjs'
import { hostedEdge } from '../src/hosted-edge.mjs'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { web } from '../src/web.mjs'
import { makeQuery } from '../src/wire.mjs'

const v6 = '2606:4700:4700::1111'
const shared = 'https://shared.example.org'
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'res-edge-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('Adressnachweis ist an Knoten, Anfrage und Zeit gebunden und nur einmal gültig', (t) => {
  const dir = temp(t)
  const sign = relaySigner(shared, dir)
  const verify = relayVerifier(shared, dir)
  const args = ['POST', '/dns-query/test', Buffer.from('Query')]
  const header = sign(v6, ...args)
  assert.equal(verify(header.replace(v6, '1.1.1.1'), ...args), undefined)
  assert.equal(verify(header, 'GET', args[1], args[2]), undefined)
  assert.equal(verify(header, 'POST', '/dns-query', args[2]), undefined)
  assert.equal(verify(header, 'POST', args[1], 'Other'), undefined)
  assert.equal(relayVerifier('https://other.example.org', dir)(header, ...args), undefined)
  assert.equal(verify(header, ...args).ip, v6)
  assert.equal(verify(header, ...args), undefined)
  assert.equal(verify(sign('127.0.0.1', ...args), ...args).ip, undefined)
  const old = sign(v6, ...args)
  const later = Date.now() + 16000
  t.mock.method(Date, 'now', () => later)
  assert.equal(verify(old, ...args), undefined)
})

test('konsoleH leitet die geprüfte Client-IP über die zweite Anwendung nur an die Statistik weiter', async (t) => {
  const dir = temp(t)
  const home = process.env.HOME
  process.env.HOME = dir
  t.after(() => {
    if (home === undefined) delete process.env.HOME
    else process.env.HOME = home
  })
  const key = join(dir, 'key.pem'),
    cert = join(dir, 'cert.pem')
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
  t.after(() => dns.closePool())
  const local = join(dir, 'node.sock')
  const last = join(dir, 'relay.sock')
  const listen = async (s, ...args) => {
    s.listen(...args)
    await once(s, 'listening')
    t.after(() => s.close())
  }
  const node = httpsServer({ cert: ca, key: readFileSync(key) }, (req, res) => {
    const call = request(
      {
        socketPath: local,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, '!~passenger-client-address': '8.8.8.8' },
      },
      (r) => {
        res.writeHead(r.statusCode, r.headers)
        r.pipe(res)
      },
    )
    req.pipe(call)
  })
  await listen(node, 0, '127.0.0.1')
  const origin = 'https://127.0.0.1:' + node.address().port
  const app = web({
    settings: cfg,
    dns,
    origin,
    password: 'local-admin-password',
    token: 'z'.repeat(43),
    cluster: {},
    services: { hosted: true },
    clientIPMode: 'konsoleh',
    protocols: { mode: () => 'public', admit: () => true },
  })
  await listen(createServer(app), local)
  const old = globalThis.PhusionPassenger
  globalThis.PhusionPassenger = {}
  t.after(() => {
    if (old === undefined) delete globalThis.PhusionPassenger
    else globalThis.PhusionPassenger = old
  })
  const packet = makeQuery('local.test')
  const call = (ip, method = 'POST', path = '/dns-query/phone', socketPath = last) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          socketPath,
          method,
          path,
          headers: {
            'content-type': 'application/dns-message',
            '!~passenger-client-address': ip,
            'x-forwarded-for': '9.9.9.9',
            [relayHeader]: 'fake',
          },
        },
        (r) => {
          const data = []
          r.on('data', (d) => data.push(d))
          r.on('end', () => resolve([r.statusCode, Buffer.concat(data).subarray(-4).join('.')]))
        },
      )
      req.on('error', reject)
      req.end(method === 'GET' ? undefined : packet)
    })
  const edge = hostedEdge({ KONSOLEH: '1', PUBLIC_ORIGIN: shared, EDGE_NODES: origin }, { ca })
  await listen(createServer(edge), last)
  assert.equal((await call(v6, 'GET', '/api/state'))[0], 404)
  assert.deepEqual(await call('1.1.1.1'), [200, '192.0.2.1'])
  assert.deepEqual(await call(v6, 'GET', '/dns-query?dns=' + packet.toString('base64url')), [
    200,
    '192.0.2.1',
  ])
  await call('10.0.0.1')
  await call('8.8.8.8', 'POST', '/dns-query/direct', local)
  const { rows } = await dns.queryPage({})
  assert.deepEqual(
    rows.map((e) => e.publicIP),
    ['8.8.8.8', undefined, v6, '1.1.1.1'],
  )
  assert.equal(rows[1].ipReason, 'relayUnknown')
  assert.equal(rows[2].client, 'Öffentlich · ' + v6)

  const forwardingSocket = join(dir, 'xff.sock')
  let probes = 0
  const sendProbe = async (url, id, tagged, destination) => {
    assert.equal(url, shared)
    assert.equal(destination.origin, origin)
    const result = await new Promise((resolve, reject) => {
      const probe = request(
        {
          socketPath: forwardingSocket,
          method: 'POST',
          path: '/dns-query',
          headers: {
            'x-resolvia-ip-check': id,
            'x-forwarded-for': (tagged ? '192.0.2.173, ' : '') + '8.8.8.8',
          },
        },
        (res) => {
          res.resume()
          resolve(res.statusCode)
        },
      )
      probe.on('error', reject)
      probe.end()
    })
    assert.equal(result, 204)
    probes++
  }
  const proxy = hostedEdge({ KONSOLEH: '1', PUBLIC_ORIGIN: shared, EDGE_NODES: origin }, { ca, sendProbe })
  await listen(
    createServer((req, res) => {
      delete req.headers['!~passenger-client-address']
      req.headers['x-forwarded-for'] += ', ' + v6
      return proxy(req, res)
    }),
    forwardingSocket,
  )
  await call('1.1.1.1', 'POST', '/dns-query/warmup', forwardingSocket)
  for (let n = 0; n < 50 && probes < 2; n++) await new Promise((r) => setTimeout(r, 10))
  assert.equal(probes, 2)
  await call('1.1.1.1', 'POST', '/dns-query/verified', forwardingSocket)
  const latest = (await dns.queryPage({})).rows
  assert.equal(latest[0].publicIP, v6)
  assert.equal(latest[1].ipReason, 'relayUnknown')
})
