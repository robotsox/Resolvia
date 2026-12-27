import { reverseLabels } from './zones.mjs'
import { isIP } from 'node:net'
import { privateClients } from './client-networks.mjs'

// Public DoH labels may be shared in reports. Never retain credentials or probes as names.
export function validPublicName(name) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= 64 &&
    name === name.normalize('NFC').trim() &&
    !/[\p{C}\p{Zl}\p{Zp}]|[\w-]{32,}|(?:^|\/)probe\./iu.test(name)
  )
}

export function canonical(ip) {
  if (isIP(ip) !== 6) return ip
  const address = new URL('http://[' + ip + ']').hostname.slice(1, -1)
  if (!/^::ffff:[0-9a-f]+:[0-9a-f]+$/.test(address)) return address
  return address
    .slice(7)
    .split(':')
    .flatMap((part) => {
      const n = parseInt(part, 16)
      return [n >> 8, n & 255]
    })
    .join('.')
}

export function displayNames(rows = []) {
  if (!Array.isArray(rows) || rows.length > 1000) throw Error('Maximal 1000 Anzeigenamen.')
  const seen = new Set()
  return rows.map(({ ip, name }) => {
    if (
      !privateClients.matches(ip) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 64 ||
      /[\p{C}]/u.test(name)
    )
      throw Error('Pro Zeile eine private IP-Adresse und einen Anzeigenamen mit bis zu 64 Zeichen eintragen.')
    ip = canonical(ip)
    if (seen.has(ip)) throw Error('Doppelte IP-Adresse in den Anzeigenamen.')
    seen.add(ip)
    return { ip, name: name.trim() }
  })
}

// The statistics key stays unchanged. Only authenticated views get the current name.
const lookups = new WeakMap()
export function clientNames(settings) {
  if (!lookups.has(settings)) lookups.set(settings, reverseLabels(settings))
  const lookup = lookups.get(settings)
  let config, local
  function find(label, alias, schedule = false) {
    if (alias || !label) return
    if (config !== settings.value) {
      config = settings.value
      local = new Map((config.clientLabels ?? []).map(({ ip, name }) => [ip, name]))
      for (const r of config.rewrites ?? []) {
        if (!r.enabled || r.type === 'CNAME' || r.name.startsWith('*.')) continue
        const ip = canonical(r.value)
        if (!local.has(ip)) local.set(ip, r.name)
      }
    }
    if (!local.size && !config.zones?.length) return
    const ip = label.replace(/^Öffentlich · /, '')
    if (privateClients.matches(ip)) {
      const key = canonical(ip)
      return local.get(key) ?? lookup(key, schedule)
    }
  }
  function decorate(data, clientRows = false) {
    const names = Object.create(null)
    function add(label, alias) {
      const name = find(label, alias, true)
      if (name) names[label] = name
    }
    for (const report of [data, data.dashboard?.data])
      for (const [label, , alias] of report?.leaders?.[0] ?? []) add(label, alias)
    for (const row of data.log ?? data.rows ?? [])
      if (clientRows) add(row.name, row.alias)
      else add(row.client, row.publicName)
    return { ...data, clientNames: names }
  }
  return { find, decorate }
}
