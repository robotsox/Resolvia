import { Resolver } from 'node:dns/promises'
import { isIP } from 'node:net'

// https://dnscrypt.info/stamps-specifications/#dns-over-https-stamps
function field(value) {
  const data = Buffer.from(value)
  if (data.length > 255) throw Error('Die DoH-Adresse ist für einen DNS-Stamp zu lang.')
  return Buffer.concat([Buffer.of(data.length), data])
}

export async function dohStamps(url, resolver = new Resolver({ timeout: 1200, tries: 1 })) {
  const { protocol, hostname, host, pathname } = new URL(url)
  if (protocol !== 'https:') throw Error('Richte zuerst eine HTTPS-Adresse für DoH ein.')
  const literal = hostname.replace(/^\[|\]$/g, '')
  // DoH, no claims about filtering, logging or DNSSEC, no certificate pins.
  const header = Buffer.of(2, 0, 0, 0, 0, 0, 0, 0, 0)
  const tail = Buffer.concat([Buffer.of(0), field(host), field(pathname)])
  function entry(ip) {
    const address = isIP(ip) === 6 ? '[' + ip + ']' : ip
    const data = Buffer.concat([header, field(address), tail])
    return { ip, stamp: 'sdns://' + data.toString('base64url') }
  }
  if (isIP(literal)) return { host, stamps: [entry(literal)] }
  // Resolve only the configured hostname. The private path never leaves Resolvia.
  const results = await Promise.allSettled([resolver.resolve4(hostname), resolver.resolve6(hostname)])
  const ips = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).filter((ip) => isIP(ip))
  return { host, stamps: [entry(''), ...Array.from(new Set(ips), entry)] }
}
