import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { cluster } from './cluster.mjs'
import { storage } from './storage.mjs'
import { endpoint, httpsData } from './upstream.mjs'

const random = () => randomBytes(32).toString('base64url')
const digest = (value) => createHash('sha256').update(value).digest('base64url')
const validKey = (s) => typeof s === 'string' && /^[\w-]{43}$/.test(s)
const matches = (value, hash) =>
  validKey(hash) && timingSafeEqual(Buffer.from(digest(value)), Buffer.from(hash))
const validName = (s) => typeof s === 'string' && /^[a-zA-Z0-9][\w.-]{0,59}$/.test(s)
export const deviceKey = (token, id) => id + '.' + createHmac('sha256', token).update(id).digest('base64url')
export const probeKey = (token) =>
  createHmac('sha256', token).update('resolvia-cluster-probes-v1').digest('base64url')
function address(value, allowPrivate) {
  const url = endpoint(value, false, allowPrivate)
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash)
    throw Error('HTTPS-Adresse ohne Pfad angeben.')
  return url.origin
}

export function membership(env) {
  const store = storage(env.DATA_DIR || 'data', env.CLUSTER_STORAGE_SECRET, 'cluster')
  const saved = store.load()
  if (saved && (env.CLUSTER_PRIMARY || env.CLUSTER_TOKEN))
    throw Error('Gespeicherter Cluster und CLUSTER_TOKEN/CLUSTER_PRIMARY dürfen nicht kombiniert werden.')
  return { store, saved, replica: !!(saved?.primary || env.CLUSTER_PRIMARY) }
}

export function manageCluster(
  env,
  settings,
  dns,
  persistence,
  { download = httpsData, now = Date.now, canJoin = () => true, onJoin = () => {} } = {},
) {
  const { store } = persistence
  let saved = persistence.saved
  const origin = new URL(env.PUBLIC_ORIGIN).origin
  const legacy = !!(env.CLUSTER_TOKEN || env.CLUSTER_PRIMARY)
  const secure = origin.startsWith('https://')
  const allowPrivate = env.CLUSTER_PRIVATE === '1'
  const invites = new Map()
  let busy = false
  // Only irreversible DoH credential hashes and a purpose-specific probe key cross the wire.
  const access = () => ({
    standard: digest(env.DOH_TOKEN),
    devices: Object.fromEntries(
      settings.value.devices.map(({ id }) => [id, digest(deviceKey(env.DOH_TOKEN, id))]),
    ),
    probe: probeKey(env.DOH_TOKEN),
  })
  function validate({ access, config }) {
    if (
      !validKey(access?.standard) ||
      !validKey(access.probe) ||
      !config.devices.every((d) => validKey(access.devices[d.id]))
    )
      throw Error('Ungültige Gerätezugänge.')
  }
  function build(record, beforeApply) {
    if (!record) return cluster(env, settings, dns, download)
    if (!secure) throw Error('Cluster benötigt HTTPS.')
    return cluster(
      { ...env, NODE_NAME: record.name, CLUSTER_PRIMARY: record.primary, CLUSTER_TOKEN: record.token },
      settings,
      dns,
      download,
      { access, validate, beforeApply },
    )
  }
  let active = build(saved)
  if (saved?.primary && settings.ready) validate({ access: settings.access, config: settings.value })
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
      busy: busy || !!current.busy,
    }
    if (saved?.members) {
      const seen = result.peers
      result.peers = saved.members.map(
        ({ name }) => seen.find((p) => p.name === name) ?? { name, seen: 0, current: false },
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
  async function admin(input) {
    if (legacy) throw Error('Dieser Cluster wird über Umgebungsvariablen verwaltet.')
    if (!secure) throw Error('Für Cluster ist eine feste HTTPS-Adresse in PUBLIC_ORIGIN erforderlich.')
    if (busy) throw Error('Ein Beitritt läuft bereits.')
    const { action, name } = input
    if (!validName(name))
      throw Error(
        'Knotenname muss 1 bis 60 Zeichen haben. Erlaubt sind Buchstaben, Ziffern, Punkt, Bindestrich und Unterstrich.',
      )
    if (!saved && action === 'create') {
      const record = {
        name,
        token: random(),
        members: [],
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
      save({ ...saved, members: saved.members.filter((m) => m.name !== name) })
      invites.delete(name)
      active.forget(name)
      return { ok: true }
    }
    throw Error('Unbekannte Cluster-Aktion.')
  }
  return {
    state,
    admin,
    redeem,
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
      return saved?.dohOrigin || env.DOH_ORIGIN || origin
    },
    get managedReplica() {
      return !!saved?.primary
    },
    get probeSecret() {
      return saved?.primary ? settings.access?.probe : probeKey(env.DOH_TOKEN)
    },
    authenticateDoh(key) {
      if (!saved?.primary || !key || !settings.access) return null
      if (matches(key, settings.access.standard)) return 'Standardzugang'
      const d = settings.value.devices.find((d) => d.id === key.split('.')[0])
      return d && matches(key, settings.access.devices[d.id]) ? d.name : null
    },
    authorize(name, bearer) {
      if (!saved) return !!active.token && matches(bearer, digest('Bearer ' + active.token))
      const member = saved.members?.find((m) => m.name === name)
      return !!member && bearer.startsWith('Bearer ') && matches(bearer.slice(7), member.hash)
    },
  }
}
