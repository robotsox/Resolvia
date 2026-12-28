import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { storage } from './storage.mjs'

const digest = (value) => createHash('sha256').update(value).digest()

// Local credentials, independent of DoH, cluster membership and admin sessions.
export function widgetKeys(dir) {
  const store = storage(dir, null, 'widget')
  let keys
  try {
    const saved = store.load() ?? []
    if (!Array.isArray(saved) || !saved.every((k) => /^[a-f0-9]{64}$/.test(k.hash))) throw Error()
    keys = saved
  } catch {
    // Refuse to overwrite an unreadable key store.
    keys = null
  }
  function commit(next) {
    store.save(next)
    keys = next
  }
  return {
    state() {
      return {
        failed: !keys,
        keys: (keys ?? []).map(({ id, name, created }) => ({ id, name, created })),
      }
    },
    manage(input) {
      if (!keys) throw Error()
      if (input?.action === 'create') {
        const name = input.name
        if (typeof name !== 'string' || !name.trim() || name.length > 60 || keys.length >= 16) throw Error()
        const token = 'rvw_' + randomBytes(32).toString('base64url')
        commit([
          ...keys,
          { id: randomUUID(), name: name.trim(), created: Date.now(), hash: digest(token).toString('hex') },
        ])
        return { token }
      }
      if (input?.action !== 'revoke' || !keys.some((k) => k.id === input.id)) throw Error()
      commit(keys.filter((k) => k.id !== input.id))
      return { ok: true }
    },
    accepts(header) {
      const match = /^Bearer (rvw_[\w-]{43})$/.exec(header ?? '')
      if (!match || !keys) return false
      const hash = digest(match[1])
      return keys.some((k) => timingSafeEqual(hash, Buffer.from(k.hash, 'hex')))
    },
  }
}

// Never serialize the report itself: it also contains client and domain rankings.
export async function widgetSummary(stats, scope) {
  if (scope !== '*' && !stats.hosts().includes(scope)) return null
  const report = await stats.view(scope, false, 96)
  if (!report?.data) return null
  const series = report.data.series.slice(-96)
  const sum = (key) => series.reduce((n, p) => n + (p[key] ?? 0), 0)
  const total = sum('total'),
    eligible = sum('eligible')
  const ipv4 = sum('ipv4'),
    ipv6 = sum('ipv6')
  const percent = (n, base) => (base ? Math.round((n * 1000) / base) / 10 : null)
  const v6 = percent(ipv6, ipv4 + ipv6)
  return {
    version: 1,
    time: Date.now(),
    scope,
    reporting: report.rows.length,
    expected: report.rows.length + report.missing.length,
    total,
    blocked: sum('blocked'),
    cached: sum('cached'),
    errors: sum('errors'),
    blockRate: percent(sum('blocked'), total),
    cacheRate: percent(sum('cached'), eligible),
    ipv4: v6 == null ? null : Math.round((100 - v6) * 10) / 10,
    ipv6: v6,
    unclassified: Math.max(0, total - ipv4 - ipv6),
    latency: total ? Math.round((sum('ms') * 10) / total) / 10 : null,
    history: series.map((p) => p.total),
  }
}
