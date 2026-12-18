import test from 'node:test'
import assert from 'node:assert/strict'
import { election } from '../src/election.mjs'
import { mesh } from '../src/mesh.mjs'
import { tally } from '../src/ha.mjs'
import { monitor } from '../src/failover.mjs'

async function fixture() {
  let time = 0,
    id = 0
  const members = ['A', 'B', 'C'].map((name) => ({ name }))
  const nodes = {},
    isolated = new Set()
  const advance = (n) => {
    time += n
  }
  async function boot({ name }) {
    const node = (nodes[name] ??= {
      entries: { initial: 0 },
      disk: { members, name, started: true, term: 0, commit: { id: 'initial', index: 0, term: 0 } },
    })
    node.e = election({
      store: {
        load: () => structuredClone(node.disk),
        save: (next) => {
          node.disk = structuredClone(next)
        },
      },
      stage(key, value) {
        key ??= String(++id)
        node.entries[key] = value
        return key
      },
      read: (key) => node.entries[key],
      apply: (value) => {
        node.active = value
      },
      now: () => time,
      random: () => 0,
      send: async (peer, msg) => {
        if (isolated.has(name) || isolated.has(peer.name) || node.drop?.(peer, msg)) throw Error('offline')
        return nodes[peer.name].e.receive(name, structuredClone(msg))
      },
    })
    await node.e.install()
  }
  for (const p of members) await boot(p)
  advance(9000)
  await nodes.A.e.tick()
  assert(nodes.A.e.writable())
  return { ...nodes, advance, boot, isolated }
}
test('Masterverlust, Minderheit, Nachwahl, Nachziehen und Neustart', async () => {
  const { A, B, C, advance, isolated, boot } = await fixture()
  await A.e.change(() => 1)
  assert.deepEqual([A.active, B.active, C.active], [1, 1, 1])
  isolated.add('A')
  await assert.rejects(A.e.change(() => 2))
  assert.equal(A.active, 1)
  advance(9000)
  await B.e.tick()
  assert(B.e.writable())
  assert(!A.e.writable())
  await B.e.change(() => 3)
  assert.equal(C.active, 3)
  isolated.delete('A')
  await B.e.tick()
  assert.equal(A.active, 3)
  await boot({ name: 'A' })
  assert(!A.e.writable())
  assert.equal(A.active, 3)
  await B.e.tick()
  assert.equal(A.e.leader, 'B')
  isolated.add('B')
  await assert.rejects(B.e.confirm(B.e.term, B.e.id))
  advance(9000)
  await B.e.tick()
  assert(!B.e.writable())
})
test('Kein zweites Votum nach Neustart und keine Wahl mit veraltetem Stand', async () => {
  const { A, B, C, isolated, boot } = await fixture()
  isolated.add('C')
  await A.e.change(() => 1)
  const term = B.e.term + 1
  assert(!(await B.e.receive('C', { op: 'vote', term, entry: C.disk.commit })).vote)
  assert((await B.e.receive('A', { op: 'vote', term, entry: A.disk.commit })).vote)
  await boot({ name: 'B' })
  assert(!(await B.e.receive('C', { op: 'vote', term, entry: A.disk.commit })).vote)
})
test('Ausfall zwischen Mehrheitsbeschluss und Zustellung der Bestätigung', async () => {
  const { A, B, C, advance, isolated } = await fixture()
  A.drop = (p, m) => m.op === 'append' && m.commit.index === 2
  await A.e.change(() => 42)
  assert.equal(A.active, 42)
  assert.equal(B.active, 0)
  isolated.add('A')
  advance(9000)
  await C.e.tick()
  assert(C.e.writable())
  assert.equal(B.active, 42)
})
test('Einzelne Probe und fehlende Stimmen entfernen keine IP. Vor jedem Schreibzugriff wird das Quorum geprüft.', async () => {
  const addresses = ['1.1.1.1', '8.8.8.8']
  const changes = []
  const config = { addresses, failures: 1, successes: 1, apply: true }
  const api = {
    read: async () => ({ records: addresses.map((value) => ({ value })) }),
    change: async (...a) => changes.push(a),
  }
  const service = monitor(config, api, null, () => {})
  const votes = tally(addresses, [[true, false], [true, true], null], 2)
  await service.tick({ votes })
  assert.equal(service.status()[1].failed, 0)
  assert.equal(service.status()[1].votes.ok, null)
  const majority = tally(addresses, [[true, false], [true, false], null], 2)
  await assert.rejects(
    service.tick({
      votes: majority,
      confirm: async () => {
        throw Error('Quorum')
      },
    }),
    /Quorum/,
  )
  await service.tick({ votes })
  assert.deepEqual(changes, [])
})
test('Mesh bindet verschlüsselte Antworten an die Anfrage und lehnt Wiederholungen ab', async () => {
  const key = () => 'private-test-key'
  const peer = mesh({ key, local: () => 'B', dispatch: async (_, data) => data })
  let replay, response
  const node = mesh({
    key,
    local: () => 'A',
    download: async (url, { json, token }) => {
      assert(!json.includes('test-secret'))
      replay = () => peer.receive(url, 'Bearer ' + token, async () => JSON.stringify(json))
      response ??= await replay()
      return { data: JSON.stringify(response) }
    },
  })
  const target = { name: 'B', origin: 'https://test.invalid' }
  const request = { secret: 'test-secret' }
  assert.deepEqual(await node.send(target, request), request)
  await assert.rejects(replay())
  await assert.rejects(node.send(target, request))
})

import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { highAvailability, restoredSettings } from '../src/ha.mjs'
import { manageCluster, membership } from '../src/cluster-admin.mjs'
import { protocolManager } from '../src/protocols.mjs'
import { failoverAdmin } from '../src/failover-admin.mjs'
import { setTimeout as delay } from 'node:timers/promises'

test('Drei Mitglieder, echter verschlüsselter Abgleich, Hetzner-Testanbieter und Wiederanlauf', async (t) => {
  let time = Date.now()
  const nodes = new Map(),
    disabled = new Set(),
    changes = []
  const now = () => time
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-ha-'))
  const addresses = ['1.1.1.1', '8.8.8.8', '9.9.9.9']
  const token = 'test-only-hetzner-secret'
  let records = addresses.map((value) => ({ value }))
  const provider = (_, key) => ({
    verifyZone: async () => assert.equal(key, token),
    read: async () => ({ records }),
    change: async (_, action, items) => {
      assert.equal(key, token)
      changes.push(action)
      if (action === 'remove_records')
        records = records.filter((r) => !items.some((i) => i.value === r.value))
      else records.push(...items)
    },
  })
  let broken = true
  t.after(async () => {
    for (const n of nodes.values()) await n.service.close()
    rmSync(dir, { recursive: true, force: true })
  })
  async function create(name) {
    const env = {
      PUBLIC_ORIGIN: 'https://' + name + '.example.org',
      DATA_DIR: join(dir, name),
      DOH_TOKEN: name.repeat(43),
    }
    const stored = membership(env),
      config = restoredSettings(env, stored)
    const dns = { clearCache() {}, clearLog() {}, revalidateCache() {}, checkpoint() {} }
    const protocols = protocolManager(env, () => {})
    const version = '0.5.0'
    async function download(url, { token, json }) {
      const n = nodes.get(url.hostname[0])
      if (!n || disabled.has(name) || disabled.has(n.name)) throw Error('offline')
      const peer = url.searchParams.get('node')
      if (url.pathname.endsWith('/join')) return { data: JSON.stringify(n.c.redeem(peer, token)) }
      if (url.pathname.endsWith('/settings')) {
        assert(n.c.authorize(peer, 'Bearer ' + token))
        return { data: n.c.snapshot(peer, url.searchParams.get('known'), url.searchParams) }
      }
      assert.equal(url.pathname, '/cluster/v1/quorum')
      return {
        data: JSON.stringify(await n.c.receive(url, 'Bearer ' + token, async () => JSON.stringify(json))),
      }
    }
    const classic = manageCluster(env, config, dns, stored, { protocols, download, version, now })
    const service = failoverAdmin({
      dir: env.DATA_DIR,
      dohToken: env.DOH_TOKEN,
      provider,
      log: () => {},
      cluster: () => c,
    })
    const probe = async (_, ip) => {
      if (broken && ip === addresses[2] && name !== 'c') throw Error('offline')
    }
    const c = await highAvailability({
      env,
      classic,
      config,
      dns,
      protocols,
      observer: () => service,
      version,
      active: () => true,
      reset: () => {},
      download,
      probe,
      now,
    })
    const node = { name, c, config, service }
    nodes.set(name, node)
    return node
  }
  const a = await create('a')
  await a.c.admin({ action: 'create', name: 'a', dohOrigin: 'https://dns.example.org' })
  const input = {
    action: 'elect',
    confirmed: true,
    instance: a.c.state().instance,
    origin0: 'https://b.example.org',
    origin1: 'https://c.example.org',
  }
  await assert.rejects(a.service.update({ action: 'check' }), /drei/)
  for (const name of ['b', 'c']) {
    const node = await create(name)
    const invitation = await a.c.admin({ action: 'invite', name })
    await node.c.admin({ ...invitation, action: 'join', confirmed: true })
    if (name === 'b') await assert.rejects(a.c.admin(input))
  }
  await a.c.admin(input)
  const b = nodes.get('b'),
    c = nodes.get('c')
  await b.c.tick()
  await c.c.tick()
  time += 3000
  await a.c.tick()
  assert(a.c.leader)
  await assert.rejects(b.c.change('settings', { action: 'cacheLimit', cacheLimit: 12 }))
  await a.service.update({
    action: 'save',
    mode: 'active',
    confirmed: true,
    token,
    zone: 'example.org',
    host: 'dns.example.org',
    addresses: addresses.join(','),
    automatic: true,
    failures: 1,
    successes: 1,
  })
  async function settle(s) {
    for (let i = 0; i < 100 && !s.state().last; i++) await delay(5)
    assert(s.state().last, s.state().error)
  }
  await settle(a.service)
  assert.deepEqual(changes, ['remove_records'])
  await b.c.tick()
  assert(b.service.state().hasToken)
  assert(!JSON.stringify([b.c.state(), b.service.state()]).includes(token))
  assert(!readFileSync(join(dir, 'b', 'replica.json'), 'utf8').includes(token))
  disabled.add('a')
  broken = false
  time += 14000
  await b.c.tick()
  assert(b.c.leader)
  await settle(b.service)
  assert.deepEqual(changes, ['remove_records', 'add_records'])
  await b.c.change('settings', { action: 'cacheLimit', cacheLimit: 512 })
  await b.c.change('settings', {
    action: 'rewrite',
    name: 'nas.home.arpa',
    networks: ['10.42.42.0/24'],
    type: 'A',
    value: '10.42.42.53',
    ttl: 300,
    enabled: true,
  })
  await a.service.close()
  const rejoined = await create('a')
  disabled.clear()
  await b.c.tick()
  assert(!rejoined.c.leader)
  assert.equal(rejoined.config.value.cacheLimit, 512)
  assert.equal(rejoined.config.rewrite('nas.home.arpa', '10.42.42.2')[0].value, '10.42.42.53')
  await c.service.close()
  const reboot = await create('c')
  assert.equal(reboot.config.value.cacheLimit, 512)
  assert.equal(reboot.config.rewrite('nas.home.arpa', '10.42.42.2')[0].ttl, 300)
  assert.equal(reboot.config.rewrite('nas.home.arpa', '203.0.113.1'), undefined)
  assert.equal(reboot.service.state().mode, 'active')
})
