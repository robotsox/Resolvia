import { lookup } from 'node:dns/promises'
import { BlockList, isIP, connect } from 'node:net'
import { connect as secureConnect } from 'node:tls'
import { createSocket } from 'node:dgram'
import { request } from 'node:https'
import { randomInt } from 'node:crypto'
import { quicRequest } from './quic.mjs'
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
async function destination(url, allowPrivate) {
  const host = hostOf(url)
  const records = await lookup(host, { all: true, order: 'ipv4first' })
  const result = records.find((r) => allowPrivate || publicIP(r.address))
  if (!result) throw Error('Keine öffentliche IP-Adresse')
  return result
}

export async function httpsData(
  url,
  { body, limit, timeout, allowPrivate = false, token, ca, pinnedAddress, method, json, consume },
) {
  const signal = AbortSignal.timeout(timeout)
  const target = pinnedAddress
    ? { address: pinnedAddress, family: isIP(pinnedAddress) }
    : await destination(url, allowPrivate)
  return new Promise((resolve, reject) => {
    const headers = body ? { 'content-type': media, accept: media } : { 'user-agent': 'Resolvia/0.4' }
    if (consume) headers['accept-encoding'] = 'gzip'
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
        lookup: (_host, _options, done) => done(null, target.address, target.family),
        agent: allowPrivate || pinnedAddress ? false : undefined,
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
        res.on('end', () => resolve({ data: Buffer.concat(chunks), age: Number(res.headers.age) || 0 }))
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

function stream(host, address, port, body, signal, tls, ca) {
  return new Promise((resolve, reject) => {
    const options = { host: address, port, signal }
    const socket = tls
      ? secureConnect({
          ...options,
          ca,
          servername: isIP(host) ? undefined : host,
          ALPNProtocols: ['dot'],
          minVersion: 'TLSv1.2',
        })
      : connect(options)
    let data = Buffer.alloc(0)
    socket.on('error', reject)
    socket.on('close', () => reject(Error('Verbindung geschlossen')))
    socket.on('data', (chunk) => {
      data = Buffer.concat([data, chunk])
      if (data.length >= 2 && data.length >= data.readUInt16BE() + 2) {
        resolve(data.subarray(2, 2 + data.readUInt16BE()))
        socket.destroy()
      }
    })
    socket.write(frame(body))
  })
}

export async function forward(value, packet, q, opts = {}) {
  const url = endpoint(value, false, opts.allowPrivate)
  const body = Buffer.from(packet)
  const id = ['https:', 'h3:', 'quic:'].includes(url.protocol) ? 0 : randomInt(65536)
  body.writeUInt16BE(id)
  const timeout = opts.timeout ?? 3500
  let data,
    age = 0
  if (url.protocol === 'https:') {
    ;({ data, age } = await httpsData(url, { ...opts, timeout, body, limit: 65535 }))
  } else if (['quic:', 'h3:'].includes(url.protocol)) {
    const target = await destination(url, opts.allowPrivate)
    ;({ data, age } = await quicRequest(url, target, body, { timeout, media, ca: opts.ca }))
  } else {
    const signal = AbortSignal.timeout(timeout)
    const target = await destination(url, opts.allowPrivate)
    signal.throwIfAborted()
    const tls = url.protocol === 'tls:'
    const port = Number(url.port) || (tls ? 853 : 53)
    if (url.protocol === 'udp:') data = await datagram(target, port, body, signal)
    if (!data || data[2] & 2)
      data = await stream(hostOf(url), target.address, port, body, signal, tls, opts.ca)
  }
  const info = inspectReply(data, { ...q, id })
  if (age > 0) {
    for (const pos of info.offsets) data.writeUInt32BE(Math.max(0, data.readUInt32BE(pos) - age), pos)
    info.ttl = Math.max(0, info.ttl - age)
  }
  data.writeUInt16BE(q.id)
  return { data, ...info }
}
