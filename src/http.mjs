import { createServer } from 'node:http'
import { createSecureServer } from 'node:http2'
import { certificates, port } from './listeners.mjs'
import { http3 } from './quic.mjs'

export function webOptions(env) {
  const hosted = env.KONSOLEH === '1'
  const h3 = env.HTTP3 === '1'
  const tls = env.WEB_TLS === '1' || h3
  const number = port(env.PORT || (tls ? '8443' : '3000'))
  const host = env.HOST_IP || '127.0.0.1'
  const origin = new URL(env.PUBLIC_ORIGIN || `http://127.0.0.1:${number}`).origin
  const local = ['http://127.0.0.1:' + number, 'http://localhost:' + number].includes(origin)
  if (
    !origin.startsWith('https://') &&
    (hosted || tls || !local || (host !== '127.0.0.1' && !env.PUBLIC_ORIGIN))
  )
    throw Error('PUBLIC_ORIGIN=https://… erforderlich')
  if (hosted && (env.DNS_PORT || env.DOT_PORT || env.DOQ_PORT || tls))
    throw Error('konsoleH übernimmt HTTPS. Eigene Listener bitte separat starten.')
  return { hosted, h3, tls, number, host, origin }
}

export async function startWeb(env, app, advertise = () => true) {
  const { hosted, h3, tls, number, host, origin } = webOptions(env)
  const altPort = new URL(origin).port || '443'
  const handle = (req, res) => {
    if (h3 && advertise()) res.setHeader('Alt-Svc', `h3=":${altPort}"; ma=3600`)
    return app(req, res)
  }
  const http = h3
    ? await http3({ ...certificates(env), altSvc: false }, handle)
    : tls
      ? createSecureServer({ ...certificates(env), allowHTTP1: true }, handle)
      : createServer(handle)
  http.requestTimeout = 30000
  http.headersTimeout = 15000
  http.on('error', (e) => {
    console.error(e.message)
    process.exit(1)
  })
  await new Promise((resolve) => {
    if (hosted && !env.PORT) http.listen(resolve)
    else http.listen(number, host, resolve)
  })
  console.log('Resolvia – ' + origin)
  return http
}
