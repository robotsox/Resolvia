import { randomBytes } from 'node:crypto'
import { makeQuery, parseQuery, inspectReply } from './wire.mjs'
import { endpoint, destination, media } from './upstream.mjs'
import { quicRequest } from './quic.mjs'

const packet = makeQuery('example.org')
packet.writeUInt16BE(0)
const question = parseQuery(packet)
const random = () => randomBytes(24).toString('base64url')
const valid = (s) => typeof s === 'string' && /^[\w-]{32}$/.test(s)
const success = (s) => s === 'native' || s === 'proxy'
const shared = '@cluster'
function validCheckId(id) {
  return (
    valid(id) ||
    (typeof id === 'string' &&
      id.startsWith('c.') &&
      id.length <= 3334 &&
      id.slice(2).split('.').every(valid))
  )
}
const failures = [
  'reset',
  'tls',
  'unreachable',
  'module',
  'address',
  'timeout',
  'access',
  'dns',
  'identity',
  'network',
]
const fresh = 90000
const interval = 300000
function external(origin) {
  try {
    const url = endpoint(origin)
    return url.protocol === 'https:' && url.origin === origin && origin.length <= 512
  } catch {
    return false
  }
}

// Never use the adaptive upstream transport here. An HTTP/2 retry would
// incorrectly report HTTP/3 as available. Resolve and pin a public IP once.
export async function checkHttp3({ origin, id }, resolve = destination, ca) {
  if (!external(origin) || !validCheckId(id)) return { status: 'address' }
  const url = new URL('h3:' + origin.slice(6) + '/dns-query')
  let target
  try {
    target = await resolve(url, false)
  } catch {
    return { status: 'address' }
  }
  try {
    const { data, verification } = await quicRequest(url, target, packet, {
      timeout: 5500,
      media,
      ca,
      checkId: id,
    })
    const [status, proof] = (verification || '').split('.')
    if (!success(status) || !valid(proof)) return { status: 'identity' }
    const reply = inspectReply(data, question)
    return reply.code === 0 && reply.addresses.length ? { status, proof } : { status: 'dns' }
  } catch (e) {
    if (['ERR_MODULE_NOT_FOUND', 'MODULE_NOT_FOUND', 'ERR_DLOPEN_FAILED'].includes(e.code))
      return { status: 'module' }
    if (/reset/i.test(e.message) || e.code === 'ECONNRESET') return { status: 'reset' }
    if (/CERT|TLS|SSL/i.test(e.code + ' ' + e.message)) return { status: 'tls' }
    if (['ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH'].includes(e.code)) return { status: 'unreachable' }
    if (/HTTP\/3 (401|403|404|405)/.test(e.message)) return { status: 'access' }
    return {
      status: /timeout|timed out|zeitüberschreitung/i.test(e.name + ' ' + e.message) ? 'timeout' : 'network',
    }
  }
}

// Each target grants a short-lived, single-use test of one exact packet.
// Only the coordinator learns the expected response marker. The visitor
// receives no admin, cluster or device credentials.
export function http3Checks(cluster, protocols, run = checkHttp3, now = Date.now) {
  const targets = new Map()
  const grants = new Map()
  let manualAfter = 0,
    firstSeen = now(),
    remote,
    completed,
    busy = false,
    epoch = 0,
    nextJob = 0
  // The domain can land on any node. Give it its own single-use permits
  // so simultaneous checks of the individual addresses remain independent.
  function permit(kind, modes) {
    let pair = grants.get(kind)
    if (!pair || pair.modes !== modes || now() - pair.created >= 80000) {
      pair = {
        id: random(),
        proof: random(),
        modes,
        created: now(),
        previous: pair?.modes === modes ? pair : undefined,
      }
      if (pair.previous) delete pair.previous.previous
      grants.set(kind, pair)
    }
    return { id: pair.id, proof: pair.proof }
  }
  function ticket() {
    const modes = ['DoH', 'DoH3'].map((k) => protocols.mode(k)).join('/')
    return { ...permit('node', modes), modes, domain: permit(shared, modes) }
  }
  function redeem(id, body, protocol) {
    if (!validCheckId(id) || !packet.equals(body) || protocols.mode(protocol) === 'off') return
    const common = id.startsWith('c.')
    const list = common ? id.slice(2).split('.') : [id]
    const pair = grants.get(common ? shared : 'node')
    const current = [pair, pair?.previous].find((p) => p && list.includes(p.id))
    if (!current || now() - current.created > 120000) return
    if (current === pair) grants.delete(common ? shared : 'node')
    else delete pair.previous
    return (protocol === 'DoH3' ? 'native' : 'proxy') + '.' + current.proof
  }
  function update(node, origin, permit) {
    if (
      !valid(permit?.id) ||
      !valid(permit.proof) ||
      typeof permit.modes !== 'string' ||
      !/^(off|private|public)\/(off|private|public)$/.test(permit.modes)
    )
      return
    const prev = targets.get(node)
    const target =
      prev && prev.origin === origin && prev.modes === permit.modes
        ? prev
        : { node, origin, modes: permit.modes }
    const domain =
      valid(permit.domain?.id) && valid(permit.domain?.proof)
        ? { id: permit.domain.id, proof: permit.domain.proof }
        : undefined
    Object.assign(target, { permit: { id: permit.id, proof: permit.proof, domain }, seen: now() })
    targets.set(node, target)
  }
  function members() {
    const c = cluster.state()
    const all = [{ name: c.name, origin: c.origin }, ...(c.peers ?? [])]
    if (cluster.dohOrigin && (c.role !== 'single' || cluster.dohOrigin !== c.origin)) {
      try {
        all.push({ name: shared, origin: new URL(cluster.dohOrigin).origin })
      } catch {}
    }
    return all
  }
  function finish(worker, result) {
    if (!result || !valid(result.id)) return
    const t = targets.get(result.node)
    if (!t?.job || t.job.by !== worker || t.job.request !== result.id || t.job.until < now()) return
    const responder = t.job.proofs.get(result.proof)
    const status =
      success(result.status) && responder && targets.has(responder)
        ? result.status
        : failures.includes(result.status)
          ? result.status
          : 'identity'
    t.result = {
      by: worker,
      status,
      checked: now(),
      ...(t.node === shared && success(status) && { responder }),
    }
    t.job = null
  }
  function assign(worker) {
    const c = cluster.state()
    if (c.role === 'replica') return
    update(c.name, c.origin, ticket())
    const all = members()
    for (const [name, t] of targets)
      if (!all.some((m) => m.name === name && m.origin === t.origin) || now() - t.seen > fresh)
        targets.delete(name)
    const domain = all.find((p) => p.name === shared)
    const nodes = [...targets.values()].filter((t) => t.node !== shared)
    if (domain) {
      const old = targets.get(shared)
      const modes = nodes.every((t) => t.modes === 'off/off') ? 'off/off' : 'enabled'
      const t = old && old.modes === modes ? old : { node: shared, origin: domain.origin, modes }
      t.seen = now()
      targets.set(shared, t)
    }
    if ([...targets.values()].some((t) => t.job?.by === worker && t.job.until > now())) return
    const candidates = [...targets.values()].filter((t) => {
      if (!external(t.origin) || t.modes === 'off/off' || t.job?.until > now()) return false
      if (
        t.node === shared &&
        (!targets.get(worker)?.permit.domain || (nodes.length < all.length - 1 && now() - firstSeen < 45000))
      )
        return false
      const r = t.result
      if (r && now() - r.checked < (success(r.status) ? interval : 60000)) return false
      if (
        nodes.length > 1 &&
        worker === t.node &&
        !(nodes.length === 2 && r && !success(r.status) && r.by !== worker)
      )
        return false
      if (nodes.length > 1 && r && !success(r.status) && r.by === worker && now() - r.checked < 120000)
        return false
      return true
    })
    const t = candidates.sort((a, b) => (a.result?.checked || 0) - (b.result?.checked || 0))[0]
    if (!t) return
    const common = t.node === shared
    const entries = common
      ? nodes.filter((n) => n.permit.domain && n.modes !== 'off/off').map((n) => [n.node, n.permit.domain])
      : [[t.node, t.permit]]
    if (!entries.length) return
    const proofs = new Map(entries.map(([name, p]) => [p.proof, name]))
    const id = common ? 'c.' + entries.map(([, p]) => p.id).join('.') : t.permit.id
    t.job = { id, proofs, request: random(), by: worker, until: now() + 50000 }
    return { node: t.node, origin: t.origin, id: t.job.id, request: t.job.request }
  }
  async function perform(job, callback) {
    if (
      !job ||
      busy ||
      now() < nextJob ||
      !validCheckId(job.id) ||
      !valid(job.request) ||
      !external(job.origin) ||
      (job.node !== shared && !/^[-\w.]{1,60}$/.test(job.node))
    )
      return
    const generation = epoch
    busy = true
    nextJob = now() + 8000
    try {
      const result = await run(job).catch(() => ({ status: 'network' }))
      if (epoch === generation) callback({ node: job.node, id: job.request, ...result })
    } finally {
      busy = false
    }
  }
  function rows() {
    const c = cluster.state()
    if (c.role === 'replica' && remote && now() - remote.time <= fresh) return remote.rows
    return members().map(({ name: node, origin }) => {
      const t = targets.get(node)
      const base = { node, origin: external(origin) ? origin : undefined }
      if (c.role === 'replica' || (t && now() - t.seen > fresh)) return { ...base, status: 'missing' }
      if (!t || t.origin !== origin) return { ...base, status: node === c.name ? 'pending' : 'missing' }
      if (!external(origin)) return { ...base, status: 'address' }
      if (t.modes === 'off/off') return { ...base, status: 'off' }
      if (t.job?.until > now()) return { ...base, status: 'running', by: t.job.by }
      if (!t.result || now() - t.result.checked > interval + fresh) return { ...base, status: 'pending' }
      return { ...base, ...t.result }
    })
  }
  return {
    redeem,
    rows,
    async trigger() {
      if (cluster.state().role === 'replica') {
        const exchange = cluster.stats
        if (!exchange) throw Error('Kein Hauptserver erreichbar.')
        const response = await exchange({}, '', false, 'http3')
        if (
          cluster.stats !== exchange ||
          !Array.isArray(response?.rows) ||
          !Array.isArray(response.hosts) ||
          response.hosts.length > 101
        )
          throw Error('Kein Prüfbericht vom Hauptserver.')
        this.accept(response, response.hosts)
        return { rows: rows(), started: response.started }
      }
      if (now() < manualAfter) return { started: false, rows: rows() }
      manualAfter = now() + 15000
      for (const t of targets.values()) t.result = null
      nextJob = 0
      void this.tick().catch(() => {})
      return { started: true, rows: rows() }
    },
    tick() {
      const c = cluster.state()
      if (c.role === 'replica' || busy || now() < nextJob) return
      return perform(assign(c.name), (result) => finish(c.name, result))
    },
    send: () => ({ permit: ticket(), result: completed }),
    receive(node, report) {
      if (!report?.permit) return
      const peer = cluster.state().peers?.find((p) => p.name === node)
      if (!peer) return
      update(node, peer.origin, report.permit)
      finish(node, report.result)
      const job = assign(node)
      return { job, rows: rows() }
    },
    accept(data, hosts) {
      if (!Array.isArray(data?.rows) || data.rows.length > 102) return
      const allowed = new Set([...hosts, shared])
      const rows = data.rows
        .filter((r) => allowed.has(r?.node))
        .map(({ node, origin, status, by, checked, responder }) => ({
          node,
          origin: external(origin) ? origin : undefined,
          status:
            success(status) || [...failures, 'off', 'pending', 'running'].includes(status)
              ? status
              : 'missing',
          ...(node === shared && allowed.has(responder) && { responder }),
          by: allowed.has(by) ? by : undefined,
          checked:
            Number.isSafeInteger(checked) && checked > 0 && checked < 8640000000000000 ? checked : undefined,
        }))
      remote = { time: now(), rows }
      if (allowed.has(data.job?.node))
        void perform(data.job, (result) => {
          completed = result
        })
    },
    forget: (node) => targets.delete(node),
    reset() {
      epoch++
      targets.clear()
      grants.clear()
      manualAfter = 0
      firstSeen = now()
      remote = completed = undefined
      nextJob = 0
    },
  }
}
