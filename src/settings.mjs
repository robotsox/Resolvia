import { localLists, saveLists, readSnapshot, writeSnapshot, removeLists } from './list-store.mjs'
import { normalizeRouting, changeProfile, compileProfiles } from './profiles.mjs'
import { changeZone, normalizeZones } from './zones.mjs'
import { displayNames } from './client-names.mjs'
import { changeRewrite, compileRewrites } from './rewrites.mjs'
import { strategies } from './upstream-pool.mjs'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync, unlinkSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { listLimits, listURL, downloadList, parseList, storedBytes } from './blocklists.mjs'
import { probeDnssec } from './dnssec.mjs'
import { endpoint, httpsData, dnsTransport } from './upstream.mjs'
export { parseList }

const defaults = {
  upstreams: ['https://cloudflare-dns.com/dns-query'],
  devices: [],
  rewrites: [],
  zones: [],
  clientLabels: [],
  lists: [],
  deny: [],
  allow: [],
  filtering: true,
  logging: true,
  retentionHours: 24,
  clientHours: 24,
  domainHours: 24,
  queryHours: 24,
  queryLimit: 250,
  cacheLimit: 2048,
  strategy: 'latency',
  dnssec: false,
}

const retentionKeys = ['retentionHours', 'clientHours', 'domainHours', 'queryHours']
const validHours = (n) => Number.isInteger(n) && n >= 0 && n <= 720
const validPage = (n) => Number.isInteger(n) && n >= 1 && n <= 1000
const validRetention = (n) => Number.isInteger(n) && n >= 1 && n <= 2160
const validLimit = (n) => Number.isInteger(n) && n >= 0 && n <= 65536

// Old nodes ignore unknown fields. They must see scoped records as disabled
// during rolling upgrades and after a rollback.
function serialized(config) {
  return {
    ...config,
    rewrites: config.rewrites.map((r) => {
      if (!r.clients) return r.networks === 'all' ? r : { ...r, enabled: false, networkEnabled: r.enabled }
      const saved = { ...r, networks: 'private', enabled: false, clientEnabled: r.enabled }
      // 0.7.2 understands keys and IPs only. Keep the whole rule paused there.
      return r.clients.paths.length ? { ...saved, clientEnabled: false, pathEnabled: r.enabled } : saved
    }),
  }
}

function store(path, value) {
  if (!path) return
  const tmp = path + '.tmp'
  writeFileSync(tmp, JSON.stringify(value), { mode: 0o600, flush: true })
  renameSync(tmp, path)
}

// A replica can later leave the cluster. Keep its local lists independent
// and migrate inactive policies once, without applying them to the resolver.
export function migrateLocalPolicies(dir, includeReplica) {
  try {
    const local = join(dir, 'config.json')
    if (existsSync(local)) {
      const cfg = JSON.parse(readFileSync(local, 'utf8'))
      if (cfg.lists?.length && !cfg.listRefs) localLists(dir, local)
    }
    const path = join(dir, 'replica.json')
    if (includeReplica && existsSync(path)) {
      const data = JSON.parse(readFileSync(path, 'utf8'))
      if (data.entries && data.config?.lists?.length)
        readSnapshot(dir, 'replica', data, (v) => store(path, v))
    }
  } catch {
    console.warn('Inaktive Listen bleiben zur Prüfung im bisherigen Format.')
  }
}
export function settings(dir, allowPrivate = false, download = httpsData, replica = false) {
  if (dir) mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = dir && join(dir, 'config.json')
  const replicaFile = dir && join(dir, 'replica.json')
  let installed = false,
    shared = null,
    inheritedModes = null,
    access = null
  function localConfig(read) {
    const value = read && file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { ...defaults }
    delete value.listRefs
    value.devices ??= []
    value.zones = normalizeZones(value.zones)
    value.clientLabels = displayNames(value.clientLabels)
    for (const key of retentionKeys) if (!validRetention(value[key])) value[key] = defaults[key]
    if (!validPage(value.queryLimit)) value.queryLimit = defaults.queryLimit
    value.cacheLimit ??= defaults.cacheLimit
    value.strategy ??= 'priority'
    value.dnssec ??= false
    if (typeof value.dnssec !== 'boolean') throw Error('Ungültige DNSSEC-Einstellung')
    if (!validLimit(value.cacheLimit)) throw Error('Ungültiges Cache-Limit')
    normalizeRouting(value)
    return value
  }
  let config = localConfig(!replica)
  let selectProfile = compileProfiles(config, blockReason)
  let policy = compileRewrites(config.rewrites, config.devices)
  config.rewrites = policy.rules
  const cache = new Map(),
    sizes = new Map()
  let refs = {}
  function storeLocal(next, changed) {
    if (!file) return
    if (!changed) return store(file, { ...serialized(next), listRefs: refs })
    const entries = Object.fromEntries(next.lists.map(({ id }) => [id, changed.get(id)]))
    saveLists(dir, 'local', entries, (versions) => {
      store(file, { ...serialized(next), listRefs: versions })
      refs = versions
    })
  }
  const busy = new Set()
  let denied,
    allowed,
    revision = 0,
    cacheRevision = 0
  function rebuild() {
    // One bit for manual rules and one per list (at most 16). Resolve names
    // only for a hit, without scanning large lists or storing arrays per domain.
    denied = new Map()
    allowed = new Set(config.allow)
    for (const entry of config.deny) denied.set(entry, 1)
    for (const [index, list] of config.lists.entries()) {
      if (!list.enabled) continue
      const bit = 2 << index
      for (const entry of cache.get(list.id)) denied.set(entry, (denied.get(entry) ?? 0) | bit)
    }
    selectProfile = compileProfiles(config, blockReason)
    revision++
    cacheRevision++
  }
  function save(
    changes,
    filtersChanged = ['lists', 'deny', 'allow'].some((key) => Object.hasOwn(changes, key)),
  ) {
    const next = { ...config, ...changes }
    normalizeRouting(next)
    const select = compileProfiles(next, blockReason)
    const rewrites = Object.hasOwn(changes, 'rewrites')
      ? compileRewrites(changes.rewrites, next.devices)
      : policy
    next.rewrites = rewrites.rules
    storeLocal(next, next.lists.length !== config.lists.length ? cache : null)
    policy = rewrites
    config = next
    selectProfile = select
    if (filtersChanged) rebuild()
    else {
      revision++
      if (
        !Object.hasOwn(changes, 'clientLabels') &&
        !Object.hasOwn(changes, 'cacheLimit') &&
        !Object.hasOwn(changes, 'retentionHours')
      )
        cacheRevision++
    }
  }
  function remember(id, entries, bytes = storedBytes(entries)) {
    cache.set(id, entries)
    sizes.set(id, bytes)
  }
  function loadLocal() {
    const data = localLists(dir, file)
    refs = data.refs
    return Object.entries(data.entries)
  }
  if (!replica) for (const [id, entries] of loadLocal()) remember(id, entries)
  else if (dir) migrateLocalPolicies(dir, false)
  function restoreLocal(disconnect) {
    // Validate the previous local files before committing the role change.
    const next = localConfig(true)
    const lists = loadLocal()
    if (
      !Array.isArray(next.deny) ||
      !Array.isArray(next.allow) ||
      lists.some(([, rows]) => !Array.isArray(rows) || !rows.every((v) => typeof v === 'string'))
    )
      throw Error('Lokale Einstellungen prüfen.')
    const rewrites = compileRewrites(next.rewrites, next.devices)
    disconnect()
    policy = rewrites
    next.rewrites = rewrites.rules
    config = next
    access = null
    replica = false
    inheritedModes = null
    shared = null
    installed = false
    cache.clear()
    sizes.clear()
    for (const [id, entries] of lists) remember(id, entries)
    rebuild()
    try {
      if (existsSync(replicaFile)) unlinkSync(replicaFile)
      removeLists(dir, 'replica')
    } catch {
      return false
    }
    return true
  }
  function install(snapshot, beforeApply, persist = true) {
    const { version, entries } = snapshot
    const next = {
      ...snapshot.config,
      zones: normalizeZones(snapshot.config.zones),
      clientLabels: displayNames(snapshot.config.clientLabels),
    }
    if (
      version !== 1 ||
      (next.dnssec !== undefined && typeof next.dnssec !== 'boolean') ||
      (next.strategy !== undefined && !strategies.includes(next.strategy)) ||
      retentionKeys.some((key) => next[key] !== undefined && !validRetention(next[key])) ||
      (next.queryLimit !== undefined && !validPage(next.queryLimit)) ||
      (next.cacheLimit !== undefined && !validLimit(next.cacheLimit)) ||
      !Array.isArray(next.devices) ||
      next.devices.length > 100 ||
      next.devices.some(
        (d) => typeof d.name !== 'string' || typeof d.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(d.id),
      ) ||
      !Array.isArray(next.lists) ||
      !Array.isArray(next.upstreams) ||
      !next.upstreams.length ||
      next.upstreams.length > 4 ||
      next.lists.length > listLimits.sources ||
      !Array.isArray(next.deny) ||
      !Array.isArray(next.allow) ||
      typeof next.logging !== 'boolean' ||
      typeof next.filtering !== 'boolean'
    )
      throw Error('Ungültiger Stand')
    normalizeRouting(next)
    for (const url of next.upstreams) endpoint(url, false, allowPrivate)
    let count = 0
    for (const list of next.lists) {
      const values = entries[list.id]
      if (
        (list.refreshHours !== undefined && !validHours(list.refreshHours)) ||
        typeof list.id !== 'string' ||
        !/^[a-f0-9-]{36}$/i.test(list.id) ||
        !Array.isArray(values) ||
        values.length !== list.count ||
        (count += values.length) > listLimits.entries ||
        !values.every((v) => typeof v === 'string')
      )
        throw Error('Ungültige Blockliste')
    }
    const rewrites = compileRewrites(next.rewrites, next.devices)
    if (replicaFile && persist && (beforeApply || installed || !existsSync(replicaFile)))
      writeSnapshot(dir, 'replica', snapshot, (value) => store(replicaFile, value))
    if (beforeApply) beforeApply()
    policy = rewrites
    next.rewrites = rewrites.rules
    for (const key of retentionKeys) next[key] ??= defaults[key]
    next.queryLimit ??= defaults.queryLimit
    next.cacheLimit ??= defaults.cacheLimit
    next.strategy ??= 'priority'
    next.dnssec ??= false
    access = snapshot.access ?? null
    inheritedModes = snapshot.protocols ?? null
    shared = snapshot.shared ?? null
    cache.clear()
    sizes.clear()
    for (const list of next.lists) remember(list.id, entries[list.id])
    config = next
    installed = true
    rebuild()
  }
  if (replica && existsSync(replicaFile))
    install(
      readSnapshot(dir, 'replica', JSON.parse(readFileSync(replicaFile, 'utf8')), (value) =>
        store(replicaFile, value),
      ),
      undefined,
      false,
    )
  else rebuild()

  async function refresh(id, addition) {
    const current = config.lists.find((item) => item.id === id) ?? addition
    if (!current) throw Error('Liste fehlt.')
    if (busy.size) throw Error('Eine Blockliste wird bereits geladen. Bitte kurz warten.')
    busy.add(id)
    try {
      const url = listURL(current.url)
      const others = config.lists.filter((l) => l.id !== id)
      if (others.some((l) => l.url === url.href)) throw Error('Liste bereits vorhanden.')
      const remaining = listLimits.entries - others.reduce((sum, l) => sum + l.count, 0)
      const available =
        listLimits.storedMiB * 1024 * 1024 - others.reduce((sum, l) => sum + sizes.get(l.id), 0)
      const { entries, bytes } = await downloadList(download, url, remaining, available)
      const item = {
        ...current,
        url: url.href,
        count: entries.length,
        updated: Date.now(),
        retryAt: 0,
        error: null,
      }
      const lists = addition ? [...config.lists, item] : config.lists.map((l) => (l.id === id ? item : l))
      storeLocal({ ...config, lists }, new Map(cache).set(id, entries))
      remember(id, entries, bytes)
      config = { ...config, lists }
      rebuild()
    } catch (error) {
      const message =
        'Abruf fehlgeschlagen: ' +
        (error.name === 'AbortError' ? 'Zeitlimit von 90 Sekunden überschritten.' : error.message)
      if (!addition)
        save(
          {
            lists: config.lists.map((l) =>
              l.id === id ? { ...l, error: message, retryAt: Date.now() + 3600000 } : l,
            ),
          },
          false,
        )
      throw Error(message)
    } finally {
      busy.delete(id)
    }
  }
  function matches(name) {
    if (!config.filtering || !denied.size) return 0
    let hit = 0
    while (name) {
      if (allowed.size && allowed.has(name)) return 0
      hit |= denied.get(name) ?? 0
      const dot = name.indexOf('.')
      if (dot === -1) break
      name = name.slice(dot + 1)
    }
    return hit
  }
  function blockReason(name, filter = -1) {
    const mask = matches(name) & filter
    if (!mask) return
    const lists = []
    for (let i = 0; i < config.lists.length; i++) if (mask & (2 << i)) lists.push(config.lists[i].name)
    return { lists, manual: !!(mask & 1) }
  }
  async function update(
    {
      action,
      id,
      url,
      refreshHours,
      name,
      type,
      value,
      ttl,
      networks,
      clients,
      server,
      port,
      protocol,
      clientLabels,
      upstreams,
      fallbacks,
      profile,
      minutes,
      prefetch,
      negative,
      staleSeconds,
      deny,
      allow,
      enabled,
      cacheLimit,
      autoCache = false,
      warmup = config.warmup ?? false,
      retentionHours,
      clientHours,
      domainHours,
      queryHours = config.queryHours,
      queryLimit = config.queryLimit,
      strategy = config.strategy,
      dnssec = config.dnssec,
    },
    probe = probeDnssec,
  ) {
    switch (action) {
      case 'profile':
      case 'removeProfile':
      case 'pauseProfile':
        save({ profiles: changeProfile(config, action, id, profile, minutes) })
        break
      case 'cachePolicy':
        save({ prefetch, negative, staleSeconds, warmup })
        break
      case 'zone':
      case 'removeZone':
        save({ zones: changeZone(config.zones, { action, id, name, server, port, protocol, enabled }) })
        break
      case 'clientLabels':
        if (!Array.isArray(clientLabels)) throw Error('Anzeigenamen fehlen.')
        save({ clientLabels: displayNames(clientLabels) })
        break
      case 'rewrite':
      case 'removeRewrite':
        save({
          rewrites: changeRewrite(config.rewrites, {
            action,
            id,
            name,
            type,
            value,
            ttl,
            enabled,
            networks,
            clients,
          }),
        })
        break
      case 'retention':
        if (!validPage(queryLimit)) throw Error('Bitte 1 bis 1000 Abfragen pro Seite wählen.')
        if (![retentionHours, clientHours, domainHours, queryHours].every(validRetention))
          throw Error('Aufbewahrung auf 1 bis 2160 ganze Stunden einstellen.')
        save({ retentionHours, clientHours, domainHours, queryHours, queryLimit })
        break
      case 'cacheLimit':
        if (!validLimit(cacheLimit))
          throw Error('Cache-Limit muss eine ganze Zahl zwischen 0 und 65.536 sein.')
        save({ cacheLimit, autoCache })
        break
      case 'device':
        if (
          !name?.trim() ||
          name.length > 50 ||
          config.devices.length >= 100 ||
          config.devices.some((d) => d.name === name.trim())
        )
          throw Error('Eindeutigen Namen angeben (max. 100 Geräte).')
        save({ devices: [...config.devices, { id: randomUUID(), name: name.trim() }] })
        break
      case 'revoke':
        save({
          devices: config.devices.filter((d) => d.id !== id),
          rewrites: config.rewrites.map((r) => {
            if (!r.clients?.devices.includes(id)) return r
            const devices = r.clients.devices.filter((key) => key !== id)
            return {
              ...r,
              clients: { ...r.clients, devices },
              enabled: r.enabled && devices.length + r.clients.ips.length + r.clients.paths.length > 0,
            }
          }),
          profiles: config.profiles.map((p) => ({ ...p, devices: p.devices.filter((k) => k !== id) })),
        })
        break
      case 'upstreams': {
        if (!Array.isArray(upstreams) || !upstreams.length || upstreams.length > 4)
          throw Error('Bitte 1 bis 4 Upstreams wählen.')
        const values = upstreams.map((s) => endpoint(s, false, allowPrivate).href)
        if (!strategies.includes(strategy)) throw Error('Ungültige Upstream-Strategie.')
        if (typeof dnssec !== 'boolean') throw Error('Ungültige DNSSEC-Einstellung')
        const unique = [...new Set(values)]
        if (dnssec) {
          const transport = probe === probeDnssec ? dnsTransport(allowPrivate) : null
          const version = revision
          try {
            const results = await Promise.all(unique.map((value) => probe(value, transport?.exchange)))
            const failed = results.findIndex((r) => r.status !== 'supported')
            if (failed >= 0)
              throw Error(
                'Server ' +
                  (failed + 1) +
                  ' hat den DNSSEC-Test nicht bestanden. Auswahl prüfen oder DNSSEC deaktivieren.',
              )
            if (version !== revision) throw Error('Einstellungen wurden geändert. Bitte neu laden.')
          } finally {
            transport?.close()
          }
        }
        const reserve =
          fallbacks === undefined
            ? config.fallbacks.filter((u) => unique.includes(u))
            : fallbacks.map((u) => endpoint(u, false, allowPrivate).href)
        if (config.profiles.some((p) => p.upstreams.some((u) => !unique.includes(u) || reserve.includes(u))))
          throw Error('Eine Gruppe verwendet diesen Server. Ändere zuerst die Gruppe.')
        save({ upstreams: unique, fallbacks: reserve, strategy, dnssec })
        break
      }
      case 'rules':
        save({ deny: parseList(deny, true), allow: parseList(allow, true) })
        break
      case 'logging':
      case 'filtering':
        if (typeof enabled !== 'boolean') throw Error('Ungültiger Wert')
        save({ [action]: enabled })
        break
      case 'listInterval':
        if (busy.has(id) || !cache.has(id)) throw Error('Liste fehlt oder wird gerade aktualisiert.')
        if (!validHours(refreshHours)) throw Error('Intervall auf 0 bis 720 ganze Stunden einstellen.')
        save({ lists: config.lists.map((l) => (l.id === id ? { ...l, refreshHours } : l)) }, false)
        break
      case 'add': {
        if (refreshHours === undefined) refreshHours = 24
        if (!validHours(refreshHours)) throw Error('Intervall auf 0 bis 720 ganze Stunden einstellen.')
        const href = listURL(url).href
        if (
          !name?.trim() ||
          name.length > 70 ||
          config.lists.length >= listLimits.sources ||
          config.lists.some((l) => listURL(l.url).href === href)
        )
          throw Error('Name fehlt, Liste bereits vorhanden oder Limit erreicht.')
        const key = randomUUID()
        await refresh(key, { id: key, url: href, name: name.trim(), enabled: true, refreshHours })
        break
      }
      case 'refresh':
        await refresh(id)
        break
      case 'toggle':
      case 'remove':
        if (busy.has(id) || !cache.has(id)) throw Error('Liste fehlt oder wird gerade aktualisiert.')
        if (action === 'toggle')
          save({ lists: config.lists.map((l) => (l.id === id ? { ...l, enabled: !l.enabled } : l)) })
        else {
          save({
            lists: config.lists.filter((l) => l.id !== id),
            profiles: config.profiles.map((p) => ({ ...p, lists: p.lists?.filter((k) => k !== id) ?? null })),
          })
          cache.delete(id)
          sizes.delete(id)
        }
        break
      default:
        throw Error('Unbekannte Aktion')
    }
  }
  return {
    listLimits,
    get busy() {
      return busy.size > 0
    },
    get shared() {
      return shared
    },
    get inheritedModes() {
      return inheritedModes
    },
    get access() {
      return access
    },
    get value() {
      return config
    },
    get count() {
      return denied.size
    },
    get cacheRevision() {
      return cacheRevision
    },
    get revision() {
      return revision
    },
    allowPrivate,
    blocked: (name) => matches(name) !== 0,
    blockReason,
    profile: (ip, id) => (config.profiles.length ? selectProfile(ip, id) : undefined),
    reverse: (name, clientIP, zone, deviceId, path) => policy.reverse(name, clientIP, zone, deviceId, path),
    rewrite: (name, clientIP, allScopes, deviceId, path) =>
      policy.lookup(name, clientIP, allScopes, deviceId, path),
    update,
    install,
    restoreLocal,
    get ready() {
      return !replica || installed
    },
    exportData: () => ({ version: 1, config: serialized(config), entries: Object.fromEntries(cache) }),
    async refreshDue(now = Date.now(), active = () => true) {
      for (const { id } of config.lists) {
        if (!active() || busy.size) return
        const l = config.lists.find((item) => item.id === id)
        if (!l?.enabled) continue
        const hours = l.refreshHours ?? 24
        if (hours && now >= (l.retryAt || l.updated + hours * 3600000)) await refresh(id).catch(() => {})
      }
    },
  }
}
