import { createHmac } from 'node:crypto'
import { isIP } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import { domain, makeQuery, parseQuery, inspectReply } from './wire.mjs'
import { httpsData } from './upstream.mjs'

function ip(value) {
  if (isIP(value) === 4) return value
  if (isIP(value) === 6 && !value.includes('%'))
    return new URL('http://[' + value + ']/').hostname.slice(1, -1)
  throw Error('Ungültige IP-Adresse für das Failover')
}

const typeOf = (value) => (isIP(value) === 4 ? 'A' : 'AAAA')
function number(value, fallback, min, max) {
  const n = Number(value ?? fallback)
  if (!Number.isInteger(n) || n < min || n > max)
    throw Error('Failover-Wert außerhalb des Bereichs ' + min + '–' + max)
  return n
}

export function failoverSettings(env) {
  const zone = domain(env.HETZNER_ZONE)
  const host = domain(env.FAILOVER_DOMAIN)
  if (!zone.includes('.') || !(host === zone || host.endsWith('.' + zone)) || isIP(host))
    throw Error('FAILOVER_DOMAIN muss in HETZNER_ZONE liegen')
  const addresses = [...new Set((env.FAILOVER_IPS || '').split(',').map((s) => ip(s.trim())))]
  if (addresses.length < 2 || addresses.length > 64)
    throw Error('FAILOVER_IPS muss 2 bis 64 verschiedene IP-Adressen enthalten')
  if (!env.HCLOUD_TOKEN || !env.DOH_TOKEN || env.HCLOUD_TOKEN === env.DOH_TOKEN)
    throw Error('Separate Werte für HCLOUD_TOKEN und DOH_TOKEN erforderlich')
  const probeName = domain(env.FAILOVER_PROBE_NAME ?? 'example.org')
  if (!probeName || probeName === host) throw Error('Unabhängige Testdomain wählen')
  return {
    zone,
    host,
    name: host === zone ? '@' : host.slice(0, -zone.length - 1),
    addresses,
    probeName,
    apply: env.FAILOVER_APPLY === '1',
    interval: number(env.FAILOVER_INTERVAL, 20, 5, 3600) * 1000,
    port: number(env.FAILOVER_PORT, 443, 1, 65535),
    timeout: number(env.FAILOVER_TIMEOUT, 5, 1, 30) * 1000,
    failures: number(env.FAILOVER_FAILURES, 3, 1, 20),
    successes: number(env.FAILOVER_SUCCESSES, 2, 1, 20),
    ttl: number(env.FAILOVER_TTL, 60, 60, 86400),
  }
}

// The shared DoH master key never leaves the node during an automatic probe.
export function probeSignature(secret, packet, time = Date.now()) {
  const digest = createHmac('sha256', secret)
    .update('resolvia-probe-v1:' + time + ':')
    .update(packet)
    .digest('base64url')
  return 'probe.' + time + '.' + digest
}

// Direct connection per IP, preserving SNI, Host and certificate verification.
// An EDNS padding option prevents a successful answer from Resolvia's cache.
export async function probeNode(config, address, token, ca) {
  const body = Buffer.concat([
    makeQuery(config.probeName),
    Buffer.from('00002904d0000000000004000c0000', 'hex'),
  ])
  body.writeUInt16BE(1, 10)
  const url = new URL('https://' + config.host + ':' + config.port + '/dns-query')
  const { data } = await httpsData(url, {
    body,
    token: typeof token === 'function' ? token(body) : token,
    ca,
    limit: 65535,
    timeout: config.timeout,
    pinnedAddress: address,
  })
  const reply = inspectReply(data, parseQuery(body))
  if (reply.code !== 0 || !reply.addresses.length) throw Error('Keine gültige DNS-Antwort')
}

export function hetzner(config, token, send = fetch, wait = sleep) {
  const path = '/zones/' + config.zone + '/rrsets/' + config.name + '/'
  async function api(route, body) {
    const res = await send('https://api.hetzner.cloud/v1' + route, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      body: body ? JSON.stringify(body) : undefined,
    })
    if (res.status === 404 && !body && route.startsWith(path)) return null
    if (!res.ok) throw Error('Hetzner API HTTP ' + res.status)
    return res.json()
  }
  async function verifyZone() {
    const data = await api('/zones/' + config.zone)
    if (data.zone?.name !== config.zone || data.zone.mode !== 'primary')
      throw Error('Zone nicht als Primärzone verfügbar')
  }
  async function read(type) {
    const data = await api(path + type)
    if (data === null) return null
    const rr = data.rrset
    if (
      rr?.name !== config.name ||
      rr.type !== type ||
      !Array.isArray(rr.records) ||
      rr.records.some((r) => typeOf(ip(r.value)) !== type)
    )
      throw Error('Unerwartetes Hetzner-RRSet')
    return rr
  }
  async function change(type, op, records, ttl) {
    const body = { records }
    if (op === 'add_records' && ttl !== undefined) body.ttl = ttl
    let { action } = await api(path + type + '/actions/' + op, body)
    for (let i = 0; action?.status === 'running' && i < 15; i++) {
      if (!Number.isSafeInteger(action.id)) throw Error('Aktions-ID fehlt')
      await wait(1000)
      action = (await api('/zones/actions/' + action.id)).action
    }
    if (action?.status !== 'success') throw Error('Hetzner-Aktion fehlgeschlagen oder noch nicht bestätigt')
  }
  return { read, change, verifyZone }
}

export function monitor(config, api, probe, log = console.log) {
  const nodes = config.addresses.map((address) => ({
    address,
    type: typeOf(address),
    ok: 0,
    failed: 0,
    active: null,
    checked: null,
    ms: null,
    published: null,
    issue: '',
    planned: '',
  }))
  const types = [...new Set(nodes.map((n) => n.type))]
  const metadata = new Map()
  async function check(node, votes) {
    let ok = true
    const start = performance.now()
    node.issue = ''
    try {
      if (votes) {
        const vote = votes.get(node.address)
        node.votes = vote
        ok = vote.ok
        if (ok === null) node.issue = 'Keine Mehrheit'
        else if (!ok) node.issue = 'Ausfall bestätigt'
      } else await probe(node.address)
    } catch (e) {
      ok = false
      node.issue =
        e.name === 'AbortError' || e.name === 'TimeoutError'
          ? 'Zeitüberschreitung'
          : e.message?.includes('(403)')
            ? 'DoH-Zugriff verweigert'
            : e.message === 'Keine gültige DNS-Antwort'
              ? e.message
              : e.code?.includes('CERT')
                ? 'TLS-Zertifikat prüfen'
                : 'DoH-Anfrage fehlgeschlagen'
    }
    node.checked = Date.now()
    node.ms = Math.round(performance.now() - start)
    node.ok = ok ? node.ok + 1 : 0
    node.failed = ok === false ? node.failed + 1 : 0
    const previous = node.active
    if (node.ok >= config.successes) node.active = true
    if (node.failed >= config.failures) node.active = false
    if (previous !== node.active) log(node.address + ' ' + (node.active ? 'verfügbar' : 'ausgefallen'))
  }
  function membership(type, rr) {
    for (const n of nodes.filter((n) => n.type === type)) {
      n.published = rr?.records.some((r) => ip(r.value) === n.address) ?? false
    }
  }
  async function tick({ votes, confirm } = {}) {
    for (const n of nodes) {
      n.planned = ''
      n.published = null
    }
    await Promise.all(nodes.map((n) => check(n, votes)))
    // First add and verify recovered addresses. Never remove the last reachable target
    // if this observer loses connectivity, the token expires or every probe fails.
    const healthy = nodes.filter((n) => n.active && n.ok > 0)
    const sets = new Map()
    for (const type of types) {
      const current = await api.read(type)
      membership(type, current)
      const records = new Map((current?.records || []).map((r) => [ip(r.value), r]))
      sets.set(type, { current, records })
      if (current) metadata.set(type, current.ttl)
      for (const [address, r] of records) if (r.comment) metadata.set(address, r.comment)
    }
    if (!healthy.length) {
      log('Kein bestätigtes Ziel erreichbar, DNS bleibt unverändert.')
      return
    }
    for (const type of types) {
      const { current, records } = sets.get(type)
      const add = healthy
        .filter((n) => n.type === type && !records.has(n.address))
        .map((n) => ({ value: n.address, comment: metadata.get(n.address) ?? 'Resolvia' }))
      if (!add.length) continue
      for (const n of nodes) if (add.some((r) => r.value === n.address)) n.planned = 'Hinzufügen'
      log((config.apply ? '' : 'Vorschau ') + type + ' hinzufügen ' + add.map((r) => r.value).join(', '))
      if (config.apply) {
        if (current?.protection?.change) throw Error(type + ' ist schreibgeschützt')
        if (confirm) await confirm()
        await api.change(type, 'add_records', add, current ? undefined : (metadata.get(type) ?? config.ttl))
        for (const n of nodes) if (n.type === type) n.published = null
        const next = await api.read(type)
        membership(type, next)
        if (!add.every((r) => next?.records.some((v) => ip(v.value) === r.value)))
          throw Error('Neue IP nicht bestätigt')
        for (const n of nodes) if (n.type === type) n.planned = ''
      }
    }
    for (const type of types) {
      const { current, records } = sets.get(type)
      const remove = nodes
        .filter((n) => n.type === type && n.active === false && n.failed > 0 && records.has(n.address))
        .map((n) => ({ value: records.get(n.address).value }))
      if (!remove.length) continue
      for (const n of nodes) if (remove.some((r) => ip(r.value) === n.address)) n.planned = 'Entfernen'
      log((config.apply ? '' : 'Vorschau ') + type + ' entfernen ' + remove.map((r) => r.value).join(', '))
      if (config.apply) {
        if (current.protection?.change) throw Error(type + ' ist schreibgeschützt')
        if (confirm) await confirm()
        await api.change(type, 'remove_records', remove)
        for (const n of nodes) if (n.type === type) n.published = null
        const next = await api.read(type)
        membership(type, next)
        if (next?.records.some((v) => remove.some((r) => ip(r.value) === ip(v.value))))
          throw Error('Entfernung nicht bestätigt')
        for (const n of nodes) if (n.type === type) n.planned = ''
      }
    }
  }
  return { tick, status: () => nodes.map((n) => ({ ...n })) }
}
