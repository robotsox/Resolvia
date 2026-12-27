import { rememberAddress } from './public-ip.mjs'
import { archiveStore } from './archive-store.mjs'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { grid, interval } from './period.mjs'
import { topRows, domainRanks, clientKey } from './statistics.mjs'

export { interval }
const fields = [
  'total',
  'blocked',
  'cached',
  'eligible',
  'errors',
  'ms',
  'shared',
  'misses',
  'evictions',
  'rewritten',
  'secure',
  'insecure',
  'bogus',
  'indeterminate',
  'negativeHits',
  'staleHits',
  'prefetches',
  'refreshed',
  'fallbacks',
  'ipv4',
  'ipv6',
  'knownQueries',
  'publicQueries',
]
const categories = ['clients', 'upstreams', 'domains']
const empty = () => Object.fromEntries(fields.map((key) => [key, 0]))
const groups = () => ({ clients: new Map(), upstreams: new Map(), domains: new Map() })

// Keep only the live dashboard's rankings in RAM. Older quarters are loaded
// one day at a time, and each category expires independently.
export function historyStore(settings, dir, clock = Date.now, pool) {
  const history = new Map(),
    minutes = new Map(),
    rankings = new Map()
  const folder = dir && join(dir, 'statistics')
  let file,
    lastMeasurements = '[]'
  const dirty = new Set(),
    saved = new Map()
  let firstMinute = Math.floor(clock() / 60000)
  let changed = false,
    failed = false,
    generation = 0,
    reading = false
  function warn() {
    if (!failed) console.warn('Statistikdateien nicht lesbar oder nicht beschreibbar. Datenvolume prüfen.')
    failed = true
  }
  function limits() {
    const { retentionHours = 24, clientHours = 24, domainHours = 24, logging } = settings.value
    const now = Math.floor(clock() / interval)
    const start = (hours) => now - hours * 4 + 1
    return {
      now,
      history: start(retentionHours),
      clients: logging ? start(clientHours) : Infinity,
      domains: logging ? start(domainHours) : Infinity,
      upstreams: logging ? start(retentionHours) : Infinity,
    }
  }
  function prune() {
    const limit = limits()
    const minute = Math.floor(clock() / 60000)
    const earliest = minute - Math.min(24, settings.value.retentionHours ?? 24) * 60 + 1
    firstMinute = Math.min(minute, Math.max(firstMinute, earliest))
    for (const [map, from, to] of [
      [history, limit.history, limit.now],
      [minutes, earliest, minute],
    ]) {
      for (const key of map.keys()) {
        if (key >= from && key <= to) continue
        map.delete(key)
        changed = true
      }
    }
    for (const [key, row] of rankings) {
      for (const kind of categories) if (key < limit[kind] || key > limit.now) row[kind].clear()
      if (key < limit.now - 95) {
        rankings.delete(key)
        if (!history.has(key)) dirty.delete(key)
      }
    }
    return limit
  }
  function checkpoint(clear = false) {
    const limit = prune()
    if (!file) return
    try {
      const expired = []
      for (const [key, kinds] of saved)
        for (const kind of kinds) if (clear || key < limit[kind] || key > limit.now) expired.push([key, kind])
      const rows = pool?.measurements() ?? []
      const next = JSON.stringify(rows)
      if (!changed && !expired.length && next === lastMeasurements) return
      const written = []
      file.checkpoint(limit, history, dirty, minutes, firstMinute, () => {
        if (next !== lastMeasurements) file.saveMeasurements(rows)
        for (const [key, kind] of expired) file.remove(key, kind)
        for (const key of dirty) {
          const row = rankings.get(key)
          if (!row) continue
          for (const kind of categories) {
            if (!row[kind].size) continue
            saveRank(key, kind, row[kind])
            written.push([key, kind])
          }
        }
      })
      for (const [key, kind] of expired) {
        const kinds = saved.get(key)
        kinds.delete(kind)
        if (!kinds.size) saved.delete(key)
      }
      for (const [key, kind] of written) {
        if (!saved.has(key)) saved.set(key, new Set())
        saved.get(key).add(kind)
      }
      lastMeasurements = next
      dirty.clear()
      changed = failed = false
    } catch {
      warn()
    }
  }
  function saveRank(key, kind, values) {
    file.saveRank(
      key,
      kind,
      Array.from(values, ([label, value]) => (Array.isArray(value) ? [label, ...value] : [label, value])),
    )
  }
  function loadRank(key, kind) {
    const rows = file.rank(key, kind)
    if (rows.length > 1000) throw Error()
    return new Map(rows.map(([label, ...values]) => [label, values.length === 1 ? values[0] : values]))
  }
  if (folder) {
    try {
      file = archiveStore(folder, fields)
      const data = file.load(history, saved)
      if (pool) {
        const rows = file.measurements()
        lastMeasurements = JSON.stringify(rows)
        pool.restore(rows)
      }
      for (const row of history.values()) {
        row.ipv4 ??= 0
        row.ipv6 ??= 0
        row.knownQueries ??= 0
        row.publicQueries ??= 0
      }
      if (data) {
        for (const [key, value] of data.minutes) minutes.set(key, value)
        firstMinute = data.firstMinute ?? Math.min(firstMinute, ...minutes.keys())
      }
      checkpoint()
      const { now } = limits()
      for (let key = now - 95; key <= now; key++) {
        if (!saved.has(key)) continue
        const row = groups()
        for (const kind of saved.get(key)) {
          try {
            row[kind] = loadRank(key, kind)
          } catch {
            warn()
          }
        }
        rankings.set(key, row)
      }
    } catch {
      warn()
    }
  }
  function slot(time = clock()) {
    const key = Math.floor(time / interval)
    if (!history.has(key)) history.set(key, empty())
    changed = true
    if (file) dirty.add(key)
    return history.get(key)
  }
  function record(event, eligible) {
    const key = Math.floor(event.time / interval)
    const row = slot(event.time)
    row.total++
    if (event.ipVersion === 4) row.ipv4++
    if (event.ipVersion === 6) row.ipv6++
    if (event.access === 'known') row.knownQueries++
    if (event.access === 'public') row.publicQueries++
    if (event.profileId) {
      const byId = (row.profiles ??= {})
      const group = (byId[event.profileId] ??= { total: 0, blocked: 0, cached: 0, errors: 0, ms: 0 })
      group.total++
      if (['blocked', 'cached', 'errors'].includes(event.kind)) group[event.kind]++
      group.ms += event.ms
    }
    if (event.dnssec) row[event.dnssec]++
    if (eligible) row.eligible++
    row.ms += event.ms
    if (event.kind !== 'forward') row[event.kind]++
    const minute = Math.floor(event.time / 60000)
    minutes.set(minute, (minutes.get(minute) ?? 0) + 1)
    if (!settings.value.logging) return
    if (!rankings.has(key)) rankings.set(key, groups())
    return rankings.get(key)
  }
  function profileTotals(from = -Infinity, to = Infinity) {
    if (!settings.value.profiles?.length) return {}
    const ids = new Set(settings.value.profiles.map((p) => p.id))
    const result = {}
    for (const [k, row] of history) {
      if (!row.profiles || k < from || k >= to) continue
      for (const [id, values] of Object.entries(row.profiles)) {
        if (!ids.has(id)) continue
        const target = (result[id] ??= {})
        for (const [key, n] of Object.entries(values)) target[key] = (target[key] ?? 0) + n
      }
    }
    return result
  }
  function summary() {
    prune()
    const totals = {
      hits: 0,
      misses: 0,
      evictions: 0,
      shared: 0,
      negativeHits: 0,
      staleHits: 0,
      prefetches: 0,
      refreshed: 0,
      fallbacks: 0,
    }
    const daily = new Map()
    for (const [key, row] of history) {
      totals.hits += row.cached
      for (const k of [
        'misses',
        'evictions',
        'shared',
        'negativeHits',
        'staleHits',
        'prefetches',
        'refreshed',
        'fallbacks',
      ])
        totals[k] += row[k]
      const time = Math.floor(key / 96) * 86400000
      if (!daily.has(time)) daily.set(time, { time, ...empty() })
      const day = daily.get(time)
      for (const k of fields) day[k] += row[k]
    }
    return { totals, daily: [...daily.values()].reverse(), storageError: failed }
  }
  async function dayRanks(day) {
    const { now } = limits()
    if (
      reading ||
      !Number.isSafeInteger(day) ||
      day % 86400000 ||
      day > now * interval ||
      day < (now - 96 * 91) * interval
    )
      throw Error('Ungültiger Tag oder Abruf läuft bereits.')
    const before = generation,
      config = settings.value
    const counts = groups(),
      addresses = new Map()
    reading = true
    try {
      for (let key = day / interval; key < day / interval + 96; key++) {
        if (!rankings.has(key) && !saved.has(key)) continue
        await setImmediate()
        if (before !== generation || settings.value !== config) throw Error('Statistiken geändert.')
        const limit = limits()
        for (const kind of categories) {
          if (key < limit[kind] || key > limit.now) continue
          const values = rankings.get(key)?.[kind] ?? (saved.get(key)?.has(kind) ? loadRank(key, kind) : [])
          for (const [name, n] of values) {
            if (kind === 'clients') rememberAddress(addresses, name, n[7])
            counts[kind].set(name, (counts[kind].get(name) || 0) + (Array.isArray(n) ? n[0] : n))
          }
        }
      }
      return categories.map((kind) => topRows(counts[kind], 5, kind === 'clients', addresses))
    } finally {
      reading = false
    }
  }
  // Read encrypted quarters on demand. Never hold the entire archive in RAM.
  let previous, running
  async function archive(range) {
    const config = settings.value
    const id = range.from + '-' + range.to
    const current = (entry) => entry?.id === id && entry.config === config && entry.generation === generation
    if (current(previous) && clock() - previous.at < 30000) return previous.data
    if (current(running)) return running.data
    if (running) throw Error('Weitere Auswertung läuft bereits.')
    const entry = { id, config, generation, data: collect(range, config, generation) }
    running = entry
    try {
      const data = await entry.data
      if (!current(entry)) throw Error('Statistiken geändert.')
      previous = { ...entry, at: clock(), data }
      return data
    } finally {
      running = undefined
    }
  }
  async function collect(range, config, version) {
    const limit = prune()
    const counts = groups(),
      addresses = new Map()
    let truncated = false,
      shared = 0
    const series = grid(range)
    for (const point of series) {
      Object.assign(point, empty())
      point.available = Math.min(point.until, Math.max(point.time, limit.history * interval))
      for (let key = point.time / interval; key < point.until / interval; key++) {
        const row = history.get(key)
        if (row) for (const k of fields) point[k] += row[k]
        if (!rankings.has(key) && !saved.has(key)) continue
        await setImmediate()
        if (generation !== version || config !== settings.value) throw Error('Statistiken geändert.')
        for (const kind of categories) {
          if (key < limit[kind]) continue
          const source = rankings.get(key)?.[kind] ?? (saved.get(key)?.has(kind) ? loadRank(key, kind) : [])
          const totals = counts[kind]
          for (const [label, n] of source) {
            let item = totals.get(label)
            if (!item) {
              if (totals.size >= 100000) {
                truncated = true
                continue
              }
              item = Array(13).fill(0)
              totals.set(label, item)
            }
            if (kind === 'clients') rememberAddress(addresses, label, n[7])
            if (!Array.isArray(n)) item[0] += n
            else
              for (let i = 0; i < Math.min(n.length, kind === 'domains' ? 13 : 7); i++)
                if (i === 6 || i === 10 || i === 12) item[i] = Math.max(item[i], n[i] ?? 0)
                else item[i] += n[i] ?? 0
          }
        }
      }
      shared += point.shared
    }
    const split = domainRanks()
    const details = []
    const leaders = categories.map((kind) => {
      const clients = kind === 'clients'
      const totals = new Map()
      for (const [label, n] of counts[kind]) {
        totals.set(label, n[0])
        if (kind === 'domains') {
          split.add(0, label, n[7], n[8], n[9], n[10])
          split.add(1, label, n[2], 0, n[11], n[12])
        }
      }
      const rows = topRows(totals, 501, clients, addresses)
      details.push(
        rows.map(([label, , alias]) =>
          counts[kind].get(clients ? clientKey(label, alias) : label).slice(1, 7),
        ),
      )
      return rows
    })
    return {
      series,
      leaders,
      details,
      domainRanks: split.top(501),
      shared,
      truncated,
      profileTotals: profileTotals(range.from / interval, range.to / interval),
    }
  }
  async function eraseClient({ name, alias }) {
    const target = clientKey(name, alias)
    previous = undefined
    generation++
    for (const row of rankings.values()) row.clients.delete(target)
    try {
      // Check archived quarters too, including those outside the live 24-hour window.
      for (const key of [...saved.keys()]) {
        const kinds = saved.get(key)
        if (!kinds?.has('clients')) continue
        const rows = loadRank(key, 'clients')
        if (rows.delete(target)) {
          const values = rankings.get(key)?.clients ?? rows
          if (values.size) saveRank(key, 'clients', values)
          else {
            file.remove(key, 'clients')
            kinds.delete('clients')
            if (!kinds.size) saved.delete(key)
          }
        }
        await setImmediate()
      }
    } finally {
      previous = undefined
      generation++
    }
  }
  function erase(parts, from) {
    if (folder && !file) throw Error('Statistikarchiv nicht verfügbar.')
    const slot = from / interval
    const keptMinutes = [...minutes].filter(([key]) => key * 60000 < from)
    const start = from ? firstMinute : Math.floor(clock() / 60000)
    const kept = pool?.measurements(from) ?? []
    file?.erase(parts, slot, keptMinutes, start, kept)
    previous = undefined
    generation++
    if (parts.includes('history')) {
      for (const key of history.keys()) if (key >= slot) history.delete(key)
      for (const key of minutes.keys()) if (key * 60000 >= from) minutes.delete(key)
      firstMinute = start
    }
    if (parts.includes('upstreams')) {
      pool?.clearMeasurements(from)
      lastMeasurements = JSON.stringify(kept)
    }
    for (const kind of categories) {
      if (!parts.includes(kind)) continue
      for (const [key, row] of rankings) if (key >= slot) row[kind].clear()
      for (const [key, kinds] of saved) {
        if (key < slot) continue
        kinds.delete(kind)
        if (!kinds.size) saved.delete(key)
      }
    }
  }
  function clearNames() {
    pool?.clearMeasurements()
    previous = undefined
    generation++
    rankings.clear()
    changed = true
    checkpoint(true)
  }
  return {
    close: () => file?.close(),
    history,
    minutes,
    get firstMinute() {
      return firstMinute
    },
    rankings,
    record,
    profileTotals,
    slot,
    summary,
    clearNames,
    erase,
    eraseClient,
    checkpoint,
    dayRanks,
    archive,
  }
}
