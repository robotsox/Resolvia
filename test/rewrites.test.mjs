import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { inspectReply, makeQuery, parseQuery, localReply } from '../src/wire.mjs'
import { report } from '../src/statistics.mjs'

const rule = (name, value, type = 'A', ttl = 120) => ({
  action: 'rewrite',
  name,
  type,
  value,
  ttl,
  enabled: true,
})
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-rewrite-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
async function ask(dns, name, type = 1, protocol = 'DoH') {
  const packet = makeQuery(name, type)
  const { data, event } = await dns.answer(packet, protocol)
  return { ...inspectReply(data, parseQuery(packet)), event }
}
function addressReply(packet, q) {
  const data = Buffer.concat([
    localReply(packet, q, 0),
    Buffer.from('c00c000100010000003c000401020304', 'hex'),
  ])
  data.writeUInt16BE(1, 6)
  return { data, ...inspectReply(data, q) }
}

test('Lokale DNS-Antworten, IDN, TTL, mehrere Ziele und getrennte Familien ohne Weiterleitung', async (t) => {
  const dir = folder(t)
  const cfg = settings(dir)
  await cfg.update(rule('Bücher.home.arpa.', '10.42.42.53'))
  await cfg.update(rule('bücher.home.arpa', '10.42.42.54'))
  await cfg.update(rule('bücher.home.arpa', 'fdcc:ad94:bacf:61a3::2', 'AAAA', 60))
  let calls = 0
  const dns = resolver(
    settings(dir),
    async () => {
      calls++
    },
    undefined,
    dir,
  )
  const a = await ask(dns, 'BÜCHER.home.arpa')
  assert.deepEqual(a.addresses, ['10.42.42.53', '10.42.42.54'])
  assert.equal(a.ttl, 120)
  const v6 = await ask(dns, 'bücher.home.arpa', 28)
  assert.deepEqual(v6.addresses, ['fdcc:ad94:bacf:61a3:0:0:0:2'])
  assert.equal(v6.ttl, 60)
  const nodata = await ask(dns, 'bücher.home.arpa', 65)
  assert.equal(nodata.code, 0)
  assert.equal(nodata.offsets.length, 0)
  assert.equal(calls, 0)
  const snapshot = dns.snapshot()
  assert.equal(snapshot.cacheSize, 0)
  assert.deepEqual(snapshot.leaders[1], [])
  assert.equal(snapshot.daily[0].rewritten, 3)
  assert.equal(report({ ...snapshot, cacheLimit: 2048 }).daily[0].rewritten, 3)
  dns.checkpoint()
  dns.closeQueries()
  const restored = resolver(settings(dir), undefined, undefined, dir)
  t.after(() => restored.closeQueries())
  assert.equal(restored.snapshot().daily[0].rewritten, 3)
  assert.equal((await restored.queryPage({ kind: 'rewritten' })).rows.length, 3)
})

test('Genauester Name gewinnt, danach längstes Wildcard-Suffix. Pausen und Löschungen werden übernommen', async () => {
  const cfg = settings(null),
    replica = settings(null)
  await cfg.update(rule('*.example.test', '10.0.0.1'))
  await cfg.update(rule('*.lab.example.test', '10.0.0.2'))
  const exact = rule('nas.lab.example.test', '10.0.0.3')
  await cfg.update(exact)
  const dns = resolver(replica)
  const refresh = () => {
    replica.install(structuredClone(cfg.exportData()))
    dns.revalidateCache()
  }
  refresh()
  assert.equal(replica.rewrite('example.test'), undefined)
  assert.equal(replica.rewrite('notexample.test'), undefined)
  assert.deepEqual((await ask(dns, exact.name)).addresses, ['10.0.0.3'])
  assert.deepEqual((await ask(dns, 'a.b.lab.example.test')).addresses, ['10.0.0.2'])
  assert.deepEqual((await ask(dns, 'lab.example.test')).addresses, ['10.0.0.1'])
  const id = cfg.value.rewrites[2].id
  await cfg.update({ ...exact, id, enabled: false })
  refresh()
  assert.deepEqual((await ask(dns, exact.name)).addresses, ['10.0.0.2'])
  await cfg.update({ ...exact, id, value: '10.0.0.4' })
  refresh()
  assert.deepEqual((await ask(dns, exact.name)).addresses, ['10.0.0.4'])
  await cfg.update({ action: 'removeRewrite', id })
  assert.equal(cfg.value.rewrites.length, 2)
  const prior = structuredClone(cfg.exportData())
  delete prior.config.rewrites
  replica.install(prior)
  assert.deepEqual(replica.value.rewrites, [])
})

test('CNAME-Ketten, direkte CNAME-Abfragen und Sperrregeln für Alias und Ziel', async () => {
  const cfg = settings(null)
  const dns = resolver(cfg)
  await cfg.update(rule('one.test', 'two.test', 'CNAME'))
  await cfg.update(rule('two.test', 'three.test', 'CNAME'))
  await cfg.update(rule('three.test', '192.0.2.1', 'A', 12))
  const result = await ask(dns, 'one.test')
  assert.deepEqual(result.addresses, ['192.0.2.1'])
  assert.deepEqual(result.aliases, ['two.test', 'three.test'])
  assert.equal(result.ttl, 12)
  assert.deepEqual((await ask(dns, 'one.test', 5)).aliases, ['two.test'])
  assert.deepEqual((await ask(dns, 'one.test', 28)).addresses, [])
  await cfg.update({ action: 'rules', allow: '', deny: 'two.test' })
  const via = await ask(dns, 'one.test')
  assert.equal(via.event.block.alias, 'two.test')
  assert.equal(via.code, 3)
  await cfg.update({ action: 'rules', allow: '', deny: 'one.test' })
  assert.equal((await ask(dns, 'one.test')).event.kind, 'blocked')
})

test('Externe CNAME-Ziele verwenden den Cache und lassen fremde Antwortdaten weg', async () => {
  const cfg = settings(null)
  await cfg.update(rule('alias.test', 'target.test', 'CNAME'))
  let calls = 0
  const dns = resolver(cfg, async (_, packet, q) => {
    calls++
    const data = Buffer.concat([
      localReply(packet, q, 0),
      Buffer.from('c00c000500010000002d000603777777c00c', 'hex'),
      Buffer.from('03777777c00c000100010000001e000401020304', 'hex'),
      Buffer.from('03626164c00c000100010000001e000409090909', 'hex'),
    ])
    data.writeUInt16BE(3, 6)
    return { data, ...inspectReply(data, q) }
  })
  for (let i = 0; i < 2; i++) {
    const result = await ask(dns, 'alias.test')
    assert.deepEqual(result.aliases, ['target.test', 'www.target.test'])
    assert.deepEqual(result.addresses, ['1.2.3.4'])
    assert.equal(result.ttl, 30)
  }
  assert.equal(calls, 1)
  assert.equal(dns.snapshot().log.length, 2)
  assert.equal(dns.snapshot().daily[0].total, 2)
})

test('Ungültige Regeln und Alias-Schleifen verändern den letzten gültigen Stand nicht', async () => {
  const cfg = settings(null)
  await cfg.update(rule('app.test', 'nas.test', 'CNAME'))
  for (const entry of [
    rule('nas.test', 'app.test', 'CNAME'),
    rule('app.test', '1.2.3.4'),
    rule('*.test', 'local.test', 'CNAME'),
    rule('bad.*.test', '1.2.3.4'),
    rule('ip.test', '127.0.0.1', 'AAAA'),
    rule('v6.test', '::1'),
    rule('ip.test', '127.0.0.1', 'A', -1),
    rule('a.test', 'https://bad.test', 'CNAME'),
    rule('invalid.test', '::1%net', 'AAAA'),
    rule('app.test', 'nas.test', 'CNAME'),
  ])
    await assert.rejects(cfg.update(entry))
  assert.equal(cfg.value.rewrites.length, 1)
  const corrupt = structuredClone(cfg.exportData())
  corrupt.config.rewrites[0].value = 'app.test'
  await assert.rejects(async () => cfg.install(corrupt))
  assert.equal(cfg.rewrite('app.test')[0].value, 'nas.test')
})

test('Neue Regel verdrängt alte Cache-Antwort und laufende Upstream-Abfrage', async () => {
  const cfg = settings(null)
  let release
  const dns = resolver(cfg, async (_, packet, q) => {
    if (q.name === 'inflight.test')
      await new Promise((r) => {
        release = r
      })
    return addressReply(packet, q)
  })
  await ask(dns, 'cached.test')
  const pending = ask(dns, 'inflight.test')
  await cfg.update(rule('*.test', '10.42.42.53'))
  release()
  assert.deepEqual((await pending).addresses, ['10.42.42.53'])
  assert.deepEqual((await ask(dns, 'cached.test')).addresses, ['10.42.42.53'])
  assert.equal(dns.snapshot().cacheSize, 0)
})
