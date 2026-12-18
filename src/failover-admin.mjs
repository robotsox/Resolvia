import { storage } from './storage.mjs'
import { failoverSettings, hetzner, monitor, probeNode, probeSignature } from './failover.mjs'
import { publicIP } from './upstream.mjs'

function providerMessage(error) {
  if (error.message?.includes('Quorum'))
    return 'Quorum nicht bestätigt. Keine weiteren DNS-Änderungen in dieser Runde.'
  if (error.message === 'Zone nicht als Primärzone verfügbar') return error.message
  const code = error.message?.match(/^Hetzner API HTTP (\d{3})$/)?.[1]
  if (code === '401' || code === '403')
    return 'Hetzner verweigert den Zugriff. Token und Projektberechtigungen prüfen.'
  if (code === '404') return 'Zone im gewählten Hetzner-Projekt nicht gefunden.'
  if (code === '429') return 'Zu viele Anfragen an Hetzner. Bitte kurz warten.'
  if (/^(A|AAAA) ist schreibgeschützt$/.test(error.message)) return error.message
  return 'Hetzner-Abgleich fehlgeschlagen. Verbindung, Zone und Berechtigungen prüfen.'
}

export function failoverAdmin({
  dir,
  secret,
  dohToken,
  signingKey = () => dohToken,
  provider = hetzner,
  probe = probeNode,
  log = console.log,
  cluster,
}) {
  const store = storage(dir, secret)
  let current = null,
    service = null,
    timer,
    running = null,
    editing = false
  let term = null,
    replicated = false
  let error = '',
    last = 0,
    next = 0,
    loadFailed = false
  const state = () => ({
    config: current?.config ?? null,
    mode: current?.mode ?? 'off',
    hasToken: !!current,
    hasProbeKey: !!current?.probeKey,
    nodes: service?.status() ?? [],
    busy: !!running,
    error,
    last,
    next,
    loadFailed,
  })
  function schedule(delay) {
    clearTimeout(timer)
    next = 0
    if ((!cluster || term) && !editing && current && current.mode !== 'off') {
      next = Date.now() + delay
      timer = setTimeout(run, delay)
      timer.unref()
    }
  }
  function run() {
    if (running || editing || !current) return
    clearTimeout(timer)
    next = 0
    const instance = service
    running = (async () => {
      const round = cluster ? await cluster().observe() : undefined
      if (instance === service) await instance.tick(round)
    })()
      .then(() => {
        error = ''
      })
      .catch((e) => {
        error = providerMessage(e)
      })
      .finally(() => {
        if (instance === service) last = Date.now()
        running = null
        schedule(instance === service ? current?.config.interval : 0)
      })
  }
  function install(value) {
    current = value
    loadFailed = false
    last = 0
    error = ''
    service = null
    if (value) {
      const { config, token, probeKey } = value
      const auth = probeKey || ((packet) => probeSignature(signingKey(), packet))
      const client = provider(config, token)
      service = monitor(config, client, (address) => probe(config, address, auth), log)
    }
  }
  try {
    install(store.load())
    schedule(0)
  } catch {
    loadFailed = true
    error = 'Failover-Konfiguration nicht lesbar. Schlüssel und Datenspeicher prüfen.'
  }

  async function update(input) {
    const ha = cluster?.()
    if (ha && !(input.action === 'reset' && !ha.ha) && (!ha.leader || !term))
      throw Error('DNS-Failover erfordert mindestens drei Knoten, Masterwahl und Quorum.')
    const identity = ha?.state().instance
    async function propose(value) {
      if (!ha.leader || identity !== ha.state().instance) throw Error('Masterwechsel. Bitte neu laden.')
      await ha.change('failover', value)
      replicate(value, term)
    }
    if (editing) throw Error('Änderung läuft bereits.')
    if (input.action === 'check') {
      if (!current) throw Error('Zuerst die Konfiguration speichern.')
      run()
      return
    }
    editing = true
    clearTimeout(timer)
    try {
      // A completed save must never be followed by a write from the previous configuration.
      if (running) await running
      if (input.action === 'reset') {
        if (ha?.ha) return await propose(null)
        store.remove()
        install(null)
        return
      }
      if (loadFailed) throw Error('Konfiguration erst wiederherstellen oder zurücksetzen.')
      if (input.action !== 'save' || !['off', 'preview', 'active'].includes(input.mode))
        throw Error('Ungültiger Betriebsmodus.')
      const token = input.token?.trim() || current?.token
      if (!token || !/^[\x21-\x7e]{16,512}$/.test(token)) throw Error('Gültigen Hetzner-API-Token eingeben.')
      const probeKey = input.automatic ? '' : input.probeKey?.trim() || current?.probeKey || ''
      if (
        !input.automatic &&
        (!/^[\w.-]{32,160}$/.test(probeKey) ||
          probeKey === dohToken ||
          probeKey === ha?.deviceToken ||
          probeKey === token)
      )
        throw Error('Separaten Geräteschlüssel für die Prüfung eintragen.')
      const config = failoverSettings({
        HETZNER_ZONE: input.zone,
        FAILOVER_DOMAIN: input.host,
        FAILOVER_IPS: input.addresses,
        HCLOUD_TOKEN: token,
        DOH_TOKEN: ha?.deviceToken ?? dohToken,
        FAILOVER_INTERVAL: input.interval,
        FAILOVER_TIMEOUT: input.timeout,
        FAILOVER_PORT: input.port,
        FAILOVER_TTL: input.ttl,
        FAILOVER_FAILURES: input.failures,
        FAILOVER_SUCCESSES: input.successes,
        FAILOVER_PROBE_NAME: input.probeName,
        FAILOVER_APPLY: input.mode === 'active' ? '1' : '0',
      })
      if (!config.addresses.every(publicIP))
        throw Error('Nur öffentliche IPv4- und IPv6-Adressen sind erlaubt.')
      if (
        probeKey &&
        !input.probeKey?.trim() &&
        current &&
        (current.config.host !== config.host || current.config.port !== config.port)
      )
        throw Error('Bei geändertem Ziel den Geräteschlüssel erneut eingeben.')
      if (input.mode === 'active' && input.confirmed !== true)
        throw Error('Automatische DNS-Änderungen bestätigen.')
      if (input.mode !== 'off') {
        try {
          await provider(config, token).verifyZone()
        } catch (e) {
          throw Error(providerMessage(e))
        }
      }
      const value = { config, mode: input.mode, token, probeKey }
      if (ha) return await propose(value)
      store.save(value)
      install(value)
    } finally {
      editing = false
      schedule(current && !last ? 0 : current?.config.interval)
    }
  }
  function replicate(value, role) {
    if (replicated && role === term && JSON.stringify(current) === JSON.stringify(value)) return
    replicated = true
    term = role
    install(value)
    schedule(0)
  }
  return {
    replicate,
    saved: () => current,
    state,
    get editing() {
      return editing
    },
    update,
    close: () => {
      editing = true
      clearTimeout(timer)
      return running
    },
  }
}
