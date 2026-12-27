import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { historyStore, interval } from '../src/history.mjs'
import { queryLog } from '../src/query-log.mjs'
import { resolver } from '../src/resolver.mjs'
import { settings } from '../src/settings.mjs'
import { makeQuery, localReply, inspectReply } from '../src/wire.mjs'
const dir = mkdtempSync(join(tmpdir(), 'resolvia-bench-'))
const cfg = {
  value: { logging: true, clientHours: 2160, domainHours: 2160, retentionHours: 2160, queryHours: 2160 },
}
const end = (Math.floor(Date.now() / interval) + 1) * interval
let now = end - 8640 * interval
async function measure(label, fn) {
  const values = []
  for (let i = 0; i < 3; i++) {
    const t = performance.now()
    await fn(i)
    values.push(Number((performance.now() - t).toFixed(2)))
  }
  console.log(label, values, 'Median', values.sort((a, b) => a - b)[1], 'ms')
}
try {
  let h = historyStore(cfg, dir, () => now)
  for (let i = 0; i < 8640; i++) {
    const row = h.record({ time: now, kind: 'forward', ms: 3 }, true)
    row.clients.set('0client' + (i % 17), 1)
    row.domains.set('example' + (i % 100) + '.test', [1, 0, 0, 0, 30, 0, now, 1, 30, 0, now])
    row.upstreams.set('upstream', 1)
    if (i % 96 === 95) h.checkpoint()
    now += interval
  }
  h.close?.()
  now--
  h = historyStore(cfg, dir, () => now)
  for (const days of [7, 30, 90]) {
    await measure('Dashboard ' + days + ' Tage', async (i) => {
      // Shift the start by a quarter between reads to bypass the report cache.
      const data = await h.archive({ from: end - (days * 96 - i) * interval, to: end })
      assert.equal(
        data.series.reduce((s, p) => s + p.total, 0),
        days * 96 - i,
      )
      assert.equal(data.leaders[1][0][1], days * 96 - i)
    })
  }
  h.close?.()
  const log = queryLog(cfg, dir, () => now)
  for (let i = 0; i < 100000; i++)
    log.add({
      time: end - 86400000 + 864 * i,
      client: 'user' + (i % 100),
      domain: 'name' + (i % 2077) + '.test',
      type: 'A',
      kind: 'forward',
      source: 'ns.test',
      status: 'NOERROR',
      protocol: 'DoH',
      ms: i % 19,
    })
  log.flush()
  const start = performance.now()
  while (log.status().clientPartsPending || log.status().domainBatchesPending) {
    assert(performance.now() - start < 60000)
    await delay(25)
  }
  assert.equal(log.status().clientPartsPending, 0)
  await measure('Domain → Clients', async (i) => {
    const data = await log.relations({
      field: 'domain',
      name: 'name' + i + '.test',
      period: { from: end - 86400000, to: end },
    })
    assert.equal(data.rows.length, 49)
  })
  log.close()
  const cacheDir = join(dir, 'server')
  const config = settings(cacheDir)
  const dns = resolver(
    config,
    async (_, p, q) => {
      const data = Buffer.concat([
        localReply(p, q, 0),
        Buffer.from('c00c0001000100000258000401020304', 'hex'),
      ])
      data.writeUInt16BE(1, 6)
      return { data, ...inspectReply(data, q) }
    },
    undefined,
    cacheDir,
  )
  for (let i = 0; i < 1000; i++) await dns.answer(makeQuery('cache' + i + '.test'), 'DoH')
  dns.checkpoint()
  await measure('Speichern nach einem Cache-Treffer', async (i) => {
    assert.equal((await dns.answer(makeQuery('cache' + i + '.test'), 'DoH')).event.kind, 'cached')
    dns.checkpoint()
  })
  dns.closeQueries()
  dns.closePool()
} finally {
  rmSync(dir, { recursive: true, force: true })
}
