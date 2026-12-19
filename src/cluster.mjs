import { createHash } from 'node:crypto'
import { httpsData, endpoint } from './upstream.mjs'
import { snapshotLimit as limit } from './blocklists.mjs'

const protocolNames = ['DoH', 'DoH3', 'UDP', 'TCP', 'DoT', 'DoQ']
const failures = ['validation', 'protocols', 'install', 'activation', 'download']
const validVersion = (value) => typeof value === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(value)

export function cluster(env, settings, dns, download = httpsData, options = {}) {
  const now = options.now ?? Date.now
  const version = validVersion(options.version) ? options.version : null
  const token = env.CLUSTER_TOKEN
  const name = env.NODE_NAME || 'dns-1'
  const role = env.CLUSTER_PRIMARY ? 'replica' : token ? 'primary' : 'single'
  const valid = (value) => /^[\w.-]{1,60}$/.test(value)
  if (!valid(name)) throw Error('NODE_NAME prüfen')
  if (role === 'single') return { state: () => ({ role, name }) }
  if (!/^[\w-]{32,128}$/.test(token || '') || [env.ADMIN_PASSWORD, env.DOH_TOKEN].includes(token))
    throw Error('Eigenes CLUSTER_TOKEN mit mindestens 32 Zeichen erforderlich')
  if (!env.PUBLIC_ORIGIN?.startsWith('https://')) throw Error('Cluster benötigt PUBLIC_ORIGIN mit HTTPS')
  const peers = new Map()
  if (role === 'primary') {
    let revision, json, hash, modes, sharedKey
    const matches = (policy, key) => revision === settings.revision && modes === policy && sharedKey === key
    function snapshot(node, known, params = new URLSearchParams()) {
      if (!valid(node || '') || node === name) throw Error('NODE_NAME muss eindeutig sein')
      const policy = options.protocols?.share()
      const shared = options.shared?.()
      const key = JSON.stringify(shared)
      if (!matches(policy, key)) {
        const payload = Buffer.from(
          JSON.stringify({
            ...settings.exportData(),
            access: options.access?.(),
            protocols: policy,
            shared,
            receipt: 1,
          }),
        )
        if (payload.length > limit) throw Error('Cluster-Konfiguration zu groß')
        json = payload
        hash = createHash('sha256').update(json).digest('hex')
        sharedKey = key
        modes = policy
        revision = settings.revision
      }
      if (!peers.has(node) && peers.size >= 100) peers.delete(peers.keys().next().value)
      const seen = now()
      const reported = params.get('version')
      const result = params.get('result')
      const failure = failures.includes(result) ? result : null
      const unavailable = protocolNames.filter((k) => params.get('missing')?.split(',').includes(k))
      const confirmed = known === hash && !failure
      const previous = peers.get(node)
      peers.set(node, {
        name: node,
        seen,
        ...(params.get('origin') ? { origin: params.get('origin').slice(0, 512) } : {}),
        version: validVersion(reported) ? reported : null,
        applied: confirmed ? hash : null,
        confirmedAt: confirmed ? seen : (previous?.confirmedAt ?? 0),
        failure,
        unavailable: confirmed ? unavailable : [],
      })
      // A receipt only acknowledges the applied snapshot. A newer one waits for the next poll.
      return known === hash || params.get('ack') === '1' ? Buffer.from('null') : json
    }
    function state() {
      const currentConfig = matches(options.protocols?.share(), JSON.stringify(options.shared?.()))
      return {
        name,
        role,
        version,
        peers: [...peers.values()].map(({ applied, ...peer }) => {
          const online = now() - peer.seen <= 90000
          const current = online && currentConfig && !!hash && applied === hash
          const status = !online
            ? 'offline'
            : peer.failure
              ? 'error'
              : !peer.version
                ? 'legacy'
                : !current
                  ? 'pending'
                  : peer.unavailable.length
                    ? 'partial'
                    : 'synced'
          return { ...peer, current, status }
        }),
      }
    }
    return { token, snapshot, forget: (node) => peers.delete(node), state }
  }
  const url = endpoint(env.CLUSTER_PRIMARY, false, env.CLUSTER_PRIVATE === '1')
  if (
    url.protocol !== 'https:' ||
    url.pathname !== '/' ||
    url.search ||
    url.origin === new URL(env.PUBLIC_ORIGIN).origin
  )
    throw Error('CLUSTER_PRIMARY muss eine separate HTTPS-Origin sein')
  let last = 0,
    error = '',
    busy = false,
    hash = '',
    failure = ''
  function requestURL(ack = false) {
    const target = new URL('/cluster/v1/settings', url)
    target.searchParams.set('node', name)
    target.searchParams.set('known', hash)
    if (env.PUBLIC_ORIGIN) target.searchParams.set('origin', new URL(env.PUBLIC_ORIGIN).origin)
    if (version) target.searchParams.set('version', version)
    if (ack) target.searchParams.set('ack', '1')
    if (failure) target.searchParams.set('result', failure)
    const state = options.protocols?.state()
    if (state?.inherited) {
      const missing = protocolNames.filter((k) => state.inherited[k] !== state.modes[k])
      if (missing.length) target.searchParams.set('missing', missing.join(','))
    }
    return target
  }
  async function acknowledge() {
    if ((!failure && options.protocols?.started === false) || (options.current && !options.current())) return
    try {
      await download(requestURL(true), {
        token,
        timeout: 4000,
        limit: 4096,
        allowPrivate: env.CLUSTER_PRIVATE === '1',
      })
    } catch {
      // A lost receipt will be sent again with the next regular settings request.
    }
  }
  async function sync() {
    if (busy) return
    busy = true
    let stage = 'download',
      receipt = false
    try {
      const target = requestURL()
      const { data } = await download(target, {
        token,
        timeout: 90000,
        limit,
        allowPrivate: env.CLUSTER_PRIVATE === '1',
      })
      if (options.current && !options.current()) return
      stage = 'validation'
      const snapshot = JSON.parse(data)
      receipt = version && snapshot?.receipt === 1
      if (snapshot?.dissolved && options.dissolved) {
        await options.dissolved(snapshot.dissolved)
        return
      }
      if (snapshot) {
        if (snapshot.shared?.dohOrigin) {
          const url = new URL(snapshot.shared.dohOrigin)
          if (url.protocol !== 'https:' || url.origin !== snapshot.shared.dohOrigin)
            throw Error('Ungültige DoH-Adresse.')
        }
        options.validate?.(snapshot)
        const install = () => {
          if (options.current && !options.current()) throw Error('Cluster getrennt.')
          stage = 'install'
          settings.install(snapshot, options.beforeApply)
          stage = 'activation'
        }
        stage = 'protocols'
        if (options.protocols) await options.protocols.inherit(snapshot.protocols, install)
        else install()
        // The first pull after a restart can be identical to replica.json.
        // Recheck stored aliases and upstreams instead of purging valid replies.
        if (options.beforeApply || !dns.revalidateCache) dns.clearCache()
        else dns.revalidateCache()
        options.beforeApply = undefined
        if (!settings.value.logging) dns.clearLog()
        else dns.checkpoint?.(false)
        hash = createHash('sha256').update(data).digest('hex')
      } else if (!hash) throw Error('Konfiguration fehlt')
      last = now()
      error = ''
      const recovered = !!failure
      failure = ''
      if (receipt || (recovered && version && !snapshot)) await acknowledge()
    } catch (e) {
      failure = stage
      if (receipt) await acknowledge()
      error = 'Synchronisierung fehlgeschlagen. Verbindung, Token und Hauptserver prüfen.'
      throw Error(error, { cause: e })
    } finally {
      busy = false
    }
  }
  async function stats(json, view, detailed, operation) {
    const target = new URL('/cluster/v1/stats', url)
    target.searchParams.set('node', name)
    if (view) target.searchParams.set('view', view)
    if (detailed) target.searchParams.set('details', '1')
    if (operation) target.searchParams.set('operation', operation)
    const { data } = await download(target, {
      token,
      json,
      timeout: operation === 'dnssec' ? 42000 : ['lookup', 'history'].includes(operation) ? 30000 : 4000,
      limit: 1024 * 1024,
      allowPrivate: env.CLUSTER_PRIVATE === '1',
    })
    return JSON.parse(data)
  }
  return {
    sync,
    stats,
    state: () => ({ name, role, version, primary: url.origin, last, error, failure, busy }),
  }
}
