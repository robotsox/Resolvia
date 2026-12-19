import { bounds, parsePeriod, grid } from '../src/period.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { settings } from '../src/settings.mjs'
import { statistics, report } from '../src/statistics.mjs'
import { resolver } from '../src/resolver.mjs'
import { makeQuery, localReply } from '../src/wire.mjs'

const hour = 3600000
function clock(t) {
  let time = Date.UTC(2026, 6, 7, 0)
  t.mock.method(Date, 'now', () => time)
  return (hours) => {
    time += hours * hour
  }
}
const exchange = async (_, p, q) => ({
  data: localReply(p, q, 0),
  code: 0,
  aliases: [],
  addresses: [],
  ttl: 0,
})

test('Die Zeitwahl trennt Ranglisten, Beziehungen, Antwortzeiten und Minuten im Cluster', async (t) => {
  const advance = clock(t)
  const cfg = settings(null)
  await cfg.update({ action: 'rules', allow: '', deny: 'ads.example' })
  const dns = resolver(cfg, exchange)
  t.after(() => dns.closePool())
  const main = statistics(
    { state: () => ({ name: 'one', role: 'primary', peers: [{ name: 'two' }] }) },
    dns,
    cfg,
  )
  const secondary = statistics(
    {
      state: () => ({ name: 'two', role: 'replica' }),
      stats: async (json, view, detailed) => main.receive('two', structuredClone(json), view, detailed),
    },
    dns,
    cfg,
  )
  await dns.answer(makeQuery('old.example'), 'UDP', 'laptop')
  advance(6)
  await dns.answer(makeQuery('middle.example'), 'UDP', 'laptop')
  advance(2)
  await dns.answer(makeQuery('ads.example'), 'UDP', 'laptop')
  await secondary.publish()
  for (const [period, expected] of [
    [4, 1],
    [24, 2],
    [96, 3],
  ]) {
    const snap = dns.snapshot(500, 6, true, period)
    assert.equal(snap.log.length, expected)
    assert.equal(snap.upstreamTimings[0].samples, expected - 1)
    assert.equal((await dns.relations({ field: 'client', name: 'laptop', period })).rows.length, expected)
    for (const node of [main, secondary]) {
      const { data, rows, missing } = await node.view('*', true, period)
      assert.deepEqual(missing, [])
      assert.deepEqual(
        rows.map((r) => r.total),
        [expected, expected],
      )
      assert.deepEqual(data.leaders[0], [['laptop', expected * 2]])
      assert.equal(data.details[0][0][0], expected * 2)
      assert.equal(data.domainRanks[0].length, expected - 1)
      assert.equal(data.domainRanks[1][0][1], 2)
      assert.equal(
        data.minuteTotals.slice(-period * 15).reduce((a, b) => a + b, 0),
        expected * 2,
      )
      assert.equal((await node.view('two', false, period)).data.leaders[0][0][1], expected)
    }
  }
  await assert.rejects(dns.relations({ field: 'client', name: 'laptop', period: 10 }))
  const legacy = { ...dns.snapshot(), cacheLimit: 10 }
  delete legacy.minuteTotals
  main.receive('two', legacy)
  assert.deepEqual((await main.view('*', false, 4)).missing, ['two'])
  assert.deepEqual((await main.view('*')).missing, [])
  assert.throws(() => report({ ...legacy, minuteTotals: [-1] }))
})

test('Minutenwerte bleiben nach dem Neustart verfügbar und respektieren die Aufbewahrung', async (t) => {
  const advance = clock(t)
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-period-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cfg = settings(dir)
  function start() {
    const dns = resolver(cfg, exchange, undefined, dir)
    t.after(() => {
      dns.closePool()
      dns.closeQueries()
    })
    return dns
  }
  const first = start()
  await first.answer(makeQuery('old.example'), 'UDP', 'client')
  first.checkpoint()
  first.closeQueries()
  advance(7)
  const next = start()
  const counts = next.snapshot().minuteTotals
  assert.equal(counts.length, 1440)
  assert.equal(counts.at(-422), null)
  assert.equal(counts.at(-421), 1)
  assert.equal(counts.at(-420), 0)
  await cfg.update({ action: 'retention', retentionHours: 1, domainHours: 1, clientHours: 1 })
  next.checkpoint()
  assert.equal(next.snapshot().minuteTotals.at(-421), null)
  assert.equal(next.snapshot().minuteTotals.at(-61), null)
})

test('7 und 30 Tage sowie eigene Zeiträume verwenden das Archiv nach Neustart', async (t) => {
  const advance = clock(t)
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-dates-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cfg = settings(dir)
  const retention = {
    action: 'retention',
    retentionHours: 720,
    clientHours: 720,
    domainHours: 720,
    queryHours: 720,
  }
  await cfg.update(retention)
  await cfg.update({ action: 'rules', allow: '', deny: 'ads.example' })
  const start = () => {
    const dns = resolver(cfg, exchange, undefined, dir)
    t.after(() => {
      dns.closePool()
      dns.closeQueries()
    })
    return dns
  }
  let dns = start()
  const day = Date.now()
  await dns.answer(makeQuery('first.example'), 'UDP', 'laptop')
  advance(23.75)
  await dns.answer(makeQuery('ads.example'), 'UDP', 'laptop')
  dns.checkpoint()
  advance(0.25)
  await dns.answer(makeQuery('second.example'), 'UDP', 'phone')
  dns.checkpoint()
  dns.closeQueries()
  advance(8 * 24)
  dns = start()
  await dns.answer(makeQuery('today.example'), 'UDP', 'laptop')
  const sum = (data) => data.series.reduce((n, p) => n + p.total, 0)
  assert.equal(sum(await dns.archive(bounds(672))), 1)
  assert.equal(sum(await dns.archive(bounds(2880))), 4)
  const period = { from: day, to: day + 24 * hour }
  const data = await dns.archive(period, 501, 6)
  assert.equal(sum(data), 2)
  assert.equal(data.series.length, 96)
  assert.equal(data.series.at(-1).blocked, 1)
  assert.deepEqual(data.leaders[0], [['laptop', 2]])
  assert.equal(data.details[0][0][1], 1)
  assert.equal(data.domainRanks[0][0][0], 'first.example')
  assert.equal(data.domainRanks[1][0][0], 'ads.example')
  assert.deepEqual(
    data.log.map((r) => r.domain),
    ['ads.example', 'first.example'],
  )
  assert.deepEqual(
    (await dns.relations({ field: 'client', name: 'laptop', period })).rows.map((r) => r.name),
    ['ads.example', 'first.example'],
  )
  await cfg.update({ ...retention, domainHours: 24 })
  dns.checkpoint()
  const pruned = await dns.archive(period, 501, 6)
  assert.deepEqual(pruned.leaders[2], [])
  assert.deepEqual(pruned.log, [])
  assert.equal(sum(pruned), 2)
  dns.clearLog()
  assert.deepEqual((await dns.archive(period)).leaders[0], [])
})

test('Archivberichte werden für Master und Replikate pro Host und Cluster abgegrenzt', async (t) => {
  const advance = clock(t)
  const cfg = settings(null)
  await cfg.update({
    action: 'retention',
    retentionHours: 720,
    clientHours: 720,
    domainHours: 720,
    queryHours: 720,
  })
  const dns = resolver(cfg, exchange)
  t.after(() => dns.closePool())
  const main = statistics(
    { state: () => ({ name: 'one', role: 'primary', peers: [{ name: 'two' }, { name: 'old' }] }) },
    dns,
    cfg,
  )
  const secondary = statistics(
    {
      state: () => ({ name: 'two', role: 'replica' }),
      stats: async (json, view, detailed, operation) => {
        const data = structuredClone(json)
        if (operation === 'history') return main.historical(view, detailed, data.period, 'two', data.data)
        if (operation === 'result') return main.deliver('two', data)
        if (operation === 'poll') return { jobs: main.tasks('two') }
        return main.receive('two', data, view, detailed)
      },
    },
    dns,
    cfg,
  )
  t.after(() => secondary.reset())
  await dns.answer(makeQuery('first.example'), 'UDP', 'client')
  const period = { from: Date.now(), to: Date.now() + hour }
  advance(2)
  await dns.answer(makeQuery('late.example'), 'UDP', 'other')
  await secondary.publish()
  main.receive('old', { ...dns.snapshot(), cacheLimit: 10 })
  for (const node of [main, secondary]) {
    const pending = node.view('*', true, period)
    if (node === main) await secondary.publish()
    const { data, rows, missing } = await pending
    assert.deepEqual(missing, ['old'])
    assert.equal(rows.length, 2)
    assert.equal(data.series[0].total, 2)
    assert.equal(data.upstreamTimings[0].samples, 1)
    assert.deepEqual(data.leaders[0], [['client', 2]])
    assert.equal(data.details[0][0][0], 2)
    assert.equal(data.domainRanks[0][0][1], 2)
    assert.equal((await node.view('one', false, 672)).data.leaders[0].length, 2)
  }
  const lookup = main.lookup({ view: '*', period, field: 'client', name: 'client' })
  await secondary.publish()
  assert.equal((await lookup).rows[0].total, 2)
})

test('Zeitauswahl validiert Grenzen und zerlegt Zeiträume auch an angebrochenen Tagen lückenlos', (t) => {
  clock(t)
  const now = Date.now()
  for (const n of [672, 2880]) {
    const range = parsePeriod(new URLSearchParams('period=' + n))
    assert.equal(range.to - range.from, n * 900000)
    assert.equal(range.to, now + 900000)
    const series = grid(range)
    assert.equal(series[0].time, range.from)
    assert.equal(series.at(-1).until, range.to)
    assert(series.length <= 169)
    series.slice(1).forEach((p, i) => assert.equal(p.time, series[i].until))
  }
  const from = now - 24 * hour
  assert.deepEqual(parsePeriod(new URLSearchParams('period=custom&from=' + from + '&to=' + now)), {
    from,
    to: now,
  })
  for (const invalid of [
    { from, to: from },
    { from: now, to: from },
    { from: from + 1, to: now },
    { from, to: now + hour },
    { from: now - 2161 * hour, to: now },
  ]) {
    assert.throws(() => bounds(invalid))
  }
  for (const query of ['period=10', 'period=custom', 'period=4&from=1', 'period=custom&from=no&to=0']) {
    assert.throws(() => parsePeriod(new URLSearchParams(query)))
  }
})

test('Upstream-Verläufe bleiben pro Knoten getrennt und enthalten nur Zeit und Dauer im Zeitfenster', async (t) => {
  const advance = clock(t)
  const cfg = settings(null)
  await cfg.update({ action: 'upstreams', upstreams: ['https://dns.example/private?token=hidden'] })
  const dns = resolver(cfg, exchange)
  t.after(() => dns.closePool())
  const main = statistics(
    { state: () => ({ name: 'one', role: 'primary', peers: [{ name: 'two' }, { name: 'old' }] }) },
    dns,
    cfg,
  )
  const replica = statistics(
    {
      state: () => ({ name: 'two', role: 'replica' }),
      stats: async (json, view, detailed) => main.receive('two', structuredClone(json), view, detailed),
    },
    dns,
    cfg,
  )
  const start = Date.now()
  await dns.answer(makeQuery('first.test'), 'UDP')
  advance(2)
  await dns.answer(makeQuery('second.test'), 'UDP')
  const old = { ...dns.snapshot(), cacheLimit: 10 }
  old.upstreamTimings = [{ server: 'https://dns.example', checked: true, ms: 7, result: 'NOERROR' }]
  main.receive('old', old)
  await replica.publish()
  for (const host of [main, replica]) {
    const { data } = await host.view('*')
    const rows = data.upstreamTimings
    assert.deepEqual(
      rows.map((r) => r.node),
      ['one', 'two', 'old'],
    )
    assert.equal(rows[2].trace, undefined)
    assert.equal(rows[2].checked, true)
    for (const row of rows.slice(0, 2)) {
      assert.equal(row.server, 'https://dns.example')
      assert.equal(row.checked, start + 2 * hour)
      assert.deepEqual(
        row.trace.map((p) => p[0]),
        [start, start + 2 * hour],
      )
      assert.equal(row.trace[1][1], row.ms)
    }
    const short = await host.view('two', false, 4)
    assert.deepEqual(
      short.data.upstreamTimings[0].trace.map((p) => p[0]),
      [start + 2 * hour],
    )
  }
  const historical = await dns.archive({ from: start, to: start + hour })
  assert.equal(historical.upstreamTimings[0].checked, start)
  assert.equal(historical.upstreamTimings[0].trace.length, 1)
  const timing = { ...dns.snapshot().upstreamTimings[0] }
  const bad = (trace) => report({ ...old, upstreamTimings: [{ ...timing, trace }] })
  for (const trace of [
    [[start, 3]],
    [
      [start, 3],
      [start, -1],
    ],
    [
      [start, 3],
      [start - 1, 4],
    ],
    [
      [start, 3],
      [start, 5, 'secret'],
    ],
    Array(51).fill([start, 4]),
  ])
    assert.throws(() => bad(trace))
  assert(!JSON.stringify(report({ ...old, upstreamTimings: [timing] })).includes('hidden'))
})
