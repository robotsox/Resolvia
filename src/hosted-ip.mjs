import { randomBytes } from 'node:crypto'
import { request } from 'node:https'
import { dohClient, validAddress } from './client-networks.mjs'
import { publicIP, sourceAddress } from './public-ip.mjs'

const passenger = '!~passenger-client-address'
const forwarded = 'x-forwarded-for'
const real = 'x-real-ip'
const marker = '192.0.2.173'

function localSocket(req) {
  // A missing remoteAddress alone does not establish a trusted transport.
  const socket = req.socket
  return !!socket && !socket.remoteAddress && typeof socket.server?.address?.() === 'string'
}

function addresses(req, name) {
  const value = req.headers[name]
  if (!value || typeof value !== 'string' || value.length > 1024) return []
  const parts = value.split(',').map((s) => s.trim())
  if (parts.length > (name === forwarded ? 16 : 1) || !parts.every(validAddress)) return []
  return parts.map(sourceAddress)
}

export function probe(origin, id, tagged, destination) {
  const headers = { 'x-resolvia-ip-check': id, 'content-type': 'application/dns-message' }
  // The shared name may resolve to another cluster node. Keep SNI and
  // certificate validation on the shared name while targeting this host.
  const alias = new URL(origin)
  if (destination) headers.host = alias.host
  if (tagged) {
    headers[forwarded] = marker
    headers[real] = marker
  }
  return new Promise((resolve, reject) => {
    const req = request(
      new URL('/dns-query', origin),
      {
        ...(destination && { hostname: destination.hostname, servername: alias.hostname, agent: false }),
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(4500),
      },
      (res) => {
        res.resume()
        if (res.statusCode === 204) resolve()
        else reject(Error('Probe'))
      },
    )
    req.on('error', reject)
    req.end()
  })
}

// The launcher retains the listener across upgrades. All proof state belongs to
// this application instance, never to the cluster, API caller or update package.
export function clientAddresses(mode, hosted, origin, sendProbe = probe) {
  const explicit = mode === 'konsoleh'
  if (explicit && !hosted) throw Error('DOH_CLIENT_IP=konsoleh benötigt KONSOLEH=1.')
  const enabled = hosted && (explicit || ['127.0.0.1/32', '127.0.0.1', '::1/128', '::1'].includes(mode))
  const policy = dohClient(explicit ? '' : mode)
  let current,
    running,
    selected,
    expires = 0,
    retry = 0
  function receive(req, id) {
    if (!current || current.id !== id || !localSocket(req) || current.result) return false
    current.result = { forwarded: addresses(req, forwarded), real: addresses(req, real) }
    return true
  }
  async function sample(tagged) {
    const check = (current = { id: randomBytes(24).toString('hex') })
    try {
      await sendProbe(origin, check.id, tagged)
      if (!check.result) throw Error('Probe')
      return check.result
    } finally {
      current = undefined
    }
  }
  async function verify() {
    // Only the final hop may supply a client address. Never skip a private hop.
    const plain = await sample(false)
    const tagged = await sample(true)
    for (const [field, header] of [
      ['forwarded', forwarded],
      ['real', real],
    ]) {
      const last = plain[field].at(-1)
      if (last && last !== marker && last === tagged[field].at(-1)) return header
    }
  }
  function check() {
    if (running) return running
    if (Date.now() < retry) return
    retry = Date.now() + 60000
    running = verify()
      .catch(() => undefined)
      .then((name) => {
        selected = name
        expires = name ? Date.now() + 900000 : 0
      })
      .finally(() => {
        running = undefined
      })
    return running
  }
  function channel(req) {
    if (!enabled || !localSocket(req)) return
    if (globalThis.PhusionPassenger && req.headers[passenger]) return passenger
    if (Date.now() >= expires) {
      void check()
      return
    }
    // Renew before expiry without blocking DNS or trusting an expired proof.
    if (expires - Date.now() < 60000) void check()
    return selected
  }
  function statistics(req) {
    const header = channel(req)
    if (!header) return
    const ip = addresses(req, header).at(-1)
    if (ip && publicIP(ip)) return ip
  }
  function missing(req) {
    if (!mode) return 'disabled'
    if (enabled && localSocket(req)) {
      const header = channel(req)
      if (!header) return running ? 'verifying' : 'unverified'
      if (!req.headers[header]) return 'absent'
      return addresses(req, header).length ? 'nonPublic' : 'invalid'
    }
    if (!req.socket?.remoteAddress || explicit) return 'unverified'
    if (mode !== 'direct' && !req.headers[forwarded]) return 'absent'
    return 'unverified'
  }
  async function diagnose(req) {
    const unix = localSocket(req)
    const trusted = policy(req)
    const probeNeeded = enabled && unix && !(globalThis.PhusionPassenger && req.headers[passenger])
    if (probeNeeded) await check()
    return {
      peer: sourceAddress(req.socket?.remoteAddress) ?? null,
      unix,
      source: trusted ? (mode === 'direct' ? 'direct' : forwarded) : (channel(req) ?? null),
      ip: sourceAddress(trusted) ?? statistics(req) ?? null,
      headers: [passenger, forwarded, real].map((name) => ({
        name,
        addresses: addresses(req, name),
        present: req.headers[name] !== undefined,
      })),
      hosted: !!hosted,
      enabled: !!enabled,
      policy: !!trusted,
    }
  }
  return {
    policy,
    statistics,
    missing,
    receive,
    diagnose,
    hostedSocket: (req) => enabled && localSocket(req),
  }
}
