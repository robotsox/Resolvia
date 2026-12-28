import { randomInt } from 'node:crypto'
import { domainToASCII } from 'node:url'

const names = {
  1: 'A',
  2: 'NS',
  5: 'CNAME',
  6: 'SOA',
  12: 'PTR',
  15: 'MX',
  16: 'TXT',
  28: 'AAAA',
  33: 'SRV',
  43: 'DS',
  46: 'RRSIG',
  48: 'DNSKEY',
  64: 'SVCB',
  65: 'HTTPS',
  255: 'ANY',
  257: 'CAA',
}
export const status = (code) =>
  ['NOERROR', 'FORMERR', 'SERVFAIL', 'NXDOMAIN', 'NOTIMP', 'REFUSED'][code] ?? 'RCODE ' + code

export function domain(value) {
  if (typeof value !== 'string' || /[\s\/:?#@%\\]/.test(value)) return ''
  // The suffix prevents URL's IPv4 normalization of numeric labels.
  const ascii = domainToASCII(value.replace(/\.$/, '') + '.invalid').slice(0, -8)
  return ascii.length <= 253 && ascii.split('.').every((s) => /^[a-z0-9_-]{1,63}$/.test(s)) ? ascii : ''
}

export function makeQuery(value, type = 1) {
  const name = domain(value)
  if (!name) throw Error('Ungültiger Domainname')
  const header = Buffer.alloc(12)
  header.writeUInt16BE(randomInt(65536))
  header.writeUInt16BE(256, 2)
  header.writeUInt16BE(1, 4)
  return Buffer.concat([
    header,
    ...name.split('.').map((s) => Buffer.from(String.fromCharCode(s.length) + s)),
    Buffer.from([0, type >> 8, type & 255, 0, 1]),
  ])
}

export function readName(buf, pos, compressed = true) {
  let name = ''
  let end,
    size = 1,
    hops = 0
  while (pos < buf.length) {
    const n = buf[pos++]
    if (n === 0) return { name: name.toLowerCase(), end: end ?? pos }
    if ((n & 192) === 192 && compressed) {
      end ??= pos + 1
      const next = buf.readUInt16BE(pos - 1) & 16383
      if (next < 12 || next >= pos - 1 || ++hops > 32) break
      pos = next
      continue
    }
    if (n > 63 || (size += n + 1) > 255 || pos + n > buf.length) break
    if (name) name += '.'
    const label = buf.toString('latin1', pos, pos + n)
    name += /[^\x21-\x7e]|[.\\]/.test(label)
      ? label.replace(/[^\x21-\x7e]|[.\\]/g, (c) => '\\' + String(c.charCodeAt(0)).padStart(3, '0'))
      : label
    pos += n
  }
  throw Error('Ungültiger DNS-Name')
}

function question(buf) {
  if (buf.length < 17 || buf.length > 65535 || buf.readUInt16BE(4) !== 1) throw Error('DNS-Frage erwartet')
  const { name, end } = readName(buf, 12, false)
  const type = buf.readUInt16BE(end)
  if (buf.readUInt16BE(end + 2) !== 1 || [0, 249, 250, 251, 252, 253, 254].includes(type))
    throw Error('Fragetyp nicht unterstützt')
  return {
    name,
    type,
    label: names[type] ?? 'TYPE' + type,
    end: end + 4,
    id: buf.readUInt16BE(),
    flags: buf.readUInt16BE(2),
  }
}

export function parseQuery(buf) {
  const q = question(buf)
  if (q.flags & ~0x0130 || buf.readUInt32BE(6) !== 0) throw Error('Keine Standardabfrage')
  const extra = buf.readUInt16BE(10)
  q.limit = 512
  q.cacheable = true
  if (extra === 1 && buf[q.end] === 0 && buf.readUInt16BE(q.end + 1) === 41) {
    const size = buf.readUInt16BE(q.end + 9)
    if (buf.length !== q.end + 11 + size) throw Error('Ungültiges EDNS')
    q.edns = buf[q.end + 6] === 0
    q.dnssec = (buf[q.end + 7] & 128) !== 0
    q.limit = Math.min(1232, Math.max(512, buf.readUInt16BE(q.end + 3)))
    q.cacheable = size === 0
  } else if (extra || buf.length !== q.end) throw Error('Ungültige Zusatzdaten')
  return q
}

// Keep unknown RR data and DNSSEC signatures byte-for-byte intact.
export function inspectReply(buf, q) {
  const reply = question(buf)
  if (
    (reply.flags & 0xf800) !== 0x8000 ||
    reply.id !== q.id ||
    reply.name !== q.name ||
    reply.type !== q.type
  )
    throw Error('Falsche DNS-Antwort')
  const answers = buf.readUInt16BE(6)
  const count = answers + buf.readUInt16BE(8) + buf.readUInt16BE(10)
  let pos = reply.end,
    ttl = q.cacheable ? 3600 : 0,
    answerTtlOffset,
    negativeTTL = 0,
    signed = false,
    code = reply.flags & 15
  const offsets = [],
    aliases = [],
    addresses = []
  for (let i = 0; i < count; i++) {
    const owner = readName(buf, pos)
    pos = owner.end
    const type = buf.readUInt16BE(pos),
      len = buf.readUInt16BE(pos + 8)
    const start = pos + 10
    if (start + len > buf.length) throw Error('Unvollständige DNS-Antwort')
    if (type === 41) {
      code |= buf[pos + 4] << 4
      if (len) ttl = 0
    } else {
      if (type === 46) signed = true
      offsets.push(pos + 4)
      const seconds = buf.readUInt32BE(pos + 4)
      ttl = Math.min(ttl, seconds)
      // Cache lifetime also includes authority/additional records and a local cap.
      // Keep the shortest answer's position so the log sees its final wire value.
      if (i < answers && (answerTtlOffset === undefined || seconds < buf.readUInt32BE(answerTtlOffset)))
        answerTtlOffset = pos + 4
    }
    // RFC 2308: only an enclosing authority SOA supplies a negative TTL.
    if (
      type === 6 &&
      i >= answers &&
      i < answers + buf.readUInt16BE(8) &&
      buf.readUInt16BE(pos + 2) === 1 &&
      (!owner.name || q.name === owner.name || q.name.endsWith('.' + owner.name))
    ) {
      const fields = readName(buf, readName(buf, start).end).end
      if (fields + 20 === start + len) negativeTTL = Math.min(300, buf.readUInt32BE(fields + 16))
    }
    if (i < answers) {
      if (type === 5 || type === 39) aliases.push(readName(buf, start).name)
      if (type === 12 && q.type === 12 && owner.name === q.name && buf.readUInt16BE(pos + 2) === 1) {
        const ptr = readName(buf, start)
        if (ptr.end !== start + len) throw Error('Ungültiger PTR-Eintrag')
        addresses.push(ptr.name)
      }
      if (type === 1 && len === 4) addresses.push([...buf.subarray(start, start + 4)].join('.'))
      if (type === 28 && len === 16)
        addresses.push(
          Array.from({ length: 8 }, (_, j) => buf.readUInt16BE(start + j * 2).toString(16)).join(':'),
        )
    }
    pos = start + len
  }
  if (pos !== buf.length || reply.flags & 512) throw Error('Abgeschnittene DNS-Antwort')
  if (code === 3 && !answers && negativeTTL) {
    return { code, ttl: Math.min(ttl, negativeTTL), negative: true, offsets, aliases, addresses }
  }
  return { code, ...(signed && { signed }), ttl: code || !answers ? 0 : ttl, answerTtlOffset, offsets, aliases, addresses }
}

export function localReply(buf, q, code, truncate = false) {
  const reply = Buffer.from(buf.subarray(0, q.end))
  reply.writeUInt16BE(0x8080 | (q.flags & 0x110) | (truncate ? 512 : 0) | code, 2)
  reply.fill(0, 6, 12)
  return reply
}

// RFC 8914. Only answer EDNS(0) requests with an OPT. Keep policy details
// such as private list names and alias targets inside the admin portal.
export function errorReply(buf, q, code, info, message) {
  const reply = localReply(buf, q, code)
  if (!q.edns) return reply
  const text = Buffer.from(message, 'utf8')
  const opt = Buffer.alloc(17)
  opt.writeUInt16BE(41, 1)
  opt.writeUInt16BE(1232, 3)
  if (q.dnssec) opt[7] = 128
  opt.writeUInt16BE(6 + text.length, 9)
  opt.writeUInt16BE(15, 11)
  opt.writeUInt16BE(2 + text.length, 13)
  opt.writeUInt16BE(info, 15)
  reply.writeUInt16BE(1, 10)
  return Buffer.concat([reply, opt, text])
}

export function frame(buf) {
  const size = Buffer.alloc(2)
  size.writeUInt16BE(buf.length)
  return Buffer.concat([size, buf])
}
