import { Resolver } from 'node:dns/promises'
import { isIP } from 'node:net'

// https://dnscrypt.info/stamps-specifications/#dns-over-https-stamps
function field(value) {
  const data = Buffer.from(value)
  if (data.length > 255) throw Error('Die DoH-Adresse ist für einen DNS-Stamp zu lang.')
  return Buffer.concat([Buffer.of(data.length), data])
}

function target({ protocol, hostname, host, pathname }) {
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
  return { host, hostname, entry, direct: entry(isIP(literal) ? literal : '') }
}

export async function dohStamps(url, resolver = new Resolver({ timeout: 1200, tries: 1 })) {
  const { host, hostname, entry, direct } = target(new URL(url))
  if (direct.ip) return { host, stamps: [direct] }
  // Resolve only the configured hostname. The private path never leaves Resolvia.
  const results = await Promise.allSettled([resolver.resolve4(hostname), resolver.resolve6(hostname)])
  const ips = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).filter((ip) => isIP(ip))
  return { host, stamps: [direct, ...Array.from(new Set(ips), entry)] }
}

// Only use cluster membership for destinations. Never accept a URL from the browser.
export async function deviceStamps(url, cluster, node, resolver) {
  const base = new URL(url)
  const seen = new Set([base.origin])
  const nodes = []
  const missing = []
  if (cluster.role === 'primary') {
    for (const { name, origin } of [cluster, ...(cluster.peers ?? [])]) {
      const peer = URL.parse(origin)
      if (
        !peer ||
        peer.protocol !== 'https:' ||
        peer.origin !== origin ||
        peer.port === '0' ||
        Buffer.byteLength(peer.host) > 255
      ) {
        missing.push(name)
        continue
      }
      if (seen.has(origin)) continue
      seen.add(origin)
      peer.pathname = base.pathname
      if (node === name) return dohStamps(peer, resolver)
      const { host, direct } = target(peer)
      nodes.push({ name, host, ...direct })
    }
  }
  if (node !== undefined) throw Error('Knoten nicht verfügbar. Öffne die DNS-Stamps erneut.')
  return { ...(await dohStamps(base, resolver)), nodes, missing }
}
