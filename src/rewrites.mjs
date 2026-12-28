import { canonical, validPublicName } from './client-names.mjs'
import { networkSet, privateClients, validAddress } from './client-networks.mjs'
import { isIP } from 'node:net'
import { randomUUID } from 'node:crypto'
import { domain, localReply, readName } from './wire.mjs'

const types = { A: 1, AAAA: 28, CNAME: 5 }
const maxChain = 12

function hostname(value, wildcard = false) {
  const pattern = wildcard && value.startsWith('*.')
  const name = domain(pattern ? value.slice(2) : value)
  if (!name || isIP(name) || (pattern && name.length > 251))
    throw Error('Gültigen DNS-Namen ohne URL, IP-Adresse oder Port angeben.')
  return pattern ? '*.' + name : name
}

function normalizeClients(clients, devices, enabled) {
  const { ips, devices: ids, paths = [] } = clients ?? {}
  if (!Array.isArray(ips) || ips.length > 64 || !ips.every(validAddress))
    throw Error('Gib bis zu 64 einzelne IPv4- oder IPv6-Adressen ohne Netzmaske ein.')
  if (!Array.isArray(ids) || ids.length > 100 || !ids.every((id) => devices.has(id)))
    throw Error('Ein DoH-Gerät fehlt. Prüfe die Auswahl.')
  if (!Array.isArray(paths) || paths.length > 100 || !paths.every(validPublicName))
    throw Error('Wähle bis zu 100 öffentliche DoH-Namen mit jeweils höchstens 64 Zeichen.')
  if (enabled && !ips.length && !ids.length && !paths.length)
    throw Error('Wähle einen Client aus oder trage eine IP-Adresse oder einen DoH-Pfad ein.')
  return { ips: [...new Set(ips.map(canonical))], devices: [...new Set(ids)], paths: [...new Set(paths)] }
}

function normalize(rule, devices) {
  const { id, type, ttl } = rule
  let { networks = 'private', enabled } = rule
  if (
    rule.pathEnabled !== undefined &&
    (rule.clientEnabled !== false || !rule.clients?.paths?.length || typeof rule.pathEnabled !== 'boolean')
  )
    throw Error('Ungültige Freigabe für einen öffentlichen DoH-Pfad.')
  if (rule.clientEnabled !== undefined) {
    if (enabled !== false || rule.networks !== 'private' || rule.networkEnabled !== undefined)
      throw Error('Ungültige Clientfreigabe.')
    networks = 'clients'
    enabled = rule.pathEnabled ?? rule.clientEnabled
  } else if (rule.networkEnabled !== undefined) {
    if (enabled !== false || !Object.hasOwn(rule, 'networks') || networks === 'all' || networks === 'clients')
      throw Error('Ungültige Netzfreigabe.')
    enabled = rule.networkEnabled
  }
  if ((networks === 'clients') !== (rule.clients !== undefined)) throw Error('Clientauswahl prüfen.')
  if (
    typeof id !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(id) ||
    typeof enabled !== 'boolean' ||
    typeof rule.name !== 'string' ||
    typeof rule.value !== 'string' ||
    typeof type !== 'string' ||
    !Object.hasOwn(types, type)
  )
    throw Error('Ungültige DNS-Umschreibung.')
  if (!Number.isInteger(ttl) || ttl < 0 || ttl > 86400)
    throw Error('TTL in ganzen Sekunden von 0 bis 86400 angeben.')
  const name = hostname(rule.name.trim(), true)
  let value = rule.value.trim()
  if (type === 'CNAME') value = hostname(value)
  else {
    if (value.includes('%') || isIP(value) !== (type === 'A' ? 4 : 6))
      throw Error(type === 'A' ? 'Eine IPv4-Adresse angeben.' : 'Eine IPv6-Adresse angeben.')
    if (type === 'AAAA') value = new URL('http://[' + value + ']').hostname.slice(1, -1)
  }
  const selection =
    networks === 'clients' ? { clients: normalizeClients(rule.clients, devices, enabled) } : {}
  return { id, name, type, value, ttl, enabled, networks, ...selection }
}

export function changeRewrite(rules, { id, name, type, value, ttl, enabled, networks, clients, action }) {
  const previous = rules.find((r) => r.id === id)
  if (id !== undefined && !previous) throw Error('Umschreibung nicht mehr vorhanden.')
  if (action === 'removeRewrite') {
    if (!id) throw Error('Umschreibung fehlt.')
    return rules.filter((r) => r.id !== id)
  }
  if (previous?.clients && clients === undefined && networks !== undefined)
    throw Error('Bitte die Clientauswahl neu laden und prüfen.')
  const rule = {
    id: id ?? randomUUID(),
    name,
    type,
    value,
    ttl,
    enabled,
    networks: networks === undefined ? previous?.networks : networks,
    clients: clients === undefined ? previous?.clients : (clients ?? undefined),
  }
  return id ? rules.map((r) => (r.id === id ? rule : r)) : [...rules, rule]
}

// Validate the complete policy before persisting it locally or on a replica.
export function compileRewrites(input = [], devices = []) {
  if (!Array.isArray(input) || input.length > 1000) throw Error('Maximal 1000 DNS-Umschreibungen.')
  const scopes = new Map()
  const deviceIds = new Set(devices.map((d) => d.id))
  const rules = input.map((rule) => normalize(rule, deviceIds))
  for (const rule of rules) {
    if (rule.networks === 'all') continue
    if (rule.clients) {
      const ips = new Set(rule.clients.ips),
        keys = new Set(rule.clients.devices),
        paths = new Set(rule.clients.paths)
      scopes.set(
        rule,
        (ip, id, path) =>
          keys.has(id) || paths.has(path) || (ips.size > 0 && validAddress(ip) && ips.has(canonical(ip))),
      )
      continue
    }
    const scope = rule.networks === 'private' ? privateClients : networkSet(rule.networks)
    if (scope !== privateClients) rule.networks = scope.ranges
    scopes.set(rule, scope.matches)
  }
  const ids = new Set(),
    entries = new Set(),
    index = new Map(),
    reverseIndex = new Map()
  for (const rule of rules) {
    const { id, name, type, value, ttl, enabled } = rule
    const key = name + '/' + type + '/' + value
    if (ids.has(id) || entries.has(key)) throw Error('Diese Umschreibung gibt es bereits.')
    ids.add(id)
    entries.add(key)
    if (!enabled) continue
    const group = index.get(name) ?? []
    if (group.length && (type === 'CNAME' || group[0].type === 'CNAME'))
      throw Error('Ein aktiver CNAME benötigt einen eigenen Namen ohne weitere Einträge.')
    if (group.some((r) => r.type === type && r.ttl !== ttl))
      throw Error('Einträge mit gleichem Namen und Typ benötigen dieselbe TTL.')
    if (group.filter((r) => r.type === type).length >= 16)
      throw Error('Maximal 16 Adressen pro Name und Typ.')
    if (type !== 'CNAME' && !name.startsWith('*.') && privateClients.matches(value)) {
      const ip = canonical(value)
      const records = reverseIndex.get(ip) ?? []
      records.push(rule)
      reverseIndex.set(ip, records)
    }
    group.push(rule)
    index.set(name, group)
  }
  let wildcards = false
  for (const name of index.keys())
    if (name.startsWith('*.')) {
      wildcards = true
      break
    }
  function lookup(name, clientIP, validate = false, deviceId, path) {
    const visible = (group) => {
      if (!group || validate || !scopes.size) return group
      const matches = group.filter((rule) => !scopes.has(rule) || scopes.get(rule)(clientIP, deviceId, path))
      return matches.length ? matches : undefined
    }
    if (!index.size) return
    const exact = visible(index.get(name))
    if (exact || !wildcards) return exact
    for (let dot = name.indexOf('.'); dot >= 0; dot = name.indexOf('.', dot + 1)) {
      const match = visible(index.get('*' + name.slice(dot)))
      if (match) return match
    }
  }
  for (const group of index.values()) {
    let current = group
    for (let i = 0; current?.[0].type === 'CNAME'; i++) {
      if (i >= maxChain) throw Error('CNAME-Schleife oder mehr als 12 aufeinanderfolgende Aliase.')
      current = lookup(current[0].value, undefined, true)
    }
  }
  function reverse(name, clientIP, zone, deviceId, path) {
    const ip = reverseAddress(name)
    if (!ip || !privateClients.matches(ip)) return
    const records = reverseIndex.get(canonical(ip))
    if (!records && zone) return
    return records?.find((r) => !scopes.has(r) || scopes.get(r)(clientIP, deviceId, path)) ?? null
  }
  return { rules, lookup, reverse }
}

function reverseAddress(name) {
  if (name.endsWith('.in-addr.arpa')) {
    const ip = name.slice(0, -13).split('.').reverse().join('.')
    if (isIP(ip) === 4) return ip
  }
  if (name.endsWith('.ip6.arpa')) {
    const digits = name.slice(0, -9).split('.')
    if (digits.length === 32 && digits.every((d) => /^[a-f0-9]$/.test(d)))
      return digits.reverse().join('').match(/.{4}/g).join(':')
  }
}

export function ptrReply(packet, q, rule) {
  const header = localReply(packet, q, rule ? 0 : 3)
  if (!rule) return header
  header.writeUInt16BE(1, 6)
  return Buffer.concat([header, record(Buffer.from([0xc0, 0x0c]), 12, rule.ttl, encodeName(rule.name))])
}

function encodeName(name) {
  return Buffer.from(
    name
      .split('.')
      .map((s) => String.fromCharCode(s.length) + s)
      .join('') + '\0',
    'ascii',
  )
}

function addressBytes(rule) {
  if (rule.type === 'A') return Buffer.from(rule.value.split('.').map(Number))
  // normalize() canonicalizes IPv4-mapped addresses to hex before expansion.
  const [left, right] = rule.value.split('::')
  const head = left ? left.split(':') : [],
    tail = right ? right.split(':') : []
  const data = Buffer.alloc(16)
  head.forEach((v, i) => data.writeUInt16BE(parseInt(v, 16), 2 * i))
  tail.forEach((v, i) => data.writeUInt16BE(parseInt(v, 16), 2 * (8 - tail.length + i)))
  return data
}

function record(owner, type, ttl, data) {
  const header = Buffer.alloc(10)
  header.writeUInt16BE(type)
  header.writeUInt16BE(1, 2)
  header.writeUInt32BE(ttl, 4)
  header.writeUInt16BE(data.length, 8)
  return Buffer.concat([owner, header, data])
}

// Re-encode only records on the target chain. DNS compression pointers in
// the upstream packet would refer to the wrong offsets in the new answer.
function appendTarget(addRecord, data, name, type, visited) {
  let pos = readName(data, 12).end + 4
  const byName = new Map()
  for (let i = 0; i < data.readUInt16BE(6); i++) {
    const owner = readName(data, pos)
    pos = owner.end
    const kind = data.readUInt16BE(pos),
      dnsClass = data.readUInt16BE(pos + 2)
    const ttl = data.readUInt32BE(pos + 4),
      length = data.readUInt16BE(pos + 8)
    pos += 10
    if (dnsClass === 1 && (kind === 5 || kind === type)) {
      const rows = byName.get(owner.name) ?? []
      rows.push({ kind, ttl, pos, length })
      byName.set(owner.name, rows)
    }
    pos += length
  }
  const addresses = []
  while (byName.has(name)) {
    if (visited.has(name) || visited.size > maxChain) throw Error('CNAME-Schleife')
    visited.add(name)
    const rows = byName.get(name)
    const owner = encodeName(name)
    const alias = rows.find((r) => r.kind === 5)
    if (alias) {
      const target = readName(data, alias.pos)
      if (
        target.end !== alias.pos + alias.length ||
        domain(target.name) !== target.name ||
        !target.name ||
        visited.has(target.name)
      )
        throw Error('Ungültiger DNS-Alias')
      name = target.name
      addRecord(owner, 5, alias.ttl, encodeName(name))
      continue
    }
    for (const r of rows) {
      if (r.length !== (type === 1 ? 4 : 16)) continue
      const bytes = data.subarray(r.pos, r.pos + r.length)
      addRecord(owner, type, r.ttl, bytes)
      addresses.push(
        type === 1
          ? [...bytes].join('.')
          : Array.from({ length: 8 }, (_, i) => bytes.readUInt16BE(i * 2).toString(16)).join(':'),
      )
    }
    break
  }
  return addresses
}

export async function rewriteReply(packet, q, first, settings, resolveTarget, clientIP) {
  const records = [],
    visited = new Set()
  let ttl
  function addRecord(owner, type, seconds, bytes) {
    ttl = Math.min(ttl ?? seconds, seconds)
    records.push(record(owner, type, seconds, bytes))
  }
  let group = first,
    name = q.name,
    addresses = [],
    code = 0
  while (group) {
    if (visited.has(name) || visited.size > maxChain) throw Error('CNAME-Schleife')
    visited.add(name)
    const owner = name === q.name ? Buffer.from([0xc0, 0x0c]) : encodeName(name)
    const rule = group[0]
    if (rule.type !== 'CNAME') {
      for (const item of group) {
        if (types[item.type] !== q.type) continue
        addRecord(owner, q.type, item.ttl, addressBytes(item))
        addresses.push(item.value)
      }
      break
    }
    name = rule.value
    const reason = settings.blockReason(name)
    if (reason) return { block: { ...reason, alias: name } }
    addRecord(owner, 5, rule.ttl, encodeName(name))
    if (q.type !== 1 && q.type !== 28) break
    group = settings.rewrite(name, clientIP)
    if (!group) {
      const target = await resolveTarget(name)
      if (target.event.block)
        return { block: { ...target.event.block, alias: target.event.block.alias ?? name } }
      code = target.data.readUInt16BE(2) & 15
      if (code !== 0 && code !== 3) throw Error('Aliasziel nicht erreichbar')
      addresses = appendTarget(addRecord, target.data, name, q.type, visited)
    }
  }
  const header = localReply(packet, q, code)
  header.writeUInt16BE(records.length, 6)
  const data = Buffer.concat([header, ...records])
  if (data.length > 65535) throw Error('DNS-Antwort zu groß')
  return {
    data,
    ttl,
    addresses,
    code,
    rewrite: { name: first[0].name, target: first[0].type === 'CNAME' ? first[0].value : undefined },
  }
}
