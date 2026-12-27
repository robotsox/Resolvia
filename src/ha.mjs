import { readSnapshot, writeSnapshot, removeLists } from './list-store.mjs'
import { statsTransport } from './stat-channel.mjs'
import { randomBytes } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { storage } from './storage.mjs'
import { address, deviceKey } from './cluster-admin.mjs'
import { credential, authorized, mesh } from './mesh.mjs'
import { election } from './election.mjs'
import { normalizeZones } from './zones.mjs'
import { settings, migrateLocalPolicies } from './settings.mjs'
import { snapshotLimit } from './blocklists.mjs'
import { httpsData, endpoint } from './upstream.mjs'
import { probeNode, probeSignature } from './failover.mjs'

const random = () => randomBytes(32).toString('base64url')
const valid = (id) => typeof id === 'string' && /^[\w-]{43}$/.test(id)
const unavailable = () =>
  Error('DNS-Failover benötigt mindestens drei Knoten, eine aktive Masterwahl und ein Quorum.')
export function tally(addresses, results, required) {
  return new Map(
    addresses.map((ip, i) => {
      const up = results.filter((row) => row?.[i] === true).length,
        down = results.filter((row) => row?.[i] === false).length
      return [ip, { up, down, required, ok: up >= required ? true : down >= required ? false : null }]
    }),
  )
}

// Restore the committed policy before the resolver opens cache and history.
// A pending proposal may still be replaced by the next elected leader.
function committed(dir, secret, id) {
  const owner = 'quorum-' + id
  const file = storage(dir, secret, owner, 'quorum')
  const data = file.load()
  return {
    ...data,
    snapshot: readSnapshot(dir, owner, data.snapshot, (snapshot) => file.save({ ...data, snapshot })),
  }
}
export function restoredSettings(env, stored) {
  const dir = env.DATA_DIR || 'data'
  const hard = storage(dir, env.CLUSTER_STORAGE_SECRET, 'quorum').load()
  const allowPrivate = env.ALLOW_PRIVATE_UPSTREAMS === '1'
  if (!hard) return settings(dir, allowPrivate, undefined, stored.replica)
  if (!stored.saved || stored.saved.name !== hard.name || !valid(hard.commit.id))
    throw Error('Clusteridentität prüfen.')
  const config = settings(null, allowPrivate)
  const data = committed(dir, env.CLUSTER_STORAGE_SECRET, hard.commit.id)
  config.install(data.snapshot)
  migrateLocalPolicies(dir, true)
  stored.quorum = true
  return config
}
export async function highAvailability({
  env,
  classic,
  config,
  dns,
  protocols,
  observer,
  version,
  active,
  reset,
  download = httpsData,
  probe = probeNode,
  now = Date.now,
}) {
  const dir = env.DATA_DIR || 'data',
    privateIPs = env.CLUSTER_PRIVATE === '1'
  const file = (name) => storage(dir, env.CLUSTER_STORAGE_SECRET, name, 'quorum')
  const store = file('quorum')
  let group = store.load(),
    ballot,
    shared,
    settingUp = false,
    preparing = false,
    exchange,
    lastLeader,
    lastTerm
  const local = () => classic.state().name
  const transport = mesh({
    local,
    allowPrivate: privateIPs,
    download,
    dispatch,
    key(setup, peer, outbound) {
      if (setup) {
        if (outbound) return classic.bootstrap(peer)
        if (!classic.managedReplica || (group && group.members[0].name !== peer)) return
        return classic.bootstrap(local())
      }
      if (group && group.members.some((p) => p.name === peer && peer !== local())) return group.secret
    },
  })
  function validate(members) {
    if (
      !Array.isArray(members) ||
      members.length < 3 ||
      members.length > 9 ||
      new Set(members.map((p) => p.name)).size !== members.length ||
      new Set(members.map((p) => p.origin)).size !== members.length ||
      members.some(
        (p) => !/^[a-zA-Z0-9][\w.-]{0,59}$/.test(p.name) || address(p.origin, privateIPs) !== p.origin,
      ) ||
      members.find((p) => p.name === local())?.origin !== classic.state().origin
    )
      throw Error('3 bis 9 unterschiedliche, feste HTTPS-Adressen der Cluster-Mitglieder angeben.')
  }
  function stage(id, value, keep) {
    id ??= random()
    if (!valid(id) || !value.snapshot || Buffer.byteLength(JSON.stringify(value)) > snapshotLimit - 65536)
      throw Error('Ungültiger oder zu großer Clusterstand.')
    normalizeZones(value.snapshot.config.zones)
    for (const u of value.snapshot.config.upstreams) endpoint(u, false, config.allowPrivate)
    // Keep the committed and any pending file until the hard state points at the new one.
    for (const name of readdirSync(dir)) {
      const old = name.match(/^quorum-([\w-]{43})\.enc$/)?.[1]
      if (old && !keep.includes(old)) {
        file('quorum-' + old).remove()
        removeLists(dir, 'quorum-' + old)
      }
    }
    writeSnapshot(dir, 'quorum-' + id, value.snapshot, (snapshot) =>
      file('quorum-' + id).save({ ...value, snapshot }),
    )
    return id
  }
  const read = (id) => committed(dir, env.CLUSTER_STORAGE_SECRET, id)
  async function apply(data) {
    if (shared !== data) {
      await protocols.inherit(data.snapshot.protocols, () => config.install(data.snapshot, undefined, false))
      shared = data
      dns.revalidateCache()
      if (!config.value.logging) dns.clearLog()
      else dns.checkpoint(false)
    }
  }
  async function start() {
    validate(group.members)
    if (group.name !== local()) throw Error('Clusteridentität prüfen.')
    classic.freeze()
    reset()
    ballot = election({ store, read, stage, apply, now, active, send: transport.send })
    await ballot.install()
    observer().replicate(shared.failover, null)
  }
  async function setup(members, secret, id, value) {
    validate(members)
    if (!valid(secret) || !valid(id) || group || classic.joining || config.busy || !active())
      throw unavailable()
    stage(id, value, [])
    const initial = {
      members,
      name: local(),
      secret,
      term: 0,
      vote: null,
      commit: { term: 0, index: 0, id },
      started: false,
    }
    store.save(initial)
    group = initial
    await start()
  }
  async function dispatch(from, m, bootstrap) {
    if (!active()) throw unavailable()
    if (bootstrap) {
      const c = classic.state()
      if (
        !classic.managedReplica ||
        c.primary !== m.members[0].origin ||
        m.members[0].name !== from ||
        m.version !== version
      )
        throw unavailable()
      validate(m.members)
      if (m.op === 'hello' && !group && !classic.joining) {
        for (const u of m.upstreams) endpoint(u, false, config.allowPrivate)
        return { ok: true }
      }
      if (m.op === 'setup') {
        if (!group) await setup(m.members, m.secret, m.id, m.value)
        if (group.secret === m.secret) return { ok: true }
      }
      throw unavailable()
    }
    if (m.op === 'probe') {
      if (m.term !== ballot.term || m.id !== ballot.id || from !== ballot.leader || !shared.failover)
        throw unavailable()
      return { results: await checks(shared.failover) }
    }
    const result = await ballot.receive(from, m)
    const { available } = protocols.state()
    return {
      ...result,
      version,
      missing: Object.keys(available).filter((k) => !available[k] && shared.snapshot.protocols[k] !== 'off'),
    }
  }
  async function provision() {
    if (preparing || ballot.started || group.members[0].name !== local()) return
    preparing = true
    try {
      const { members, secret, commit } = group
      await Promise.allSettled(
        members.slice(1).map(async (p) => {
          if (await transport.send(p, { op: 'ping' }).catch(() => null)) return
          await transport.send(
            p,
            { op: 'setup', members, secret, version, id: commit.id, value: read(commit.id) },
            true,
          )
        }),
      )
    } finally {
      preparing = false
    }
  }
  async function activate(input) {
    const c = classic.state()
    if (
      settingUp ||
      group ||
      c.role !== 'primary' ||
      !c.managed ||
      input.confirmed !== true ||
      input.instance !== c.instance ||
      c.invites.length ||
      config.busy ||
      protocols.state().busy ||
      observer().editing ||
      observer().state().loadFailed
    )
      throw Error('Mitglieder prüfen und offene Einladungen widerrufen.')
    const members = [
      { name: c.name, origin: c.origin },
      ...c.peers.map((p, i) => ({ name: p.name, origin: address(input['origin' + i], privateIPs) })),
    ]
    validate(members)
    settingUp = true
    try {
      try {
        await Promise.all(
          members.slice(1).map(async (p) => {
            const r = await transport.send(
              p,
              { op: 'hello', members, version, upstreams: config.value.upstreams },
              true,
            )
            if (!r.ok) throw unavailable()
          }),
        )
      } catch {
        throw Error(
          'Alle Knoten müssen dieselbe Version verwenden und über ihre feste HTTPS-Adresse erreichbar sein. Adressen und Proxy prüfen.',
        )
      }
      const old = observer().saved()
      const value = {
        snapshot: {
          ...config.exportData(),
          protocols: protocols.share(),
          shared: { dohOrigin: classic.dohOrigin },
        },
        failover: old ? { ...old, mode: 'off', config: { ...old.config, apply: false } } : null,
      }
      await setup(members, random(), random(), { ...value, token: env.DOH_TOKEN, probe: classic.probeSecret })
      await provision()
      await tick()
      return { ok: true }
    } finally {
      settingUp = false
    }
  }
  async function change(kind, input, checkDnssec) {
    if (!ballot) throw unavailable()
    return ballot.change(async (data) => {
      if (kind === 'failover') return { ...data, failover: input }
      if (kind === 'protocols')
        return { ...data, snapshot: { ...data.snapshot, protocols: protocols.sharedPolicy(input) } }
      const draft = settings(null, config.allowPrivate)
      draft.install(data.snapshot)
      if (kind === 'refresh') {
        const rev = draft.revision
        await draft.refreshDue(now(), ballot.writable)
        if (rev === draft.revision) return
      } else await draft.update(input, checkDnssec)
      return { ...data, snapshot: { ...data.snapshot, ...draft.exportData() } }
    })
  }
  async function checks(value) {
    const { config, probeKey } = value
    const auth = probeKey || ((packet) => probeSignature(shared.probe, packet))
    return Promise.all(
      config.addresses.map(async (ip) => {
        try {
          await probe(config, ip, auth)
          return true
        } catch {
          return false
        }
      }),
    )
  }
  async function observe() {
    if (!ballot?.writable()) throw unavailable()
    const { term, id } = ballot,
      value = shared.failover
    await ballot.confirm(term, id)
    const results = await Promise.all(
      group.members.map((p) =>
        p.name === group.name
          ? checks(value)
          : transport.send(p, { op: 'probe', term, id, timeout: value.config.timeout + 3000 }).then(
              (r) => r.results,
              () => null,
            ),
      ),
    )
    ballot.guard(term, id)
    const votes = tally(value.config.addresses, results, Math.floor(group.members.length / 2) + 1)
    return { votes, confirm: () => ballot.confirm(term, id) }
  }
  function statistics(peer) {
    return statsTransport(download, peer.origin, group.name, credential(group.secret, group.name), privateIPs)
  }
  function reconcile() {
    const master = ballot.leader
    if (master !== lastLeader || lastTerm !== ballot.term) {
      reset()
      lastLeader = master
      lastTerm = ballot.term
      exchange =
        master && master !== group.name ? statistics(group.members.find((p) => p.name === master)) : null
    }
    observer().replicate(shared.failover, ballot.writable() ? ballot.term : null)
  }
  async function tick() {
    if (!ballot) return
    if (!ballot.started) await provision()
    await ballot.tick()
    reconcile()
  }
  if (group) await start()
  function state() {
    const c = classic.state()
    if (!group) return c
    const q = ballot.state()
    const { available } = protocols.state()
    const missing = Object.keys(available).filter(
      (k) => !available[k] && shared?.snapshot.protocols[k] !== 'off',
    )
    const nodes = q.nodes.map((p) => (p.name === group.name ? { ...p, version, missing } : p))
    const peers = nodes.filter((p) => p.name !== group.name)
    return {
      name: group.name,
      version,
      origin: c.origin,
      managed: true,
      secure: true,
      instance: c.instance + '-' + q.term + '-' + q.master,
      role: q.writable ? 'primary' : 'replica',
      primary: nodes.find((n) => n.name === q.master)?.origin ?? '',
      busy: q.busy,
      peers,
      quorum: { ...q, nodes, online: nodes.filter((n) => n.online).length },
    }
  }
  return {
    state,
    tick,
    observe,
    change,
    receive: transport.receive,
    get ha() {
      return !!group
    },
    get leader() {
      return ballot?.writable() ?? false
    },
    get identity() {
      return group ? group : classic.identity
    },
    get joining() {
      return settingUp || classic.joining
    },
    get sync() {
      return group ? (ballot.writable() ? null : tick) : classic.sync
    },
    get stats() {
      return group ? exchange : classic.stats
    },
    get snapshot() {
      return group ? null : classic.snapshot
    },
    get managedReplica() {
      return group ? true : classic.managedReplica
    },
    get probeSecret() {
      return group ? shared?.probe : classic.probeSecret
    },
    get dohOrigin() {
      return group ? shared.snapshot.shared.dohOrigin : classic.dohOrigin
    },
    get deviceToken() {
      return group ? shared?.token : env.DOH_TOKEN
    },
    authenticateDoh(key) {
      if (!group) return classic.authenticateDoh(key)
      if (!shared) return null
      if (authorized(shared.token, 'Bearer ' + key)) return 'Standardzugang'
      const device = config.value.devices.find((d) => d.id === key.split('.')[0])
      return device && authorized(deviceKey(shared.token, device.id), 'Bearer ' + key) ? device.name : null
    },
    authorize(name, bearer) {
      if (!group) return classic.authorize(name, bearer)
      return (
        ballot.writable() &&
        group.members.some((p) => p.name === name && name !== group.name) &&
        authorized(credential(group.secret, name), bearer)
      )
    },
    redeem: (...a) => !settingUp && !group && classic.redeem(...a),
    withdraw: (...a) => !settingUp && !group && classic.withdraw(...a),
    retiredReceipt: (...a) => !group && classic.retiredReceipt(...a),
    async admin(input) {
      if (group || settingUp) throw Error('Die Mitglieder der aktiven Wahlgruppe sind fest.')
      if (input.action === 'elect') return activate(input)
      return classic.admin(input)
    },
  }
}
