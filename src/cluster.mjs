import { createHash } from 'node:crypto'
import { httpsData, endpoint } from './upstream.mjs'
import { snapshotLimit as limit } from './blocklists.mjs'

export function cluster(env, settings, dns, download = httpsData, options = {}) {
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
    let revision, json, hash
    function snapshot(node, known) {
      if (!valid(node || '') || node === name) throw Error('NODE_NAME muss eindeutig sein')
      if (revision !== settings.revision) {
        json = Buffer.from(JSON.stringify({ ...settings.exportData(), access: options.access?.() }))
        if (Buffer.byteLength(json) > limit) throw Error('Cluster-Konfiguration zu groß')
        hash = createHash('sha256').update(json).digest('hex')
        revision = settings.revision
      }
      if (!peers.has(node) && peers.size >= 100) peers.delete(peers.keys().next().value)
      peers.set(node, { name: node, seen: Date.now(), current: known === hash })
      return known === hash ? Buffer.from('null') : json
    }
    return {
      token,
      snapshot,
      forget: (node) => peers.delete(node),
      state: () => ({ name, role, peers: [...peers.values()] }),
    }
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
    hash = ''
  async function sync() {
    if (busy) return
    busy = true
    try {
      const target = new URL('/cluster/v1/settings?node=' + name + '&known=' + hash, url)
      const { data } = await download(target, {
        token,
        timeout: 90000,
        limit,
        allowPrivate: env.CLUSTER_PRIVATE === '1',
      })
      if (options.current && !options.current()) return
      const snapshot = JSON.parse(data)
      if (snapshot?.dissolved && options.dissolved) {
        options.dissolved(snapshot.dissolved)
        return
      }
      if (snapshot) {
        options.validate?.(snapshot)
        settings.install(snapshot, options.beforeApply)
        options.beforeApply = undefined
        hash = createHash('sha256').update(data).digest('hex')
        dns.clearCache()
        if (!settings.value.logging) dns.clearLog()
        else dns.checkpoint?.()
      } else if (!hash) throw Error('Konfiguration fehlt')
      last = Date.now()
      error = ''
    } catch (e) {
      error = 'Synchronisierung fehlgeschlagen. Verbindung, Token und Hauptserver prüfen.'
      throw Error(error, { cause: e })
    } finally {
      busy = false
    }
  }
  async function stats(json, view) {
    const target = new URL('/cluster/v1/stats', url)
    target.searchParams.set('node', name)
    if (view) target.searchParams.set('view', view)
    const { data } = await download(target, {
      token,
      json,
      timeout: 4000,
      limit: 1024 * 1024,
      allowPrivate: env.CLUSTER_PRIVATE === '1',
    })
    return JSON.parse(data)
  }
  return { sync, stats, state: () => ({ name, role, primary: url.origin, last, error, busy }) }
}
