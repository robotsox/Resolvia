import { widgetSummary } from './widget.mjs'
import { relayHeader, relayVerifier } from './relay-ip.mjs'
import { ipInfo } from './ip-info.mjs'
import { services as serviceCatalog } from './profiles.mjs'
import { parsePeriod } from './period.mjs'
import { readFileSync } from 'node:fs'
import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { clientNames, validPublicName } from './client-names.mjs'
import { clientAddresses } from './hosted-ip.mjs'
import { validAddress } from './client-networks.mjs'
import { media, endpoint } from './upstream.mjs'
import { probeSignature } from './failover.mjs'
import { reverseName } from './zones.mjs'
import { makeQuery } from './wire.mjs'
import { deviceStamps } from './doh-stamps.mjs'

const assets = new Map()
for (const [file, type] of Object.entries({
  'index.html': 'text/html',
  'tabler.css': 'text/css',
  'tabler.js': 'text/javascript',
  'icons-LICENSE.txt': 'text/plain',
  'tabler-LICENSE.txt': 'text/plain',
  'Resolvia.js': 'text/javascript',
  'app.js': 'text/javascript',
  'style.css': 'text/css',
  'logo.svg': 'image/svg+xml',
})) {
  assets.set(file === 'index.html' ? '/' : '/' + file, [
    readFileSync(new URL('../public/' + file, import.meta.url)),
    type,
  ])
}
const hash = (s) => createHash('sha256').update(s).digest()
const equal = (a, b) => typeof a === 'string' && timingSafeEqual(hash(a), hash(b))
const bad = (code, message) => Object.assign(Error(message), { code })
function publicDeviceName(suffix) {
  if (!suffix || suffix.length > 576) return
  try {
    const name = decodeURIComponent(suffix).normalize('NFC').trim()
    if (validPublicName(name)) return name
  } catch {
    // A malformed escape should not interrupt an otherwise valid public DNS query.
    return
  }
}
async function read(req, limit) {
  const chunks = []
  let length = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    if ((length += chunk.length) > limit) throw bad(413, 'Anfrage zu groß')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
function limiter(max, ms) {
  let count = 0,
    reset = 0
  return () => {
    if (Date.now() >= reset) {
      count = 0
      reset = Date.now() + ms
    }
    return ++count <= max
  }
}

export function web({
  clientIPMode,
  settings,
  protocols,
  passkeys,
  widgets,
  stats,
  dns,
  origin,
  password,
  token,
  services,
  cluster,
  failover,
  updates,
  restart,
}) {
  if (!password || password.length < 16 || !/^[\w-]{32,128}$/.test(token ?? '') || token === password)
    throw Error(
      'ADMIN_PASSWORD (min. 16 Zeichen) und DOH_TOKEN (32–128 URL-sichere Zeichen) setzen oder npm run setup ausführen.',
    )
  const source = clientAddresses(clientIPMode, services?.hosted, origin)
  const verifyRelay = services?.hosted && relayVerifier(origin)
  const canWidget = limiter(60, 60000)
  const canLookup = limiter(30, 60000)
  const canDiagnose = limiter(12, 60000)
  const { decorate } = clientNames(settings)
  const version = updates?.state()?.version
  const files = new Map(assets)
  if (version && /^\d+\.\d+\.\d+$/.test(version)) {
    for (const path of ['/', '/style.css']) {
      const [bytes, type] = assets.get(path)
      const content = bytes
        .toString()
        .replace(/\/(?:tabler\.(?:js|css)|app\.js|style\.css|logo\.svg)(?=["')])/g, '$&?v=' + version)
      files.set(path, [Buffer.from(content), type])
    }
  }
  const deviceKey = (id) =>
    id +
    '.' +
    createHmac('sha256', cluster.deviceToken ?? token)
      .update(id)
      .digest('base64url')
  const secure = origin.startsWith('https://')
  const cookie = (secure ? '__Host-' : '') + 'resolvia'
  const sessions = new Map()
  const canHttp3 = limiter(20, 60000)
  const canProbe = limiter(40, 60000),
    canBenchmark = limiter(10, 60000),
    canChallenge = limiter(50, 60000),
    canLogResult = limiter(6000, 60000),
    canReport = limiter(600, 60000),
    canPoll = limiter(3500, 60000),
    canRedeem = limiter(60, 60000),
    canManage = limiter(20, 60000),
    canLogin = limiter(15, 60000),
    canQuery = limiter(300, 1000)
  return async (req, res) => {
    const start = (code, type, extra = {}) => {
      if (res.destroyed || res.headersSent) return
      res.writeHead(code, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        ...extra,
        ...(version && req.url.startsWith('/api/') ? { 'X-Resolvia-Version': version } : {}),
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
        'Referrer-Policy': 'no-referrer',
        ...(secure ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
      })
    }
    const startStream = () =>
      start(200, 'application/x-ndjson', {
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no',
      })
    const send = (code, data, type = 'application/json') => {
      if (res.destroyed || res.headersSent) return
      start(code, type)
      res.end(Buffer.isBuffer(data) ? data : JSON.stringify(data))
    }
    const error = (code, message) => send(code, { error: message })
    try {
      const url = new URL(req.url, origin),
        path = url.pathname
      if (files.has(path) && req.method === 'GET') return send(200, ...files.get(path))
      if (path === '/cluster/v1/quorum' && req.method === 'POST' && secure && cluster.receive) {
        try {
          return send(
            200,
            await cluster.receive(url, req.headers.authorization || '', (limit) => read(req, limit)),
          )
        } catch {
          return error(403, 'Kein Zugriff')
        }
      }
      if (path === '/cluster/v1/join' && req.method === 'POST' && cluster.redeem && secure) {
        if (!canRedeem()) return error(429, 'Zu viele Anfragen')
        const result = cluster.redeem(
          url.searchParams.get('node'),
          req.headers.authorization?.match(/^Bearer ([\w-]{43})$/)?.[1],
        )
        if (!result) return error(403, 'Kein Zugriff')
        return send(200, result)
      }
      if (path === '/cluster/v1/leave' && secure && req.method === 'POST' && cluster.withdraw) {
        if (!canRedeem()) return error(429, 'Zu viele Anfragen')
        if (!cluster.withdraw(url.searchParams.get('node'), req.headers.authorization || ''))
          return error(403, 'Kein Zugriff')
        return send(200, { left: true })
      }
      if (
        path === '/cluster/v1/stats' &&
        req.method === 'POST' &&
        secure &&
        stats &&
        (cluster.snapshot || cluster.leader)
      ) {
        const node = url.searchParams.get('node')
        const authorized = () => cluster.authorize?.(node, req.headers.authorization || '')
        if (!authorized()) return error(403, 'Kein Zugriff')
        if (url.searchParams.get('operation') === 'stream' && stats.subscribe) {
          if (!/^[\w.-]{1,60}$/.test(node ?? '') || (stats.hosts && !stats.hosts().includes(node)))
            return error(403, 'Kein Zugriff')
          if (!canPoll()) return error(429, 'Zu viele Anfragen')
          await read(req, 128)
          if (!authorized()) return error(403, 'Kein Zugriff')
          startStream()
          const membership = cluster.identity
          function notify() {
            if (res.destroyed || membership !== cluster.identity || !authorized() || res.writableNeedDrain)
              return res.destroy()
            res.write(JSON.stringify({ jobs: stats.tasks(node, true) }) + '\n')
          }
          const disconnect = stats.subscribe(node, notify, () => res.end())
          const heartbeat = setInterval(notify, 8000).unref()
          res.once('close', () => {
            clearInterval(heartbeat)
            disconnect()
          })
          return
        }
        if (url.searchParams.get('operation') === 'poll') {
          if (!canPoll()) return error(429, 'Zu viele Anfragen')
          await read(req, 128)
          if (!authorized()) return error(403, 'Kein Zugriff')
          return send(200, { jobs: stats.tasks(node) })
        }
        if (url.searchParams.get('operation') === 'query-result') {
          if (!canLogResult()) return error(429, 'Zu viele Anfragen')
          const data = await read(req, 1024 * 1024)
          if (!authorized()) return error(403, 'Kein Zugriff')
          return send(200, stats.deliver(node, JSON.parse(data)))
        }
        if (!canReport()) return error(429, 'Zu viele Anfragen')
        const data = await read(req, 4 * 1024 * 1024)
        if (!authorized()) return error(403, 'Kein Zugriff')
        const operation = url.searchParams.get('operation')
        if (operation === 'http3' && stats.http3) {
          if (!canProbe()) return error(429, 'Bitte kurz warten und erneut prüfen.')
          const result = await stats.http3.trigger()
          if (!authorized()) return error(403, 'Kein Zugriff')
          return send(200, { ...result, hosts: stats.hosts() })
        }
        if (operation === 'dnssec') {
          if (!canProbe()) return error(429, 'Bitte kurz warten und erneut prüfen.')
          const result = await stats.probes.requested(JSON.parse(data).fingerprints)
          if (!authorized()) return error(403, 'Kein Zugriff')
          return send(200, result)
        }
        if (operation === 'history') {
          const { period, data: supplied } = JSON.parse(data)
          const result = await stats.historical(
            url.searchParams.get('view'),
            url.searchParams.get('details') === '1',
            period,
            node,
            supplied,
          )
          if (!authorized()) return error(403, 'Kein Zugriff')
          return send(200, result)
        }
        if (operation === 'result') return send(200, stats.deliver(node, JSON.parse(data)))
        if (operation === 'queries') {
          const input = JSON.parse(data)
          const membership = cluster.identity
          if (!input.view || !stats.hosts().includes(node)) return error(400, 'Ungültige Ansicht')
          const result = await stats.queries(input, true)
          if (!authorized() || membership !== cluster.identity) return error(403, 'Kein Zugriff')
          return send(200, result)
        }
        if (operation === 'lookup') {
          const filter = JSON.parse(data)
          if (!filter.view || !['dashboard', 'log'].includes(filter.range)) return error(400, 'Ungültige Ansicht')
          const result = await stats.lookup(filter)
          if (!authorized()) return error(403, 'Kein Zugriff')
          return send(200, result)
        }
        return send(
          200,
          stats.receive(
            node,
            JSON.parse(data),
            url.searchParams.get('view'),
            url.searchParams.get('details') === '1',
          ),
        )
      }
      if (
        path === '/cluster/v1/settings' &&
        req.method === 'GET' &&
        (cluster.snapshot || cluster.retiredReceipt)
      ) {
        const node = url.searchParams.get('node')
        const allowed =
          cluster.snapshot &&
          (cluster.authorize
            ? cluster.authorize(node, req.headers.authorization || '')
            : equal(req.headers.authorization, 'Bearer ' + cluster.token))
        if (!allowed) {
          const proof = secure && cluster.retiredReceipt?.(node, req.headers.authorization || '')
          return proof ? send(200, { dissolved: proof }) : error(403, 'Kein Zugriff')
        }
        return send(200, cluster.snapshot(node, url.searchParams.get('known'), url.searchParams))
      }
      if (path === '/dns-query' || path.startsWith('/dns-query/')) {
        if (path === '/dns-query' && req.method === 'POST' && req.headers['x-resolvia-ip-check']) {
          if (!source.receive(req, req.headers['x-resolvia-ip-check'])) return error(403, 'Ungültige Prüfung')
          return send(204, '')
        }
        const membership = cluster.identity
        const protocol = req.httpVersionMajor === 3 ? 'DoH3' : 'DoH'
        const mode = protocols?.mode(protocol) ?? 'private'
        if (mode === 'off') return error(404, 'DNS-Protokoll ausgeschaltet')
        const basePath = path === '/dns-query'
        const key = basePath ? req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1] : path.slice(11)
        const signedProbe = key?.startsWith('probe.') && (basePath || mode !== 'public')
        // Some HTTPS frontends consume Authorization. Both transports
        // require the same single-use grant for the exact probe packet.
        const header = basePath ? req.headers['x-resolvia-check'] : undefined
        const bearer = basePath && key?.startsWith('h3check.') ? key.slice(8) : undefined
        if (header !== undefined && req.headers.authorization !== undefined && header !== bearer)
          return error(403, 'Kein Zugriff')
        const checkId = bearer ?? header
        if (checkId !== undefined) {
          if (!canHttp3() || req.method !== 'POST' || req.headers['content-type'] !== media)
            return error(403, 'Kein Zugriff')
          const packet = await read(req, 512)
          const marker = stats?.http3?.redeem(checkId, packet, protocol)
          if (!marker || membership !== cluster.identity) return error(403, 'Kein Zugriff')
          const { data } = await dns.answer(packet, protocol, 'HTTP/3-Test', false, undefined, true)
          if (membership !== cluster.identity || protocols.mode(protocol) === 'off')
            return error(403, 'Kein Zugriff')
          res.setHeader('X-Resolvia-HTTP3', marker)
          return send(200, data, media)
        }
        const clientIP = source.policy(req)
        let displayIP = clientIP ?? source.statistics(req)
        let relay
        let client
        let publicName = false
        if (!signedProbe && key) {
          if (cluster.managedReplica) client = cluster.authenticateDoh(key)
          else if (equal(key, token)) client = 'Standardzugang'
          else {
            const id = key.split('.', 1)[0]
            const device = settings.value.devices.find((d) => d.id === id)
            if (device && equal(key, deviceKey(device.id))) client = device.name
          }
        }
        const anonymous = !signedProbe && !client
        if (anonymous) {
          if (mode !== 'public' || req.headers.authorization !== undefined) return error(403, 'Kein Zugriff')
          const peer = req.socket?.remoteAddress || 'Proxy'
          if (!protocols.admit(peer)) return error(429, 'Zu viele Anfragen')
          client = publicDeviceName(key)
          publicName = !!client
        } else if (!canQuery()) return error(429, 'Zu viele Anfragen')
        let packet
        if (req.method === 'POST') {
          if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== media)
            return error(415, media)
          packet = await read(req, 65535)
        } else if (req.method === 'GET') {
          const value = url.searchParams.get('dns')
          if (!value || !/^[\w-]+$/.test(value) || url.searchParams.getAll('dns').length !== 1)
            return error(400, 'DNS-Parameter fehlt oder ungültig')
          packet = Buffer.from(value, 'base64url')
          if (packet.toString('base64url') !== value) return error(400, 'Ungültiges Base64url')
        } else {
          res.setHeader('Allow', 'GET, POST')
          return error(405, 'GET oder POST verwenden')
        }
        if (req.headers[relayHeader] && verifyRelay && source.hostedSocket(req)) {
          relay = verifyRelay(
            req.headers[relayHeader],
            req.method,
            path + url.search,
            req.method === 'POST' ? packet : '',
          )
          // Never use a relay assertion for ACLs, IP rewrites or rate limiting.
          if (relay) displayIP = relay.ip
        }
        if (anonymous && !publicName)
          client = 'Öffentlich · ' + (displayIP || req.socket?.remoteAddress || 'Proxy')
        if (signedProbe) {
          const time = Number(key.split('.')[1])
          if (
            !Number.isSafeInteger(time) ||
            Math.abs(Date.now() - time) > 60000 ||
            !(
              (!cluster.managedReplica && equal(key, probeSignature(token, packet, time))) ||
              (cluster.probeSecret && equal(key, probeSignature(cluster.probeSecret, packet, time)))
            )
          )
            return error(403, 'Kein Zugriff')
          client = 'Failover-Prüfung'
        }
        const latest = protocols?.mode(protocol) ?? 'private'
        if (latest === 'off' || (anonymous && latest !== 'public') || membership !== cluster.identity)
          return error(403, 'Kein Zugriff')
        const deviceId = !anonymous && !signedProbe && key?.includes('.') ? key.split('.')[0] : undefined
        const { data } = await dns.answer(
          packet,
          protocol,
          client,
          publicName,
          clientIP,
          false,
          deviceId,
          false,
          displayIP,
          displayIP ? undefined : relay ? 'relayUnknown' : source.missing(req),
          signedProbe ? null : anonymous ? 'public' : 'known',
        )
        return send(200, data, media)
      }
      if (!path.startsWith('/api/')) return error(404, 'Unbekannte Adresse')
      const incomingOrigin = req.headers.origin
      const localAlias = !secure && incomingOrigin === origin.replace('127.0.0.1', 'localhost')
      if (
        req.headers['x-resolvia'] !== '1' ||
        (incomingOrigin && incomingOrigin !== origin && !localAlias) ||
        (!secure &&
          !['localhost', '127.0.0.1', '[::1]'].includes(new URL('http://' + req.headers.host).hostname))
      )
        return error(403, 'Origin oder Host prüfen')
      if (path === '/api/widget' && secure && widgets && stats) {
        if (req.method !== 'GET') return error(405, 'GET verwenden')
        const valid = () => widgets.accepts(req.headers.authorization)
        if (!valid()) return error(401, 'Widget-Schlüssel ungültig.')
        if (!canWidget()) return error(429, 'Bitte kurz warten.')
        const membership = cluster.identity
        const scope = url.searchParams.get('view') ?? '*'
        if (scope !== '*' && !/^[\w.-]{1,60}$/.test(scope)) return error(400, 'Ungültige Ansicht')
        const result = await widgetSummary(stats, scope).catch(() => null)
        if (!valid() || membership !== cluster.identity) return error(403, 'Kein Zugriff')
        if (!result) return error(503, 'Kein aktueller Bericht. Knoten und Verbindung prüfen.')
        return send(200, result)
      }
      const sid = req.headers.cookie
        ?.split(/;\s*/)
        .find((c) => c.startsWith(cookie + '='))
        ?.slice(cookie.length + 1)
      const setCookie = (value) =>
        res.setHeader(
          'Set-Cookie',
          cookie +
            '=' +
            value +
            '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
            (value ? 28800 : 0) +
            (secure ? '; Secure' : ''),
        )
      const post = req.method === 'POST'
      const json = async () => {
        const input = JSON.parse((await read(req, 131072)).toString())
        if (path !== '/api/login' && path !== '/api/passkey/login' && !authenticated())
          throw bad(401, 'Bitte anmelden')
        return input
      }
      const authenticated = () => sessions.get(sid)?.until > Date.now()
      const login = (credential) => {
        if (sid) sessions.delete(sid)
        const id = randomBytes(32).toString('hex')
        if (sessions.size >= 32) sessions.delete(sessions.keys().next().value)
        sessions.set(id, { until: Date.now() + 28800000, credential })
        setCookie(id)
        return send(200, { ok: true })
      }
      if (path === '/api/login' && post) {
        if (!canLogin()) return error(429, 'Zu viele Versuche. Bitte eine Minute warten.')
        if (!equal((await json()).password, password)) return error(401, 'Falsches Passwort')
        return login()
      }
      if (path === '/api/passkey/login' && post && passkeys) {
        const input = await json()
        if (!(input.action === 'begin' ? canChallenge() : canLogin()))
          return error(429, 'Zu viele Versuche. Bitte eine Minute warten.')
        try {
          if (input.action === 'begin') {
            if (input.automatic && !passkeys.state().keys.some((k) => k.origin === incomingOrigin))
              return send(200, { available: false })
            return send(200, await passkeys.begin(incomingOrigin))
          }
          if (input.action === 'finish') return login(await passkeys.finish(incomingOrigin, input))
        } catch {}
        return error(401, 'Passkey-Anmeldung fehlgeschlagen. Bitte erneut versuchen oder Passwort verwenden.')
      }
      if (!authenticated()) return error(401, 'Bitte anmelden')
      if (path === '/api/widget-keys' && widgets && post && secure) {
        if (!canManage()) return error(429, 'Bitte kurz warten.')
        const input = await json()
        if (!authenticated()) return error(401, 'Bitte anmelden')
        try {
          const result = widgets.manage(input)
          return send(200, { ...result, keys: widgets.state().keys })
        } catch {
          return error(400, 'Schlüssel konnte nicht geändert werden. Name, Anzahl und Speicher prüfen.')
        }
      }
      if (path === '/api/ip-info' && post) {
        if (!canLookup()) return error(429, 'Zu viele IP-Abfragen. Bitte warte eine Minute.')
        const result = await ipInfo((await json())?.ip)
        if (!authenticated()) return error(401, 'Bitte anmelden')
        return send(200, result)
      }
      if (path === '/api/client-ip' && post) {
        if (!canDiagnose()) return error(429, 'Bitte warte vor der nächsten Prüfung.')
        await json()
        const result = await source.diagnose(req)
        if (!authenticated()) return error(401, 'Bitte anmelden')
        return send(200, result)
      }
      if (path === '/api/passkey' && post && passkeys) {
        if (!canManage()) return error(429, 'Zu viele Versuche.')
        const input = await json()
        if (!authenticated()) return error(401, 'Bitte anmelden')
        try {
          if (input.action === 'begin')
            return send(200, await passkeys.begin(incomingOrigin, sid, input.name))
          if (input.action === 'finish') await passkeys.finish(incomingOrigin, input, sid, authenticated)
          else if (input.action === 'remove') {
            passkeys.remove(input.id)
            for (const [key, value] of sessions) if (value.credential === input.id) sessions.delete(key)
          } else throw Error()
          return send(200, { ok: true })
        } catch {
          return error(400, 'Passkey konnte nicht gespeichert werden. Adresse und Speicher prüfen.')
        }
      }
      if (path === '/api/performance' && req.method === 'GET') {
        const local = dns.performanceReport()
        return send(200, { local, nodes: stats?.performanceRows?.(local) ?? [] })
      }
      if (path === '/api/http3-check' && post && stats?.http3) {
        if (!canProbe()) return error(429, 'Bitte kurz warten und erneut prüfen.')
        const membership = cluster.identity
        await json()
        let result
        try {
          result = await stats.http3.trigger()
        } catch {
          return error(503, 'Prüfung konnte nicht gestartet werden. Hauptserver und Version prüfen.')
        }
        if (!authenticated() || membership !== cluster.identity) return error(403, 'Kein Zugriff')
        return send(200, result)
      }
      if (['/api/erase-client', '/api/erase-retention'].includes(path) && post) {
        if (!canManage()) return error(429, 'Bitte kurz warten.')
        const membership = cluster.identity
        const input = await json()
        if (
          !authenticated() ||
          membership !== cluster.identity ||
          cluster.joining ||
          cluster.state().role === 'replica'
        )
          return error(403, 'Statistiken am Hauptserver löschen.')
        if (input.confirmed !== true) return error(400, 'Löschen bestätigen.')
        const result =
          path === '/api/erase-client' ? await stats.eraseClient(input) : await stats.eraseRetention(input)
        if (!authenticated() || membership !== cluster.identity) return error(403, 'Kein Zugriff')
        return send(200, result)
      }
      if (path === '/api/relations' && post) {
        const membership = cluster.identity
        const input = await json()
        if (!authenticated() || membership !== cluster.identity) return error(403, 'Kein Zugriff')
        if (stats && input.progress === true && input.clientStats === true && input.view === '*') {
          const valid = () => !res.destroyed && authenticated() && membership === cluster.identity
          const result = await stats.lookup(input, (part) => {
            if (!valid() || res.writableNeedDrain) return
            if (!res.headersSent) startStream()
            res.write(JSON.stringify(part) + '\n')
          })
          if (!valid()) return res.destroy()
          if (!res.headersSent) return send(200, decorate(result))
          return res.end(JSON.stringify(decorate(result)) + '\n')
        }
        const result = await (stats ? stats.lookup(input) : dns.relations(input))
        if (!authenticated() || membership !== cluster.identity) return error(403, 'Kein Zugriff')
        return send(200, decorate(result, input.field === 'domain'))
      }
      if (path === '/api/queries' && post) {
        const membership = cluster.identity
        const input = await json()
        if (membership !== cluster.identity) return error(403, 'Kein Zugriff')
        const rows = await (stats?.queries ? stats.queries(input) : dns.queryPage(input))
        if (!authenticated() || membership !== cluster.identity) return error(403, 'Kein Zugriff')
        return send(200, decorate(rows))
      }
      if (path === '/api/history' && req.method === 'GET') {
        const membership = cluster.identity
        const rows = await dns.dayRanks(Number(url.searchParams.get('day')))
        if (!authenticated() || membership !== cluster.identity) return error(403, 'Kein Zugriff')
        return send(200, url.searchParams.has('names') ? decorate({ leaders: rows }) : rows)
      }
      let period
      if (path === '/api/rankings' || path === '/api/state') {
        try {
          period = parsePeriod(url.searchParams)
        } catch {
          return error(400, 'Ungültiger Zeitraum.')
        }
      }
      const historical = typeof period === 'object'
      if (path === '/api/rankings' && req.method === 'GET') {
        const membership = cluster.identity
        const scope = url.searchParams.get('view')
        const view = scope ? await stats?.view(scope, true, period) : null
        const data = scope
          ? view?.data
          : historical
            ? await dns.archive(period)
            : dns.snapshot(501, 0, true, period)
        if (!authenticated() || membership !== cluster.identity) return error(403, 'Kein Zugriff')

        if (!data) return error(503, 'Kein aktueller Bericht verfügbar.')
        if (url.searchParams.get('only') === 'publicNames') {
          const names = data.leaders[0]
            .filter(([name, , alias]) => alias === true && validPublicName(name))
            .map(([name]) => name)
          return send(200, { names, missing: view?.missing })
        }
        return send(
          200,
          decorate({
            domainRanks: data.domainRanks.map((rows) => rows.slice(0, 500)),
            leaders: data.leaders.map((rows) => rows.slice(0, 500)),
            details: data.details?.map((rows) => rows.slice(0, 500)),
            missing: view?.missing,
            truncated:
              data.truncated || [...data.leaders, ...data.domainRanks].some((rows) => rows.length > 500),
          }),
        )
      }
      if (path === '/api/state' && req.method === 'GET') {
        const membership = cluster.identity
        const scope = cluster.state().role === 'single' ? null : url.searchParams.get('view')
        const dashboard = scope ? await stats?.view(scope, false, period) : undefined
        const local =
          historical && !scope
            ? await dns.archive(period, 5, 6, false)
            : dns.snapshot(5, 6, false, historical ? 96 : period)
        if (!authenticated() || membership !== cluster.identity) return error(403, 'Kein Zugriff')
        return send(
          200,
          decorate({
            dashboard,
            ...(historical && { period }),
            hosts: stats?.hosts(),
            http3Checks: stats?.http3?.rows(),
            cluster: cluster.state(),
            passkeys: passkeys?.state(),
            widgets: secure && widgets ? { ...widgets.state(), origin } : null,
            protocols: cluster.leader
              ? { ...protocols.state(), modes: protocols.state().inherited, inherited: null }
              : (protocols?.state() ?? null),
            failover:
              !cluster.ha && cluster.sync ? (settings.shared?.failover ?? null) : (failover?.state() ?? null),
            updates: updates?.state() ?? null,
            effectiveLimit: dns.limit?.(),
            privateUpstreams: settings.allowPrivate,
            config: settings.value,
            serviceCatalog: Object.keys(serviceCatalog),
            count: settings.count,
            listLimits: settings.listLimits,
            services,
            uptime: Math.floor(process.uptime()),
            ...local,
          }),
        )
      }
      if (!post) return error(405, 'POST verwenden')
      if (path === '/api/cluster' || path === '/api/updates') {
        const update = path === '/api/updates'
        if (update ? !updates || updates.state().docker : !cluster.admin)
          return error(403, 'Funktion auf diesem Server nicht verfügbar.')
        if (!canManage()) return error(429, 'Zu viele Versuche. Bitte eine Minute warten.')
        let input
        try {
          input = JSON.parse((await read(req, 32768)).toString())
        } catch {
          return error(400, 'Ungültige Eingabe oder Paket zu groß.')
        }
        if (update && (Object.hasOwn(input ?? {}, 'file') || !['check', 'install'].includes(input?.action)))
          return error(400, 'Nur Updates von GitHub sind zulässig.')
        if (!authenticated()) return error(401, 'Bitte anmelden')
        try {
          if (
            updates?.state().pending ||
            cluster.joining ||
            (update &&
              input.action === 'install' &&
              (settings.busy || cluster.state().busy || failover?.state()?.busy))
          )
            return error(409, 'Bitte den laufenden Vorgang abwarten.')
          const result = await (update ? updates.action(input) : cluster.admin(input))
          if (update && result.restart) {
            const timer = setTimeout(restart, 1500)
            res.once('finish', () => {
              clearTimeout(timer)
              setTimeout(restart, 250)
            })
          }
          return send(200, result)
        } catch (e) {
          return error(
            400,
            e.code || e instanceof TypeError || e instanceof SyntaxError
              ? 'Eingaben, Erreichbarkeit und Schreibrechte prüfen.'
              : e.message,
          )
        }
      }
      if (path === '/api/protocols' && protocols) {
        const input = await json()
        try {
          if (cluster.joining || (cluster.sync && protocols.state().inherited))
            return error(403, 'Zugriff am Hauptserver ändern.')
          if (cluster.ha) await cluster.change('protocols', input)
          else await protocols.update(input)
        } catch (e) {
          return error(400, e.code ? 'Port, Zertifikat oder Dateirechte prüfen.' : e.message)
        }
        return send(200, { ok: true })
      }
      if (path === '/api/logout') {
        sessions.delete(sid)
        setCookie('')
      } else if (path === '/api/failover') {
        if (cluster.sync || cluster.joining || !failover)
          return error(403, 'DNS-Failover benötigt mindestens drei Knoten und einen gewählten Master.')
        let input
        try {
          input = await json()
        } catch {
          return error(400, 'Ungültige Failover-Anfrage.')
        }
        try {
          if (cluster.sync || cluster.joining) return error(403, 'Cluster-Beitritt aktiv.')
          await failover.update(input)
        } catch (e) {
          return error(
            400,
            e.code || e instanceof TypeError ? 'Eingaben und Datenspeicher prüfen.' : e.message,
          )
        }
      } else if (path === '/api/upstream-dnssec') {
        if (!canProbe()) return error(429, 'Bitte kurz warten und erneut prüfen.')
        const { server, servers } = await json()
        const batch = servers ?? [server]
        if (!Array.isArray(batch) || !batch.length || batch.length > 4)
          return error(400, 'Bitte 1 bis 4 Server wählen.')
        const sources = batch.map((s) => endpoint(s, false, settings.allowPrivate).href)
        if ((cluster.sync || cluster.joining) && sources.some((s) => !settings.value.upstreams.includes(s)))
          return error(403, 'Nur gespeicherte Server prüfen.')
        const membership = cluster.identity
        const local = cluster.state().name
        const nodes = stats?.probes
          ? await stats.probes.probe(sources)
          : [{ node: local, results: await Promise.all(sources.map((s) => dns.probeDnssec(s))) }]
        if (!authenticated() || membership !== cluster.identity) return error(403, 'Kein Zugriff')
        return send(200, { nodes, ...(!servers && nodes.find((n) => n.node === local)?.results[0]) })
      } else if (path === '/api/upstream-test') {
        if (!canBenchmark()) return error(429, 'Bitte kurz warten und erneut messen.')
        await json()
        return send(200, { timings: await dns.benchmark() })
      } else if (path === '/api/cache') {
        const data = await json()
        if (['clear', 'remove'].includes(data.action) && data.confirmed !== true)
          return error(400, 'Löschen bestätigen.')
        return send(200, dns.inspect(data))
      } else if (path === '/api/endpoint') {
        if (cluster.managedReplica && !cluster.leader)
          return error(403, 'Geräteadressen am Hauptserver abrufen.')
        const { id, stamps, node } = await json()
        if (stamps === true && !id) return error(400, 'Wähle ein Gerät aus.')
        if (id && !settings.value.devices.some((d) => d.id === id)) return error(404, 'Gerät fehlt')
        const url =
          (services.dohOrigin ?? origin) +
          '/dns-query/' +
          (id ? deviceKey(id) : (cluster.deviceToken ?? token))
        return send(200, stamps === true ? await deviceStamps(url, cluster.state(), node) : { url })
      } else if (path === '/api/test') {
        const { name, type, clientIP } = await json()
        if (clientIP && !validAddress(clientIP)) return error(400, 'Ungültige Client-IP.')
        const question = makeQuery(
          type === 'PTR' && validAddress(name) ? reverseName(name) : name,
          type === 'AAAA' ? 28 : type === 'CNAME' ? 5 : type === 'PTR' ? 12 : 1,
        )
        const query = Buffer.concat([question, Buffer.from('00002904d0000000000000', 'hex')])
        query.writeUInt16BE(1, 10)
        const { event, addresses } = await dns.answer(
          query,
          'Test',
          'Admin-Test',
          false,
          clientIP || '127.0.0.1',
        )
        return send(200, { event, addresses, query: query.toString('base64url') })
      } else if (path === '/api/settings') {
        const data = await json()
        if (data.action === 'sync' && cluster.sync) await cluster.sync()
        else if (data.action === 'clearLog') dns.clearLog()
        else if (data.action === 'clearCache') dns.clearCache()
        else {
          if (cluster.sync || cluster.joining) return error(403, 'Einstellungen am Hauptserver ändern')
          let checkDnssec
          if (data.action === 'upstreams') {
            if (data.dnssec === undefined) data.dnssec = settings.value.dnssec
            if (data.dnssec) {
              if (!canProbe()) return error(429, 'Bitte kurz warten und erneut prüfen.')
              const membership = cluster.identity
              const revision = settings.revision
              if (stats?.probes) checkDnssec = await stats.probes.activation(data.upstreams)
              if (!authenticated() || cluster.sync || cluster.joining || membership !== cluster.identity)
                return error(403, 'Kein Zugriff')
              if (revision !== settings.revision)
                throw Error('Einstellungen wurden geändert. Bitte neu laden.')
            }
          }
          if (cluster.ha) await cluster.change('settings', data, checkDnssec)
          else await settings.update(data, checkDnssec)
          if (data.action === 'retention') dns.checkpoint(false)
          else if (data.action === 'cacheLimit') dns.reconcile()
          else if (!['listInterval', 'clientLabels'].includes(data.action)) dns.clearCache()
          if (!settings.value.logging) dns.clearLog()
        }
      } else return error(404, 'Unbekannte Adresse')
      send(200, { ok: true })
    } catch (e) {
      if (res.headersSent) return res.destroy()
      error(
        typeof e.code === 'number' ? e.code : 400,
        req.url.startsWith('/api/') ? e.message : 'Ungültige Anfrage',
      )
    }
  }
}
