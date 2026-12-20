import { parseQuery } from './wire.mjs'
import {
  anchored,
  authenticate,
  labels,
  parent,
  records,
  requireProof,
  securityQuery,
  validatedReply,
  zoneKeys,
  within,
} from './dnssec-wire.mjs'
import { denial } from './dnssec-denial.mjs'

// IANA root-anchors.xml, KSK-2017 and KSK-2024. Distributed in the signed
// application. Never promote a key merely because it arrived over TLS.
const anchors = [
  Buffer.from('4f660802E06D44B80B8F1D39A95C0B0D7C65D08458E880409BBC683457104237C7F8EC8D', 'hex'),
  Buffer.from('97280802683D2D0ACB8C9B712A1948B27F741219298D0A450D612C483AF444A4C0FB2B16', 'hex'),
]
const setFor = (rows, name, type, answer = true) =>
  rows.filter((r) => r.name === name && r.type === type && r.answer === answer)
const seconds = () => Math.floor(Date.now() / 1000)

export function dnssecValidator(exchange, root = anchors) {
  const chain = new Map()
  async function validate(source, reply, packet, q) {
    const budget = { signatures: 48, hashes: 1024, fetches: 24 }
    const started = seconds()
    let until = started + 3600
    function constrain(ttl) {
      until = Math.min(until, started + ttl)
    }
    async function fetch(name, type) {
      requireProof(--budget.fetches >= 0 && seconds() - started < 10, 'DNSSEC-Prüflimit')
      const body = securityQuery(name, type)
      const result = await exchange(source, body, parseQuery(body), { timeout: 2200 }).catch(() => null)
      requireProof(result && [0, 3].includes(result.code), 'DNSSEC-Nachweis nicht abrufbar')
      return { rows: records(result.data), code: result.code }
    }

    function proof(rows, zone, name, type, code, limit, keep, wildcard) {
      const proofs = []
      const seen = new Set()
      for (const row of rows) {
        if (row.answer || ![47, 50].includes(row.type) || seen.has(row.name + ':' + row.type)) continue
        if (!within(row.name, zone.name)) continue
        const set = setFor(rows, row.name, row.type, false)
        requireProof(set.length === 1)
        const signed = authenticate(set, rows, zone, budget)
        requireProof(signed.owner === row.name)
        limit(signed.ttl)
        proofs.push(row)
        seen.add(row.name + ':' + row.type)
        keep?.add(row).add(signed.signature)
      }
      return denial(proofs, zone.name, name, type, code, budget, wildcard)
    }
    async function load(name, previous) {
      let expires = previous?.expires ?? started + 3600
      function limit(ttl) {
        expires = Math.min(expires, started + ttl)
      }
      let ds = root
      if (name) {
        const { rows, code } = await fetch(name, 43)
        const delegation = setFor(rows, name, 43)
        if (!delegation.length) {
          const result = proof(rows, previous, name, 43, code, limit)
          requireProof(result !== 'insecure')
          if (result === 'delegation') return { name, insecure: true, expires }
          return { ...previous, expires }
        }
        requireProof(code === 0)
        limit(authenticate(delegation, rows, previous, budget).ttl)
        ds = delegation.map((r) => r.data)
      }
      const { rows, code } = await fetch(name, 48)
      requireProof(!code)
      const set = setFor(rows, name, 48)
      const keys = zoneKeys(set)
      const trusted = anchored(name, keys, ds)
      requireProof(trusted.length, 'DNSKEY passt nicht zu DS')
      limit(authenticate(set, rows, { name, keys: trusted }, budget).ttl)
      return { name, keys, expires }
    }
    async function zoneFor(name) {
      let previous
      const parts = labels(name)
      for (let i = parts.length; i >= 0; i--) {
        const cut = parts.slice(i).join('.')
        const id = source + '\n' + cut
        let entry = chain.get(id)
        if (!entry || entry.expires <= seconds()) {
          if (chain.size >= 2048) chain.delete(chain.keys().next().value)
          entry = { expires: Infinity }
          chain.set(id, entry)
          entry.promise = load(cut, previous).then(
            (zone) => {
              entry.expires = zone.expires
              return zone
            },
            (error) => {
              if (chain.get(id) === entry) chain.delete(id)
              throw error
            },
          )
        }
        previous = await entry.promise
        until = Math.min(until, previous.expires)
        if (previous.insecure) break
      }
      return previous
    }

    requireProof(![46, 255].includes(q.type), 'Fragetyp nicht unterstützt')
    const rows = records(reply.data)
    const keep = new Set()
    let secure = true
    async function check(set) {
      const row = set[0]
      const sig = rows.find(
        (r) =>
          r.type === 46 &&
          r.name === row.name &&
          r.answer === row.answer &&
          r.data.readUInt16BE() === row.type &&
          within(row.name, r.signer),
      )
      // If signatures are missing, search all the way to the owner. Stop
      // only at a cryptographically established unsigned delegation.
      const zone = await zoneFor(sig?.signer ?? (row.type === 43 ? parent(row.name) : row.name))
      if (zone.insecure) secure = false
      else {
        const result = authenticate(set, rows, zone, budget)
        requireProof(![48, 6].includes(row.type) || zone.name === row.name)
        if (row.type === 43) requireProof(!row.name || zone.name !== row.name)
        constrain(result.ttl)
        keep.add(result.signature)
        if (result.owner !== row.name) {
          if (proof(rows, zone, row.name, row.type, 0, constrain, keep, result.owner) !== 'secure')
            secure = false
        }
      }
      for (const item of set) keep.add(item)
      return zone
    }

    let name = q.name
    const visited = new Set()
    for (;;) {
      requireProof(!visited.has(name) && visited.size < 12)
      visited.add(name)
      const answers = setFor(rows, name, q.type)
      if (answers.length) {
        requireProof(!reply.code)
        await check(answers)
        break
      }
      const aliases = setFor(rows, name, 5)
      if (aliases.length) {
        requireProof(aliases.length === 1)
        await check(aliases)
        name = aliases[0].target
        continue
      }
      const soa = rows.filter((r) => !r.answer && r.type === 6 && within(name, r.name))
      if (!soa.length) {
        // Some forwarders stop at a CNAME. Only return the verified chain.
        if (visited.size > 1 && !reply.code) break
        const zone = await zoneFor(q.type === 43 ? parent(name) : name)
        requireProof(zone.insecure)
        secure = false
        break
      }
      requireProof(soa.length === 1)
      const zone = await check(soa)
      if (!zone.insecure) {
        const state = proof(rows, zone, name, q.type, reply.code, constrain, keep)
        if (state !== 'secure') secure = false
      }
      break
    }
    return validatedReply(packet, q, reply.code, keep, secure, Math.max(0, until - seconds()))
  }
  const api = {
    clear() {
      chain.clear()
    },
    async request(request, packet, q, dispatch) {
      const body = securityQuery(q.name, q.type, q.id, packet, q)
      const result = await request(body, parseQuery(body))
      if (!result || ![0, 3].includes(result.reply.code))
        return { dnssec: 'indeterminate', source: result?.source, transport: result?.reply.transport }
      return dispatch ? dispatch(result, packet, q) : api.validateResponse(result, packet, q)
    },
    async validateResponse(result, packet, q) {
      try {
        const reply = await validate(result.source, result.reply, packet, q)
        return { source: result.source, fallback: result.fallback, reply, transport: result.reply.transport }
      } catch (error) {
        const dnssec = /nicht abrufbar|nicht unterstützt|Prüflimit/.test(error.message)
          ? 'indeterminate'
          : 'bogus'
        return { source: result.source, dnssec, transport: result.reply.transport }
      }
    },
  }
  return api
}

// A fresh chain per diagnostic tests the selected endpoint including DNSKEY
// and DS availability. Keep it independent of production health and statistics.
export async function probeDnssec(source, exchange) {
  let transport, ms, reason
  // Return only stable categories, never upstream URLs, response bodies or tokens.
  async function diagnostic(...args) {
    try {
      return await exchange(...args)
    } catch (e) {
      if (
        ['AbortError', 'TimeoutError'].includes(e.name) ||
        e.code === 'ETIMEDOUT' ||
        e.message === 'Zeitüberschreitung'
      )
        reason = 'timeout'
      else if (e.code === 'ECONNREFUSED') reason = 'refused'
      else if (/CERT|TLS|UNABLE_TO_VERIFY|SELF_SIGNED|SSL/.test(e.code)) reason = 'tls'
      else if (['ENOTFOUND', 'EAI_AGAIN'].includes(e.code)) reason = 'lookup'
      else if (e.message === 'Keine öffentliche IP-Adresse') reason = 'policy'
      else reason = 'network'
      throw e
    }
  }
  const validator = dnssecValidator(diagnostic)
  const packet = securityQuery('example.org', 1)
  const started = performance.now()
  const request = async (body, q) => {
    const reply = await diagnostic(source, body, q, { timeout: 3000 })
    transport = reply.transport
    ms = Math.round((performance.now() - started) * 10) / 10
    return { source, reply }
  }
  try {
    const result = await validator.request(request, packet, parseQuery(packet))
    if (result.reply?.dnssec === 'secure' && result.reply.addresses.length)
      return { status: 'supported', transport, ms }
    return {
      status: result.dnssec === 'indeterminate' ? 'unknown' : 'failed',
      transport,
      ms,
      reason: reason ?? (result.dnssec === 'indeterminate' ? 'response' : 'proof'),
    }
  } catch {
    return { status: 'unknown', transport, ms, reason: reason ?? 'network' }
  }
}
