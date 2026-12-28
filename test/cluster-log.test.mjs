import test from 'node:test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { web } from '../src/web.mjs'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { settings } from '../src/settings.mjs'
import { statistics } from '../src/statistics.mjs'
import { resolver } from '../src/resolver.mjs'
import { makeQuery, localReply } from '../src/wire.mjs'
import { logFragment } from '../src/cluster-log.mjs'

const reply = async (_, p, q) => ({ data: localReply(p, q, 0), code: 0, aliases: [], ttl: 0, addresses: [] })

async function fixture(t) {
  const cfg = settings(null)
  await cfg.update({ action: 'retention', retentionHours: 24, queryHours: 24, domainHours: 24, clientHours: 24, queryLimit: 2 })
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-cluster-log-'))
  const names = ['one', 'two', 'three']
  const dns = names.map((name) => {
    const path = join(dir, name)
    return resolver(cfg, reply, undefined, path)
  })
  const cluster = { state: () => ({ name: 'one', role: 'primary', peers: names.slice(1).map((name) => ({ name })) }) }
  const master = statistics(cluster, dns[0], cfg)
  let down = false
  const nodes = [master]
  const jobs = []
  t.after(() => {
    for (const node of nodes.reverse()) node.reset()
    for (const d of dns) {
      d.closeQueries()
      d.closePool()
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  for (const name of names.slice(1)) {
    const exchange = async (data, v, d, op) => {
      if (down) throw Error()
      const input = JSON.parse(JSON.stringify(data))
      if (op === 'queries') return master.queries(input, true)
      if (op === 'query-result' || op === 'result') return master.deliver(name, input)
      if (op === 'poll') return { jobs: master.tasks(name) }
      assert.equal(input.log, undefined)
      return master.receive(name, input, v, d)
    }
    exchange.stream = (signal, onJobs) => new Promise((resolve) => {
      const stop = master.subscribe(name, () => {
        const batch = master.tasks(name, true)
        for (const job of batch) jobs.push([name, job.filter])
        onJobs(batch)
      }, resolve)
      signal.addEventListener('abort', stop)
    })
    const replica = statistics({ state: () => ({ name, role: 'replica' }), stats: exchange }, dns[nodes.length], cfg)
    nodes.push(replica)
    await replica.publish()
  }
  const ask = (index, domain, name = 'Tablet', alias = false) =>
    dns[index].answer(makeQuery(domain + '.test'), 'DoH', name, alias, index ? '2606:4700:4700::1111' : '1.1.1.1')
  return { master, replica: nodes[1], ask, jobs, offline: () => { down = true }, names, cfg }
}

test('Live-Protokoll verbindet drei Knoten, trennt DoH-Pfade, erkennt neue Abfragen und filtert auf dem Replikat', async (t) => {
  const { master, replica, ask, jobs, names, offline, cfg } = await fixture(t)
  await ask(0, 'local')
  await ask(1, 'phone')
  await ask(2, 'mobile', 'Tablet', true)
  const filter = { view: '*', live: true, client: { name: 'Tablet', alias: false } }
  const page = await master.queries(filter)
  assert.deepEqual(page.missing, [])
  assert.deepEqual(page.rows.map((r) => r.node).sort(), ['one', 'two'])
  assert((await master.queries({ ...filter, watch: page.watch })).unchanged)
  await ask(2, 'next')
  const changed = await replica.queries({ ...filter, ipVersion: '6', watch: page.watch })
  assert.deepEqual(changed.rows.map((r) => r.node).sort(), ['three', 'two'])
  assert(changed.rows.every((r) => !r.publicName && r.ipVersion === 6))
  const other = await replica.queries({ view: 'three', search: 'MOBILE', kind: 'forward' })
  assert.deepEqual(other.rows.map((r) => r.domain), ['mobile.test'])
  assert.equal((await replica.queries({ view: 'one' })).rows[0].node, 'one')
  assert.equal((await replica.queries({ view: 'two' })).rows[0].domain, 'phone.test')
  await assert.rejects(master.queries({ view: 'unknown' }))
  await assert.rejects(master.queries({ view: '*', before: [['one', -2]] }))
  await assert.rejects(master.queries({ view: '*', kind: 'bad' }))
  await master.queries({ view: 'two', eraseClient: filter.client, probe: true })
  assert.deepEqual(jobs.at(-1), ['two', { queries: { before: 0, kind: '', search: '', ipVersion: '' } }])
  names.push('old')
  assert.deepEqual((await master.queries(filter)).missing, ['old'])
  offline()
  const partial = await replica.queries(filter)
  assert.deepEqual(partial.missing.sort(), ['one', 'three'])
  assert.deepEqual(partial.rows.map((r) => r.node), ['two'])
  assert.equal((await replica.queries({ view: 'one' })).rows.length, 0)
  await cfg.update({ action: 'logging', enabled: false })
  assert.deepEqual((await master.queries(filter)).rows, [])
})

test('Zeitgleiche Abfragen behalten beim Blättern ihren Knoten und erscheinen genau einmal', async (t) => {
  const { master, ask } = await fixture(t)
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  for (let i = 0; i < 9; i++) await ask(i % 3, 'query' + i)
  const rows = []
  let before = 0
  do {
    const page = await master.queries({ view: '*', before })
    assert.deepEqual(page.missing, [])
    assert(page.rows.length <= 2 && page.rows.length)
    rows.push(...page.rows)
    assert(rows.length <= 9)
    before = page.next
  } while (before)
  assert.equal(new Set(rows.map((r) => r.domain)).size, 9)
  assert.deepEqual(rows.map((r) => r.seq), [3, 2, 1, 3, 2, 1, 3, 2, 1])
})

test('Clusterkanal begrenzt die Seitengröße und ordnet Antworten dem authentifizierten Knoten zu', () => {
  const event = { domain: 'test', kind: 'blocked', time: 1, client: 'Tablet', node: 'wrong', secret: 'private', ms: 1 }
  const rows = Array.from({ length: 1000 }, (_, i) => ({ ...event, seq: 1000 - i, source: 'a'.repeat(1200) }))
  const result = logFragment({ rows, next: 0 }, 'right')
  assert(result.next > 0 && result.next === result.rows.at(-1).seq)
  assert(Buffer.byteLength(JSON.stringify(result)) < 1024 * 1024)
  assert(result.rows.every((r) => r.node === 'right' && !('secret' in r)))
  assert.throws(() => logFragment({ rows: [event], next: 0 }))
})

test('Einzelabfragen erfordern eine Admin-Sitzung oder ein autorisiertes Clustermitglied', async (t) => {
  const { master, ask, cfg } = await fixture(t)
  await ask(0, 'local')
  await ask(2, 'remote')
  const origin = 'https://admin.example'
  const password = 'local-test-password'
  const cluster = {
    snapshot: () => {},
    authorize: (node, auth) => node === 'two' && auth === 'Bearer member',
  }
  const server = createServer(web({ settings: cfg, stats: master, cluster, origin, password, token: 'x'.repeat(43) }))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const post = (path, body, headers = {}) => fetch('http://127.0.0.1:' + server.address().port + path, {
    method: 'POST', headers: { origin, 'x-resolvia': '1', ...headers }, body: JSON.stringify(body),
  })
  const input = { view: 'three', live: true }
  assert.equal((await post('/api/queries', input)).status, 401)
  const login = await post('/api/login', { password })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const admin = await post('/api/queries', input, { cookie })
  assert.equal(admin.status, 200)
  assert.equal(admin.headers.get('cache-control'), 'no-store')
  assert.deepEqual((await admin.json()).rows.map((r) => r.node), ['three'])
  const route = '/cluster/v1/stats?node=two&operation=queries'
  assert.equal((await post(route, input)).status, 403)
  const auth = { authorization: 'Bearer member' }
  const member = await post(route, { view: 'one' }, auth)
  assert.equal(member.status, 200)
  assert.deepEqual((await member.json()).rows.map((r) => r.node), ['one'])
  assert.equal((await post(route.replace('two', 'three'), input, auth)).status, 403)
  assert.equal((await post(route.replace('queries', 'query-result'), {})).status, 403)
})

test('Clusterprotokoll überträgt TTL und Negativ-TTL einschließlich null Sekunden', () => {
  const row = { seq: 1, time: 1, domain: 'ttl.test', client: 'Tablet', kind: 'forward', ms: 1 }
  const transfer = (fields) => logFragment({ rows: [{ ...row, ...fields }], next: 0 }, 'one').rows[0]
  assert.equal(transfer({ ttl: 0 }).ttl, 0)
  assert.equal(transfer({ ttl: 86400 }).ttl, 86400)
  assert.equal(transfer({ negativeTtl: 30 }).negativeTtl, 30)
  assert.equal(transfer({}).ttl, undefined)
  for (const ttl of [-1, 0x100000000, 1.5, '99', null]) assert.equal(transfer({ ttl }).ttl, undefined)
})
