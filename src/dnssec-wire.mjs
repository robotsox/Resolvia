import { createHash, createPublicKey, verify } from 'node:crypto'
import { readName, localReply, inspectReply } from './wire.mjs'

export function requireProof(condition, reason = 'Ungültiger DNSSEC-Nachweis') {
  if (!condition) throw Error(reason)
}
export const labels = (name) => (name ? name.split('.') : [])
export const within = (name, zone) => !zone || name === zone || name.endsWith('.' + zone)
export const parent = (name) => labels(name).slice(1).join('.')
export function wireName(name) {
  const blocks = labels(name).map((s) => {
    const b = Buffer.from(
      s.replace(/\\(\d{3})/g, (_, n) => String.fromCharCode(Number(n))),
      'latin1',
    )
    return Buffer.concat([Buffer.from([b.length]), b])
  })
  return Buffer.concat([...blocks, Buffer.from([0])])
}

export function securityQuery(name, type, id = 0, packet, q) {
  const head = Buffer.alloc(12)
  head.writeUInt16BE(id)
  head.writeUInt16BE(0x110, 2)
  head.writeUInt16BE(1, 4)
  head.writeUInt16BE(1, 10)
  const question = packet
    ? packet.subarray(12, q.end)
    : Buffer.concat([wireName(name), Buffer.from([type >> 8, type & 255, 0, 1])])
  const opt = q?.edns ? Buffer.from(packet.subarray(q.end)) : Buffer.from('00002904d0000080000000', 'hex')
  opt[7] |= 128
  return Buffer.concat([head, question, opt])
}

// Expand names before sorting and signing (RFC 4034 §6). Opaque record types
// retain their octets. Never replay unvalidated glue or compression pointers.
function canonical(buf, start, end, type) {
  let pos = start
  const parts = []
  function copy(size) {
    parts.push(buf.subarray(pos, pos + size))
    pos += size
    requireProof(pos <= end)
  }
  function name() {
    const n = readName(buf, pos)
    pos = n.end
    requireProof(pos <= end)
    parts.push(wireName(n.name))
    return n.name
  }
  const meta = {}
  switch (type) {
    case 1:
      copy(4)
      break
    case 28:
      copy(16)
      break
    case 2:
    case 3:
    case 4:
    case 5:
    case 7:
    case 8:
    case 9:
    case 12:
    case 23:
    case 39:
      meta.target = name()
      break
    case 6:
      name()
      name()
      copy(20)
      break
    case 14:
    case 17:
      name()
      name()
      break
    case 15:
    case 18:
    case 21:
    case 36:
    case 107:
      copy(2)
      name()
      break
    case 26:
      copy(2)
      name()
      name()
      break
    case 33:
      copy(6)
      name()
      break
    case 35:
      copy(4)
      for (let i = 0; i < 3; i++) copy(1 + buf[pos])
      name()
      break
    case 46:
      copy(18)
      meta.signer = name()
      meta.signature = buf.subarray(pos, end)
      copy(end - pos)
      break
    case 47:
      meta.next = name()
      meta.bitmap = buf.subarray(pos, end)
      copy(end - pos)
      break
    default:
      copy(end - pos)
  }
  requireProof(pos === end)
  return { ...meta, data: Buffer.concat(parts) }
}
export function records(buf) {
  const rows = []
  let pos = readName(buf, 12).end + 4
  const answers = buf.readUInt16BE(6)
  const total = answers + buf.readUInt16BE(8)
  requireProof(total <= 256)
  for (let i = 0; i < total; i++) {
    const { name, end } = readName(buf, pos)
    const type = buf.readUInt16BE(end)
    requireProof(buf.readUInt16BE(end + 2) === 1)
    pos = end + 10 + buf.readUInt16BE(end + 8)
    requireProof(pos <= buf.length)
    rows.push({
      name,
      type,
      answer: i < answers,
      ttl: buf.readUInt32BE(end + 4),
      ...canonical(buf, end + 10, pos, type),
    })
  }
  return rows
}

function rr(row, ttl, name = row.name) {
  const hdr = Buffer.alloc(10)
  hdr.writeUInt16BE(row.type)
  hdr.writeUInt16BE(1, 2)
  hdr.writeUInt32BE(ttl, 4)
  hdr.writeUInt16BE(row.data.length, 8)
  return Buffer.concat([wireName(name), hdr, row.data])
}
export function validatedReply(packet, q, code, rows, secure, ttl) {
  const head = localReply(packet, q, code)
  if (secure && (q.dnssec || q.flags & 32)) head[3] |= 32
  const out = [head]
  for (const answer of [true, false]) {
    let count = 0
    for (const row of rows)
      if (row.answer === answer && (q.dnssec || ![46, 47, 50].includes(row.type) || row.type === q.type)) {
        out.push(rr(row, Math.min(row.ttl, ttl)))
        count++
      }
    head.writeUInt16BE(count, answer ? 6 : 8)
  }
  if (q.edns) {
    head.writeUInt16BE(1, 10)
    out.push(Buffer.from(q.dnssec ? '00002904d0000080000000' : '00002904d0000000000000', 'hex'))
  }
  const data = Buffer.concat(out)
  requireProof(data.length <= 65535)
  return { data, ...inspectReply(data, q), dnssec: secure ? 'secure' : 'insecure' }
}

function publicKey(data) {
  const alg = data[3],
    b = data.subarray(4)
  let key
  if ([8, 10].includes(alg)) {
    const size = b[0] || b.readUInt16BE(1)
    const start = b[0] ? 1 : 3
    requireProof(size > 0 && size <= 8 && b.length - start - size <= 512)
    key = {
      kty: 'RSA',
      e: b.subarray(start, start + size).toString('base64url'),
      n: b.subarray(start + size).toString('base64url'),
    }
  } else if (alg === 13 || alg === 14) {
    const len = alg === 13 ? 32 : 48
    requireProof(b.length === len * 2)
    key = {
      kty: 'EC',
      crv: alg === 13 ? 'P-256' : 'P-384',
      x: b.subarray(0, len).toString('base64url'),
      y: b.subarray(len).toString('base64url'),
    }
  } else {
    requireProof((alg === 15 && b.length === 32) || (alg === 16 && b.length === 57))
    key = { kty: 'OKP', crv: alg === 15 ? 'Ed25519' : 'Ed448', x: b.toString('base64url') }
  }
  return createPublicKey({ key, format: 'jwk' })
}
export function zoneKeys(rows) {
  const keys = []
  for (const { data } of rows) {
    if (data.length < 5 || data.length > 530 || data[2] !== 3 || (data.readUInt16BE() & 0x180) !== 256)
      continue
    let sum = 0
    for (let i = 0; i < data.length; i++) sum += i % 2 ? data[i] : data[i] << 8
    keys.push({ data, tag: (sum + (sum >>> 16)) & 65535, alg: data[3] })
  }
  requireProof(keys.length <= 64)
  return keys
}
export function anchored(name, keys, ds) {
  const accepted = ds.filter((d) => [2, 4].includes(d[3]) && [8, 10, 13, 14, 15, 16].includes(d[2]))
  if (!accepted.length) throw Error('DNSSEC-Algorithmus nicht unterstützt')
  return keys.filter((k) =>
    accepted.some(
      (d) =>
        d.readUInt16BE() === k.tag &&
        d[2] === k.alg &&
        createHash(d[3] === 2 ? 'sha256' : 'sha384')
          .update(wireName(name))
          .update(k.data)
          .digest()
          .equals(d.subarray(4)),
    ),
  )
}

export function authenticate(set, rows, zone, budget) {
  const first = set[0]
  requireProof(first && within(first.name, zone.name))
  const depth = labels(first.name).length
  const sorted = [...set]
    .sort((a, b) => a.data.compare(b.data))
    .filter((row, i, all) => !i || !row.data.equals(all[i - 1].data))
  const now = Math.floor(Date.now() / 1000)
  for (const signature of rows) {
    const { name, type, signer, data: s, answer } = signature
    if (
      name !== first.name ||
      type !== 46 ||
      answer !== first.answer ||
      signer !== zone.name ||
      s.readUInt16BE() !== first.type
    )
      continue
    const alg = s[2],
      n = s[3],
      original = s.readUInt32BE(4),
      expiry = s.readUInt32BE(8)
    if (n > depth || n < labels(zone.name).length || expiry <= now || now < s.readUInt32BE(12)) continue
    if (n < depth && [43, 48, 6, 50].includes(first.type)) continue
    const owner = n === depth ? name : ['*', ...labels(name).slice(depth - n)].join('.')
    for (const k of zone.keys) {
      if (k.alg !== alg || k.tag !== s.readUInt16BE(16)) continue
      requireProof(--budget.signatures >= 0, 'DNSSEC-Prüflimit')
      const input = Buffer.concat([
        s.subarray(0, s.length - signature.signature.length),
        ...sorted.map((r) => rr(r, original, owner)),
      ])
      const digest = { 8: 'sha256', 10: 'sha512', 13: 'sha256', 14: 'sha384' }[alg] ?? null
      try {
        k.key ??= publicKey(k.data)
        if (verify(digest, input, { key: k.key, dsaEncoding: 'ieee-p1363' }, signature.signature)) {
          return {
            signature,
            owner,
            ttl: Math.min(expiry - now, original, signature.ttl, ...set.map((r) => r.ttl)),
          }
        }
      } catch {
        /* A second matching key or signature may still validate. */
      }
    }
  }
  throw Error('DNSSEC-Signatur ungültig oder fehlt')
}
