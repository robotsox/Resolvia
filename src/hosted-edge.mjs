import { clientAddresses, probe } from './hosted-ip.mjs'
import { relaySigner } from './relay-ip.mjs'
import { router } from './router.mjs'

// A DoH-only frontend for a separate konsoleH application on the same account.
export function hostedEdge(env, { home, ca, sendProbe = probe } = {}) {
  const origin = new URL(env.PUBLIC_ORIGIN).origin
  const destination = new URL(env.EDGE_NODES)
  if (env.EDGE_NODES.includes(',') || env.KONSOLEH !== '1') throw Error('Ein lokales HTTPS-Ziel angeben.')
  const source = clientAddresses('konsoleh', true, origin, (url, id, tagged) =>
    sendProbe(url, id, tagged, destination),
  )
  const sign = relaySigner(destination.origin, home)
  const forward = router(env, ca, (req, path, body) => sign(source.statistics(req), req.method, path, body))
  return async (req, res) => {
    const end = (status) => {
      res.writeHead(status, { 'Cache-Control': 'no-store' })
      res.end()
    }
    if (req.method !== 'GET' && req.method !== 'POST') return end(405)
    if (!req.url.startsWith('/dns-query')) return end(404)
    const { pathname } = new URL(req.url, origin)
    if (pathname !== '/dns-query' && !pathname.startsWith('/dns-query/')) return end(404)
    const id = req.headers['x-resolvia-ip-check']
    if (id)
      return end(req.method === 'POST' && pathname === '/dns-query' && source.receive(req, id) ? 204 : 403)
    delete req.headers.cookie
    delete req.headers['x-resolvia']
    return forward(req, res)
  }
}
