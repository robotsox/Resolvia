import { BlockList, isIP } from 'node:net'

const mapped = new BlockList()
mapped.addSubnet('::ffff:0:0', 96, 'ipv6')

export function validAddress(ip) {
  return typeof ip === 'string' && !ip.includes('%') && isIP(ip) !== 0
}

export function networkSet(ranges) {
  if (!Array.isArray(ranges) || !ranges.length || ranges.length > 64)
    throw Error('Bitte 1 bis 64 Clientnetze oder einzelne IP-Adressen angeben.')
  const ipv4 = new BlockList(),
    ipv6 = new BlockList()
  const values = new Set()
  for (const raw of ranges) {
    if (typeof raw !== 'string' || raw.length > 64) throw Error('Ungültiges Clientnetz.')
    const [ip, bits, extra] = raw.trim().split('/')
    const max = isIP(ip) === 6 ? 128 : 32
    if (
      !validAddress(ip) ||
      extra !== undefined ||
      (bits !== undefined && (!/^[1-9][0-9]{0,2}$/.test(bits) || Number(bits) > max))
    )
      throw Error(
        'Ungültiges Clientnetz. Beispiel 10.42.42.0/24 oder fdcc:ad94:bacf:61a3::/64. /0 ist nicht erlaubt.',
      )
    const address = max === 128 ? new URL('http://[' + ip + ']').hostname.slice(1, -1) : ip
    if (/^::ffff:[0-9a-f]+:[0-9a-f]+$/.test(address)) throw Error('IPv4-Adressen direkt als IPv4 eintragen.')
    const prefix = Number(bits ?? max)
    const key = address + '/' + prefix
    if (values.has(key)) continue
    values.add(key)
    const list = max === 128 ? ipv6 : ipv4
    list.addSubnet(address, prefix, max === 128 ? 'ipv6' : 'ipv4')
  }
  return {
    ranges: [...values],
    matches(ip) {
      if (!validAddress(ip)) return false
      if (isIP(ip) === 4) return ipv4.check(ip, 'ipv4')
      return mapped.check(ip, 'ipv6') ? ipv4.check(ip, 'ipv6') : ipv6.check(ip, 'ipv6')
    },
  }
}

export const privateClients = networkSet([
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  'fc00::/7',
  '127.0.0.0/8',
  '::1/128',
])

// A TLS terminator or container bridge can itself have a private address.
// Never treat that address as the client unless the operator opts into direct mode.
export function dohClient(mode = '') {
  if (!mode) return () => undefined
  if (mode === 'direct') return (req) => req.socket?.remoteAddress
  const { matches } = networkSet(mode.split(','))
  return (req) => {
    const peer = req.socket?.remoteAddress
    const header = req.headers['x-forwarded-for']
    if (!matches(peer) || typeof header !== 'string' || header.length > 1024) return
    for (const hop of header.split(',').reverse()) {
      const ip = hop.trim()
      if (!validAddress(ip)) return
      if (!matches(ip)) return ip
    }
  }
}
