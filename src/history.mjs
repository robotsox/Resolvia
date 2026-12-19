import { mkdirSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { storage } from './storage.mjs'
import { topRows } from './statistics.mjs'

export const interval = 900000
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
]
const categories = ['clients', 'upstreams', 'domains']
const empty = () => Object.fromEntries(fields.map((key) => [key, 0]))
const groups = () => ({ clients: new Map(), upstreams: new Map(), domains: new Map() })

// Keep only the live dashboard's rankings in RAM. Older quarters are loaded
// one day at a time, and each category expires independently.
export function historyStore(settings, dir, clock = Date.now) {
  const history = new Map(),
    minutes = new Map(),
    rankings = new Map()
  const folder = dir && join(dir, 'statistics')
  const file = folder && storage(folder, undefined, 'statistics')
  const bucket = (key, kind) => storage(folder, undefined, kind + '-' + key, 'statistics')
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
        dirty.delete(key)
      }
    }
    return limit
  }
  function checkpoint(clear = false) {
    const limit = prune()
    if (!file) return
    try {
      for (const [key, kinds] of saved) {
        for (const kind of kinds) {
          if (!clear && key >= limit[kind] && key <= limit.now) continue
          bucket(key, kind).remove()
          kinds.delete(kind)
        }
        if (!kinds.size) saved.delete(key)
      }
      if (!changed) return
      for (const key of dirty) {
        const row = rankings.get(key)
        if (!row) continue
        for (const kind of categories) {
          if (!row[kind].size) continue
          bucket(key, kind).save({
            key,
            kind, // Older versions read the first two fields as a Map entry.
            values: Array.from(row[kind], ([label, value]) =>
              Array.isArray(value) ? [label, ...value] : [label, value],
            ),
          })
          if (!saved.has(key)) saved.set(key, new Set())
          saved.get(key).add(kind)
        }
      }
      file.save({
        version: 1,
        history: Array.from(history, ([key, v]) => [key, ...fields.map((f) => v[f])]),
        minutes: [...minutes],
        firstMinute,
      })
      dirty.clear()
      changed = failed = false
    } catch {
      warn()
    }
  }
  function loadRank(key, kind) {
    const row = bucket(key, kind).load()
    if (row?.key !== key || row.kind !== kind || row.values.length > 1000) throw Error()
    return new Map(row.values.map(([label, ...values]) => [label, values.length === 1 ? values[0] : values]))
  }
  if (file) {
    try {
      mkdirSync(folder, { recursive: true, mode: 0o700 })
      let data
      try {
        data = file.load()
      } catch {
        // A damaged counter file must not disable expiry of older rankings.
        warn()
      }
      if (data?.version === 1) {
        for (const [key, ...values] of data.history)
          history.set(key, Object.fromEntries(fields.map((field, i) => [field, values[i] ?? 0])))
        for (const [key, value] of data.minutes) minutes.set(key, value)
        // Older versions retained a single hour. Don't invent older zero counts.
        firstMinute = data.firstMinute ?? Math.min(firstMinute, ...minutes.keys())
      }
      for (const name of readdirSync(folder)) {
        if (/^(statistics|(?:clients|domains|upstreams)-\d+)\.enc\.tmp$/.test(name)) {
          unlinkSync(join(folder, name))
          continue
        }
        const match = /^(clients|domains|upstreams)-(\d+)\.enc$/.exec(name)
        if (!match) continue
        const key = Number(match[2])
        if (!saved.has(key)) saved.set(key, new Set())
        saved.get(key).add(match[1])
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
    return history.get(key)
  }
  function record(event, eligible) {
    const key = Math.floor(event.time / interval)
    const row = slot(event.time)
    row.total++
    if (eligible) row.eligible++
    row.ms += event.ms
    if (event.kind !== 'forward') row[event.kind]++
    const minute = Math.floor(event.time / 60000)
    minutes.set(minute, (minutes.get(minute) ?? 0) + 1)
    if (!settings.value.logging) return
    if (file) dirty.add(key)
    if (!rankings.has(key)) rankings.set(key, groups())
    return rankings.get(key)
  }
  function summary() {
    prune()
    const totals = { hits: 0, misses: 0, evictions: 0, shared: 0 }
    const daily = new Map()
    for (const [key, row] of history) {
      totals.hits += row.cached
      for (const k of ['misses', 'evictions', 'shared']) totals[k] += row[k]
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
    const counts = groups()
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
          for (const [name, n] of values)
            counts[kind].set(name, (counts[kind].get(name) || 0) + (Array.isArray(n) ? n[0] : n))
        }
      }
      return categories.map((kind) => topRows(counts[kind], 5, kind === 'clients'))
    } finally {
      reading = false
    }
  }
  function clearNames() {
    generation++
    rankings.clear()
    changed = true
    checkpoint(true)
  }
  return {
    history,
    minutes,
    get firstMinute() {
      return firstMinute
    },
    rankings,
    record,
    slot,
    summary,
    clearNames,
    checkpoint,
    dayRanks,
  }
}
