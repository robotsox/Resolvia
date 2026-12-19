import { getSystemErrorName } from 'node:util'
import { Resolver } from 'node:dns/promises'
import { isIP } from 'node:net'
import { createHmac, randomBytes } from 'node:crypto'
import { makeQuery, parseQuery, inspectReply } from './wire.mjs'
import { endpoint, destination, media, publicIP } from './upstream.mjs'
import { quicRequest } from './quic.mjs'

const packet = makeQuery('example.org')
packet.writeUInt16BE(0)
const question = parseQuery(packet)
const random = () => randomBytes(24).toString('base64url')
const valid = (s) => typeof s === 'string' && /^[\w-]{32}$/.test(s)
const success = (s) => s === 'native' || s === 'proxy'
const shared = '@cluster'
const maxAddresses = 128
function canonical(address) {
  if (typeof address !== 'string' || address.includes('%') || !publicIP(address)) return
  return isIP(address) === 6 ? new URL('http://[' + address + ']/').hostname.slice(1, -1) : address
}
async function resolveFamily(host, family) {
  const resolver = new Resolver({ timeout: 1800, tries: 1 })
  try {
    return await (family === 4 ? resolver.resolve4(host) : resolver.resolve6(host))
  } catch (e) {
    if (e.code === 'ENODATA' || e.code === 'ENOTFOUND') return []
    throw e
  }
}
// Multiple IPs may lead to one responder. Derive a separate one-use
// challenge and proof for each job without sending the seeds to the visitor.
const derive = (seed, nonce) => createHmac('sha256', seed).update(nonce).digest('base64url').slice(0, 32)
function validCheckId(id) {
  if (valid(id)) return true
  if (typeof id !== 'string' || id.length > 3400 || !(id.startsWith('c.') || id.startsWith('p.')))
    return false
  const parts = id.slice(2).split('.')
  return (id[0] !== 'p' || parts.length >= 2) && parts.every(valid)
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
  'missingProof',
  'wrongProof',
  'network',
  'permission',
  'storage',
  'http',
  'session',
  'stream',
  'noTester',
]
// Only relay bounded error codes. Raw messages may contain URLs or headers.
function diagnostic(code) {
  return typeof code === 'string' &&
    /^(?:ERR_HTTP3_[A-Z_]{1,48}|E[A-Z]{2,20}|(?:QUIC|H3) \d{1,16}|HTTP [1-5]\d\d|SERVFAIL|NXDOMAIN|REFUSED|NODATA|FORMERR|NOTIMP|RCODE \d{1,4}|INVALID)$/.test(
      code,
    )
    ? { code }
    : {}
}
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
export async function checkHttp3({ origin, id, address }, resolve = destination, ca, exchange = quicRequest) {
  if (!external(origin) || !validCheckId(id)) return { status: 'address' }
  const url = new URL('h3:' + origin.slice(6) + '/dns-query')
  let target
  try {
    if (address === undefined) target = await resolve(url, false)
    else {
      if (!canonical(address)) return { status: 'address' }
      target = { address, family: isIP(address) }
    }
  } catch {
    return { status: 'address' }
  }
  try {
    const { data, verification } = await exchange(url, target, packet, {
      timeout: 5500,
      media,
      ca,
      checkId: id,
    })
    const [status, proof, extra] = (verification || '').split('.')
    const verifiedFormat = success(status) && valid(proof) && extra === undefined
    let reply
    try {
      reply = inspectReply(data, question)
    } catch {
      return { status: 'dns', code: 'INVALID', ...(verifiedFormat && { proof }) }
    }
    if (reply.code !== 0 || !reply.addresses.length) {
      const code =
        ['NODATA', 'FORMERR', 'SERVFAIL', 'NXDOMAIN', 'NOTIMP', 'REFUSED'][reply.code] ??
        'RCODE ' + reply.code
      return { status: 'dns', code, ...(verifiedFormat && { proof }) }
    }
    if (!verifiedFormat) return { status: verification ? 'wrongProof' : 'missingProof' }
    return { status, proof }
  } catch (e) {
    if (
      [
        'ERR_MODULE_NOT_FOUND',
        'MODULE_NOT_FOUND',
        'ERR_DLOPEN_FAILED',
        'ERR_HTTP3_RUNTIME_UNSUPPORTED',
        'ERR_HTTP3_FAST_PATH_UNAVAILABLE',
      ].includes(e.code)
    )
      return { status: 'module' }
    const errno = Number(e.errno ?? /^\[h3:io\|errno=(\d{1,5})\]/.exec(e.message)?.[1])
    const code =
      Number.isInteger(errno) && errno !== 0 && Math.abs(errno) < 65536
        ? getSystemErrorName(-Math.abs(errno))
        : e.code
    const detail = diagnostic(
      Number.isSafeInteger(e.h3Code)
        ? 'H3 ' + e.h3Code
        : Number.isSafeInteger(e.quicCode)
          ? 'QUIC ' + e.quicCode
          : code,
    )
    if (['EROFS', 'ENOSPC', 'EDQUOT'].includes(code)) return { status: 'storage', code }
    if (['EPERM', 'EACCES'].includes(code) || /permission denied|operation not permitted/i.test(e.message))
      return { status: 'permission', ...detail }
    if (/reset/i.test(e.message) || e.code === 'ECONNRESET') return { status: 'reset' }
    if (/CERT|TLS|SSL/i.test(e.code + ' ' + e.message)) return { status: 'tls' }
    if (['ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH'].includes(code))
      return { status: 'unreachable', ...detail }
    if (/HTTP\/3 (401|403|404|405)/.test(e.message)) return { status: 'access' }
    const http = /^HTTP\/3 ([1-5]\d\d)$/.exec(e.message)
    if (http) return { status: 'http', code: 'HTTP ' + http[1] }
    if (/timeout|timed out|zeitüberschreitung/i.test(e.name + ' ' + e.message) || code === 'ETIMEDOUT')
      return { status: 'timeout' }
    if (e.code === 'ERR_HTTP3_SESSION_ERROR') return { status: 'session', ...detail }
    if (e.code === 'ERR_HTTP3_STREAM_ERROR' || e.message === 'HTTP/3 ohne Antwort')
      return { status: 'stream', ...detail }
    return { status: 'network', ...detail }
  }
}

// Each target grants a short-lived, single-use test of one exact packet.
// Only the coordinator learns the expected response marker. The visitor
// receives no admin, cluster or device credentials.
export function http3Checks(
  cluster,
  protocols,
  run = checkHttp3,
  now = Date.now,
  { failover = () => null, resolve = resolveFamily, canProbe = true } = {},
) {
  const targets = new Map()
  const grants = new Map()
  let pins = new Map(),
    discovery,
    lookupVersion = 0
  async function discover() {
    const origin = members().find((m) => m.name === shared)?.origin
    if (!external(origin)) {
      pins.clear()
      discovery = undefined
      lookupVersion++
      return
    }
    const host = new URL(origin).hostname.replace(/\.$/, '')
    const cfg = failover()
    const configured = cfg?.host?.toLowerCase().replace(/\.$/, '') === host ? cfg.addresses : []
    const key = JSON.stringify([origin, configured])
    if (discovery?.key === key && discovery.until > now()) return
    const generation = ++lookupVersion
    if (discovery?.origin !== origin) pins.clear()
    discovery = { origin, key, until: now() + interval, loading: true }
    const records = await Promise.allSettled([4, 6].map(async (family) => resolve(host, family)))
    if (generation !== lookupVersion || cluster.state().role === 'replica') return
    const next = new Map()
    const include = (value, field) => {
      const address = canonical(value)
      if (!address) return
      const node = '@ip:' + address
      if (!next.has(node)) {
        if (next.size >= maxAddresses) {
          discovery.truncated = true
          return
        }
        next.set(node, { ...pins.get(node), node, address, origin, configured: false, published: false })
      }
      next.get(node)[field] = true
    }
    for (const address of configured) include(address, 'configured')
    for (const record of records) {
      if (record.status === 'fulfilled') {
        for (const address of record.value) include(address, 'published')
      } else {
        discovery.incomplete = true
        discovery.until = now() + 60000
      }
    }
    discovery.loading = false
    pins = next
  }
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
    return {
      ...permit('node', modes),
      modes,
      canProbe,
      domain: permit(shared, modes),
      pin: permit('pin', modes),
    }
  }
  function redeem(id, body, protocol) {
    if (!validCheckId(id) || !packet.equals(body) || protocols.mode(protocol) === 'off') return
    if (id.startsWith('p.')) {
      const [nonce, ...list] = id.slice(2).split('.')
      const pair = grants.get('pin')
      for (const grant of [pair, pair?.previous]) {
        if (!grant || now() - grant.created > 120000 || !list.includes(derive(grant.id, nonce))) continue
        grant.used ??= new Set()
        if (grant.used.has(nonce) || grant.used.size >= 256) return
        grant.used.add(nonce)
        return (protocol === 'DoH3' ? 'native' : 'proxy') + '.' + derive(grant.proof, nonce)
      }
      return
    }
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
    const pin =
      valid(permit.pin?.id) && valid(permit.pin?.proof)
        ? { id: permit.pin.id, proof: permit.pin.proof }
        : undefined
    Object.assign(target, {
      canProbe: permit.canProbe !== false,
      permit: { id: permit.id, proof: permit.proof, domain, pin },
      seen: now(),
    })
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
    const t = targets.get(result.node) ?? pins.get(result.node)
    if (!t?.job || t.job.by !== worker || t.job.request !== result.id || t.job.until < now()) return
    // Local failures say nothing about the destination. Release the job
    // immediately and keep the affected worker available as a target.
    const storage = ['EROFS', 'ENOSPC', 'EDQUOT'].includes(result.code)
    if (result.status === 'module' || storage || result.status === 'storage') {
      const tester = targets.get(worker)
      if (tester) {
        tester.disabledUntil = now() + interval
        tester.storage = storage ? result.code : result.status === 'storage' ? 'storage' : undefined
      }
      t.job = null
      t.result = null
      return
    }
    const responder = t.job.proofs.get(result.proof)
    const status =
      success(result.status) && responder && targets.has(responder)
        ? result.status
        : failures.includes(result.status)
          ? result.status
          : success(result.status)
            ? 'wrongProof'
            : 'identity'
    t.result = {
      by: worker,
      status,
      checked: now(),
      ...(!success(status) && diagnostic(result.code)),
      ...((t.node === shared || t.address) &&
        (success(status) || (status === 'dns' && responder && targets.has(responder))) && { responder }),
    }
    t.job = null
  }
  function eligible(t) {
    return t && t.node !== shared && t.canProbe && !(t.disabledUntil > now()) && now() - t.seen <= fresh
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
    const active = [...targets.values()]
    if (domain && discovery?.origin === domain.origin && !discovery.loading) {
      for (const pin of pins.values()) {
        const modes = targets.get(shared).modes
        if (pin.modes !== modes) {
          pin.modes = modes
          pin.result = pin.job = null
        }
        active.push(pin)
      }
    }
    const testers = nodes.filter(eligible)
    if (!eligible(targets.get(worker))) return
    if (active.some((t) => t.job?.by === worker && t.job.until > now())) return
    const candidates = active.filter((t) => {
      if (!external(t.origin) || t.modes === 'off/off' || t.job?.until > now()) return false
      if (
        (t.node === shared || t.address) &&
        (!targets.get(worker)?.permit[t.address ? 'pin' : 'domain'] ||
          (nodes.length < all.length - 1 && now() - firstSeen < 45000))
      )
        return false
      const r = t.result
      if (r && now() - r.checked < (success(r.status) ? interval : 60000)) return false
      if (
        testers.length > 1 &&
        worker === t.node &&
        !(testers.length === 2 && r && !success(r.status) && r.by !== worker)
      )
        return false
      if (testers.length > 1 && r && !success(r.status) && r.by === worker && now() - r.checked < 120000)
        return false
      return true
    })
    const t = candidates.sort((a, b) => (a.result?.checked || 0) - (b.result?.checked || 0))[0]
    if (!t) return
    const request = random()
    const common = t.node === shared || !!t.address
    const kind = t.address ? 'pin' : 'domain'
    const entries = common
      ? nodes.filter((n) => n.permit[kind] && n.modes !== 'off/off').map((n) => [n.node, n.permit[kind]])
      : [[t.node, t.permit]]
    if (!entries.length) return
    const token = (value) => (t.address ? derive(value, request) : value)
    const proofs = new Map(entries.map(([name, p]) => [token(p.proof), name]))
    const id = common
      ? (t.address ? 'p.' + request + '.' : 'c.') + entries.map(([, p]) => token(p.id)).join('.')
      : t.permit.id
    t.job = { proofs, request, by: worker, until: now() + 50000 }
    return { node: t.node, origin: t.origin, id, request, ...(t.address && { address: t.address }) }
  }
  async function perform(job, callback) {
    if (
      !job ||
      busy ||
      now() < nextJob ||
      !validCheckId(job.id) ||
      !valid(job.request) ||
      !external(job.origin) ||
      (job.address !== undefined
        ? !canonical(job.address) ||
          job.node !== '@ip:' + job.address ||
          job.origin !== members().find((m) => m.name === shared)?.origin ||
          !job.id.startsWith('p.' + job.request + '.')
        : job.node !== shared && !/^[-\w.]{1,60}$/.test(job.node))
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
    const hasTester = [...targets.values()].some(eligible)
    return members().map(({ name: node, origin }) => {
      const t = targets.get(node)
      const base = { node, origin: external(origin) ? origin : undefined }
      if (c.role === 'replica' || (t && now() - t.seen > fresh)) return { ...base, status: 'missing' }
      if (t && node !== shared && !eligible(t)) {
        if (t.storage && t.disabledUntil > now()) base.storage = t.storage
        else base.noModule = true
      }
      if (node === shared && discovery?.origin === origin) {
        if (!discovery.loading || pins.size)
          base.addresses = [...pins.values()].map((pin) => ({
            address: pin.address,
            configured: pin.configured,
            published: pin.published,
            ...measurement(pin, hasTester),
          }))
        base.incomplete = !!discovery.incomplete
        base.truncated = !!discovery.truncated
      }
      if (!t || t.origin !== origin) return { ...base, status: node === c.name ? 'pending' : 'missing' }
      if (!external(origin)) return { ...base, status: 'address' }
      return { ...base, ...measurement(t, hasTester) }
    })
  }
  function measurement(t, hasTester) {
    if (t.modes === 'off/off') return { status: 'off' }
    if (t.job?.until > now()) return { status: 'running', by: t.job.by }
    if (!t.result || now() - t.result.checked > interval + fresh)
      return { status: hasTester ? 'pending' : 'noTester' }
    return t.result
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
      for (const t of [...targets.values(), ...pins.values()]) {
        t.result = null
        if (t.storage) t.disabledUntil = 0
      }
      if (discovery) discovery.until = 0
      nextJob = 0
      void this.tick().catch(() => {})
      return { started: true, rows: rows() }
    },
    async tick() {
      const c = cluster.state()
      if (c.role === 'replica' || busy || now() < nextJob) return
      await Promise.all([discover(), perform(assign(c.name), (result) => finish(c.name, result))])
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
      const clean = ({ status, by, checked, responder, code, noModule, storage }) => ({
        ...(['EROFS', 'ENOSPC', 'EDQUOT', 'storage'].includes(storage) && { storage }),
        ...diagnostic(code),
        ...(noModule === true && { noModule: true }),
        status:
          success(status) || [...failures, 'off', 'pending', 'running'].includes(status) ? status : 'missing',
        ...(allowed.has(responder) && { responder }),
        by: allowed.has(by) ? by : undefined,
        checked:
          Number.isSafeInteger(checked) && checked > 0 && checked < 8640000000000000 ? checked : undefined,
      })
      const rows = data.rows
        .filter((r) => allowed.has(r?.node))
        .map((r) => {
          const row = { node: r.node, origin: external(r.origin) ? r.origin : undefined, ...clean(r) }
          if (r.node === shared && Array.isArray(r.addresses)) {
            row.addresses = r.addresses
              .slice(0, maxAddresses)
              .filter((a) => canonical(a?.address))
              .map((a) => ({
                address: a.address,
                configured: a.configured === true,
                published: a.published === true,
                ...clean(a),
              }))
            row.incomplete = r.incomplete === true
            row.truncated = r.truncated === true
          }
          return row
        })
      remote = { time: now(), rows }
      if (
        allowed.has(data.job?.node) ||
        rows.some((r) => r.node === shared && r.addresses?.some((a) => a.address === data.job?.address))
      )
        void perform(data.job, (result) => {
          completed = result
        })
    },
    forget: (node) => targets.delete(node),
    reset() {
      epoch++
      lookupVersion++
      pins.clear()
      discovery = undefined
      targets.clear()
      grants.clear()
      manualAfter = 0
      firstSeen = now()
      remote = completed = undefined
      nextJob = 0
    },
  }
}
