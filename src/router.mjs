import { request } from 'node:https'
import { relayHeader } from './relay-ip.mjs'
import { media } from './upstream.mjs'

function relay(node, path, method, headers, body, ca, timeout) {
  return new Promise((resolve, reject) => {
    // Only the configured origin may receive cookies or tokens.
    const req = request(node, { method, path, headers, ca, signal: AbortSignal.timeout(timeout) }, (res) => {
      const chunks = []
      let size = 0
      res.on('error', reject)
      res.on('data', (part) => {
        if ((size += part.length) > 4 * 1024 * 1024) res.destroy(Error('Antwort zu groß'))
        else chunks.push(part)
      })
      res.on('end', () =>
        resolve({ code: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }),
      )
    })
    req.on('error', reject)
    req.end(body)
  })
}

export function router(env, ca, signClient) {
  const origin = new URL(env.PUBLIC_ORIGIN)
  const nodes = env.EDGE_NODES.split(',').map((addr) => new URL(addr.trim()))
  if (
    origin.protocol !== 'https:' ||
    nodes.some(
      (n) =>
        n.protocol !== 'https:' ||
        n.origin === origin.origin ||
        n.pathname !== '/' ||
        n.search ||
        n.hash ||
        n.username ||
        n.password,
    )
  )
    throw Error('EDGE_NODES benötigt separate HTTPS-Adressen')
  let next = 0
  return async (req, res) => {
    const fail = (code) => {
      res.writeHead(code, { 'Cache-Control': 'no-store' })
      res.end()
    }
    try {
      const url = new URL(req.url, origin)
      const doh = url.pathname === '/dns-query' || url.pathname.startsWith('/dns-query/')
      if (
        !['GET', 'POST'].includes(req.method) ||
        url.origin !== origin.origin ||
        url.pathname.startsWith('//') ||
        url.pathname.startsWith('/cluster/')
      )
        return fail(404)
      const headers = {}
      for (const key of ['content-type', 'authorization', 'origin', 'x-resolvia', 'cookie']) {
        if (req.headers[key] && !(doh && key === 'cookie')) headers[key] = req.headers[key]
      }
      const chunks = []
      let size = 0
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        if ((size += chunk.length) > (doh ? 65535 : 131072)) return fail(413)
        chunks.push(chunk)
      }
      const body = Buffer.concat(chunks)
      if (doh && signClient) {
        headers[relayHeader] = signClient(req, url.pathname + url.search, body)
        if (req.headers['x-resolvia-check']) headers['x-resolvia-check'] = req.headers['x-resolvia-check']
      }
      const count = doh ? nodes.length : 1
      const start = doh ? next++ % count : 0
      for (let i = 0; i < count; i++) {
        const node = nodes[(start + i) % count]
        let reply
        try {
          reply = await relay(
            node,
            url.pathname + url.search,
            req.method,
            headers,
            body,
            ca,
            doh ? 5000 : 30000,
          )
        } catch {
          continue
        }
        const { code, headers: received, body: data } = reply
        if (
          doh &&
          i < count - 1 &&
          (code >= 500 ||
            code === 429 ||
            (code === 200 &&
              (received['content-type'] !== media || data.length < 12 || (data[3] & 15) === 2)))
        )
          continue
        for (const key of [
          'content-type',
          'cache-control',
          'content-security-policy',
          'strict-transport-security',
          'referrer-policy',
          'x-content-type-options',
          'set-cookie',
          'allow',
        ]) {
          if (received[key] && !(doh && key === 'set-cookie')) res.setHeader(key, received[key])
        }
        if (doh && signClient && received['x-resolvia-http3'])
          res.setHeader('X-Resolvia-HTTP3', received['x-resolvia-http3'])
        res.writeHead(code)
        return res.end(data)
      }
      fail(502)
    } catch {
      fail(400)
    }
  }
}
