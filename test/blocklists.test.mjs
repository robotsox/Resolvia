import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'
import { gzipSync } from 'node:zlib'
import { settings } from '../src/settings.mjs'
import { listURL, downloadList, listLimits } from '../src/blocklists.mjs'
import { cluster } from '../src/cluster.mjs'
import { resolver } from '../src/resolver.mjs'
import { makeQuery } from '../src/wire.mjs'

const url = 'https://example.org/list'
const add = { action: 'add', url, name: 'Test' }
function dir(t) {
  const folder = mkdtempSync(join(tmpdir(), 'resolvia-list-'))
  t.after(() => rmSync(folder, { force: true, recursive: true }))
  return folder
}
function stream(chunks, headers = {}) {
  return async (_, options) => {
    const source = Readable.from(chunks)
    source.headers = headers
    await options.consume(source)
  }
}

test('Große Liste über 12 MiB und 500.000 Domains importieren und im Cluster übernehmen', async (t) => {
  function* chunks() {
    for (let block = 0; block < 501; block++) {
      let text = ''
      for (let i = 0; i < 1000; i++) text += '||listed-entry-' + (block * 1000 + i) + '.example.test^\n'
      yield Buffer.from(text)
    }
  }
  const main = settings(dir(t), false, stream(chunks()))
  await main.update(add)
  assert.equal(main.count, 501000)
  const primary = cluster(
    { NODE_NAME: 'one', PUBLIC_ORIGIN: 'https://one.example.org', CLUSTER_TOKEN: 'x'.repeat(43) },
    main,
    resolver(main),
  )
  const snapshot = primary.snapshot('two', '')
  assert(snapshot.length > 12 * 1024 * 1024)
  const replica = settings(dir(t), false, undefined, true)
  replica.install(JSON.parse(snapshot))
  assert.equal(replica.count, 501000)
  assert(replica.blocked('abc.listed-entry-500999.example.test'))
})

test('HaGeZi Pro nur beim alten exakten Link migrieren und doppelte Abos vermeiden', async (t) => {
  const old = 'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/domains/pro.txt'
  const current = old.replace('domains/pro.txt', 'wildcard/pro-onlydomains.txt')
  assert.equal(listURL(old + '?v=1').href, old + '?v=1')
  assert.throws(() => listURL('https://localhost:9000/list'))
  const cfg = settings(dir(t), false, async (target) => {
    assert.equal(target.href, current)
    return { data: Buffer.from('abc.test\n') }
  })
  await cfg.update({ ...add, url: old })
  assert.equal(cfg.value.lists[0].url, current)
  await assert.rejects(cfg.update({ ...add, url: current }), /bereits vorhanden/)
})

test('Blocklisten mit geteilten UTF-8-Zeichen, komprimierten Daten und wörtlichen DNS-Namen', async (t) => {
  const text = '! comment\r\n||Bücher.at^\n0.0.0.0 abc.test def.test\nABC.test\n||xn--.example.test^'
  const chunks = [...Buffer.from(text)].map((byte) => Buffer.from([byte]))
  for (const download of [stream(chunks), stream([gzipSync(text)], { 'content-encoding': 'gzip' })]) {
    const cfg = settings(dir(t), false, download)
    await cfg.update(add)
    assert.equal(cfg.count, 4)
    assert(cfg.blocked('xn--bcher-kva.at'))
    const packet = makeQuery('abcd.example.test')
    packet.write('xn--', 13)
    assert.equal((await resolver(cfg).answer(packet, 'DoH')).event.kind, 'blocked')
  }
})

test('Abbruch bei zu großen, defekten und leeren Listen erhält den letzten Stand', async (t) => {
  const folder = dir(t)
  let source = stream([Buffer.from('original.test')])
  const cfg = settings(folder, false, (...args) => source(...args))
  await cfg.update(add)
  const refresh = { action: 'refresh', id: cfg.value.lists[0].id }
  const max = listLimits.mib * 1024 * 1024
  for (const [download, message] of [
    [stream([], { 'content-length': String(max + 1) }), /64 MiB/],
    [stream([Buffer.from('new.test\n'), Buffer.alloc(max)]), /64 MiB/],
    [stream([gzipSync('new.test').subarray(0, -4)], { 'content-encoding': 'gzip' }), /Abruf fehlgeschlagen/],
    [stream([Buffer.from('  '), Buffer.from('<html>\nexample.org')]), /HTML/],
    [stream([]), /Keine gültigen Domains/],
  ]) {
    source = download
    await assert.rejects(cfg.update(refresh), message)
    assert(cfg.blocked('original.test'))
    assert(!cfg.blocked('new.test'))
    assert(settings(folder).blocked('original.test'))
  }
  const data = Buffer.from('a.test\nb.test\n')
  await assert.rejects(downloadList(stream([data]), new URL(url), 1, 1000), /Einträge/)
  await assert.rejects(downloadList(stream([data]), new URL(url), 1000, 1), /MiB/)
})

test('Zeitplan pro Liste, manueller Betrieb, Fehlerpause und gespeichertes Intervall', async (t) => {
  const folder = dir(t)
  let calls = 0,
    fail = false
  const get = async () => {
    calls++
    if (fail) throw Error('offline')
    return { data: Buffer.from('abc.test\n') }
  }
  const cfg = settings(folder, false, get)
  await cfg.update(add)
  const [{ id, updated, refreshHours }] = cfg.value.lists
  assert.equal(refreshHours, 24)
  const hour = 3600000
  await cfg.refreshDue(updated + hour * 24 - 1)
  assert.equal(calls, 1)
  const change = (refreshHours) => cfg.update({ action: 'listInterval', id, refreshHours })
  for (const value of [-1, 721, 0.5, '1', null]) await assert.rejects(change(value))
  await change(0)
  await cfg.refreshDue(updated + hour * 999)
  assert.equal(calls, 1)
  await cfg.update({ action: 'refresh', id })
  assert.equal(calls, 2)
  await change(2)
  const next = settings(folder, false, get)
  const due = next.value.lists[0].updated + 2 * hour
  await next.refreshDue(due - 1)
  assert.equal(calls, 2)
  fail = true
  await next.refreshDue(due)
  assert(next.blocked('abc.test'))
  const retry = next.value.lists[0].retryAt
  await next.refreshDue(retry - 1)
  assert.equal(calls, 3)
  fail = false
  await next.refreshDue(retry)
  assert.equal(calls, 4)
  assert.equal(next.value.lists[0].error, null)
  await next.update({ action: 'toggle', id })
  await next.refreshDue(due + 99 * hour)
  assert.equal(calls, 4)
})
