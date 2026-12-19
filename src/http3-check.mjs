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
const failures = ['module', 'address', 'timeout', 'access', 'dns', 'identity', 'network']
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
  if (!external(origin) || !valid(id)) return { status: 'address' }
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
  let grant,
    previousGrant,
    remote,
    completed,
    busy = false,
    epoch = 0,
    nextJob = 0
  function ticket() {
    const modes = ['DoH', 'DoH3'].map((k) => protocols.mode(k)).join('/')
    // Leave time for an in-flight job to redeem the previous ticket.
    if (!grant || grant.modes !== modes || now() - grant.created >= 80000) {
      previousGrant = grant?.modes === modes ? grant : undefined
      grant = { id: random(), proof: random(), created: now(), modes }
    }
    return { id: grant.id, proof: grant.proof, modes }
  }
  function redeem(id, body, protocol) {
    const current = grant?.id === id ? grant : previousGrant
    if (
      !current ||
      !valid(id) ||
      current.id !== id ||
      now() - current.created > 120000 ||
      !packet.equals(body) ||
      protocols.mode(protocol) === 'off'
    )
      return
    const proof = current.proof
    if (current === grant) grant = null
    else previousGrant = null
    return (protocol === 'DoH3' ? 'native' : 'proxy') + '.' + proof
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
    Object.assign(target, { permit, seen: now() })
    targets.set(node, target)
  }
  function members() {
    const c = cluster.state()
    return [{ name: c.name, origin: c.origin }, ...(c.peers ?? [])]
  }
  function finish(worker, result) {
    if (!result || !valid(result.id)) return
    const t = targets.get(result.node)
    if (!t?.job || t.job.by !== worker || t.job.request !== result.id || t.job.until < now()) return
    const status =
      success(result.status) && result.proof === t.job.proof
        ? result.status
        : failures.includes(result.status)
          ? result.status
          : 'identity'
    t.result = { by: worker, status, checked: now() }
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
    if ([...targets.values()].some((t) => t.job?.by === worker && t.job.until > now())) return
    const candidates = [...targets.values()].filter((t) => {
      if (!external(t.origin) || t.modes === 'off/off' || t.job?.until > now()) return false
      const r = t.result
      if (r && now() - r.checked < (success(r.status) ? interval : 60000)) return false
      if (
        targets.size > 1 &&
        worker === t.node &&
        !(targets.size === 2 && r && !success(r.status) && r.by !== worker)
      )
        return false
      if (targets.size > 1 && r && !success(r.status) && r.by === worker && now() - r.checked < 120000)
        return false
      return true
    })
    const t = candidates.sort((a, b) => (a.result?.checked || 0) - (b.result?.checked || 0))[0]
    if (!t) return
    t.job = { ...t.permit, request: random(), by: worker, until: now() + 50000 }
    return { node: t.node, origin: t.origin, id: t.job.id, request: t.job.request }
  }
  async function perform(job, callback) {
    if (
      !job ||
      busy ||
      now() < nextJob ||
      !valid(job.id) ||
      !valid(job.request) ||
      !external(job.origin) ||
      !/^[-\w.]{1,60}$/.test(job.node)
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
      if (!t.result || now() - t.result.checked > interval + fresh) return { ...base, status: 'pending' }
      return { ...base, ...t.result }
    })
  }
  return {
    redeem,
    rows,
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
      if (!Array.isArray(data?.rows) || data.rows.length > 101) return
      const allowed = new Set(hosts)
      const rows = data.rows
        .filter((r) => allowed.has(r?.node))
        .map(({ node, origin, status, by, checked }) => ({
          node,
          origin: external(origin) ? origin : undefined,
          status: success(status) || [...failures, 'off', 'pending'].includes(status) ? status : 'missing',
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
      previousGrant = grant = remote = completed = undefined
      nextJob = 0
    },
  }
}
