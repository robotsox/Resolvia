import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { membership, manageCluster, deviceKey } from '../src/cluster-admin.mjs'
import { updater, unpack, runtimeHash, container } from '../src/release.mjs'

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function node(env, options) {
  const store = membership(env)
  const cfg = settings(env.DATA_DIR, false, undefined, store.replica)
  const service = manageCluster(env, cfg, resolver(cfg), store, options)
  return { cfg, service }
}

test('Web-Cluster mit einmaligen, zeitlich begrenzten Einladungen und knotenbezogenem Widerruf', async (t) => {
  const a = { DATA_DIR: folder(t), PUBLIC_ORIGIN: 'https://one.example.org', DOH_TOKEN: 'x'.repeat(44) }
  const b = { DATA_DIR: folder(t), PUBLIC_ORIGIN: 'https://two.example.org', DOH_TOKEN: 'y'.repeat(44) }
  let clock = 0
  const master = node(a, { now: () => clock })
  const m = master.service
  await m.admin({ action: 'create', name: 'one', dohOrigin: 'https://dns.example.org' })
  await master.cfg.update({ action: 'rules', allow: '', deny: 'block.example.org' })
  await master.cfg.update({ action: 'device', name: 'Phone' })
  const device = deviceKey(a.DOH_TOKEN, master.cfg.value.devices[0].id)
  const invite = () => m.admin({ action: 'invite', name: 'two' })
  const expired = await invite()
  clock += 600001
  assert.equal(m.redeem('two', expired.code), null)
  const { code } = await invite()
  assert(!JSON.stringify(m.state()).includes(code))
  assert.equal(m.redeem('three', code), null)
  assert.equal(m.redeem('two', 'q'.repeat(43)), null)
  let bearer
  const peer = node(b, {
    download: async (url, options) => {
      assert.equal(url.origin, a.PUBLIC_ORIGIN)
      const name = url.searchParams.get('node')
      if (url.pathname === '/cluster/v1/join') {
        assert.equal(options.method, 'POST')
        const result = m.redeem(name, options.token)
        bearer = 'Bearer ' + result.token
        return { data: Buffer.from(JSON.stringify(result)) }
      }
      assert(m.authorize(name, 'Bearer ' + options.token))
      const data = m.snapshot(name, url.searchParams.get('known'))
      assert(!data.includes(a.DOH_TOKEN))
      assert(!data.includes(device))
      return { data }
    },
  })
  await peer.cfg.update({ action: 'rules', deny: 'local.example.org', allow: '' })
  const request = { action: 'join', confirmed: true, primary: a.PUBLIC_ORIGIN, name: 'two', code }
  await assert.rejects(peer.service.admin({ ...request, primary: 'https://127.0.0.1' }))
  await assert.rejects(peer.service.admin({ ...request, confirmed: false }))
  await peer.service.admin(request)
  assert(peer.cfg.blocked('block.example.org'))
  assert(!peer.cfg.blocked('local.example.org'))
  assert(settings(b.DATA_DIR).blocked('local.example.org'))
  assert.equal(peer.service.dohOrigin, 'https://dns.example.org')
  assert.equal(peer.service.authenticateDoh(device), 'Phone')
  assert.equal(peer.service.authenticateDoh(a.DOH_TOKEN), 'Standardzugang')
  assert.equal(peer.service.authenticateDoh(b.DOH_TOKEN), null)
  assert.equal(peer.service.probeSecret, m.probeSecret)
  assert.equal(m.redeem('two', code), null)
  assert(!m.authorize('three', bearer))
  assert(!readFileSync(join(b.DATA_DIR, 'cluster.enc')).includes(bearer.slice(7)))
  assert(node(a).service.authorize('two', bearer))
  assert(node(b).cfg.blocked('block.example.org'))
  assert.equal(node(b).service.authenticateDoh(device), 'Phone')
  await m.admin({ action: 'revoke', name: 'two' })
  assert(!node(a).service.authorize('two', bearer))
  await assert.rejects(peer.service.sync())
  assert(peer.cfg.blocked('block.example.org'))
})
test('Cluster lehnt HTTP, gescheiterte Übernahme und Änderungen am Legacy-Betrieb ab', async (t) => {
  const env = { DATA_DIR: folder(t), PUBLIC_ORIGIN: 'http://127.0.0.1:3000', DOH_TOKEN: 'x'.repeat(40) }
  const create = { action: 'create', name: 'a' }
  await assert.rejects(node(env).service.admin(create), /HTTPS/)
  env.PUBLIC_ORIGIN = 'https://a.example.org'
  await assert.rejects(
    node({ ...env, CLUSTER_TOKEN: 'c'.repeat(40) }).service.admin(create),
    /Umgebungsvariablen/,
  )
  const broken = node(env, { download: async () => ({ data: Buffer.from('{}') }) })
  await assert.rejects(
    broken.service.admin({
      action: 'join',
      primary: 'https://b.example.org',
      name: 'a',
      code: 'q'.repeat(43),
      confirmed: true,
    }),
  )
  assert.equal(broken.service.state().role, 'single')
  assert(!membership(env).saved)
})

test('Update prüft Signatur, Basis, Dateipfade, Version und Docker-Sperre', async (t) => {
  const { publicKey: key, privateKey } = generateKeyPairSync('ed25519')
  const dir = folder(t)
  const files = { 'src/start.mjs': 'YQ==', 'public/index.html': 'Yg==' }
  const pack = (extra = {}) => {
    const data = Buffer.from(
      JSON.stringify({ version: '1.0.0', product: 'Resolvia', runtime: runtimeHash(), files, ...extra }),
    )
    return Buffer.concat([sign(null, data, privateKey), data])
  }
  const bytes = pack(),
    check = { action: 'check', file: bytes.toString('base64') }
  const damaged = Buffer.from(bytes)
  damaged[70] ^= 1
  assert.throws(() => unpack(damaged, '0.3.0', key), /Signatur/)
  assert.throws(() => unpack(pack({ files: { ...files, '../escape': 'eA==' } }), '0.3.0', key), /Datei/)
  assert.throws(() => unpack(pack({ runtime: 'bogus' }), '0.3.0', key), /Basis/)
  assert.throws(() => unpack(bytes, '1.1.0', key), /neuere/)
  assert(container({ RESOLVIA_CONTAINER: '1' }))
  await assert.rejects(updater({ dir, key, docker: true }).action(check), /Image/)
  const create = () => updater({ dir, key, docker: false })
  const service = create()
  const info = await service.action(check)
  await assert.rejects(service.action({ action: 'install', hash: 'wrong' }))
  assert.equal((await service.action({ action: 'install', hash: info.hash })).restart, true)
  const second = create()
  await second.boot(async (path) => assert.equal(readFileSync(join(path, 'src/start.mjs'), 'utf8'), 'a'))
  assert.equal(second.state().version, '1.0.0')
  await assert.rejects(second.action(check), /neuere/)
  const remote = updater({
    dir,
    key,
    docker: false,
    hosted: true,
    feed: 'https://example.org/release.resolvia',
    fetchPackage: async () => pack({ version: '1.1.0' }),
  })
  await remote.boot(async () => {})
  const { hash } = await remote.action({ action: 'check' })
  assert.equal((await remote.action({ action: 'install', hash })).restart, false)
  await assert.rejects(
    create().boot(async () => {
      throw Error('startup failed')
    }),
  )
  assert(!existsSync(join(dir, 'pending.resolvia')))
  const restored = create()
  await restored.boot(async () => {})
  assert.equal(restored.state().version, '1.0.0')
  assert(restored.state().failed)
})

test('Admin-API verlangt Sitzung, passende Origin und erneutes Passwort, Docker blockiert die Update-API', async (t) => {
  const { createServer } = await import('node:http')
  const { once } = await import('node:events')
  const { web } = await import('../src/web.mjs')
  const env = { DATA_DIR: folder(t), PUBLIC_ORIGIN: 'https://one.example.org', DOH_TOKEN: 'x'.repeat(44) }
  const { cfg, service } = node(env)
  const password = 'test-only-password'
  const server = createServer(
    web({
      settings: cfg,
      dns: resolver(cfg),
      services: {},
      origin: env.PUBLIC_ORIGIN,
      password,
      token: env.DOH_TOKEN,
      cluster: service,
      updates: updater({ docker: true }),
    }),
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const headers = { 'x-resolvia': '1', origin: env.PUBLIC_ORIGIN }
  const send = (route, body, extra = {}) =>
    fetch('http://127.0.0.1:' + server.address().port + route, {
      method: 'POST',
      headers: { ...headers, ...extra },
      body: JSON.stringify(body),
    })
  const create = { password, name: 'alpha', action: 'create' }
  assert.equal((await send('/api/cluster', create)).status, 401)
  assert.equal((await send('/api/cluster', { action: 'dissolve', confirmed: true, password })).status, 401)
  const session = await send('/api/login', { password })
  headers.cookie = session.headers.get('set-cookie').split(';')[0]
  assert.equal((await send('/api/cluster', create, { origin: 'https://other.example.org' })).status, 403)
  assert.equal((await send('/api/cluster', { ...create, password: 'wrong' })).status, 403)
  assert.equal((await send('/api/updates', { action: 'check' })).status, 403)
  assert.equal((await send('/api/cluster', create)).status, 200)
  const invite = await (await send('/api/cluster', { password, name: 'beta', action: 'invite' })).json()
  const auth = { authorization: 'Bearer ' + invite.code }
  assert.equal((await send('/cluster/v1/join?node=beta', {}, auth)).status, 200)
  assert.equal((await send('/cluster/v1/join?node=beta', {}, auth)).status, 403)
  assert.equal((await send('/api/cluster', { action: 'revoke', name: 'beta' })).status, 403)
  const dissolve = { action: 'dissolve', name: 'alpha', confirmed: true, instance: service.state().instance }
  assert.equal((await send('/api/cluster', dissolve)).status, 403)
  assert.equal((await send('/api/cluster', { ...dissolve, password, confirmed: false })).status, 400)
  assert.equal((await send('/api/cluster', { ...dissolve, password })).status, 200)
  assert.equal(service.state().role, 'single')
})

async function linkedNodes(t) {
  const env = (name, token) => ({
    DATA_DIR: folder(t),
    NODE_NAME: name,
    PUBLIC_ORIGIN: 'https://' + name + '.example.org',
    DOH_TOKEN: token.repeat(43),
  })
  const a = env('one', 'x'),
    b = env('two', 'y')
  let main = node(a)
  await main.service.admin({ action: 'create', name: 'one', dohOrigin: 'https://dns.example.org' })
  await main.cfg.update({ action: 'rules', allow: '', deny: 'primary.test' })
  const control = { offline: false, delayed: null }
  const download = async (url, { token }) => {
    if (control.offline) throw Error('offline')
    const name = url.searchParams.get('node'),
      bearer = 'Bearer ' + token
    const reply = (value) => ({ data: Buffer.from(JSON.stringify(value)) })
    const m = main.service
    if (url.pathname === '/cluster/v1/join') return reply(m.redeem(name, token))
    if (url.pathname === '/cluster/v1/leave') return reply({ left: m.withdraw(name, bearer) })
    if (control.invalid) return reply({ dissolved: 'x'.repeat(43) })
    if (!m.authorize(name, bearer)) {
      const dissolved = m.retiredReceipt(name, bearer)
      if (!dissolved) throw Error('denied')
      return reply({ dissolved })
    }
    const data = m.snapshot(name, url.searchParams.get('known'))
    if (control.delayed) await control.delayed
    return { data }
  }
  let peer = node(b, { download })
  await peer.cfg.update({ action: 'rules', allow: '', deny: 'local.test' })
  await peer.cfg.update({ action: 'device', name: 'Tablet' })
  const invite = await main.service.admin({ action: 'invite', name: 'two' })
  await peer.service.admin({
    action: 'join',
    name: 'two',
    primary: a.PUBLIC_ORIGIN,
    confirmed: true,
    code: invite.code,
  })
  const bearer = 'Bearer ' + membership(b).saved.token
  return {
    a,
    b,
    control,
    bearer,
    get main() {
      return main
    },
    get peer() {
      return peer
    },
    restart() {
      main = node(a)
      peer = node(b, { download })
    },
    dissolve: { action: 'dissolve', name: 'one', instance: main.service.state().instance, confirmed: true },
    leave: { action: 'leave', name: 'two', instance: peer.service.state().instance, confirmed: true },
  }
}
test('Cluster löschen widerruft Einladungen und Zugänge, späterer Abgleich stellt lokale Daten wieder her', async (t) => {
  const pair = await linkedNodes(t)
  const { a, b, control, dissolve, bearer } = pair
  const master = pair.main.service,
    oldProbe = master.probeSecret
  const { code } = await master.admin({ action: 'invite', name: 'pending' })
  for (const change of [{ confirmed: false }, { name: 'wrong' }, { action: 'leave' }, { instance: 'old' }]) {
    await assert.rejects(master.admin({ ...dissolve, ...change }))
    assert.equal(master.state().role, 'primary')
  }
  await master.admin(dissolve)
  assert.equal(master.redeem('pending', code), null)
  assert(!master.authorize('two', bearer))
  assert(!master.snapshot)
  assert(!master.retiredReceipt('wrong', bearer))
  assert(!master.retiredReceipt('two', 'Bearer ' + 'q'.repeat(43)))
  assert(!existsSync(join(a.DATA_DIR, 'cluster.enc')))
  assert(pair.main.cfg.blocked('primary.test'))
  control.offline = true
  await assert.rejects(pair.peer.service.sync())
  assert(pair.peer.cfg.blocked('primary.test'))
  control.offline = false
  control.invalid = true
  await assert.rejects(pair.peer.service.sync())
  assert.equal(pair.peer.service.state().role, 'replica')
  control.invalid = false
  pair.restart()
  assert.equal(pair.main.service.state().role, 'single')
  assert(!pair.main.service.authorize('two', bearer))
  await pair.main.service.admin({ action: 'create', name: 'one' })
  assert.notEqual(pair.main.service.probeSecret, oldProbe)
  await assert.rejects(pair.main.service.admin(dissolve))
  await pair.peer.service.sync()
  assert.equal(pair.peer.service.state().role, 'single')
  assert.equal(pair.peer.service.sync, undefined)
  assert.equal(pair.peer.service.authenticateDoh(a.DOH_TOKEN), null)
  assert.equal(pair.peer.service.dohOrigin, b.PUBLIC_ORIGIN)
  assert(!pair.peer.cfg.access)
  assert(!pair.peer.cfg.blocked('primary.test'))
  assert(pair.peer.cfg.blocked('local.test'))
  assert.equal(pair.peer.cfg.value.devices[0].name, 'Tablet')
  assert(!existsSync(join(b.DATA_DIR, 'replica.json')))
  assert(!existsSync(join(b.DATA_DIR, 'cluster.enc')))
  pair.restart()
  assert.equal(pair.peer.service.state().role, 'single')
  assert(pair.peer.cfg.blocked('local.test'))
})
test('Austritt sperrt nur den eigenen Zugang und ignoriert ausstehende Synchronisierung', async (t) => {
  const { main, peer, leave, control, bearer } = await linkedNodes(t)
  assert.equal(main.service.withdraw('two', 'Bearer ' + 'x'.repeat(43)), false)
  assert.equal(main.service.withdraw('other', bearer), false)
  await main.cfg.update({ action: 'rules', allow: '', deny: 'delayed.test' })
  const deferred = Promise.withResolvers()
  control.delayed = deferred.promise
  const sync = peer.service.sync()
  const result = await peer.service.admin(leave)
  assert(result.notified)
  deferred.resolve()
  await sync
  assert(peer.cfg.blocked('local.test'))
  assert(!peer.cfg.blocked('delayed.test'))
  assert.equal(main.service.state().peers.length, 0)
  assert(!main.service.authorize('two', bearer))
  assert.equal(main.service.state().role, 'primary')
  assert((await main.service.admin({ action: 'invite', name: 'two' })).code)
})
test('Offline-Austritt funktioniert ohne Hauptserver und weist auf den ausstehenden Widerruf hin', async (t) => {
  const { main, peer, leave, control, bearer } = await linkedNodes(t)
  control.offline = true
  assert(!(await peer.service.admin(leave)).notified)
  assert.equal(peer.service.state().role, 'single')
  assert(main.service.authorize('two', bearer))
  await main.service.admin({ action: 'revoke', name: 'two' })
  assert(!main.service.authorize('two', bearer))
})

test('Replikat übernimmt auch reine Zugriffs- und Failover-Änderungen und stellt lokale Modi wieder her', async (t) => {
  const { protocolManager } = await import('../src/protocols.mjs')
  const a = {
    DATA_DIR: folder(t),
    PUBLIC_ORIGIN: 'https://main.example.org',
    DOH_TOKEN: 'x'.repeat(43),
    HTTP3: '1',
  }
  const b = { DATA_DIR: folder(t), PUBLIC_ORIGIN: 'https://peer.example.org', DOH_TOKEN: 'y'.repeat(43) }
  const primary = protocolManager(a),
    replica = protocolManager(b)
  await replica.update({ modes: { ...replica.share(), DoH: 'off' } })
  let monitor = null
  const main = node(a, { protocols: primary, monitorState: () => monitor })
  const m = main.service
  await m.admin({ action: 'create', name: 'one', dohOrigin: 'https://dns.example.org' })
  const { code } = await m.admin({ action: 'invite', name: 'two' })
  const peer = node(b, {
    protocols: replica,
    download: async (url, { token }) => {
      if (url.pathname.endsWith('join')) return { data: Buffer.from(JSON.stringify(m.redeem('two', token))) }
      if (url.pathname.endsWith('leave')) return { data: Buffer.from('{"left":true}') }
      return { data: m.snapshot('two', url.searchParams.get('known')) }
    },
  })
  await peer.service.admin({ action: 'join', name: 'two', primary: a.PUBLIC_ORIGIN, confirmed: true, code })
  assert.equal(replica.mode('DoH'), 'private')
  await primary.update({ modes: { ...primary.share(), DoH: 'public', DoH3: 'public' }, confirmed: true })
  await peer.service.sync()
  assert.equal(replica.mode('DoH'), 'public')
  assert.equal(replica.mode('DoH3'), 'off')
  assert.equal(replica.state().inherited.DoH3, 'public')
  await assert.rejects(replica.update({ modes: replica.share() }))
  const saved = node(b)
  assert.deepEqual(saved.cfg.inheritedModes, primary.share())
  assert.equal(protocolManager(b).mode('DoH'), 'off')
  monitor = {
    config: { host: 'dns.example.org', addresses: ['1.1.1.1', '9.9.9.9'] },
    mode: 'off',
    token: 'not-exported',
  }
  await peer.service.sync()
  assert.equal(peer.cfg.shared.failover.config.host, 'dns.example.org')
  assert(!readFileSync(join(b.DATA_DIR, 'replica.json')).includes('not-exported'))
  await assert.rejects(replica.inherit({ DoH: 'bogus' }))
  await assert.rejects(
    replica.inherit(null, () => {
      throw Error('rejected')
    }),
  )
  assert.equal(replica.mode('DoH'), 'public')
  await peer.service.admin({
    action: 'leave',
    name: 'two',
    confirmed: true,
    instance: peer.service.state().instance,
  })
  assert.equal(replica.mode('DoH'), 'off')
  assert.equal(peer.cfg.shared, null)
  assert.equal(replica.state().inherited, null)
})
