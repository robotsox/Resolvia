import { connect } from 'node:http2'
import { connect as tls } from 'node:tls'
import { isIP } from 'node:net'
import { once } from 'node:events'
import { quicRequest } from './quic.mjs'

// One pool per resolver/trust policy. Only DNS POSTs use HTTP/2 and HTTP/3.
// Never use an Alt-Svc host or port as an alternative network destination.
export function dohClient({ destination, httpsData, allowPrivate, ca, agent, quic, media, counts }) {
  const entries = new Map()
  let closed = false
  function discard(entry) {
    entry.retired = true
    entry.h2?.close()
  }
  async function dial(url, entry, timeout) {
    const target = await destination(url, allowPrivate)
    if (closed || entry.retired) throw Error('Verbindung geschlossen')
    const host = url.hostname.replace(/^\[|\]$/g, '')
    const socket = tls({
      host,
      port: Number(url.port) || 443,
      ca,
      servername: isIP(host) ? undefined : host,
      lookup: (_name, _options, done) => done(null, target.address, target.family),
      autoSelectFamily: false,
      ALPNProtocols: ['h2', 'http/1.1'],
    })
    const timer = setTimeout(() => socket.destroy(Error('Zeitüberschreitung')), timeout)
    try {
      await once(socket, 'secureConnect')
      if (closed || entry.retired) throw Error('Verbindung geschlossen')
      if (socket.alpnProtocol !== 'h2') {
        entry.h1 = Date.now() + 300000
        socket.destroy()
        return null
      }
      const session = connect(url.origin, { createConnection: () => socket, settings: { enablePush: false } })
      const detach = () => {
        if (entry.h2 === session) entry.h2 = undefined
      }
      session
        .on('error', detach)
        .once('close', detach)
        .once('goaway', () => {
          detach()
          session.close()
        })
      session.setTimeout(15000, () => session.close())
      if (counts) counts.opened++
      entry.h2 = session
      return session
    } catch (error) {
      socket.destroy()
      throw error
    } finally {
      clearTimeout(timer)
    }
  }
  async function tcp(url, entry, body, timeout, token) {
    const deadline = Date.now() + timeout
    let session = entry.h2
    if ((!session || session.closed || session.destroyed) && !(entry.h1 > Date.now())) {
      entry.dial ??= dial(url, entry, timeout).finally(() => {
        entry.dial = undefined
      })
      session = await entry.dial
    }
    timeout = Math.max(1, deadline - Date.now())
    if (!session) {
      const result = await httpsData(url, { allowPrivate, ca, agent, token, body, timeout, limit: 65535 })
      return { ...result, transport: 'HTTP/1.1' }
    }
    if (counts && entry.last === session) counts.reused++
    entry.last = session
    const stream = session.request(
      {
        ':method': 'POST',
        ':path': url.pathname + url.search,
        'content-type': media,
        accept: media,
        'content-length': String(body.length),
        ...(token && { authorization: 'Bearer ' + token }),
      },
      { signal: AbortSignal.timeout(timeout) },
    )
    let headers
    stream.once('response', (h) => {
      headers = h
    })
    stream.end(body)
    const chunks = []
    let length = 0
    for await (const part of stream) {
      if ((length += part.length) > 65535) throw Error('DoH-Antwort zu groß')
      chunks.push(part)
    }
    const code = headers?.[':status']
    if (code !== 200 || headers['content-type']?.split(';')[0].trim().toLowerCase() !== media)
      throw Error('HTTP/2 ' + (code ?? 'ohne Antwort'))
    return {
      data: Buffer.concat(chunks),
      age: Number(headers.age) || 0,
      alt: headers['alt-svc'],
      transport: 'HTTP/2',
    }
  }
  async function query(endpoint, body, timeout, token) {
    if (closed) throw Error('Verbindung geschlossen')
    const explicit = endpoint.protocol === 'h3:'
    const url = explicit ? new URL('https:' + endpoint.href.slice(3)) : endpoint
    let entry = entries.get(url.origin)
    if (!entry) {
      if (entries.size >= 16) {
        const [key, old] = entries.entries().next().value
        entries.delete(key)
        discard(old)
      }
      entry = { h3: 0, cooldown: 0 }
      entries.set(url.origin, entry)
    }
    const started = Date.now()
    const remaining = () => Math.max(1, timeout - (Date.now() - started))
    // Give a new UDP route a short head start. Race DNS reads only, never
    // credentials, administrative calls or another endpoint.
    const fallback = async () => {
      let answer
      try {
        answer = await tcp(url, entry, body, remaining(), token)
      } catch (error) {
        // A server can advertise h2 while its application rejects the protocol.
        // Never bypass TLS verification or retry an authorization failure.
        if (
          token ||
          remaining() <= 1 ||
          !(error.message === 'HTTP/2 505' || error.code?.startsWith('ERR_HTTP2_'))
        )
          throw error
        const result = await httpsData(url, {
          allowPrivate,
          ca,
          agent,
          body,
          timeout: remaining(),
          limit: 65535,
        })
        entry.h2?.close()
        entry.h2 = undefined
        entry.h1 = Date.now() + 60000
        answer = { ...result, transport: 'HTTP/1.1' }
      }
      const alt = String(answer.alt ?? '')
      if (alt === 'clear') entry.h3 = 0
      for (const ad of alt.split(',')) {
        const port = ad.match(/^\s*h3\s*=\s*":(\d+)"/)?.[1]
        if (port && Number(port) === Number(url.port || 443)) {
          const maxAge = Number(ad.match(/;\s*ma=(\d+)/)?.[1] ?? 86400)
          entry.h3 = Date.now() + Math.min(maxAge, 86400) * 1000
        }
      }
      return answer
    }
    if (
      token ||
      (!explicit && entry.h3 <= started) ||
      entry.cooldown > started ||
      (!explicit && entry.probing)
    )
      return fallback()
    const probe = !entry.ready
    if (probe) entry.probing = true
    const h3 = async () => {
      try {
        const target = await destination(url, allowPrivate)
        if (closed || entry.retired) throw Error('Verbindung geschlossen')
        const address = explicit ? endpoint : new URL('h3:' + url.href.slice(6))
        const response = await quicRequest(address, target, body, {
          timeout: remaining(),
          media,
          ca,
          pool: quic,
        })
        entry.ready = true
        entry.cooldown = 0
        return { ...response, transport: 'HTTP/3' }
      } catch (error) {
        entry.ready = false
        entry.cooldown = Date.now() + 60000
        throw error
      } finally {
        if (probe) entry.probing = false
      }
    }
    let timer
    const attempt = h3()
    const delay = new Promise((resolve) => {
      timer = setTimeout(resolve, Math.min(200, timeout / 3))
    })
    try {
      const result = await Promise.race([attempt.catch(() => null), delay])
      if (result) return result
      // A late HTTP/3 success can still win when TCP is slower or unavailable.
      try {
        return await Promise.any([attempt, fallback()])
      } catch (e) {
        throw e.errors[1]
      }
    } finally {
      clearTimeout(timer)
    }
  }
  return {
    query,
    close() {
      closed = true
      for (const entry of entries.values()) discard(entry)
      entries.clear()
    },
  }
}
