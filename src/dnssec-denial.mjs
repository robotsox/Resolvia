import { createHash } from 'node:crypto'
import { labels, wireName, parent, within, requireProof } from './dnssec-wire.mjs'

function bitmap(data) {
  const types = new Set()
  let prev = -1
  for (let i = 0; i < data.length;) {
    const window = data[i++],
      len = data[i++]
    requireProof(window > prev && len >= 1 && len <= 32 && i + len <= data.length && data[i + len - 1])
    prev = window
    for (let j = 0; j < len; j++) {
      const b = data[i++]
      for (let k = 0; k < 8; k++) if (b & (128 >> k)) types.add(window * 256 + j * 8 + k)
    }
  }
  return types
}
function compare(a, b) {
  const left = labels(a),
    right = labels(b)
  while (left.length && right.length) {
    const c = wireName(left.pop()).subarray(1).compare(wireName(right.pop()).subarray(1))
    if (c) return c
  }
  return left.length - right.length
}
function encoded(data) {
  const alphabet = '0123456789abcdefghijklmnopqrstuv'
  let word = 0,
    n = 0,
    out = ''
  for (const byte of data) {
    word = (word << 8) | byte
    n += 8
    while (n >= 5) {
      n -= 5
      out += alphabet[(word >>> n) & 31]
    }
  }
  return out
}
function indexProofs(proofs, zone, budget) {
  const hashed = proofs[0].type === 50
  let salt, iterations
  const entries = proofs.map((r) => {
    if (!hashed) {
      requireProof(r.type === 47 && within(r.next, zone))
      return { from: r.name, to: r.next, types: bitmap(r.bitmap) }
    }
    const b = r.data,
      offset = 5 + b[4]
    const from = labels(r.name)[0]
    requireProof(
      r.type === 50 &&
        parent(r.name) === zone &&
        /^[0-9a-v]{32}$/.test(from) &&
        b[0] === 1 &&
        b[1] <= 1 &&
        b[offset] === 20 &&
        b.length >= offset + 21,
    )
    salt ??= b.subarray(5, offset)
    iterations ??= b.readUInt16BE(2)
    requireProof(salt.equals(b.subarray(5, offset)) && iterations === b.readUInt16BE(2) && iterations <= 50)
    return {
      from,
      to: encoded(b.subarray(offset + 1, offset + 21)),
      optOut: !!b[1],
      types: bitmap(b.subarray(offset + 21)),
    }
  })
  const known = new Map()
  function index(name) {
    if (!hashed) return name
    if (known.has(name)) return known.get(name)
    let digest = wireName(name)
    for (let i = 0; i <= iterations; i++) {
      requireProof(--budget.hashes >= 0, 'DNSSEC-Prüflimit')
      digest = createHash('sha1').update(digest).update(salt).digest()
    }
    known.set(name, encoded(digest))
    return known.get(name)
  }
  const cmp = hashed ? (a, b) => (a === b ? 0 : a < b ? -1 : 1) : compare
  const exact = (name) => entries.find((r) => r.from === index(name))
  const covering = (name) =>
    entries.find(({ from, to }) => {
      const point = index(name)
      if (point === from || point === to) return false
      const above = cmp(point, from) > 0,
        below = cmp(point, to) < 0
      return cmp(from, to) < 0 ? above && below : above || below
    })
  return { hashed, entries, exact, covering }
}

// RFC 4035 §5.4 and RFC 5155 §8. A missing DS alone never proves that
// unsigned data can be accepted. Separately prove the zone cut.
export function denial(proofs, zone, name, type, code, budget, wildcard) {
  requireProof(proofs.length && within(name, zone))
  const { hashed, entries, exact, covering } = indexProofs(proofs, zone, budget)
  function noData(entry, atOwner = true) {
    const has = (n) => entry.types.has(n)
    requireProof(!code && !has(type) && !has(5))
    if (has(2) && !has(6)) {
      requireProof(atOwner && type === 43 && name !== zone)
      return 'delegation'
    }
    requireProof(type !== 43 || !has(6) || name === '')
    return 'secure'
  }
  const direct = exact(name)
  if (direct) {
    requireProof(!wildcard)
    return noData(direct)
  }
  requireProof(name !== zone)
  if (!hashed) {
    const cover = covering(name)
    requireProof(cover)
    if (within(name, cover.from))
      requireProof(!cover.types.has(39) && (!cover.types.has(2) || cover.types.has(6)))
    if (within(cover.to, name)) {
      requireProof(!code && !wildcard)
      return 'secure' // empty non-terminal
    }
  }
  let next = name,
    closest = parent(name)
  if (wildcard) closest = parent(wildcard)
  else
    while (
      closest !== zone &&
      !exact(closest) &&
      (hashed || !entries.some((e) => within(e.from, closest) || within(e.to, closest)))
    ) {
      next = closest
      closest = parent(closest)
    }
  if (wildcard) {
    requireProof(within(name, closest))
    while (parent(next) !== closest) next = parent(next)
  } else if (hashed) requireProof(exact(closest))
  const ancestor = exact(closest)
  if (ancestor) requireProof(!ancestor.types.has(39) && (!ancestor.types.has(2) || ancestor.types.has(6)))
  const gap = covering(next)
  requireProof(gap)
  if (gap.optOut && type === 43 && !code && !wildcard) return 'delegation'
  if (wildcard) return gap.optOut ? 'insecure' : 'secure'
  const star = closest ? '*.' + closest : '*'
  const match = exact(star)
  if (match) {
    noData(match, false)
    return gap.optOut ? 'insecure' : 'secure'
  }
  const absent = covering(star)
  requireProof(code === 3 && absent)
  return gap.optOut || absent.optOut ? 'insecure' : 'secure'
}
