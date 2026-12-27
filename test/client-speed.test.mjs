import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { queryLog } from '../src/query-log.mjs'
import { writeBatch } from '../src/log-writer.mjs'
import { interval } from '../src/period.mjs'
import { relationBroker, relationRows } from '../src/relations.mjs'
import { web } from '../src/web.mjs'
import { settings } from '../src/settings.mjs'
import { statistics } from '../src/statistics.mjs'
import { resolver } from '../src/resolver.mjs'
import { makeQuery, localReply } from '../src/wire.mjs'

const end = (Math.floor(Date.now() / interval) + 1) * interval
const filter = {
  field: 'client',
  name: 'unique-client.example',
  alias: false,
  clientStats: true,
  period: { from: end - 96 * interval, to: end },
}
const event = {
  client: filter.name,
  domain: 'secret.test',
  kind: 'forward',
  protocol: 'DoH',
  source: 'ns.test',
  type: 'A',
  ms: 4,
  status: 'NOERROR',
  time: end - interval,
}
const count = (data) => data.stats.series.reduce((s, p) => s + p.total, 0)

test('Clientindex übernimmt ältere Daten, trennt Pfade und beachtet Fristen, Löschung und Neustart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-index-'))
  const folder = join(dir, 'statistics')
  mkdirSync(folder)
  const key = randomBytes(32)
  writeFileSync(join(folder, 'queries.key'), key)
  const db = new DatabaseSync(join(folder, 'queries.sqlite'))
  db.exec(
    'CREATE TABLE batches(id INTEGER PRIMARY KEY,first INTEGER NOT NULL,last INTEGER NOT NULL,data BLOB NOT NULL)',
  )
  const insert = db.prepare('INSERT INTO batches VALUES(?,?,?,?)')
  const reference = relationRows(filter, end - 192 * interval)
  for (let n = 0; n < 40; n++) {
    const rows = Array.from({ length: 128 }, (_, j) => {
      const seq = n * 128 + j + 1
      const row = {
        ...event,
        seq,
        domain: 'secret' + (seq % 700) + '.test',
        time: event.time - (seq % 90) * interval,
        publicName: seq % 5 === 0,
        kind: seq % 3 ? 'cached' : 'blocked',
      }
      reference.record(row, filter)
      return row
    })
    writeBatch(insert, key, rows)
  }
  db.close()
  let now = end
  const config = { value: { logging: true, queryHours: 48, domainHours: 48, clientHours: 48 } }
  let log = queryLog(config, dir, () => now)
  t.after(() => {
    log.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const expected = reference.result()
  assert.equal(count(await log.relations(filter)), count(expected))
  for (let i = 0; i < 500 && log.status().clientPartsPending; i++) await delay(20)
  assert.equal(log.status().clientPartsPending, 0)
  const check = new DatabaseSync(join(folder, 'queries.sqlite'), { readOnly: true })
  const parts = check.prepare('SELECT tag,data FROM client_parts').all()
  assert(parts.length > 90)
  for (const row of parts) {
    assert.equal(row.tag.length, 32)
    assert(!Buffer.from(row.data).includes('secret'))
  }
  check.close()
  log.close()
  log = queryLog(config, dir, () => now)
  const report = await log.relations(filter)
  assert.deepEqual(report.stats, expected.stats)
  assert.equal(report.rows.length, 500)
  assert.equal(report.truncated, true)
  report.stats.series.at(-1).total = 9000
  assert.equal(count(await log.relations(filter)), 4096)
  log.add(event)
  assert.equal(count(await log.relations(filter)), 4097)
  const path = { ...filter, alias: true }
  assert.equal(count(await log.relations(path)), 1024)
  const long = await log.relations({ ...filter, period: { from: end - 672 * interval, to: end } })
  assert.equal(count(long), 4097)
  config.value = { ...config.value, clientHours: 1 }
  now += interval / 2
  const partial = await log.relations(filter)
  assert(partial.stats.partial)
  assert.equal(count(partial), 1 + expected.stats.series.slice(-3).reduce((s, p) => s + p.total, 0))
  log.checkpoint()
  const race = log.relations(filter)
  const erased = log.eraseClient(filter)
  await assert.rejects(race, /geändert/)
  await erased
  assert.equal(count(await log.relations(filter)), 0)
  assert(count(await log.relations(path)) > 0)
  log.close()
  log = queryLog(config, dir, () => now)
  assert.equal(count(await log.relations(filter)), 0)
  log.clear()
  assert.equal(count(await log.relations(path)), 0)
})

test(
  'Statistikkanal liefert sofort einen Zwischenstand und schließt bei Clusterwechsel',
  { timeout: 5000 },
  async (t) => {
    const cfg = settings(null)
    const reply = async (_, p, q) => ({ data: localReply(p, q, 0), code: 0, aliases: [] })
    const a = resolver(cfg, reply),
      b = resolver(cfg, reply)
    const master = statistics(
      { state: () => ({ name: 'one', role: 'primary', peers: [{ name: 'two' }] }) },
      a,
      cfg,
    )
    const exchange = async (data, v, d, op) =>
      op === 'result' ? master.deliver('two', data) : master.receive('two', data, v, d)
    let disconnected = false
    exchange.stream = (signal, onJobs) =>
      new Promise((resolve) => {
        const stop = master.subscribe('two', () => onJobs(master.tasks('two', true)), resolve)
        signal.addEventListener('abort', () => {
          disconnected = true
          stop()
        })
      })
    const replica = statistics({ state: () => ({ name: 'two', role: 'replica' }), stats: exchange }, b, cfg)
    t.after(() => {
      replica.reset()
      master.reset()
      a.closePool()
      b.closePool()
    })
    await a.answer(makeQuery('a.test'), 'DoH', filter.name)
    await b.answer(makeQuery('b.test'), 'DoH', filter.name)
    await replica.publish()
    const parts = []
    const result = await master.lookup({ ...filter, period: 4, view: '*' }, (part) =>
      parts.push(structuredClone(part)),
    )
    assert.equal(parts.length, 1)
    assert.equal(count(parts[0]), 1)
    assert.equal(parts[0].pending.length, 1)
    assert.equal(count(result), 2)
    assert.deepEqual(result.missing, [])
    replica.reset()
    assert(disconnected)
  },
)

test('Nach Verbindungsabbruch nimmt der Bericht den offenen Leseauftrag wieder auf', async (t) => {
  const broker = relationBroker(
    { state: () => ({ name: 'a' }) },
    {},
    () => ['a', 'b'],
    () => true,
  )
  t.after(() => broker.stop())
  let jobs
  const stop = broker.subscribe(
    'b',
    () => {
      jobs = broker.tasks('b', true, true)
    },
    () => {},
  )
  const job = broker.lookup({ ...filter, view: 'b' })
  assert.equal(jobs.length, 1)
  assert.deepEqual(broker.tasks('b'), [])
  stop()
  assert.deepEqual(broker.tasks('b'), jobs)
  broker.deliver('b', { id: jobs[0].id, data: relationRows(filter, 0).result() })
  assert.deepEqual((await job).missing, [])
})

test('Admin-API streamt Teilberichte nur mit Sitzung und auf ausdrücklichen Wunsch', async (t) => {
  const password = randomBytes(20).toString('hex')
  const stats = {
    lookup: async (_, progress) => {
      progress?.({ pending: ['b'] })
      return { missing: [], rows: [] }
    },
  }
  const server = createServer(
    web({
      password,
      settings: settings(null),
      token: randomBytes(32).toString('hex'),
      origin: 'http://127.0.0.1',
      cluster: {},
      stats,
    }),
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const headers = { 'x-resolvia': '1' }
  const post = (path, input) =>
    fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
    })
  const body = { ...filter, view: '*', progress: true }
  assert.equal((await post('relations', body)).status, 401)
  const auth = await post('login', { password })
  headers.cookie = auth.headers.get('set-cookie').split(';')[0]
  const streamed = await post('relations', body)
  assert.equal(streamed.headers.get('content-type'), 'application/x-ndjson')
  assert.deepEqual(
    (await streamed.text())
      .trim()
      .split('\n')
      .map((s) => JSON.parse(s)),
    [{ pending: ['b'] }, { missing: [], rows: [], clientNames: {} }],
  )
  assert.deepEqual(await (await post('relations', { ...body, progress: false })).json(), {
    missing: [],
    rows: [],
    clientNames: {},
  })
})
