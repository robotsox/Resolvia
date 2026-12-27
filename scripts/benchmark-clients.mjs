import { queryLog } from '../src/query-log.mjs'
import { relationBroker } from '../src/relations.mjs'
import { statsTransport } from '../src/stat-channel.mjs'
import { httpsData } from '../src/upstream.mjs'
import { web } from '../src/web.mjs'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:https'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const names = ['a', 'b', 'c']
const dir = mkdtempSync(join(tmpdir(), 'resolvia-client-'))
const cfg = { value: { logging: true, clientHours: 48, domainHours: 48, queryHours: 48, queryLimit: 250 } }
const now = Date.now(),
  end = (Math.floor(now / 900000) + 1) * 900000
const logs = names.map((name) => queryLog(cfg, join(dir, name)))
const token = randomBytes(32).toString('hex')
const cluster = {
  state: () => ({ name: 'a' }),
  leader: true,
  authorize: (n, b) => names.slice(1).includes(n) && b === 'Bearer ' + token,
}
const primary = relationBroker(
  cluster,
  logs[0],
  () => names,
  () => true,
)
const actors = [],
  connected = new Set()
let server
async function ready(predicate) {
  const start = performance.now()
  while (!predicate()) {
    if (performance.now() - start > 30000) throw Error('Zeitlimit überschritten.')
    await delay(20)
  }
}
try {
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
      'subjectAltName=IP:127.0.0.1',
    ],
    { stdio: 'ignore' },
  )
  const ca = readFileSync(cert)
  server = createServer({ cert: ca, key: readFileSync(key) })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'https://127.0.0.1:' + server.address().port
  server.on(
    'request',
    web({
      cluster,
      settings: cfg,
      origin,
      password: randomBytes(16).toString('hex'),
      token: randomBytes(32).toString('hex'),
      stats: {
        ...primary,
        subscribe(node, ...args) {
          connected.add(node)
          return primary.subscribe(node, ...args)
        },
      },
    }),
  )
  const download = (url, options) => httpsData(url, { ...options, ca })
  for (const [index, name] of names.entries()) {
    if (!index) continue
    const exchange = statsTransport(download, origin, name, token, true)
    const actor = relationBroker({ stats: exchange }, logs[index])
    actors.push(actor)
    actor.connect(exchange)
  }
  await ready(() => connected.size === 2)
  const start = performance.now()
  for (const log of logs) {
    const n = 100000
    for (let i = 0; i < n; i++)
      log.add({
        time: end - 86400000 + Math.floor(((now - end + 86400000) * i) / n),
        client: 'user' + (i % 100),
        domain: 'name' + (i % 2077) + '.test',
        type: 'A',
        kind: 'forward',
        status: 'NOERROR',
        source: 'ns.example',
        protocol: 'DoH',
        ms: i % 19,
      })
    log.flush()
    assert(!log.failed)
  }
  const input = {
    field: 'client',
    name: 'user7',
    clientStats: true,
    period: { from: end - 86400000, to: end },
  }
  async function run(view, period = input.period) {
    let preview
    const t = performance.now()
    const data = await primary.lookup({ ...input, period, view }, () => {
      preview ??= performance.now() - t
    })
    const elapsed = performance.now() - t
    const count = data.stats.series.reduce((s, p) => s + p.total, 0)
    assert.deepEqual(data.missing, [])
    if (period === input.period) assert.equal(count, view === '*' ? 3000 : 1000)
    console.log(
      view,
      (period.to - period.from) / 3600000,
      'h',
      elapsed.toFixed(2),
      'ms',
      count,
      'Anfragen',
      preview === undefined ? '' : 'Zwischenstand nach ' + preview.toFixed(2) + ' ms',
    )
  }
  console.log('Während des Aufbaus')
  await run('*')
  await ready(() =>
    logs.every((log) => log.status().clientPartsPending === 0 && log.status().domainBatchesPending === 0),
  )
  console.log('Import und Index', Math.round(performance.now() - start), 'ms')
  const hour = { from: end - 3600000, to: end }
  for (let i = 0; i < 3; i++) {
    await run('a', hour)
    await run('a')
  }
  for (let i = 0; i < 3; i++) {
    await run('*', hour)
    await run('*')
    await run('*')
  }
} finally {
  for (const broker of actors) broker.stop()
  primary.stop()
  server?.close()
  server?.closeAllConnections()
  for (const log of logs) log.close()
  rmSync(dir, { recursive: true, force: true })
}
