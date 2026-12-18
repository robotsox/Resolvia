import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { cluster } from './cluster.mjs'
import { storage } from './storage.mjs'
import { endpoint, httpsData } from './upstream.mjs'

const random = () => randomBytes(32).toString('base64url')
const digest = (value) => createHash('sha256').update(value).digest('base64url')
// A receipt is only a retirement notice. It cannot be used as a cluster credential.
const receipt = (name, tokenHash) => digest('dissolved:' + name + ':' + tokenHash)
const validKey = (s) => typeof s === 'string' && /^[\w-]{43}$/.test(s)
const matches = (value, hash) =>
  validKey(hash) && timingSafeEqual(Buffer.from(digest(value)), Buffer.from(hash))
const validName = (s) => typeof s === 'string' && /^[a-zA-Z0-9][\w.-]{0,59}$/.test(s)
export const deviceKey = (token, id) => id + '.' + createHmac('sha256', token).update(id).digest('base64url')
export const probeKey = (token) =>
  createHmac('sha256', token).update('resolvia-cluster-probes-v1').digest('base64url')
export function address(value, allowPrivate) {
  const url = endpoint(value, false, allowPrivate)
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash)
    throw Error('HTTPS-Adresse ohne Pfad angeben.')
  return url.origin
}

export function membership(env) {
  const store = storage(env.DATA_DIR || 'data', env.CLUSTER_STORAGE_SECRET, 'cluster')
  const retired = storage(env.DATA_DIR || 'data', env.CLUSTER_STORAGE_SECRET, 'cluster-retired')
  const saved = store.load()
  if (saved && (env.CLUSTER_PRIMARY || env.CLUSTER_TOKEN))
    throw Error('Gespeicherter Cluster und CLUSTER_TOKEN/CLUSTER_PRIMARY dürfen nicht kombiniert werden.')
  return { store, retired, saved, replica: !!(saved?.primary || env.CLUSTER_PRIMARY) }
}

export function manageCluster(
  env,
  settings,
  dns,
  persistence,
  {
    protocols,
    version,
    monitorState,
    download = httpsData,
    now = Date.now,
    canJoin = () => true,
    onJoin = () => {},
    onDetach = () => {},
    onForget = () => {},
  } = {},
) {
  const { store, retired } = persistence
  let saved = persistence.saved
  const origin = new URL(env.PUBLIC_ORIGIN).origin
  const legacy = !!(env.CLUSTER_TOKEN || env.CLUSTER_PRIMARY)
  const secure = origin.startsWith('https://')
  const allowPrivate = env.CLUSTER_PRIVATE === '1'
  const invites = new Map()
  let frozen = false,
    busy = false,
    cleanupFailed = false,
    joiningRecord
  let notices = new Set()
  try {
    notices = new Set(retired?.load() ?? [])
  } catch {
    console.warn('Auflösungshinweise nicht lesbar.')
  }
  const instance = () => (saved ? digest('instance:' + saved.token) : null)
  const signingKey = () =>
    saved?.primary
      ? settings.access?.probe
      : saved?.members
        ? probeKey(saved.scopedProbe ? saved.token : env.DOH_TOKEN)
        : undefined
  // Only irreversible DoH credential hashes and a purpose-specific probe key cross the wire.
  const access = () => ({
    standard: digest(env.DOH_TOKEN),
    devices: Object.fromEntries(
      settings.value.devices.map(({ id }) => [id, digest(deviceKey(env.DOH_TOKEN, id))]),
    ),
    probe: signingKey(),
  })
  function validate({ access, config }) {
    if (
      !validKey(access?.standard) ||
      !validKey(access.probe) ||
      !config.devices.every((d) => validKey(access.devices[d.id]))
    )
      throw Error('Ungültige Gerätezugänge.')
  }
  function shared() {
    const status = monitorState?.()
    const dohOrigin = saved?.dohOrigin || env.DOH_ORIGIN
    return {
      dohOrigin: dohOrigin ? new URL(dohOrigin).origin : undefined,
      failover: status?.config
        ? { config: status.config, mode: status.mode, hasProbeKey: status.hasProbeKey }
        : null,
    }
  }
  function build(record, beforeApply) {
    if (!record) return cluster(env, settings, dns, download, { protocols, shared, version, now })
    if (!secure) throw Error('Cluster benötigt HTTPS.')
    return cluster(
      { ...env, NODE_NAME: record.name, CLUSTER_PRIMARY: record.primary, CLUSTER_TOKEN: record.token },
      settings,
      dns,
      download,
      {
        protocols,
        version,
        now,
        shared,
        access,
        validate,
        beforeApply,
        current: () => !frozen && (saved === record || joiningRecord === record),
        dissolved(proof) {
          if (
            frozen ||
            !record.primary ||
            record !== saved ||
            !validKey(proof) ||
            !timingSafeEqual(Buffer.from(receipt(record.name, digest(record.token))), Buffer.from(proof))
          )
            throw Error('Ungültige Auflösungsbestätigung.')
          return detach()
        },
      },
    )
  }
  let active = build(saved)
  if (!persistence.quorum && saved?.primary && settings.ready)
    validate({ access: settings.access, config: settings.value })
  function save(record) {
    store.save(record)
    saved = record
  }
  function expire() {
    for (const [name, i] of invites) if (i.until <= now()) invites.delete(name)
  }
  function state() {
    expire()
    const current = active.state()
    const result = {
      ...current,
      origin,
      legacy,
      secure,
      managed: !!saved,
      instance: instance(),
      cleanupFailed,
      busy: busy || !!current.busy,
    }
    if (saved?.members) {
      const seen = result.peers
      result.peers = saved.members.map(
        ({ name }) =>
          seen.find((p) => p.name === name) ?? {
            name,
            seen: 0,
            current: false,
            status: 'waiting',
            version: null,
          },
      )
      result.invites = Array.from(invites, ([name, { until }]) => ({ name, until }))
    }
    return result
  }
  function redeem(name, code) {
    expire()
    const pending = invites.get(name)
    if (!saved?.members || !pending || !validKey(code) || !matches(code, pending.hash)) return null
    const token = random()
    save({ ...saved, members: [...saved.members, { name, hash: digest(token) }] })
    invites.delete(name)
    return { token, name, dohOrigin: saved.dohOrigin }
  }
  function retiredReceipt(name, bearer) {
    if (
      legacy ||
      !notices.size ||
      !validName(name) ||
      !bearer.startsWith('Bearer ') ||
      !validKey(bearer.slice(7))
    )
      return null
    const proof = receipt(name, digest(bearer.slice(7)))
    return notices.has(proof) ? proof : null
  }
  async function detach() {
    busy = true
    try {
      if (saved.primary && protocols) await protocols.inherit(null, finishDetach)
      else finishDetach()
    } finally {
      busy = false
    }
  }
  function finishDetach() {
    const standalone = build(null)
    const replica = !!saved.primary
    if (replica) cleanupFailed = !settings.restoreLocal(() => store.remove())
    else {
      if (saved.members.length) {
        const proofs = saved.members.map((m) => receipt(m.name, m.hash))
        retired.save(proofs)
        store.remove()
        notices = new Set(proofs)
      } else store.remove()
    }
    saved = null
    active = standalone
    invites.clear()
    if (replica) {
      dns.clearCache()
      dns.clearLog()
    }
    onDetach(replica)
  }
  function revoke(name) {
    save({ ...saved, members: saved.members.filter((m) => m.name !== name) })
    invites.delete(name)
    active.forget(name)
    onForget(name)
  }
  function withdraw(name, bearer) {
    if (!saved?.members || !authorize(name, bearer)) return false
    revoke(name)
    return true
  }
  function authorize(name, bearer) {
    if (!saved) return !!active.token && matches(bearer, digest('Bearer ' + active.token))
    const member = saved.members?.find((m) => m.name === name)
    return !!member && bearer.startsWith('Bearer ') && matches(bearer.slice(7), member.hash)
  }
  async function admin(input) {
    if (legacy) throw Error('Dieser Cluster wird über Umgebungsvariablen verwaltet.')
    if (!secure) throw Error('Für Cluster ist eine feste HTTPS-Adresse in PUBLIC_ORIGIN erforderlich.')
    if (busy) throw Error('Ein Beitritt läuft bereits.')
    const { action, name } = input
    if (!validName(name))
      throw Error(
        'Knotenname muss 1 bis 60 Zeichen haben. Erlaubt sind Buchstaben, Ziffern, Punkt, Bindestrich und Unterstrich.',
      )
    if (action === 'dissolve' || action === 'leave') {
      if (
        !saved ||
        action !== (saved.primary ? 'leave' : 'dissolve') ||
        input.confirmed !== true ||
        name !== saved.name ||
        input.instance !== instance()
      )
        throw Error('Knotenname und Bestätigung prüfen. Bei einem Rollenwechsel die Seite neu laden.')
      const previous = saved
      await detach()
      if (action === 'dissolve') return { ok: true }
      // The local exit must work even when the primary is unreachable.
      let notified = false
      try {
        const { data } = await download(new URL('/cluster/v1/leave?node=' + name, previous.primary), {
          token: previous.token,
          method: 'POST',
          allowPrivate,
          timeout: 4000,
          limit: 1024,
        })
        notified = JSON.parse(data)?.left === true
      } catch {
        /* The UI reports an unconfirmed withdrawal. */
      }
      return { ok: true, notified, cleanupFailed }
    }
    if (!saved && action === 'create') {
      const record = {
        name,
        token: random(),
        members: [],
        scopedProbe: true,
        dohOrigin: address(input.dohOrigin || env.DOH_ORIGIN || origin, true),
      }
      const candidate = build(record)
      save(record)
      active = candidate
      return { ok: true }
    }
    if (!saved && action === 'join') {
      if (!canJoin() || settings.busy)
        throw Error(
          'Laufende Listenaktualisierung abwarten und eine lokale Failover-Konfiguration vor dem Beitritt entfernen.',
        )
      const primary = address(input.primary, allowPrivate)
      if (primary === origin || !validKey(input.code) || input.confirmed !== true)
        throw Error('Hauptserver, Einladungscode und Bestätigung prüfen.')
      busy = true
      try {
        const { data } = await download(new URL('/cluster/v1/join?node=' + name, primary), {
          token: input.code,
          method: 'POST',
          allowPrivate,
          timeout: 12000,
          limit: 4096,
        })
        const reply = JSON.parse(data)
        if (reply.name !== name || !validKey(reply.token)) throw Error()
        const record = { name, primary, token: reply.token, dohOrigin: address(reply.dohOrigin, true) }
        const candidate = build(record, () => save(record))
        joiningRecord = record
        await candidate.sync()
        if (!saved) throw Error()
        active = candidate
        onJoin()
        return { ok: true }
      } catch {
        throw Error(
          'Beitritt fehlgeschlagen. HTTPS, Proxy, Knotenname und Code prüfen. Bereits registrierte Knoten vor einem neuen Versuch am Hauptserver widerrufen.',
        )
      } finally {
        joiningRecord = undefined
        busy = false
      }
    }
    if (!saved?.members) throw Error('Aktion auf diesem Server nicht verfügbar.')
    expire()
    if (action === 'invite') {
      if (name === saved.name || saved.members.some((m) => m.name === name))
        throw Error('Knotenname bereits vergeben.')
      if (!invites.has(name) && saved.members.length + invites.size >= 100)
        throw Error('Maximal 100 Replikate.')
      const code = random(),
        until = now() + 600000
      invites.set(name, { until, hash: digest(code) })
      return { name, code, until, primary: origin }
    }
    if (action === 'revoke') {
      revoke(name)
      return { ok: true }
    }
    throw Error('Unbekannte Cluster-Aktion.')
  }
  return {
    state,
    freeze() {
      frozen = true
      invites.clear()
    },
    bootstrap(name) {
      return saved?.primary
        ? saved.name === name
          ? digest(saved.token)
          : null
        : saved?.members?.find((m) => m.name === name)?.hash
    },
    admin,
    redeem,
    get identity() {
      return active.state
    },
    get joining() {
      return busy
    },
    get stats() {
      return active.stats
    },
    get sync() {
      return active.sync
    },
    get snapshot() {
      return active.snapshot
    },
    get dohOrigin() {
      return settings.shared?.dohOrigin || saved?.dohOrigin || env.DOH_ORIGIN || origin
    },
    get managedReplica() {
      return !!saved?.primary
    },
    get probeSecret() {
      return signingKey()
    },
    authenticateDoh(key) {
      if (!saved?.primary || !key || !settings.access) return null
      if (matches(key, settings.access.standard)) return 'Standardzugang'
      const d = settings.value.devices.find((d) => d.id === key.split('.')[0])
      return d && matches(key, settings.access.devices[d.id]) ? d.name : null
    },
    authorize,
    withdraw,
    retiredReceipt,
  }
}
