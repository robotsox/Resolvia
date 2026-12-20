import { accessSync, constants, lstatSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { frame } from './wire.mjs'

// The native QUIC binding stages PEM files in the OS temporary directory.
// Older read-only Compose deployments only mount DATA_DIR writable.
let tempReady = false
function prepareTemp() {
  if (tempReady) return
  try {
    accessSync(tmpdir(), constants.W_OK | constants.X_OK)
  } catch (error) {
    if (!process.env.DATA_DIR) throw error
    const dir = resolve(process.env.DATA_DIR, '.quic-tmp')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const info = lstatSync(dir)
    if (
      !info.isDirectory() ||
      (process.getuid && (info.uid !== process.getuid() || (info.mode & 0o077) !== 0))
    )
      throw error
    accessSync(dir, constants.W_OK | constants.X_OK)
    process.env.TMPDIR = dir
  }
  tempReady = true
}

export async function http3(credentials, app) {
  prepareTemp()
  const { createNodeServerFactory } = await import('@currentspace/http3/node')
  return createNodeServerFactory({
    ...credentials,
    allowHTTP1: true,
    maxConnections: 512,
    initialMaxStreamsBidi: 64,
  })(app)
}

export async function doq(credentials, port, host, allow, answer) {
  prepareTemp()
  const { createQuicServer } = await import('@currentspace/http3')
  const server = createQuicServer({
    ...credentials,
    alpn: ['doq'],
    disableRetry: false,
    maxConnections: 128,
    initialMaxStreamsBidi: 64,
  })
  server.on('error', (e) => console.error('DoQ', e.message))
  server.on('session', (session) => {
    session.on('error', () => session.close(1))
    if (!allow(session.remoteAddress)) return session.close(5)
    session.on('stream', (stream) => {
      stream.on('error', () => {})
      let length = 0
      const chunks = []
      stream.on('data', (chunk) => {
        if ((length += chunk.length) > 65537) return session.close(2)
        chunks.push(chunk)
      })
      // RFC 9250: one length-prefixed request per bidirectional stream, ID zero.
      stream.on('end', async () => {
        try {
          const buf = Buffer.concat(chunks)
          if (buf.length < 14 || buf.readUInt16BE() !== buf.length - 2 || buf.readUInt16BE(2) !== 0)
            return session.close(2)
          const { data } = await answer(buf.subarray(2), 'DoQ', session.remoteAddress)
          stream.end(frame(data))
        } catch {
          session.close(2)
        }
      })
    })
  })
  await server.listen(port, host)
  return server
}

// Share the handshake and multiplex independent streams. Scope by full endpoint
// and validated IP. A draining connection must finish its existing streams.
export function quicPool(counts) {
  const entries = new Set()
  let closed = false
  function discard(entry) {
    entries.delete(entry)
    clearTimeout(entry.timer)
    if (!entry.active) void entry.pending.then((s) => s.close()).catch(() => {})
  }
  return {
    async acquire(key, dial) {
      if (closed) throw Error('QUIC-Pool geschlossen')
      let entry
      for (const item of entries) {
        if (item.key === key && item.active < 32) {
          entry = item
          break
        }
      }
      if (counts) counts[entry ? 'reused' : 'opened']++
      if (!entry) {
        if (entries.size >= 12) {
          const idle = [...entries].find((e) => !e.active)
          if (!idle) throw Error('QUIC-Pool ausgelastet')
          discard(idle)
        }
        entry = {
          key,
          active: 0,
          pending: dial().then((session) => {
            session.on('error', () => discard(entry))
            session.once('close', () => discard(entry))
            session.once('goaway', () => discard(entry))
            return session
          }),
        }
        entries.add(entry)
      }
      clearTimeout(entry.timer)
      entry.active++
      let session
      try {
        session = await entry.pending
        if (session.closed || closed) throw Error('QUIC-Verbindung geschlossen')
      } catch (e) {
        entry.active--
        discard(entry)
        throw e
      }
      return {
        session,
        release(failed) {
          entry.active--
          if (failed || !entries.has(entry)) discard(entry)
          else if (!entry.active) entry.timer = setTimeout(() => discard(entry), 10000).unref()
        },
      }
    },
    close() {
      closed = true
      for (const entry of entries) discard(entry)
    },
  }
}
let roots
export async function quicRequest(url, target, body, options) {
  prepareTemp()
  const { connectAsync, connectQuicAsync } = await import('@currentspace/http3')
  const { rootCertificates } = await import('node:tls')
  const h3 = url.protocol === 'h3:'
  const servername = url.hostname.replace(/^\[|\]$/g, '')
  const host = target.family === 6 ? '[' + target.address + ']' : target.address
  const address = host + ':' + (url.port || (h3 ? 443 : 853))
  const signal = AbortSignal.timeout(options.timeout)
  const opts = {
    servername,
    signal,
    ca: options.ca ?? (roots ??= rootCertificates.join('\n')),
    connectTimeoutMs: options.timeout,
    maxIdleTimeoutMs: options.pool ? 15000 : options.timeout,
  }
  const dial = () =>
    h3 ? connectAsync(address, opts) : connectQuicAsync(address, { ...opts, alpn: ['doq'] })
  const lease = await options.pool?.acquire(url.href + '|' + address, dial)
  const session = lease?.session ?? (await dial())
  if (!lease) session.on('error', () => session.close())
  let cancel,
    failed = false
  try {
    signal.throwIfAborted()
    let headers
    const stream = h3
      ? session.request({
          ':method': 'POST',
          ':authority': url.host,
          ':scheme': 'https',
          ':path': (url.pathname || '/') + url.search,
          // HTTP/3 requires all pseudo-headers before regular fields.
          ...(options.checkId && {
            authorization: 'Bearer h3check.' + options.checkId,
            'x-resolvia-check': options.checkId,
          }),
          'content-type': options.media,
          'content-length': String(body.length),
          accept: options.media,
        })
      : session.openStream()
    if (h3)
      stream.on('response', (fields) => {
        headers = fields
      })
    cancel = () => stream.destroy(Error('Zeitüberschreitung'))
    signal.addEventListener('abort', cancel, { once: true })
    stream.end(h3 ? body : frame(body))
    let size = 0
    const chunks = []
    for await (const chunk of stream) {
      if ((size += chunk.length) > 65537) throw Error('Antwort zu groß')
      chunks.push(chunk)
    }
    const data = Buffer.concat(chunks)
    if (h3) {
      if (
        Number(headers?.[':status']) !== 200 ||
        headers['content-type']?.split(';')[0].trim().toLowerCase() !== options.media
      )
        throw Error('HTTP/3 ' + (headers?.[':status'] ?? 'ohne Antwort'))
      return {
        data,
        age: Number(headers.age) || 0,
        ...(options.checkId && { verification: headers['x-resolvia-http3'] }),
      }
    }
    if (data.readUInt16BE() !== data.length - 2) throw Error('Ungültige DoQ-Antwort')
    return { data: data.subarray(2), age: 0 }
  } catch (error) {
    failed = true
    throw error
  } finally {
    if (cancel) signal.removeEventListener('abort', cancel)
    if (lease) lease.release(failed)
    else await session.close()
  }
}
