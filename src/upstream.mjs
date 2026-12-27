import { udpPool } from './udp-pool.mjs'
import { dohClient } from './doh-client.mjs'
import { lookup } from 'node:dns/promises'
import { BlockList, isIP, connect } from 'node:net'
import { connect as secureConnect } from 'node:tls'
import { createSocket } from 'node:dgram'
import { Agent, request } from 'node:https'
import { randomInt } from 'node:crypto'
import { quicPool, quicRequest } from './quic.mjs'
import { frame, inspectReply } from './wire.mjs'

export const media = 'application/dns-message'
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
const hostOf = (url) => url.hostname.replace(/^\[|\]$/g, '')
export function endpoint(value, list = false, allowPrivate = false) {
  if (typeof value !== 'string' || value.length > 2048) throw Error('Ungültige Adresse')
  const url = new URL(value)
  const host = hostOf(url)
  if (
    !host ||
    url.username ||
    url.password ||
    url.hash ||
    url.port === '0' ||
    (url.protocol !== 'https:' &&
      (list ||
        (url.protocol !== 'h3:' &&
          (!['udp:', 'tcp:', 'tls:', 'quic:'].includes(url.protocol) ||
            url.search ||
            (url.pathname && url.pathname !== '/'))))) ||
    (list && url.port) ||
    (!allowPrivate && isIP(host) && !publicIP(host))
  )
    throw Error('Adresse oder Protokoll nicht erlaubt')
  return url
}

// Pin the validated address to the connection. Never follow redirects.
export async function destination(url, allowPrivate) {
  const host = hostOf(url)
  const family = isIP(host)
  if (family) {
    if (!allowPrivate && !publicIP(host)) throw Error('Keine öffentliche IP-Adresse')
    return { address: host, family }
  }
  const records = await lookup(host, { all: true, order: 'ipv4first' })
  const result = records.find((r) => allowPrivate || publicIP(r.address))
  if (!result) throw Error('Keine öffentliche IP-Adresse')
  return result
}

export async function httpsData(
  url,
  {
    body,
    limit,
    timeout,
    allowPrivate = false,
    token,
    ca,
    pinnedAddress,
    method,
    json,
    consume,
    agent,
    signal: external,
  },
) {
  const signal = external ?? AbortSignal.timeout(timeout)
  const target = pinnedAddress
    ? { address: pinnedAddress, family: isIP(pinnedAddress) }
    : agent
      ? null
      : await destination(url, allowPrivate)
  return new Promise((resolve, reject) => {
    const headers = body ? { 'content-type': media, accept: media } : { 'user-agent': 'Resolvia/0.4' }
    if (consume && !external) headers['accept-encoding'] = 'gzip'
    if (json) headers['content-type'] = 'application/json'
    if (token) headers.authorization = 'Bearer ' + token
    const req = request(
      url,
      {
        method: body || json ? 'POST' : (method ?? 'GET'),
        headers,
        signal,
        ca,
        autoSelectFamily: false,
        lookup: (_host, _options, done) => {
          if (target) return done(null, target.address, target.family)
          // A reused DoH connection is already validated. Resolve only on a fresh dial.
          destination(url, allowPrivate).then((t) => done(null, t.address, t.family), done)
        },
        agent: agent ?? (allowPrivate || pinnedAddress ? false : undefined),
      },
      (res) => {
        if (!consume) res.on('error', reject)
        if (
          res.statusCode !== 200 ||
          (body && res.headers['content-type']?.split(';')[0].trim().toLowerCase() !== media)
        ) {
          res.destroy()
          return reject(Error('Unerwartete HTTPS-Antwort (' + res.statusCode + ')'))
        }
        if (consume) return resolve(consume(res))
        const chunks = []
        let size = 0
        res.on('data', (chunk) => {
          if ((size += chunk.length) > limit) res.destroy(Error('Download zu groß'))
          else chunks.push(chunk)
        })
        res.on('end', () =>
          resolve({
            data: Buffer.concat(chunks),
            age: Number(res.headers.age) || 0,
            ...(body && { alt: res.headers['alt-svc'] }),
          }),
        )
      },
    )
    req.on('error', reject)
    req.end(json ? JSON.stringify(json) : body)
  })
}

function datagram(target, port, body, signal) {
  return new Promise((resolve, reject) => {
    const socket = createSocket(target.family === 6 ? 'udp6' : 'udp4')
    const stop = () => done(Error('Zeitüberschreitung'))
    let closed = false
    function done(error, result) {
      if (closed) return
      closed = true
      signal.removeEventListener('abort', stop)
      socket.close()
      if (error) reject(error)
      else resolve(result)
    }
    socket.on('error', done)
    socket.on('message', (data) => {
      if (data.length >= 12 && data.readUInt16BE() === body.readUInt16BE() && data[2] & 128) done(null, data)
    })
    signal.addEventListener('abort', stop, { once: true })
    socket.connect(port, target.address, () => {
      if (!closed) socket.send(body)
    })
  })
}

// Per resolver, with a fixed trust policy. Keep a bounded number of idle streams.
// Never pipeline on the same socket. Each exchange owns its complete DNS frame.
export function dnsTransport(allowPrivate, ca) {
  const agent = new Agent({ keepAlive: true, maxFreeSockets: 8, maxTotalSockets: 160, timeout: 15000 })
  const metrics = Object.fromEntries(
    ['udp', 'tcp', 'tls', 'h2', 'quic'].map((k) => [k, { opened: 0, reused: 0 }]),
  )
  const udp = udpPool(metrics)
  const quic = quicPool(metrics.quic)
  const doh = dohClient({ destination, httpsData, allowPrivate, ca, agent, quic, media, counts: metrics.h2 })
  const idle = new Map(),
    urls = new Map()
  let closed = false
  const pool = {
    take(key) {
      for (const [socket, value] of idle) {
        if (value.key !== key) continue
        value.remove()
        if (!socket.destroyed && socket.writable && !socket.readableEnded) return socket.ref()
        socket.destroy()
      }
    },
    put(key, socket) {
      if (closed || socket.destroyed || idle.size >= 24) return socket.destroy()
      const timer = setTimeout(drop, 10000).unref()
      function remove() {
        clearTimeout(timer)
        idle.delete(socket)
        socket.off('close', remove).off('data', drop).off('end', drop).off('error', drop)
      }
      function drop() {
        socket.destroy()
      }
      idle.set(socket, { key, remove })
      socket.once('close', remove).once('error', drop).once('data', drop).once('end', drop).unref()
    },
  }
  return {
    metrics,
    async exchange(value, packet, q, { timeout, token } = {}) {
      let url = urls.get(value)
      if (!url) {
        url = endpoint(value, false, allowPrivate)
        if (urls.size >= 80) urls.delete(urls.keys().next().value)
        urls.set(value, url)
      }
      return send(url, packet, q, { allowPrivate, timeout, token, agent, ca, pool, quic, doh, udp, metrics })
    },
    close() {
      closed = true
      udp.close()
      doh.close()
      agent.destroy()
      quic.close()
      for (const socket of idle.keys()) socket.destroy()
      idle.clear()
      urls.clear()
    },
  }
}

async function stream(url, target, port, body, signal, tls, { ca, pool, metrics }) {
  const key = url.href + '|' + target.address
  const existing = pool?.take(key)
  function requestFrame(socket) {
    return new Promise((resolve, reject) => {
      let data,
        finished = false
      function fail(error) {
        finish(error)
      }
      function stop() {
        finish(signal.reason)
      }
      function close() {
        finish(Error('Verbindung geschlossen'))
      }
      function finish(error) {
        if (finished) return
        finished = true
        signal.removeEventListener('abort', stop)
        socket.off('error', fail).off('close', close).off('data', receive)
        if (error || !pool) socket.destroy()
        else pool.put(key, socket)
        if (error) reject(error)
        else resolve(data.subarray(2))
      }
      function receive(chunk) {
        data = data ? Buffer.concat([data, chunk]) : chunk
        if (data.length < 2) return
        const size = data.readUInt16BE() + 2
        if (size < 14 || data.length > size) return finish(Error('Ungültiger DNS-Rahmen'))
        if (data.length === size) finish()
      }
      signal.addEventListener('abort', stop, { once: true })
      socket.once('error', fail).once('close', close).on('data', receive)
      socket.write(frame(body))
    })
  }
  const counts = metrics?.[tls ? 'tls' : 'tcp']
  if (existing) {
    if (counts) counts.reused++
    try {
      return await requestFrame(existing)
    } catch {
      signal.throwIfAborted()
    } // A peer may close an idle connection just before reuse.
  }
  if (counts) counts.opened++
  const options = { host: target.address, port }
  const host = hostOf(url)
  const socket = tls
    ? secureConnect({
        ...options,
        ca,
        servername: isIP(host) ? undefined : host,
        ALPNProtocols: ['dot'],
        minVersion: 'TLSv1.2',
      })
    : connect(options)
  return requestFrame(socket)
}

export async function forward(value, packet, q, opts = {}) {
  const url = endpoint(value, false, opts.allowPrivate)
  if (url.protocol === 'https:') {
    const temporary = dnsTransport(opts.allowPrivate, opts.ca)
    try {
      return await temporary.exchange(value, packet, q, opts)
    } finally {
      temporary.close()
    }
  }
  return send(url, packet, q, opts)
}
async function send(url, packet, q, opts) {
  const body = Buffer.from(packet)
  const id = ['https:', 'h3:', 'quic:'].includes(url.protocol) ? 0 : randomInt(65536)
  body.writeUInt16BE(id)
  const timeout = opts.timeout ?? 3500
  let data,
    transport,
    age = 0
  if (opts.doh && ['https:', 'h3:'].includes(url.protocol)) {
    ;({ data, age, transport } = await opts.doh.query(url, body, timeout, opts.token))
  } else if (['quic:', 'h3:'].includes(url.protocol)) {
    const target = await destination(url, opts.allowPrivate)
    ;({ data, age } = await quicRequest(url, target, body, { timeout, media, ca: opts.ca, pool: opts.quic }))
  } else {
    const signal = AbortSignal.timeout(timeout)
    const target = await destination(url, opts.allowPrivate)
    signal.throwIfAborted()
    const tls = url.protocol === 'tls:'
    const port = Number(url.port) || (tls ? 853 : 53)
    if (url.protocol === 'udp:') data = await (opts.udp?.query ?? datagram)(target, port, body, signal, q)
    if (!data || data[2] & 2) data = await stream(url, target, port, body, signal, tls, opts)
  }
  const info = inspectReply(data, { ...q, id })
  if (age > 0) {
    for (const pos of info.offsets) data.writeUInt32BE(Math.max(0, data.readUInt32BE(pos) - age), pos)
    info.ttl = Math.max(0, info.ttl - age)
  }
  data.writeUInt16BE(q.id)
  return { data, ...info, transport }
}
