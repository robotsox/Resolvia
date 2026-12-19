import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sign, generateKeyPairSync } from 'node:crypto'
import { queryLog } from '../src/query-log.mjs'
import { settings } from '../src/settings.mjs'
import { githubUpdates } from '../src/github-updates.mjs'
import { updater, runtimeHash, sha } from '../src/release.mjs'
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-query-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('Verschlüsselte Abfragen überstehen Neustarts, neue Anfragen verschieben keine Folgeseite', async (t) => {
  const dir = folder(t),
    cfg = settings(dir)
  const prefs = {
    action: 'retention',
    retentionHours: 1,
    domainHours: 12,
    clientHours: 8,
    queryHours: 6,
    queryLimit: 10,
  }
  await cfg.update(prefs)
  let now = Date.now()
  const create = () => queryLog(cfg, dir, () => now)
  const q = create()
  for (let n = 0; n < 517; n++)
    q.add({
      time: now,
      domain: n + '.test.example',
      client: n === 10 ? 'Handy' : 'Laptop',
      kind: n === 10 ? 'blocked' : 'cached',
    })
  q.close()
  for (const name of readdirSync(join(dir, 'statistics'))) {
    const data = readFileSync(join(dir, 'statistics', name))
    assert(!data.includes('test.example') && !data.includes('Laptop'))
  }
  const db = create()
  assert.equal(db.latest().length, 10)
  const first = await db.page({})
  assert.equal(first.rows.length, 10)
  assert.equal(first.rows[0].domain, '516.test.example')
  db.add({ time: now, domain: 'new.test.example', client: 'neu', kind: 'cached' })
  const second = await db.page({ before: first.next })
  assert.equal(second.rows[0].domain, '506.test.example')
  assert.equal((await db.page({ search: 'HANDY', kind: 'blocked' })).rows[0].domain, '10.test.example')
  assert.equal((await db.page({ search: '10.test', kind: 'blocked' })).rows.length, 1)
  await assert.rejects(db.page({ before: -1 }))
  now += 2 * 3600000
  assert.equal((await db.page({})).rows.length, 10)
  await cfg.update({ ...prefs, queryHours: 1 })
  db.checkpoint()
  await cfg.update(prefs)
  assert.deepEqual(await db.page({}), { rows: [], next: 0 })
  db.close()
})
test('Grenzen, Cluster-Einstellungen, Löschfunktion und deaktiviertes Abfrageprotokoll', async (t) => {
  const dir = folder(t),
    cfg = settings(dir),
    replica = settings(folder(t))
  const input = {
    action: 'retention',
    retentionHours: 24,
    domainHours: 1,
    clientHours: 4,
    queryHours: 2,
    queryLimit: 1000,
  }
  for (const bad of [
    { queryLimit: 1001 },
    { queryLimit: 0 },
    { queryLimit: 1.5 },
    { queryHours: 0 },
    { queryHours: 2161 },
  ]) {
    await assert.rejects(cfg.update({ ...input, ...bad }))
  }
  await cfg.update(input)
  replica.install(cfg.exportData())
  assert.equal(replica.value.queryHours, 2)
  assert.equal(replica.value.queryLimit, 1000)
  let time = Date.now()
  const db = queryLog(cfg, dir, () => time)
  const row = () => ({ time, domain: 'secret.test', client: 'tablet', kind: 'blocked' })
  db.add(row())
  time += 3600001
  db.add(row())
  db.checkpoint()
  assert.equal((await db.page({})).rows.length, 1)
  db.clear()
  db.close()
  const other = queryLog(cfg, dir, () => time)
  assert.deepEqual(other.latest(), [])
  other.add(row())
  other.flush()
  await cfg.update({ action: 'logging', enabled: false })
  other.checkpoint()
  await cfg.update({ action: 'logging', enabled: true })
  assert.equal((await other.page({})).rows.length, 0)
  other.close()
})
test('GitHub-Update lädt signiertes Paket im Hintergrund, prüft erneut und installiert erst nach Bestätigung', async (t) => {
  const { publicKey: key, privateKey } = generateKeyPairSync('ed25519'),
    dir = folder(t)
  const version = '1.2.3',
    files = { 'src/start.mjs': 'YQ==', 'public/index.html': 'Yg==' }
  const data = Buffer.from(JSON.stringify({ version, product: 'Resolvia', runtime: runtimeHash(), files }))
  const bytes = Buffer.concat([sign(null, data, privateKey), data])
  const hash = sha(bytes)
  const meta = Buffer.from(
    JSON.stringify({
      version,
      sha256: hash,
      signature: sign(null, Buffer.from(JSON.stringify(['Resolvia', version, hash])), privateKey).toString(
        'base64',
      ),
    }),
  )
  const requests = []
  const get = async (name) => {
    requests.push(name)
    return name === 'latest.json' ? meta : bytes
  }
  const create = () => updater({ dir, key, docker: false })
  const api = githubUpdates(create(), get, key)
  await assert.rejects(api.action({ action: 'check', file: bytes.toString('base64') }))
  await api.check()
  assert.equal(api.state().newer, true)
  assert.equal(api.state().available.hash, hash)
  assert.equal(api.state().pending, false)
  await api.check()
  assert.deepEqual(requests, ['latest.json', 'Resolvia-1.2.3.resolvia', 'latest.json'])
  await assert.rejects(api.action({ action: 'install', hash: 'wrong' }))
  assert.equal((await api.action({ action: 'install', hash })).restart, true)
  const restarted = create()
  await restarted.boot(async (base) => assert.equal(readFileSync(join(base, 'src/start.mjs'), 'utf8'), 'a'))
  const current = githubUpdates(restarted, get, key)
  await current.check()
  assert.equal(current.state().newer, false)
  assert.equal(current.state().available, null)
  const docker = githubUpdates(updater({ docker: true }), get, key)
  await docker.check()
  assert(docker.state().newer)
  assert(!docker.state().available)
  await assert.rejects(docker.action({ action: 'install', hash }))
  for (const invalid of [
    async () => Buffer.from('{}'),
    async (name) => (name === 'latest.json' ? meta : Buffer.from('bad')),
  ]) {
    const bad = githubUpdates(create(), invalid, key)
    await bad.check()
    assert(bad.state().error)
    assert(!bad.state().available)
  }
})

test('konsoleH behält den Handler bei zwei signierten Updates und einem fehlerhaften Paket', async (t) => {
  const { hostedApp } = await import('../src/hosted.mjs')
  const { publicKey: key, privateKey } = generateKeyPairSync('ed25519')
  const dir = folder(t)
  const create = () => updater({ dir, key, docker: false, hosted: true })
  let loader = create()
  const env = { stops: 0 }
  const base = async () => ({ app: () => {}, stop: () => env.stops++ })
  const service = await hostedApp(env, loader, base, () => (loader = create()))
  for (const version of ['1.2.3', '1.2.4', '1.2.5']) {
    const source =
      version === '1.2.5'
        ? 'throw Error("broken")'
        : 'export function createApplication(env,loader){return {app:(req,res)=>res.version=loader.state().version,stop:()=>env.stops++}}'
    const files = { 'src/start.mjs': Buffer.from(source).toString('base64'), 'public/index.html': 'YQ==' }
    const data = Buffer.from(JSON.stringify({ version, product: 'Resolvia', runtime: runtimeHash(), files }))
    const bytes = Buffer.concat([sign(null, data, privateKey), data])
    const hash = sha(bytes)
    const meta = JSON.stringify({
      version,
      sha256: hash,
      signature: sign(null, Buffer.from(JSON.stringify(['Resolvia', version, hash])), privateKey).toString(
        'base64',
      ),
    })
    const api = githubUpdates(loader, async (name) => (name === 'latest.json' ? meta : bytes), key)
    await api.check()
    assert.equal((await api.action({ action: 'install', hash })).restart, true)
    await service.restart()
    const res = {}
    await service.handle({}, res)
    assert.equal(res.version, version === '1.2.5' ? '1.2.4' : version)
  }
  assert(loader.state().failed)
  assert.equal(env.stops, 3)
  await service.stop()
})

test('Versionsprüfung umgeht alte Feed-Antworten und behält das neueste geprüfte Paket', async (t) => {
  const { publicKey: key, privateKey } = generateKeyPairSync('ed25519')
  const dir = folder(t)
  const create = (version) => {
    const files = { 'src/start.mjs': 'YQ==', 'public/index.html': 'Yg==' }
    const data = Buffer.from(JSON.stringify({ version, product: 'Resolvia', runtime: runtimeHash(), files }))
    const bytes = Buffer.concat([sign(null, data, privateKey), data])
    const sha256 = sha(bytes)
    const signature = sign(
      null,
      Buffer.from(JSON.stringify(['Resolvia', version, sha256])),
      privateKey,
    ).toString('base64')
    return { bytes, meta: JSON.stringify({ version, sha256, signature }) }
  }
  const installed = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version
  const old = create(installed)
  const next = create('1.2.3')
  const seen = new Set()
  let packages = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.cache, 'no-store')
    assert.equal(options.redirect, 'error')
    assert.equal(url.origin, 'https://raw.githubusercontent.com')
    if (url.pathname.endsWith('/latest.json')) {
      assert(url.searchParams.get('check'))
      seen.add(url.href)
      return new Response(seen.size === 2 ? next.meta : old.meta)
    }
    assert.equal(url.pathname, '/robotsox/Resolvia/updates/Resolvia-1.2.3.resolvia')
    assert.equal(url.search, '')
    packages++
    return new Response(next.bytes)
  })
  const api = githubUpdates(updater({ dir, key, docker: false, hosted: true }), undefined, key)
  const first = await api.action({ action: 'check' })
  assert.equal(first.latest, installed)
  assert.equal(first.newer, false)
  const second = await api.action({ action: 'check' })
  assert.equal(second.available.version, '1.2.3')
  const stale = await api.action({ action: 'check' })
  assert.match(stale.error, /älteren Stand/)
  assert.equal(stale.latest, '1.2.3')
  assert.equal(stale.available.hash, second.available.hash)
  assert.equal(seen.size, 3)
  assert.equal(packages, 1)
})
