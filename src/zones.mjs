import { isIP } from 'node:net'
import { randomUUID } from 'node:crypto'
import { privateClients, validAddress } from './client-networks.mjs'
import { domain, makeQuery, parseQuery } from './wire.mjs'
import { forward } from './upstream.mjs'

export function reverseName(ip, bits) {
  if (!validAddress(ip)) throw Error('Ungültige IP-Adresse.')
  const v4 = isIP(ip) === 4
  const unit = v4 ? 8 : 4
  let digits
  if (v4) digits = ip.split('.')
  else {
    const [left, right] = new URL('http://[' + ip + ']').hostname.slice(1, -1).split('::')
    const a = left ? left.split(':') : [],
      b = right ? right.split(':') : []
    digits = [...a, ...Array(8 - a.length - b.length).fill('0'), ...b]
      .map((s) => s.padStart(4, '0'))
      .join('')
      .split('')
  }
  const length = bits === undefined ? digits.length : Number(bits) / unit
  if (
    !Number.isInteger(length) ||
    length < 1 ||
    length > digits.length ||
    digits.slice(length).some((d) => Number(d) !== 0)
  )
    throw Error('Netzadresse mit passender Präfixlänge angeben. IPv4 in 8er-, IPv6 in 4er-Schritten.')
  return digits.slice(0, length).reverse().join('.') + (v4 ? '.in-addr.arpa' : '.ip6.arpa')
}

function zoneName(input) {
  const value = typeof input === 'string' ? input.trim() : ''
  const cidr = value.match(/^([^/]+)\/([1-9]\d{0,2})$/)
  if (cidr) return reverseName(cidr[1], cidr[2])
  const name = domain(value)
  if (!name.includes('.') || isIP(name)) throw Error('DNS-Zone oder Netzadresse mit Präfix angeben.')
  if (name.endsWith('.arpa') || name === 'arpa') {
    const parts = name.split('.').slice(0, -2)
    if (
      name.endsWith('.in-addr.arpa') ||
      name.endsWith('.ip6.arpa') ||
      ['ip6.arpa', 'in-addr.arpa'].includes(name)
    ) {
      const v4 = name.endsWith('.in-addr.arpa')
      if (
        !parts.length ||
        parts.length > (v4 ? 4 : 32) ||
        !parts.every((s) => (v4 ? /^(0|[1-9]\d{0,2})$/.test(s) && +s <= 255 : /^[a-f0-9]$/.test(s)))
      )
        throw Error('Ungültige Reverse-Zone.')
    }
  }
  return name
}
export function normalizeZones(rows = []) {
  if (!Array.isArray(rows) || rows.length > 64) throw Error('Maximal 64 Weiterleitungszonen.')
  const ids = new Set(),
    names = new Set()
  return rows.map(({ id, name, server, port, protocol, enabled }) => {
    name = zoneName(name)
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || ids.has(id) || names.has(name))
      throw Error('Zone fehlt oder ist bereits vorhanden.')
    ids.add(id)
    names.add(name)
    if (
      !privateClients.matches(server) ||
      !['udp', 'tcp'].includes(protocol) ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      typeof enabled !== 'boolean'
    )
      throw Error('Private DNS-Server-IP, UDP oder TCP und Port 1 bis 65535 angeben.')
    return { id, name, server, port, protocol, enabled }
  })
}
export function changeZone(rows, { id, action, ...rule }) {
  if (id !== undefined && !rows.some((r) => r.id === id)) throw Error('Zone wurde bereits gelöscht.')
  if (action === 'removeZone') {
    if (!id) throw Error('Zone fehlt.')
    return rows.filter((r) => r.id !== id)
  }
  return normalizeZones(
    id ? rows.map((r) => (r.id === id ? { id, ...rule } : r)) : [...rows, { ...rule, id: randomUUID() }],
  )
}
export function zoneServer(zone) {
  const host = isIP(zone.server) === 6 ? '[' + zone.server + ']' : zone.server
  return zone.protocol + '://' + host + ':' + zone.port
}

const indexes = new WeakMap()
export function zoneFor(zones, name) {
  if (!zones?.length) return
  let index = indexes.get(zones)
  if (!index) {
    index = new Map(zones.map((z) => [z.name, z]))
    indexes.set(zones, index)
  }
  for (;;) {
    const zone = index.get(name)
    if (zone) return zone
    const dot = name.indexOf('.')
    if (dot < 0) return
    name = name.slice(dot + 1)
  }
}

// Called only for visible statistics. Never wait for LAN DNS on the user query path.
export function reverseLabels(settings, exchange = forward, clock = Date.now) {
  let config,
    active = 0
  const entries = new Map()
  return function lookup(ip, schedule) {
    if (!settings.allowPrivate || !settings.value.zones?.length) return
    if (config !== settings.value) {
      config = settings.value
      entries.clear()
    }
    const hit = entries.get(ip)
    if (hit?.until > clock()) return hit.name
    if (!schedule || active >= 8) return
    const name = reverseName(ip)
    const zone = zoneFor(config.zones, name)
    if (!zone?.enabled || settings.blocked(name)) return
    const packet = makeQuery(name, 12),
      q = parseQuery(packet)
    const entry = { until: Infinity }
    if (entries.size >= 2048) entries.delete(entries.keys().next().value)
    entries.set(ip, entry)
    active++
    void (async () => {
      try {
        const reply = await exchange(zoneServer(zone), packet, q, { allowPrivate: true, timeout: 1500 })
        if (reply.code === 0 && reply.ttl) {
          const host = reply.addresses[0]
          if (host && domain(host) === host && !settings.blocked(host)) {
            entry.name = host
            entry.until = clock() + Math.min(300, reply.ttl) * 1000
          }
        }
      } catch {
        // Keep the IP on a timeout or malformed response.
      } finally {
        if (!entry.name) entry.until = clock() + 30000
        active--
      }
    })()
  }
}
