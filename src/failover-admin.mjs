import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { failoverSettings, hetzner, monitor, probeNode, probeSignature } from './failover.mjs'
import { publicIP } from './upstream.mjs'

// This file is local to the observer and excluded from every cluster snapshot.
function storage(dir, secret) {
  const file = join(dir, 'failover.enc')
  const keyFile = join(dir, 'failover.key')
  function key() {
    if (secret) {
      if (!/^[a-f\d]{64}$/i.test(secret)) throw Error('FAILOVER_SECRET muss aus 64 Hex-Zeichen bestehen.')
      return Buffer.from(secret, 'hex')
    }
    if (!existsSync(keyFile) && !existsSync(file))
      writeFileSync(keyFile, randomBytes(32), { mode: 0o600, flag: 'wx' })
    return readFileSync(keyFile)
  }
  return {
    load() {
      if (!existsSync(file)) return null
      const data = readFileSync(file)
      const cipher = createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12))
      cipher.setAuthTag(data.subarray(12, 28))
      return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString())
    },
    save(value) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key(), iv)
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()])
      const tmp = file + '.tmp'
      writeFileSync(tmp, Buffer.concat([iv, cipher.getAuthTag(), encrypted]), { mode: 0o600 })
      renameSync(tmp, file)
    },
    remove() {
      if (existsSync(file)) unlinkSync(file)
    },
  }
}

function providerMessage(error) {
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
  provider = hetzner,
  probe = probeNode,
  log = console.log,
}) {
  const store = storage(dir, secret)
  let current = null,
    service = null,
    timer,
    running = null,
    editing = false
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
    if (!editing && current && current.mode !== 'off') {
      next = Date.now() + delay
      timer = setTimeout(run, delay)
      timer.unref()
    }
  }
  function run() {
    if (running || editing || !current) return
    clearTimeout(timer)
    next = 0
    running = service
      .tick()
      .then(() => {
        error = ''
      })
      .catch((e) => {
        error = providerMessage(e)
      })
      .finally(() => {
        last = Date.now()
        running = null
        schedule(current.config.interval)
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
      const auth = probeKey || ((packet) => probeSignature(dohToken, packet))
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
        (!/^[\w.-]{32,160}$/.test(probeKey) || probeKey === dohToken || probeKey === token)
      )
        throw Error('Separaten Geräteschlüssel für die Prüfung eintragen.')
      const config = failoverSettings({
        HETZNER_ZONE: input.zone,
        FAILOVER_DOMAIN: input.host,
        FAILOVER_IPS: input.addresses,
        HCLOUD_TOKEN: token,
        DOH_TOKEN: dohToken,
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
      store.save(value)
      install(value)
    } finally {
      editing = false
      schedule(current && !last ? 0 : current?.config.interval)
    }
  }
  return {
    state,
    update,
    close: () => {
      editing = true
      clearTimeout(timer)
    },
  }
}
