import { sourceAddress, publicIP } from './public-ip.mjs'

// Never send the host portion of a logged address to the registry.
function prefix(ip) {
  if (!ip.includes(':')) return ip.slice(0, ip.lastIndexOf('.')) + '.0/24'
  const [left, right] = ip.split('::')
  const head = left ? left.split(':') : []
  const tail = right ? right.split(':') : []
  const words = [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail]
  return sourceAddress(words.slice(0, 3).join(':') + '::') + '/48'
}

async function lookup(endpoint, resource, request) {
  const url = new URL('https://stat.ripe.net/data/' + endpoint + '/data.json')
  url.search = new URLSearchParams({ resource, lod: '2', max_related: '0', sourceapp: 'Resolvia' })
  const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(5000) })
  if (!response.ok) {
    await response.body?.cancel()
    throw Error()
  }
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > 131072) throw Error()
    chunks.push(chunk)
  }
  const result = JSON.parse(Buffer.concat(chunks).toString())
  if (result.status !== 'ok' || !result.data) throw Error()
  return result.data
}

export async function ipInfo(value, request = fetch) {
  const ip = sourceAddress(value)
  if (!ip) throw Error('Ungültige IP-Adresse.')
  if (!publicIP(ip)) return { ip, public: false }
  const network = prefix(ip)
  const [routing, registration] = await Promise.allSettled([
    lookup('prefix-overview', network, request),
    lookup('rir', network, request),
  ])
  const routes = routing.value
  const entries = registration.value?.rirs
  const operators = []
  if (routes?.announced === true && Array.isArray(routes.asns)) {
    for (const as of routes.asns.slice(0, 12)) {
      const asn = Number(as?.asn)
      if (Number.isInteger(asn) && asn > 0 && asn <= 4294967295)
        operators.push({ asn, name: typeof as.holder === 'string' ? as.holder.slice(0, 160) : '' })
    }
  }
  // An aggregate with several allocations has no unambiguous registration.
  const entry = Array.isArray(entries) && entries.length === 1 ? entries[0] : null
  return {
    ip,
    public: true,
    network,
    operators,
    registry: typeof entry?.rir === 'string' ? entry.rir.slice(0, 32) : '',
    country: typeof entry?.country === 'string' && /^[A-Z]{2}$/.test(entry.country) ? entry.country : '',
    incomplete: !routes || !Array.isArray(entries),
  }
}
