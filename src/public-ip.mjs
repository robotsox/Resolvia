import { BlockList, isIP } from 'node:net'
const excluded = new BlockList()
for (const range of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
  '2001::/23',
  '2001:db8::/32',
  '2002::/16',
  '3fff::/20',
]) {
  const [addr, bits] = range.split('/')
  excluded.addSubnet(addr, Number(bits), isIP(addr) === 6 ? 'ipv6' : 'ipv4')
}
export function publicIP(addr) {
  const family = isIP(addr)
  if (family === 6 && !/^[23]/.test(addr)) return false
  return !!family && !excluded.check(addr, family === 6 ? 'ipv6' : 'ipv4')
}

// Only use a transport address supplied by the listener or trusted DoH chain.
// Device names (even ones that look like IP addresses) carry no address information.
export function sourceAddress(ip) {
  if (typeof ip !== 'string' || ip.length > 45 || ip.includes('%')) return
  if (ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4) return ip.slice(7)
  const family = isIP(ip)
  if (!family) return
  if (family === 6) {
    ip = new URL('http://[' + ip + ']').hostname.slice(1, -1)
    if (ip.startsWith('::ffff:')) {
      const [a, b] = ip
        .slice(7)
        .split(':')
        .map((n) => parseInt(n, 16))
      ip = [a >> 8, a & 255, b >> 8, b & 255].join('.')
    }
  }
  return ip
}

// Reports from older nodes have no address. Only copy the two validated fields.
export function checkedAddress(value) {
  if (!value || !Number.isSafeInteger(value.time) || value.time <= 0 || value.time > 8640000000000000) return
  const ip = sourceAddress(value.ip)
  if (ip && publicIP(ip)) return { ip, time: value.time }
}

export function latestAddress(current, candidate) {
  if (!current || candidate?.time > current.time) return candidate
  if (candidate?.time === current.time && (candidate.seq ?? 0) > (current.seq ?? 0)) return candidate
  return current
}

export function rememberAddress(map, name, candidate) {
  if (candidate && candidate.time) map.set(name, latestAddress(map.get(name), candidate))
}
