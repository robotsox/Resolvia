import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { access, listeners } from './listeners.mjs'
import { parseQuery, localReply } from './wire.mjs'

const raw = ['UDP', 'TCP', 'DoT', 'DoQ']
const keys = ['DoH', 'DoH3', ...raw]
const modes = ['off', 'private', 'public']

function validate(input, available, current) {
  const next = {}
  for (const k of keys) {
    const mode = input.modes?.[k]
    if (!modes.includes(mode) || (!available[k] && mode !== 'off'))
      throw Error('Protokoll nicht verfügbar oder ungültiger Modus.')
    if (mode === 'public' && current[k] !== 'public' && input.confirmed !== true)
      throw Error('Öffentliche Freigabe bestätigen.')
    next[k] = mode
  }
  return next
}
// Local ports, client networks and pre-join modes stay on this machine.
export function protocolManager(env, answer) {
  const file = join(env.DATA_DIR || 'data', 'protocols.json')
  const available = {
    DoH: true,
    DoH3: env.HTTP3 === '1',
    UDP: !!env.DNS_PORT,
    TCP: !!env.DNS_PORT,
    DoT: !!env.DOT_PORT,
    DoQ: !!env.DOQ_PORT,
  }
  const stored = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  let local = Object.fromEntries(keys.map((k) => [k, !available[k] ? 'off' : (stored[k] ?? 'private')]))
  let current = local,
    inherited = null,
    started = false
  if (!keys.every((k) => modes.includes(current[k]))) throw Error('Ungültige Protokoll-Konfiguration.')
  const allowed = access(env.DNS_CLIENTS)
  const running = new Map(),
    sources = new Map()
  let busy = false,
    total = 0,
    until = 0
  function admit(address) {
    const time = Date.now()
    if (time >= until) {
      until = time + 1000
      total = 0
      sources.clear()
    }
    if (++total > 300) return false
    const n = (sources.get(address) || 0) + 1
    sources.set(address, n)
    return n <= 60
  }
  function accept(kind, address) {
    return current[kind] === 'public' || (current[kind] === 'private' && allowed(address))
  }
  async function resolve(packet, kind, address) {
    if (!accept(kind, address)) throw Error('Zugriff gesperrt')
    if (current[kind] !== 'public') return answer(packet, kind, address)
    if (!admit(address)) throw Error('Anfragelimit erreicht')
    const q = parseQuery(packet)
    if (q.type === 255) return { data: localReply(packet, q, 5) }
    // The listener's access mode is independent of the address family and LAN labels.
    const reply = await answer(packet, kind, address, false, address, false, undefined, false, address, undefined, 'public')
    if (!accept(kind, address)) throw Error('Zugriff gesperrt')
    // Larger public UDP replies require the client to retry over TCP.
    if (kind === 'UDP' && reply.data.length > Math.min(512, packet.length * 3))
      return { data: localReply(packet, q, 0, true) }
    return reply
  }
  async function apply(next, commit) {
    if (busy) throw Error('Eine Änderung läuft bereits.')
    busy = true
    const staged = new Map()
    try {
      for (const k of raw)
        if (started && next[k] !== 'off' && !running.has(k)) {
          const [service] = await listeners(env, resolve, { only: k, accept })
          staged.set(k, service)
        }
      commit?.()
      current = next
      for (const [k, server] of staged) running.set(k, server)
      staged.clear()
      for (const [k, server] of running)
        if (current[k] === 'off') {
          running.delete(k)
          server.disconnectClients?.()
          await server.close()
        }
    } finally {
      busy = false
      for (const server of staged.values()) server.close()
    }
  }
  return {
    state: () => ({
      available,
      inherited,
      modes: { ...current },
      networks: env.DNS_CLIENTS || '127.0.0.1/32,::1/128',
      busy,
    }),
    get started() {
      return started
    },
    mode: (key) => current[key],
    admit,
    async start() {
      started = true
      await apply(current)
      return [...running.values()]
    },
    share: () => current,
    sharedPolicy(input) {
      return validate(input, Object.fromEntries(keys.map((k) => [k, true])), inherited ?? current)
    },
    async inherit(policy, commit) {
      if (policy != null && !keys.every((k) => modes.includes(policy[k])))
        throw Error('Ungültige Cluster-Protokolle.')
      const next =
        policy == null ? local : Object.fromEntries(keys.map((k) => [k, available[k] ? policy[k] : 'off']))
      await apply(next, () => {
        commit?.()
        inherited = policy ?? null
      })
    },
    async update(input) {
      if (inherited) throw Error('Zugriff am Hauptserver ändern.')
      const next = validate(input, available, current)
      await apply(next, () => {
        writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 })
        renameSync(file + '.tmp', file)
        local = next
      })
    },
    async close() {
      for (const service of running.values()) {
        service.disconnectClients?.()
        await service.close()
      }
      running.clear()
    },
  }
}
