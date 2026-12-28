import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { web } from '../src/web.mjs'
import { widgetKeys, widgetSummary } from '../src/widget.mjs'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { makeQuery } from '../src/wire.mjs'
import { statistics } from '../src/statistics.mjs'

test('Widget-Schlüssel überstehen einen Neustart und bleiben einzeln widerrufbar', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-keys-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = widgetKeys(dir)
  const { token } = store.manage({ action: 'create', name: 'Telefon' })
  const second = store.manage({ action: 'create', name: 'Tablet' })
  const saved = widgetKeys(dir)
  assert.equal(saved.accepts('Bearer ' + token), true)
  assert.equal(saved.accepts(token), false)
  assert.doesNotMatch(JSON.stringify(saved.state()), /hash|rvw_/)
  saved.manage({ action: 'revoke', id: saved.state().keys[0].id })
  assert.equal(widgetKeys(dir).accepts('Bearer ' + token), false)
  assert.equal(widgetKeys(dir).accepts('Bearer ' + second.token), true)
  writeFileSync(join(dir, 'widget.enc'), 'unreadable')
  const broken = widgetKeys(dir)
  assert.equal(broken.state().failed, true)
  assert.equal(broken.accepts('Bearer ' + second.token), false)
  assert.throws(() => broken.manage({ action: 'create', name: 'Test' }))
})

test('Widget gewichtet Quoten, kennzeichnet fehlende Berichte und gibt keine Ranglisten aus', async () => {
  const stats = {
    hosts: () => ['one', 'two'],
    view: async () => ({
      rows: [{}],
      missing: ['two'],
      data: {
        leaders: [['secret']],
        series: [
          { total: 4, eligible: 2, cached: 1, blocked: 2, ipv4: 1, ipv6: 2, ms: 20 },
          { total: 6, eligible: 6, cached: 1, ms: 10 },
        ],
      },
    }),
  }
  const data = await widgetSummary(stats, '*')
  assert.deepEqual(
    [data.blockRate, data.cacheRate, data.latency, data.ipv4, data.ipv6, data.unclassified],
    [20, 25, 3, 33.3, 66.7, 7],
  )
  assert.deepEqual([data.reporting, data.expected], [1, 2])
  assert.doesNotMatch(JSON.stringify(data), /secret|two/)
  assert.equal(await widgetSummary(stats, 'unknown'), null)
})

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-widget-'))
  const cfg = settings(null)
  await cfg.update({ action: 'rules', deny: 'block.test', allow: '' })
  const dns = resolver(cfg, undefined, undefined, dir)
  const cluster = { state: () => ({ name: 'one', role: 'single' }) }
  const stats = statistics(cluster, dns, cfg)
  const origin = 'https://admin.example'
  const password = 'local-test-password'
  const widgets = widgetKeys(dir)
  const server = createServer(
    web({
      settings: cfg,
      dns,
      cluster,
      stats,
      widgets,
      origin,
      password,
      token: 'x'.repeat(43),
      services: { dohOrigin: 'https://dns.example' },
    }),
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    stats.reset()
    dns.closeQueries()
    dns.closePool()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const get = (path, headers = {}) => fetch(base + path, { headers: { 'x-resolvia': '1', ...headers } })
  const post = (path, input, headers = {}) =>
    fetch(base + path, {
      method: 'POST',
      headers: { origin, 'x-resolvia': '1', ...headers },
      body: JSON.stringify(input),
    })
  const login = await post('/api/login', { password })
  const admin = { cookie: login.headers.get('set-cookie').split(';')[0] }
  const ask = (name, alias, ip = '1.1.1.1') => dns.answer(makeQuery('block.test'), 'DoH', name, alias, ip)
  return { get, post, admin, ask, stats }
}
test('Nur die Admins verwalten Schlüssel. Das Widget darf ausschließlich Summen abrufen.', async (t) => {
  const { get, post, admin, ask, stats } = await fixture(t)
  await ask('private-name', true)
  const input = { action: 'create', name: 'Telefon' }
  assert.equal((await post('/api/widget-keys', input)).status, 401)
  assert.equal(
    (await post('/api/widget-keys', input, { ...admin, origin: 'https://other.example' })).status,
    403,
  )
  const { token, keys } = await (await post('/api/widget-keys', input, admin)).json()
  const auth = { authorization: 'Bearer ' + token }
  assert.equal((await get('/api/state', auth)).status, 401)
  assert.equal((await post('/api/widget-keys', input, auth)).status, 401)
  assert.equal((await get('/api/widget', admin)).status, 401)
  const script = await (await get('/Resolvia.js')).text()
  assert.match(script, /^\/\/ Variables used by Scriptable\./)
  assert.equal(script.includes(token), false)
  const state = await (await get('/api/state', admin)).json()
  assert.deepEqual(state.widgets.keys, keys)
  assert.equal(JSON.stringify(state).includes(token), false)
  for (const scope of ['*', 'one']) {
    const res = await get('/api/widget?view=' + scope, auth)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    const report = await res.json()
    assert.equal(report.scope, scope)
    assert.equal(report.history.length, 96)
    assert.equal(report.total, 1)
    assert.equal(report.blocked, 1)
    assert.equal(report.ipv4, 100)
    assert.doesNotMatch(JSON.stringify(report), /private-name|block.test|1\.1\.1\.1/)
  }
  const view = stats.view
  stats.view = async (...args) => {
    const res = await post('/api/widget-keys', { action: 'revoke', id: keys[0].id }, admin)
    assert.equal(res.status, 200)
    return view(...args)
  }
  assert.equal((await get('/api/widget', auth)).status, 403)
  assert.equal((await get('/api/widget', auth)).status, 401)
})

test('Öffentlichen DoH-Pfad und anonymen IP-Client löschen, gleichnamiges Gerät behalten', async (t) => {
  const { post, admin, ask } = await fixture(t)
  const name = 'tablet'
  const ip = 'Öffentlich · 1.1.1.1'
  await ask(name, true)
  await ask(name, false)
  await ask(ip, false)
  const read = async () => (await (await post('/api/queries', { view: '*' }, admin)).json()).rows
  assert.equal((await read()).length, 3)
  for (const client of [
    { name, alias: true },
    { name: ip, alias: false },
  ]) {
    const res = await post('/api/erase-client', { ...client, view: '*', confirmed: true }, admin)
    assert.equal(res.status, 200)
    assert.deepEqual((await res.json()).missing, [])
  }
  assert.deepEqual(
    (await read()).map((row) => [row.client, !!row.publicName]),
    [[name, false]],
  )
})
