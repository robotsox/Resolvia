import { randomUUID } from 'node:crypto'
import { isIP } from 'node:net'
import { domain } from './wire.mjs'
import { networkSet } from './client-networks.mjs'
import { compileRewrites } from './rewrites.mjs'

export const services = {
  TikTok: ['tiktok.com', 'tiktokv.com', 'tiktokcdn.com', 'musical.ly', 'tiktokcdn-us.com'],
  YouTube: [
    'youtube.com',
    'youtu.be',
    'googlevideo.com',
    'youtube-nocookie.com',
    'ytimg.com',
    'youtubei.googleapis.com',
  ],
  Instagram: ['instagram.com', 'cdninstagram.com'],
  Facebook: ['facebook.com', 'fbcdn.net', 'facebook.net', 'messenger.com'],
  Discord: ['discord.com', 'discord.gg', 'discordapp.net', 'discordapp.com'],
  Netflix: ['netflix.com', 'nflxvideo.net', 'nflximg.net', 'nflxso.net'],
  Snapchat: ['snapchat.com', 'snap.com', 'sc-cdn.net'],
  Twitch: ['twitch.tv', 'ttvnw.net', 'jtvnw.net'],
}
function safeTarget(name) {
  if (/^www\.google\.(com|de|at|ch|co\.uk|fr|it|es|nl|be|pl|ca|com\.au)$/.test(name))
    return 'forcesafesearch.google.com'
  if (name === 'www.bing.com' || name === 'bing.com') return 'strict.bing.com'
  if (
    [
      'www.youtube.com',
      'm.youtube.com',
      'youtubei.googleapis.com',
      'youtube.googleapis.com',
      'www.youtube-nocookie.com',
    ].includes(name)
  )
    return 'restrict.youtube.com'
}
function check(ok) {
  if (!ok) throw Error('Gruppeneinstellungen prüfen. Geräte, Listen und Server müssen vorhanden sein.')
}
function array(items, max, valid) {
  check(Array.isArray(items) && items.length <= max && items.every(valid))
  return [...new Set(items)]
}
function domains(items) {
  return array(items, 500, (v) => !!domain(v)).map((v) => domain(v))
}
function rulesForProfile(lines) {
  check(Array.isArray(lines) && lines.length <= 64)
  return compileRewrites(
    lines.map((line, i) => {
      check(typeof line === 'string')
      const [name, value, extra] = line.trim().split(/\s+/)
      check(value && !extra)
      return {
        id: String(i).padStart(36, '0'),
        enabled: true,
        networks: 'all',
        name,
        value,
        type: { 4: 'A', 6: 'AAAA' }[isIP(value)] ?? 'CNAME',
        ttl: 60,
      }
    }),
  )
}
export function normalizeRouting(c) {
  c.fallbacks = array(c.fallbacks ?? [], 3, (v) => c.upstreams.includes(v))
  if (!c.upstreams.some((u) => !c.fallbacks.includes(u)))
    throw Error('Mindestens ein regulärer Upstream muss bleiben.')
  for (const key of ['autoCache', 'warmup']) if (c[key] !== undefined) check(typeof c[key] === 'boolean')
  c.prefetch ??= true
  c.negative ??= true
  c.staleSeconds ??= 0
  check(
    typeof c.prefetch === 'boolean' &&
      typeof c.negative === 'boolean' &&
      Number.isInteger(c.staleSeconds) &&
      c.staleSeconds >= 0 &&
      c.staleSeconds <= 86400,
  )
  const ids = new Set(),
    devices = new Set(),
    names = new Set()
  c.profiles = array(c.profiles ?? [], 32, (p) => !!p && typeof p === 'object').map((p) => {
    const { id, name, filtering = true, safeSearch = false, pauseUntil = 0, schedule = null } = p
    check(typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id) && !ids.has(id))
    check(typeof name === 'string' && name.trim() && name.length <= 50 && !names.has(name.trim()))
    ids.add(id)
    names.add(name.trim())
    check(
      typeof filtering === 'boolean' &&
        typeof safeSearch === 'boolean' &&
        Number.isSafeInteger(pauseUntil) &&
        pauseUntil >= 0,
    )
    if (schedule !== null) {
      check(
        typeof schedule.zone === 'string' &&
          schedule.zone.length <= 64 &&
          Array.isArray(schedule.days) &&
          schedule.days.length &&
          schedule.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) &&
          [schedule.start, schedule.end].every((v) => Number.isInteger(v) && v >= 0 && v < 1440),
      )
      if (schedule.start === schedule.end) throw Error('Wähle verschiedene Start- und Endzeiten.')
      try {
        new Intl.DateTimeFormat('de-DE', { timeZone: schedule.zone })
      } catch {
        throw Error('Zeitzone prüfen. Beispiel Europe/Berlin.')
      }
    }
    const keys = array(p.devices ?? [], 100, (k) => c.devices.some((d) => d.id === k) && !devices.has(k))
    keys.forEach((k) => devices.add(k))
    const ranges = array(p.ranges ?? [], 64, (v) => typeof v === 'string')
    if (ranges.length) networkSet(ranges)
    const clients = array(
      p.clients ?? [],
      64,
      (v) => typeof v === 'string' && v.length <= 100 && isIP(v.split(/\s+/)[0]) && v.trim().includes(' '),
    )
    const rewrites = p.rewrites ?? []
    rulesForProfile(rewrites)
    const upstreams = array(p.upstreams ?? [], 4, (u) => c.upstreams.includes(u) && !c.fallbacks.includes(u))
    return {
      id,
      name: name.trim(),
      filtering,
      safeSearch,
      pauseUntil,
      schedule,
      devices: keys,
      ranges,
      clients,
      rewrites,
      upstreams,
      lists: p.lists == null ? null : array(p.lists, 16, (k) => c.lists.some((l) => l.id === k)),
      services: array(p.services ?? [], Object.keys(services).length, (k) => Object.hasOwn(services, k)),
      deny: domains(p.deny ?? []),
      allow: domains(p.allow ?? []),
    }
  })
}
export function changeProfile(c, action, id, profile, minutes) {
  const values = [...c.profiles]
  const index = values.findIndex((p) => p.id === id)
  if (index < 0 && (id !== undefined || action !== 'profile')) throw Error('Gruppe fehlt.')
  if (action === 'removeProfile') values.splice(index, 1)
  else if (action === 'pauseProfile') {
    check([0, 5, 15, 30, 60, 120].includes(minutes))
    values[index] = { ...values[index], pauseUntil: minutes ? Date.now() + minutes * 60000 : 0 }
  } else
    values[index < 0 ? values.length : index] = {
      ...profile,
      id: id ?? randomUUID(),
      pauseUntil: values[index]?.pauseUntil ?? 0,
    }
  return values
}

function timed(schedule) {
  if (!schedule) return () => true
  const { start, end, days, zone } = schedule
  const fmt = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: zone,
  })
  let last, active
  return (now) => {
    const minute = Math.floor(now / 60000)
    if (last !== minute) {
      const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]))
      const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday)
      const t = Number(parts.hour) * 60 + Number(parts.minute)
      active =
        start < end
          ? days.includes(day) && t >= start && t < end
          : (days.includes(day) && t >= start) || (days.includes((day + 6) % 7) && t < end)
      last = minute
    }
    return active
  }
}
function suffix(set, name) {
  while (name) {
    if (set.has(name)) return name
    const dot = name.indexOf('.')
    if (dot === -1) return
    name = name.slice(dot + 1)
  }
}
export function compileProfiles(c, reason) {
  const devices = new Map(),
    ranges = [],
    resolved = new Map()
  for (const p of c.profiles) {
    const local = rulesForProfile(p.rewrites)
    const deny = new Set(p.deny),
      allow = new Set(p.allow),
      service = new Map()
    for (const id of p.services) for (const host of services[id]) service.set(host, id)
    const mask = c.lists.reduce(
      (n, l, i) => (p.lists === null || p.lists.includes(l.id) ? n | (2 << i) : n),
      1,
    )
    const active = timed(p.schedule)
    const base = { id: p.id, name: p.name, upstreams: p.upstreams, local }
    const filtered = {
      ...base,
      filters: true,
      blockReason(name) {
        if (suffix(allow, name)) return
        if (suffix(deny, name)) return { manual: true, lists: [p.name] }
        const hit = suffix(service, name)
        if (hit) return { manual: false, lists: [service.get(hit)] }
        return reason(name, mask)
      },
      lookup(name) {
        const target = p.safeSearch && safeTarget(name)
        return target ? [{ type: 'CNAME', value: target, name, ttl: 60 }] : local.lookup(name)
      },
    }
    const unfiltered = { ...base, blockReason: () => undefined, lookup: local.lookup }
    function select(now) {
      return c.filtering && p.filtering && now >= p.pauseUntil && active(now) ? filtered : unfiltered
    }
    for (const id of p.devices) devices.set(id, select)
    for (const entry of [...p.clients, ...p.ranges]) {
      const [address, ...label] = entry.trim().split(/\s+/)
      const net = networkSet([address])
      ranges.push({ net, bits: Number(net.ranges[0].split('/')[1]), label: label.join(' '), select })
    }
  }
  ranges.sort((a, b) => b.bits - a.bits || Number(!!b.label) - Number(!!a.label))
  return (ip, id, now = Date.now()) => {
    if (id && devices.has(id)) return devices.get(id)(now)
    if (!ip || !ranges.length) return
    // Cache the match only. Time windows and pauses must still be checked on every query.
    let r = resolved.get(ip)
    if (r === undefined) {
      r = ranges.find((entry) => entry.net.matches(ip)) ?? null
      if (resolved.size >= 4096) resolved.delete(resolved.keys().next().value)
      resolved.set(ip, r)
    }
    if (!r) return
    const p = r.select(now)
    return r.label ? { ...p, label: r.label } : p
  }
}
