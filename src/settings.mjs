import { strategies } from './upstream-pool.mjs'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync, unlinkSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { isIP } from 'node:net'
import { domain } from './wire.mjs'
import { endpoint, httpsData } from './upstream.mjs'

const defaults = {
  upstreams: ['https://cloudflare-dns.com/dns-query'],
  devices: [],
  lists: [],
  deny: [],
  allow: [],
  filtering: true,
  logging: true,
  cacheLimit: 2048,
  strategy: 'latency',
}

const validLimit = (n) => Number.isInteger(n) && n >= 0 && n <= 65536

export function parseList(text, strict = false) {
  const values = new Set()
  for (let line of text.split('\n')) {
    line = line.split('#', 1)[0].trim()
    if (!line || line.startsWith('!')) continue
    const parts = line.split(/\s+/)
    const hosts = isIP(parts[0]) && parts.length > 1
    if (!hosts && parts.length !== 1) {
      if (strict) throw Error('Bitte eine Domain pro Zeile angeben.')
      continue
    }
    for (const word of hosts ? parts.slice(1) : parts) {
      const name = domain(word.replace(/^\|\|([^\^]+)\^$/, '$1').replace(/^\*\./, ''))
      if (!name || isIP(name) || !name.includes('.') || name.endsWith('.localhost')) {
        if (strict) throw Error('Ungültige Domain: ' + word.slice(0, 80))
        continue
      }
      values.add(name)
    }
  }
  return [...values]
}

function store(path, value) {
  const tmp = path + '.tmp'
  writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 })
  renameSync(tmp, path)
}

export function settings(dir, allowPrivate = false, download = httpsData, replica = false) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = join(dir, 'config.json')
  const replicaFile = join(dir, 'replica.json')
  let installed = false,
    access = null
  let config = !replica && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { ...defaults }
  config.devices ??= []
  config.cacheLimit ??= defaults.cacheLimit
  config.strategy ??= 'priority'
  if (!validLimit(config.cacheLimit)) throw Error('Ungültiges Cache-Limit')
  const cache = new Map()
  const path = (id) => join(dir, id + '.json')
  const busy = new Set()
  let denied,
    allowed,
    revision = 0,
    cacheRevision = 0
  function rebuild() {
    denied = new Set(config.deny)
    allowed = new Set(config.allow)
    for (const list of config.lists) {
      if (list.enabled) for (const entry of cache.get(list.id)) denied.add(entry)
    }
    revision++
    cacheRevision++
  }
  function save(changes) {
    const next = { ...config, ...changes }
    store(file, next)
    config = next
    if (Object.hasOwn(changes, 'cacheLimit')) revision++
    else rebuild()
  }
  for (const list of config.lists) cache.set(list.id, JSON.parse(readFileSync(path(list.id), 'utf8')))
  function install(snapshot, beforeApply) {
    const { version, config: next, entries } = snapshot
    if (
      version !== 1 ||
      (next.strategy !== undefined && !strategies.includes(next.strategy)) ||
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
      next.lists.length > 16 ||
      !Array.isArray(next.deny) ||
      !Array.isArray(next.allow) ||
      typeof next.logging !== 'boolean' ||
      typeof next.filtering !== 'boolean'
    )
      throw Error('Ungültiger Stand')
    for (const url of next.upstreams) endpoint(url, false, allowPrivate)
    let count = 0
    for (const list of next.lists) {
      const values = entries[list.id]
      if (
        typeof list.id !== 'string' ||
        !/^[a-f0-9-]{36}$/i.test(list.id) ||
        !Array.isArray(values) ||
        values.length !== list.count ||
        (count += values.length) > 500000 ||
        !values.every((v) => typeof v === 'string')
      )
        throw Error('Ungültige Blockliste')
    }
    if (beforeApply || installed || !existsSync(replicaFile)) store(replicaFile, snapshot)
    beforeApply?.()
    next.cacheLimit ??= defaults.cacheLimit
    next.strategy ??= 'priority'
    access = snapshot.access ?? null
    cache.clear()
    for (const list of next.lists) cache.set(list.id, entries[list.id])
    config = next
    installed = true
    rebuild()
  }
  if (replica && existsSync(replicaFile)) install(JSON.parse(readFileSync(replicaFile, 'utf8')))
  else rebuild()

  async function refresh(id, addition) {
    const current = config.lists.find((item) => item.id === id) ?? addition
    if (!current || busy.has(id)) throw Error('Liste fehlt oder wird gerade aktualisiert.')
    busy.add(id)
    try {
      const url = endpoint(current.url, true)
      const { data } = await download(url, { limit: 12 * 1024 * 1024, timeout: 20000 })
      const text = data.toString('utf8')
      if (text.trimStart().startsWith('<')) throw Error('HTML statt einer Blockliste erhalten.')
      const entries = parseList(text)
      if (!entries.length) throw Error('Keine gültigen Domains gefunden.')
      const others = config.lists.filter((l) => l.id !== id)
      if (others.reduce((sum, l) => sum + l.count, entries.length) > 500000)
        throw Error('Maximal 500.000 Listeneinträge insgesamt.')
      const item = { ...current, count: entries.length, updated: Date.now(), error: null }
      store(path(id), entries)
      cache.set(id, entries)
      save({ lists: addition ? [...others, item] : config.lists.map((l) => (l.id === id ? item : l)) })
    } catch (error) {
      const message = 'Abruf fehlgeschlagen: ' + error.message
      if (!addition) save({ lists: config.lists.map((l) => (l.id === id ? { ...l, error: message } : l)) })
      throw Error(message)
    } finally {
      busy.delete(id)
    }
  }
  function blocked(name) {
    if (!config.filtering) return false
    let hit = false
    while (name) {
      if (allowed.has(name)) return false
      if (denied.has(name)) hit = true
      const dot = name.indexOf('.')
      if (dot === -1) break
      name = name.slice(dot + 1)
    }
    return hit
  }
  async function update({
    action,
    id,
    url,
    name,
    upstreams,
    deny,
    allow,
    enabled,
    cacheLimit,
    strategy = config.strategy,
  }) {
    switch (action) {
      case 'cacheLimit':
        if (!validLimit(cacheLimit))
          throw Error('Cache-Limit muss eine ganze Zahl zwischen 0 und 65.536 sein.')
        save({ cacheLimit })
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
        save({ devices: config.devices.filter((d) => d.id !== id) })
        break
      case 'upstreams': {
        if (!Array.isArray(upstreams) || !upstreams.length || upstreams.length > 4)
          throw Error('Bitte 1 bis 4 Upstreams wählen.')
        const values = upstreams.map((s) => endpoint(s, false, allowPrivate).href)
        if (!strategies.includes(strategy)) throw Error('Ungültige Upstream-Strategie.')
        save({ upstreams: [...new Set(values)], strategy })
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
      case 'add': {
        const href = endpoint(url, true).href
        if (
          !name?.trim() ||
          name.length > 70 ||
          config.lists.length + busy.size >= 16 ||
          config.lists.some((l) => l.url === href)
        )
          throw Error('Name fehlt, Liste bereits vorhanden oder Limit erreicht.')
        const key = randomUUID()
        await refresh(key, { id: key, url: href, name: name.trim(), enabled: true })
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
          save({ lists: config.lists.filter((l) => l.id !== id) })
          cache.delete(id)
          unlinkSync(path(id))
        }
        break
      default:
        throw Error('Unbekannte Aktion')
    }
  }
  return {
    get busy() {
      return busy.size > 0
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
    blocked,
    update,
    install,
    get ready() {
      return !replica || installed
    },
    exportData: () => ({ version: 1, config, entries: Object.fromEntries(cache) }),
    async refreshDue() {
      for (const l of config.lists) {
        if (l.enabled && Date.now() - l.updated >= 86400000) await refresh(l.id).catch(() => {})
      }
    },
  }
}
