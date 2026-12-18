import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:https'
import { once } from 'node:events'
import { failoverSettings, hetzner, monitor, probeNode } from '../src/failover.mjs'
import { parseQuery, localReply } from '../src/wire.mjs'

const first = '192.0.2.1',
  second = '192.0.2.2',
  v6 = '2001:db8::1'
const env = {
  HETZNER_ZONE: 'example.org',
  FAILOVER_DOMAIN: 'dns.example.org',
  FAILOVER_IPS: [first, second, v6].join(','),
  HCLOUD_TOKEN: 'test-api',
  DOH_TOKEN: 'test-doh',
  FAILOVER_APPLY: '1',
}
const cfg = failoverSettings(env)

test('Failover validiert Domain, separate Schlüssel und Adressen', () => {
  assert.equal(cfg.name, 'dns')
  assert.equal(
    failoverSettings({ ...env, FAILOVER_DOMAIN: 'example.org', FAILOVER_PROBE_NAME: 'example.net' }).name,
    '@',
  )
  assert.throws(() => failoverSettings({ ...env, FAILOVER_DOMAIN: 'notexample.org' }))
  assert.throws(() => failoverSettings({ ...env, FAILOVER_IPS: 'x,192.0.2.1' }))
  assert.throws(() => failoverSettings({ ...env, HCLOUD_TOKEN: 'test-doh' }))
  assert.equal(failoverSettings({ ...env, FAILOVER_APPLY: undefined }).apply, false)
})

test('Ausfall, Wiederkehr, Schutz fremder Einträge und ausbleibende Änderungen bei Totalausfall', async () => {
  const sets = {
    A: {
      ttl: 120,
      records: [{ value: first, comment: 'dns-1' }, { value: second }, { value: '192.0.2.45' }],
    },
    AAAA: { ttl: 300, records: [{ value: '2001:db8:0:0::1' }] },
  }
  const changes = []
  const api = {
    read: async (type) => sets[type] ?? null,
    async change(type, op, records, ttl) {
      changes.push([type, op, records, ttl])
      const set = (sets[type] ??= { records: [], ttl })
      if (op === 'add_records') set.records.push(...records)
      else set.records = set.records.filter((r) => !records.some((item) => r.value === item.value))
      if (!set.records.length) delete sets[type]
    },
  }
  const offline = new Set()
  const check = async (address) => {
    if (offline.has(address)) throw Error('offline')
  }
  const m = monitor(cfg, api, check, () => {})
  const rounds = async (n) => {
    for (let i = 0; i < n; i++) await m.tick()
  }
  await rounds(3)
  offline.add(first)
  offline.add(v6)
  await rounds(2)
  assert.equal(changes.length, 0)
  await rounds(1)
  assert.equal(changes.length, 2)
  assert.deepEqual(
    sets.A.records.map((r) => r.value),
    [second, '192.0.2.45'],
  )
  assert(!sets.AAAA)
  offline.add(second)
  await rounds(5)
  assert.equal(changes.length, 2)
  offline.delete(first)
  offline.delete(v6)
  await rounds(1)
  assert.equal(changes.length, 2)
  await rounds(3)
  assert.deepEqual(
    changes.slice(2).map((r) => r[1]),
    ['add_records', 'add_records', 'remove_records'],
  )
  assert.equal(sets.AAAA.ttl, 300)
  assert.deepEqual(sets.A.records, [{ value: '192.0.2.45' }, { value: first, comment: 'dns-1' }])
  const preview = monitor(
    { ...cfg, apply: false },
    api,
    async () => {},
    () => {},
  )
  await preview.tick()
  await preview.tick()
  assert.equal(changes.length, 5)
})

test('Hetzner-API wartet auf Aktionen und bricht bei Fehlern ab', async () => {
  const calls = []
  const api = hetzner(
    cfg,
    'local-test',
    async (url, opts) => {
      assert.equal(opts.headers.Authorization, 'Bearer local-test')
      assert.equal(opts.redirect, 'error')
      calls.push([url, opts.method, opts.body])
      if (url.endsWith('actions/17')) return Response.json({ action: { status: 'success', id: 17 } })
      if (opts.method === 'POST') return Response.json({ action: { status: 'running', id: 17 } })
      return Response.json({ rrset: { name: 'dns', type: 'A', records: [{ value: first }] } })
    },
    async () => {},
  )
  assert.equal((await api.read('A')).records[0].value, first)
  await api.change('A', 'remove_records', [{ value: first }])
  assert.equal(
    calls[1][0],
    'https://api.hetzner.cloud/v1/zones/example.org/rrsets/dns/A/actions/remove_records',
  )
  assert.deepEqual(JSON.parse(calls[1][2]), { records: [{ value: first }] })
  assert.equal(calls[2][0], 'https://api.hetzner.cloud/v1/zones/actions/17')
  await assert.rejects(hetzner(cfg, 'test', async () => new Response(null, { status: 403 })).read('A'), /403/)
  await assert.rejects(
    hetzner(cfg, 'test', async () => Response.json({ action: { status: 'error' } })).change(
      'A',
      'add_records',
      [],
    ),
  )
})

test('Eine fehlgeschlagene Aufnahme darf kein verfügbares Ziel entfernen', async () => {
  const operations = []
  const api = {
    read: async (type) => (type === 'A' ? { records: [{ value: first }] } : null),
    change: async (type, op) => {
      operations.push(op)
      throw Error('Ausfall der API')
    },
  }
  const m = monitor(
    { ...cfg, successes: 1, failures: 1 },
    api,
    async (ip) => {
      if (ip === first) throw Error('offline')
    },
    () => {},
  )
  await assert.rejects(m.tick(), /Ausfall/)
  assert.deepEqual(operations, ['add_records'])
})

test('Direkte DoH-Prüfung einer IP mit TLS-SNI, Hostname und EDNS ohne Cache', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-probe-'))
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
      '/CN=dns.example.org',
      '-addext',
      'subjectAltName=DNS:dns.example.org',
    ],
    { stdio: 'ignore' },
  )
  const ca = readFileSync(cert)
  let down = false
  const server = createServer({ cert: ca, key: readFileSync(key) }, async (req, res) => {
    assert.equal(req.socket.servername, cfg.host)
    assert.equal(req.headers.host, cfg.host + ':' + server.address().port)
    assert.equal(req.headers.authorization, 'Bearer test-doh')
    const parts = []
    for await (const part of req) parts.push(part)
    const packet = Buffer.concat(parts)
    const q = parseQuery(packet)
    assert(!q.cacheable)
    const data = localReply(packet, q, down ? 2 : 0)
    res.setHeader('content-type', 'application/dns-message')
    if (down) return res.end(data)
    data.writeUInt16BE(1, 6)
    res.end(Buffer.concat([data, Buffer.from('c00c000100010000003c000401020304', 'hex')]))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const options = { ...cfg, port: server.address().port }
  await probeNode(options, '127.0.0.1', env.DOH_TOKEN, ca)
  down = true
  await assert.rejects(probeNode(options, '127.0.0.1', env.DOH_TOKEN, ca), /DNS-Antwort/)
  await assert.rejects(probeNode({ ...options, host: 'wrong.example.org' }, '127.0.0.1', env.DOH_TOKEN, ca))
})
