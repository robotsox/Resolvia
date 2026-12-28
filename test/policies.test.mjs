import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { compileProfiles } from '../src/profiles.mjs'
import { inspectReply, makeQuery, parseQuery, localReply } from '../src/wire.mjs'

const servers = [
  'https://first.example/dns-query',
  'https://second.example/dns-query',
  'https://reserve.example/dns-query',
]
function response(packet, q, code = 0) {
  const head = localReply(packet, q, code)
  if (code === 0) head.writeUInt16BE(1, 6)
  if (code === 3) head.writeUInt16BE(1, 8)
  const data = Buffer.concat([
    head,
    code === 0
      ? Buffer.from('c00c000100010000000a0004c0000201', 'hex')
      : code === 3
        ? Buffer.from('c00c000600010000007800160000000000010000000200000003000000040000001e', 'hex')
        : Buffer.alloc(0),
  ])
  return { data, ...inspectReply(data, q) }
}
const policy = { action: 'cachePolicy', prefetch: true, negative: true, staleSeconds: 60 }
test('NXDOMAIN berücksichtigt SOA, Minimum, TTL und die Anfrage-ID. SERVFAIL bleibt ungecacht.', async () => {
  const cfg = settings()
  let now = 0,
    calls = 0
  const dns = resolver(
    cfg,
    async (s, p, q) => {
      calls++
      return response(p, q, q.name === 'error.test' ? 2 : 3)
    },
    () => now,
  )
  const ask = () => dns.answer(makeQuery('absent.test'), 'UDP')
  const first = await ask()
  assert.equal(first.event.status, 'NXDOMAIN')
  assert.equal(first.event.negativeTtl, 30)
  assert.equal(first.event.ttl, undefined)
  now = 23000
  const query = makeQuery('absent.test')
  const hit = await dns.answer(query, 'UDP')
  assert.equal(hit.data.readUInt16BE(), query.readUInt16BE())
  assert.equal(hit.event.status, 'NXDOMAIN')
  assert.equal(hit.event.kind, 'cached')
  assert.equal(inspectReply(hit.data, parseQuery(query)).ttl, 7)
  assert.equal(hit.event.negativeTtl, 7)
  assert.equal(calls, 1)
  assert.equal(dns.inspect({ action: 'inspect' }).negativeHits, 1)
  now = 30000
  await ask()
  assert.equal(calls, 2)
  await cfg.update({ ...policy, negative: false })
  await ask()
  await ask()
  assert.equal(calls, 4)
  for (let i = 0; i < 2; i++) await dns.answer(makeQuery('error.test'), 'UDP')
  assert.equal(calls, 6)
  const q = parseQuery(query)
  assert.equal(inspectReply(localReply(query, q, 3), q).ttl, 0)
})
test('Prefetch fasst parallele Aktualisierungen zusammen und respektiert Löschen', async () => {
  let t = 0,
    calls = 0,
    release
  const cfg = settings(),
    dns = resolver(
      cfg,
      async (s, p, q) => {
        if (++calls === 2) await new Promise((r) => (release = r))
        return response(p, q)
      },
      () => t,
    )
  const ask = () => dns.answer(makeQuery('hot.test'), 'UDP')
  await ask()
  await ask()
  await ask()
  t = 8500
  await Promise.all([ask(), ask(), ask()])
  assert.equal(calls, 2)
  assert.equal(dns.inspect({ action: 'inspect' }).prefetches, 1)
  dns.clearCache('hot.test')
  release()
  await tick()
  assert.equal(dns.inspect({ action: 'inspect' }).total, 0)
  assert.equal(dns.snapshot().series.at(-1).total, 6)
})
test('Abgelaufene Antworten nur bei Ausfall, zeitlich begrenzt und ohne DNSSEC', async () => {
  const cfg = settings()
  await cfg.update(policy)
  let t = 0
  const dns = resolver(
    cfg,
    async (s, p, q) => (t ? response(p, q, 2) : response(p, q)),
    () => t,
  )
  const ask = (cd = false) => {
    const p = makeQuery('example.test')
    if (cd) p[3] |= 16
    return dns.answer(p, 'UDP')
  }
  await ask()
  await ask(true)
  t = 12000
  const stale = await ask()
  assert.equal(stale.event.stale, true)
  assert.equal(stale.event.ttl, 1)
  assert.equal(stale.data.readUInt32BE(stale.data.length - 10), 1)
  assert.equal((await ask(true)).event.status, 'SERVFAIL')
  t = 70000
  assert.equal((await ask()).event.status, 'SERVFAIL')
  assert.equal(dns.inspect({ action: 'inspect' }).staleHits, 1)
})
test('Ersatzserver folgen erst nach Fehlschlägen und nie auf NXDOMAIN', async () => {
  const cfg = settings()
  await cfg.update({ action: 'upstreams', upstreams: servers, fallbacks: [servers[2]], strategy: 'parallel' })
  const calls = []
  const dns = resolver(cfg, async (s, p, q) => {
    calls.push(s)
    return response(p, q, q.name === 'none.test' ? 3 : s === servers[2] ? 0 : 2)
  })
  assert.equal((await dns.answer(makeQuery('normal.test'), 'UDP')).event.fallback, true)
  assert.deepEqual(calls, servers)
  calls.length = 0
  await dns.answer(makeQuery('none.test'), 'UDP')
  assert.deepEqual(calls, servers.slice(0, 2))
  await assert.rejects(cfg.update({ action: 'upstreams', upstreams: servers, fallbacks: servers }))
  assert.deepEqual(cfg.value.fallbacks, [servers[2]])
})
test('Gruppen trennen Upstreams, Cache und Geräte. Öffentliche Namen gewähren keinen Zugriff.', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-groups-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cfg = settings(dir)
  await cfg.update({ action: 'upstreams', upstreams: servers, strategy: 'priority', fallbacks: [servers[2]] })
  await cfg.update({ action: 'device', name: 'Tablet' })
  const id = cfg.value.devices[0].id
  await cfg.update({
    action: 'profile',
    profile: {
      name: 'Kinder',
      ranges: ['192.0.2.0/24', '2001:db8::/32'],
      services: ['TikTok'],
      safeSearch: true,
      deny: ['denied.test'],
      allow: ['allow.denied.test'],
      upstreams: [servers[1]],
      rewrites: ['nas.test 192.0.2.9'],
    },
  })
  await cfg.update({
    action: 'profile',
    profile: { name: 'Schule', clients: ['192.0.2.8 Laptop'], devices: [id] },
  })
  const replica = settings()
  replica.install(cfg.exportData())
  assert.deepEqual(replica.value.profiles, cfg.value.profiles)
  assert.equal(replica.profile('2001:db8::2').name, 'Kinder')
  assert.equal(replica.profile('192.0.2.8').label, 'Laptop')
  const calls = []
  const dns = resolver(
    cfg,
    async (s, p, q) => {
      calls.push(s)
      return response(p, q)
    },
    () => 0,
    dir,
  )
  const ask = (host, device, ip = '192.0.2.11') =>
    dns.answer(makeQuery(host), 'DoH', 'Tablet', !device, ip, false, device)
  assert.equal((await ask('a.tiktok.com')).event.kind, 'blocked')
  assert.equal((await ask('denied.test')).event.kind, 'blocked')
  assert.equal((await ask('allow.denied.test')).event.kind, 'forward')
  assert.equal((await ask('allow.denied.test')).event.kind, 'cached')
  assert.equal((await ask('allow.denied.test', id)).event.kind, 'forward')
  assert.deepEqual(calls, [servers[1], servers[0]])
  assert.deepEqual((await ask('nas.test')).addresses, ['192.0.2.9'])
  assert.equal((await ask('www.google.de')).event.rewrite.target, 'forcesafesearch.google.com')
  assert.equal((await ask('a.tiktok.com', id)).event.profile, 'Schule')
  const group = cfg.value.profiles[0].id
  assert.equal(dns.profileTotals()[group].blocked, 2)
  await cfg.update({ action: 'pauseProfile', id: group, minutes: 15 })
  assert.equal((await ask('deny.denied.test')).event.kind, 'forward')
  await cfg.update({ action: 'pauseProfile', id: group, minutes: 0 })
  assert.equal((await ask('deny.denied.test')).event.kind, 'blocked')
  await cfg.update({ action: 'revoke', id })
  assert.equal(cfg.value.profiles[1].devices.length, 0)
  dns.checkpoint()
  dns.closeQueries()
  const after = resolver(
    settings(dir),
    async () => {},
    () => 0,
    dir,
  )
  assert.equal(after.profileTotals()[group].blocked, 3)
  after.closeQueries()
  await cfg.update({ action: 'removeProfile', id: group })
  assert.equal(cfg.profile('192.0.2.11'), undefined)
})
test('Listenwahl, Aliasprüfung und Zeitplan über Mitternacht', async () => {
  const cfg = settings(null, false, async (url) => ({
    data: Buffer.from(url.pathname === '/ads' ? 'ads.example' : 'bad.example'),
  }))
  for (const name of ['ads', 'bad'])
    await cfg.update({ action: 'add', url: 'https://example.org/' + name, name })
  await cfg.update({
    action: 'profile',
    profile: { name: 'Test', ranges: ['192.0.2.1'], lists: [cfg.value.lists[1].id] },
  })
  const dns = resolver(cfg, async (s, p, q) => ({
    ...response(p, q),
    aliases: q.name === 'alias.test' ? ['bad.example'] : [],
  }))
  assert.equal((await dns.answer(makeQuery('ads.example'), 'UDP', '192.0.2.1')).event.kind, 'forward')
  assert.equal(
    (await dns.answer(makeQuery('alias.test'), 'UDP', '192.0.2.1')).event.block.alias,
    'bad.example',
  )
  const c = structuredClone(cfg.value)
  c.profiles[0].schedule = { days: [1], zone: 'Europe/Berlin', start: 1200, end: 420 }
  const select = compileProfiles(c, () => undefined)
  assert.equal(select('192.0.2.1', null, Date.parse('2026-02-02T18:59Z')).filters, undefined)
  assert.equal(select('192.0.2.1', null, Date.parse('2026-02-03T05:59Z')).filters, true)
  assert.equal(select('192.0.2.1', null, Date.parse('2026-02-03T06:00Z')).filters, undefined)
})

test('Cluster und Zeitfenster summieren nur die Zähler der jeweiligen Gruppe', async () => {
  const { statistics } = await import('../src/statistics.mjs')
  const cfg = settings()
  await cfg.update({
    action: 'profile',
    profile: { name: 'Gäste', ranges: ['192.0.2.0/24'], deny: ['ads.test'] },
  })
  const id = cfg.value.profiles[0].id
  const replica = settings()
  replica.install(cfg.exportData())
  const a = resolver(cfg),
    b = resolver(replica)
  await a.answer(makeQuery('ads.test'), 'UDP', '192.0.2.4')
  await b.answer(makeQuery('ads.test'), 'UDP', '192.0.2.5')
  const main = statistics(
    { state: () => ({ name: 'one', role: 'primary', peers: [{ name: 'two' }] }) },
    a,
    cfg,
  )
  const second = statistics(
    {
      state: () => ({ name: 'two', role: 'replica' }),
      stats: async (json, view, detailed) => main.receive('two', structuredClone(json), view, detailed),
    },
    b,
    replica,
  )
  assert.equal((await second.view('*', false, 4)).data.profileTotals[id].blocked, 2)
  assert.equal((await main.view('two', false, 96)).data.profileTotals[id].blocked, 1)
  const { bounds } = await import('../src/period.mjs')
  assert.equal((await a.archive(bounds(672))).profileTotals[id].total, 1)
  a.closePool()
  b.closePool()
})
