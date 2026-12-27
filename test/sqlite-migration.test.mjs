import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { settings } from '../src/settings.mjs'
import { restoredSettings } from '../src/ha.mjs'
import { storage } from '../src/storage.mjs'
import { historyStore, interval } from '../src/history.mjs'
import { queryLog } from '../src/query-log.mjs'
import { resolver } from '../src/resolver.mjs'
import { makeQuery, localReply, inspectReply, parseQuery } from '../src/wire.mjs'
import { cacheKey } from '../src/cache-policy.mjs'
import { saveLists } from '../src/list-store.mjs'
import { legacyCleanup } from '../src/legacy-cleanup.mjs'
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-sql-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function snapshot(id, name) {
  const value = settings(null).exportData()
  value.config.lists = [{ id, name: 'Beispiel', enabled: true, count: 1, url: 'https://example.test/ads' }]
  value.entries = { [id]: [name] }
  return value
}
function write(path, value) {
  writeFileSync(path, JSON.stringify(value))
}
function database(path, sql) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    return db.prepare(sql).all()
  } finally {
    db.close()
  }
}
test('Archiv übernimmt Zähler und Ranglisten einmalig und entfernt nur geprüfte Altdateien', async (t) => {
  const dir = folder(t),
    base = join(dir, 'statistics')
  mkdirSync(base)
  const now = Date.now(),
    slot = Math.floor(now / interval),
    minute = Math.floor(now / 60000)
  const header = storage(base, undefined, 'statistics')
  header.save({ version: 1, history: [[slot, 3, 1]], minutes: [[minute, 3]] })
  storage(base, undefined, 'clients-' + slot, 'statistics').save({
    key: slot,
    kind: 'clients',
    values: [['0privat', 3]],
  })
  const custom = join(base, 'clients-eigen.enc')
  write(custom, 'privat')
  const cfg = settings(dir)
  for (let i = 0; i < 2; i++) {
    const h = historyStore(cfg, dir, () => now)
    assert.equal(h.summary().daily[0].total, 3)
    assert.equal(h.minutes.get(minute), 3)
    assert.equal(h.rankings.get(slot).clients.get('0privat'), 3)
    assert(!existsSync(join(base, 'statistics.enc')))
    assert(!existsSync(join(base, 'statistics.key')))
    assert(!existsSync(join(base, 'clients-' + slot + '.enc')))
    assert(existsSync(custom))
    h.close()
  }
  assert(!readFileSync(join(base, 'archive.sqlite')).includes('privat'))
})
test('Abgebrochene Archivmigration behält Original und Schlüssel für den nächsten Start', (t) => {
  const dir = folder(t),
    base = join(dir, 'statistics')
  mkdirSync(base)
  const slot = Math.floor(Date.now() / interval)
  const header = storage(base, undefined, 'statistics')
  header.save({ version: 1, history: [[slot, 2]], minutes: [] })
  const file = join(base, 'domains-' + slot + '.enc')
  writeFileSync(file, 'defekt')
  const cfg = settings(dir)
  const broken = historyStore(cfg, dir)
  assert(broken.summary().storageError)
  assert(
    existsSync(file) && existsSync(join(base, 'statistics.enc')) && existsSync(join(base, 'statistics.key')),
  )
  storage(base, undefined, 'domains-' + slot, 'statistics').save({
    key: slot,
    kind: 'domains',
    values: [['test.example', 2]],
  })
  const next = historyStore(cfg, dir)
  assert.equal(next.summary().daily[0].total, 2)
  next.close()
  assert(!existsSync(file))
})
test('Bereinigung nach einem Neustart schützt ersetzte Dateien und den zugehörigen Schlüssel', (t) => {
  const dir = folder(t)
  const file = join(dir, 'responses.enc')
  const key = join(dir, 'responses.key')
  const path = join(dir, 'journal.sqlite')
  storage(dir, undefined, 'responses').save({ version: 1 })
  const original = readFileSync(file)
  const before = new DatabaseSync(path)
  legacyCleanup(before, dir, 'responses').register()
  before.close()
  writeFileSync(file, 'ersetzt')
  const after = new DatabaseSync(path)
  const cleanup = legacyCleanup(after, dir, 'responses')
  cleanup.finish()
  assert.equal(readFileSync(file, 'utf8'), 'ersetzt')
  assert(existsSync(key))
  writeFileSync(file, original)
  cleanup.finish()
  assert(!existsSync(file))
  assert(!existsSync(key))
  after.close()
})
test('Listen bleiben bei fehlgeschlagenem Versionswechsel, Replikation und Austritt getrennt', (t) => {
  const dir = folder(t),
    id = randomUUID(),
    legacy = join(dir, id + '.json')
  const original = snapshot(id, 'lokal.test')
  write(join(dir, 'config.json'), original.config)
  write(legacy, original.entries[id])
  const unknown = join(dir, randomUUID() + '.json')
  write(unknown, ['privat.test'])
  const cfg = settings(dir)
  assert(cfg.blocked('lokal.test'))
  assert(!existsSync(legacy))
  assert(existsSync(unknown))
  assert.throws(() =>
    saveLists(dir, 'local', { [id]: ['defekt.test'] }, () => {
      throw Error('Fehler')
    }),
  )
  assert(settings(dir).blocked('lokal.test'))
  const other = snapshot(id, 'replica.test')
  write(join(dir, 'replica.json'), other)
  const remote = settings(dir, false, undefined, true)
  assert(remote.blocked('replica.test'))
  assert(!readFileSync(join(dir, 'replica.json'), 'utf8').includes('replica.test'))
  assert(remote.restoreLocal(() => {}))
  assert(remote.blocked('lokal.test'))
  assert(!remote.blocked('replica.test'))
  assert.equal(database(join(dir, 'blocklists.sqlite'), 'SELECT * FROM versions').length, 1)
  assert.equal(database(join(dir, 'blocklists.sqlite'), 'SELECT * FROM chunks').length, 1)
})
test('Quorum liest bestehende Listen nach einer Migration und einem weiteren Neustart', (t) => {
  const dir = folder(t),
    id = 'a'.repeat(43),
    name = 'node'
  storage(dir, undefined, 'quorum').save({ name, commit: { id } })
  const old = storage(dir, undefined, 'quorum-' + id, 'quorum')
  old.save({ snapshot: snapshot(randomUUID(), 'cluster.test') })
  for (let i = 0; i < 2; i++) {
    assert(restoredSettings({ DATA_DIR: dir }, { saved: { name } }).blocked('cluster.test'))
    assert(!old.load().snapshot.entries)
    assert(old.load().snapshot.listRefs)
  }
})
function answer(p) {
  const data = Buffer.concat([
    localReply(p, parseQuery(p), 0),
    Buffer.from('c00c0001000100000258000401020304', 'hex'),
  ])
  data.writeUInt16BE(1, 6)
  return data
}
test('Cache übernimmt Restlaufzeit und ändert beim Speichern nur betroffene Zeilen', async (t) => {
  const dir = folder(t),
    base = join(dir, 'cache'),
    cfg = settings(dir)
  mkdirSync(base)
  const saved = Date.now() - 1000
  const rows = ['alt.test', 'neu.test'].map((name) => {
    const p = makeQuery(name)
    return [cacheKey(p, parseQuery(p)), answer(p).toString('base64'), 30000, 'ns.test', 1]
  })
  storage(base, undefined, 'part-0', 'responses').save({ index: 0, saved, rows })
  storage(base, undefined, 'responses').save({
    version: 1,
    saved,
    parts: 1,
    policy: JSON.stringify(cfg.value.upstreams),
  })
  const open = () =>
    resolver(cfg, async (_, p, q) => ({ data: answer(p), ...inspectReply(answer(p), q) }), undefined, dir)
  const records = () =>
    database(join(base, 'answers.sqlite'), 'SELECT hex(data) AS bytes FROM answers').map((r) => r.bytes)
  const dns = open()
  assert.equal(dns.snapshot().cacheSize, 2)
  assert(!readdirSync(base).some((n) => n.endsWith('.enc') || n === 'responses.key'))
  const before = records()
  const p = makeQuery('alt.test')
  const result = await dns.answer(p, 'DoH')
  assert.equal(result.event.kind, 'cached')
  assert(inspectReply(result.data, parseQuery(p)).ttl <= 569)
  dns.checkpoint(false)
  assert.equal(records().filter((v) => before.includes(v)).length, 1)
  dns.clearCache('alt.test')
  assert.equal(records().length, 1)
  dns.closeQueries()
  const next = open()
  assert.equal(next.inspect({ action: 'inspect' }).entries[0].name, 'neu.test')
  next.closeQueries()
})
test('Domainindex berücksichtigt neue Stapel, Filter, Löschung und gleichnamige DoH-Pfade', async (t) => {
  const dir = folder(t),
    log = queryLog(settings(dir), dir)
  t.after(() => log.close())
  const domain = 'ziel.example'
  const event = { client: 'test', domain, time: Date.now(), status: 'NOERROR', kind: 'cached', ms: 3 }
  for (let i = 0; i < 800; i++)
    log.add({ ...event, domain: i % 2 ? domain : 'andere.test', publicName: i % 4 === 1 })
  const find = (outcome) => log.relations({ field: 'domain', name: domain, range: 'log', outcome })
  assert.equal((await find()).rows.length, 2)
  for (let i = 0; i < 300 && log.status().domainBatchesPending; i++) await delay(20)
  assert.equal(log.status().domainBatchesPending, 0)
  const path = join(dir, 'statistics', 'queries.sqlite')
  assert(database(path, 'SELECT * FROM domain_refs').length > 0)
  log.add({ ...event, kind: 'blocked' })
  assert.equal((await find('blocked')).rows[0].total, 1)
  assert.equal((await find('allowed')).rows[0].total, 200)
  await log.eraseClient({ name: 'test', alias: false })
  const data = await find()
  assert.equal(data.rows.length, 1)
  assert(data.rows[0].alias)
  assert.equal(data.rows[0].total, 200)
  log.clear()
  assert.deepEqual(database(path, 'SELECT * FROM domain_refs'), [])
  assert.deepEqual((await find()).rows, [])
})
