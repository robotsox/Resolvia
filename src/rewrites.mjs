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

function normalize(rule) {
  const { id, type, ttl, enabled } = rule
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
  return { id, name, type, value, ttl, enabled }
}

export function changeRewrite(rules, { id, name, type, value, ttl, enabled, action }) {
  if (id !== undefined && !rules.some((r) => r.id === id)) throw Error('Umschreibung nicht mehr vorhanden.')
  if (action === 'removeRewrite') {
    if (!id) throw Error('Umschreibung fehlt.')
    return rules.filter((r) => r.id !== id)
  }
  const rule = { id: id ?? randomUUID(), name, type, value, ttl, enabled }
  return id ? rules.map((r) => (r.id === id ? rule : r)) : [...rules, rule]
}

// Validate the complete policy before persisting it locally or on a replica.
export function compileRewrites(input = []) {
  if (!Array.isArray(input) || input.length > 1000) throw Error('Maximal 1000 DNS-Umschreibungen.')
  const rules = input.map(normalize)
  const ids = new Set(),
    entries = new Set(),
    index = new Map()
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
    group.push(rule)
    index.set(name, group)
  }
  function lookup(name) {
    if (!index.size) return
    const exact = index.get(name)
    if (exact) return exact
    for (let dot = name.indexOf('.'); dot >= 0; dot = name.indexOf('.', dot + 1)) {
      const match = index.get('*' + name.slice(dot))
      if (match) return match
    }
  }
  for (const group of index.values()) {
    let current = group
    for (let i = 0; current?.[0].type === 'CNAME'; i++) {
      if (i >= maxChain) throw Error('CNAME-Schleife oder mehr als 12 aufeinanderfolgende Aliase.')
      current = lookup(current[0].value)
    }
  }
  return { rules, lookup }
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
function appendTarget(records, data, name, type, visited) {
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
      records.push(record(owner, 5, alias.ttl, encodeName(name)))
      continue
    }
    for (const r of rows) {
      if (r.length !== (type === 1 ? 4 : 16)) continue
      const bytes = data.subarray(r.pos, r.pos + r.length)
      records.push(record(owner, type, r.ttl, bytes))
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

export async function rewriteReply(packet, q, first, settings, resolveTarget) {
  const records = [],
    visited = new Set()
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
        records.push(record(owner, q.type, item.ttl, addressBytes(item)))
        addresses.push(item.value)
      }
      break
    }
    name = rule.value
    const reason = settings.blockReason(name)
    if (reason) return { block: { ...reason, alias: name } }
    records.push(record(owner, 5, rule.ttl, encodeName(name)))
    if (q.type !== 1 && q.type !== 28) break
    group = settings.rewrite(name)
    if (!group) {
      const target = await resolveTarget(name)
      if (target.event.block)
        return { block: { ...target.event.block, alias: target.event.block.alias ?? name } }
      code = target.data.readUInt16BE(2) & 15
      if (code !== 0 && code !== 3) throw Error('Aliasziel nicht erreichbar')
      addresses = appendTarget(records, target.data, name, q.type, visited)
    }
  }
  const header = localReply(packet, q, code)
  header.writeUInt16BE(records.length, 6)
  const data = Buffer.concat([header, ...records])
  if (data.length > 65535) throw Error('DNS-Antwort zu groß')
  return {
    data,
    addresses,
    code,
    rewrite: { name: first[0].name, target: first[0].type === 'CNAME' ? first[0].value : undefined },
  }
}
