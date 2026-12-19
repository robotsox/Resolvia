import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign, createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dnssecValidator, probeDnssec } from '../src/dnssec.mjs'
import { wireName, zoneKeys, securityQuery } from '../src/dnssec-wire.mjs'
import { denial } from '../src/dnssec-denial.mjs'
import { makeQuery, localReply, parseQuery, inspectReply } from '../src/wire.mjs'
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { report } from '../src/statistics.mjs'

const source = 'https://a.example/dns-query'
const joinBytes = (...blocks) => Buffer.concat(blocks)
function rr(name, type, data, ttl = 600) {
  const header = Buffer.alloc(10)
  header.writeUInt16BE(type)
  header.writeUInt16BE(1, 2)
  header.writeUInt32BE(ttl, 4)
  header.writeUInt16BE(data.length, 8)
  return joinBytes(wireName(name), header, data)
}
function keyPair(zone) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const data = joinBytes(
    Buffer.from([1, 1, 3, 15]),
    Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url'),
  )
  const [{ tag }] = zoneKeys([{ data }])
  const ds = joinBytes(
    Buffer.from([tag >> 8, tag & 255, 15, 2]),
    createHash('sha256').update(wireName(zone)).update(data).digest(),
  )
  function signed(name, type, rdata, life = 240) {
    const now = Math.floor(Date.now() / 1000)
    const header = Buffer.alloc(18)
    header.writeUInt16BE(type)
    header[2] = 15
    header[3] = name ? name.split('.').length : 0
    header.writeUInt32BE(600, 4)
    header.writeUInt32BE(now + life, 8)
    header.writeUInt32BE(now - 600, 12)
    header.writeUInt16BE(tag, 16)
    const record = rr(name, type, rdata)
    const prefix = joinBytes(header, wireName(zone))
    return [record, rr(name, 46, joinBytes(prefix, sign(null, joinBytes(prefix, record), privateKey)))]
  }
  return { ds, signed, keys: signed(zone, 48, data) }
}
function response(p, q, answers = [], authority = [], code = 0) {
  const header = localReply(p, q, code)
  header[3] |= 32 // deliberate upstream AD, even for broken replies
  header.writeUInt16BE(answers.length, 6)
  header.writeUInt16BE(authority.length, 8)
  const data = joinBytes(header, ...answers, ...authority)
  return { data, ...inspectReply(data, q), transport: 'HTTP/2' }
}
const ip = Buffer.from([192, 0, 2, 42])
const unsigned = (p, q) => response(p, q, [rr(q.name, 1, ip)])

test('Lokale Vertrauenskette, TTL, Cache für DNSKEY/DS, manipulierte Daten, fehlende und abgelaufene Signaturen', async () => {
  const root = keyPair(''),
    child = keyPair('test')
  let reads = 0
  const validator = dnssecValidator(
    async (s, p, q) => {
      assert.equal(s, source)
      assert(q.dnssec)
      reads++
      if (q.type === 48) return response(p, q, q.name ? child.keys : root.keys)
      assert.equal(q.name, 'test')
      return response(p, q, root.signed('test', 43, child.ds))
    },
    [root.ds],
  )
  function ask(packet, answers) {
    return validator.request(
      async (p, q) => {
        assert(q.dnssec && q.flags & 16)
        return { source, reply: response(p, q, answers) }
      },
      packet,
      parseQuery(packet),
    )
  }
  const packet = makeQuery('test')
  const records = child.signed('test', 1, ip, 90)
  const plain = await ask(packet, records)
  assert.equal(plain.reply.dnssec, 'secure')
  assert.equal(plain.reply.data[3] & 48, 0)
  assert.equal(plain.reply.data.readUInt16BE(6), 1)
  assert(plain.reply.ttl > 0 && plain.reply.ttl <= 90)
  packet[3] |= 32
  const flagged = await ask(packet, records)
  assert(flagged.reply.data[3] & 32)
  assert.equal(
    (
      await ask(
        Buffer.from('0000010000010000000000010474657374000001000100002904d0000080000000', 'hex'),
        records,
      )
    ).reply.data.readUInt16BE(6),
    2,
  )
  assert.equal(reads, 3)
  for (const rows of [
    [rr('test', 1, Buffer.alloc(4)), records[1]],
    [records[0]],
    child.signed('test', 1, ip, -1),
  ]) {
    assert.equal((await ask(packet, rows)).dnssec, 'bogus')
  }
})
test('Signierte NSEC-Delegation erlaubt unsignierte Daten ohne AD, bloßes Fehlen von DS reicht nicht', async () => {
  const root = keyPair('')
  const p = makeQuery('host.test')
  p[3] |= 32
  const q = parseQuery(p)
  for (const ns of [true, false]) {
    const validator = dnssecValidator(
      async (s, p, q) => {
        if (q.type === 48) return response(p, q, root.keys)
        const nsec = joinBytes(wireName('z'), Buffer.from([0, 1, ns ? 32 : 64]))
        return response(p, q, [], root.signed('test', 47, nsec))
      },
      [root.ds],
    )
    const check = await validator.request(async (p, q) => ({ source, reply: unsigned(p, q) }), p, q)
    if (!ns) assert.equal(check.dnssec, 'bogus')
    else {
      assert.equal(check.reply.dnssec, 'insecure')
      assert.equal(check.reply.data[3] & 32, 0)
    }
  }
})
test('NSEC und NSEC3 prüfen Existenz, Typen, Wildcards und Arbeitslimit', () => {
  const proof = { name: 'test', next: 'z.test', type: 47, bitmap: Buffer.from([0, 1, 66]) }
  assert.equal(denial([proof], 'test', 'test', 28, 0, {}), 'secure')
  assert.throws(() => denial([proof], 'test', 'test', 1, 0, {}))
  assert.equal(denial([proof], 'test', 'a.test', 1, 3, {}), 'secure')
  assert.throws(() => denial([{ ...proof, name: '0.test' }], 'test', 'a.test', 1, 3, {}))
  const hash = createHash('sha1').update(wireName('test')).digest()
  const b = Array.from(hash, (n) => n.toString(2).padStart(8, '0'))
    .join('')
    .match(/.{5}/g)
    .map((s) => parseInt(s, 2).toString(32))
    .join('')
  const nsec3 = {
    type: 50,
    name: b + '.test',
    data: joinBytes(Buffer.from([1, 0, 0, 0, 0, 20]), hash, proof.bitmap),
  }
  assert.equal(denial([nsec3], 'test', 'test', 28, 0, { hashes: 1 }), 'secure')
  assert.equal(denial([nsec3], 'test', 'a.test', 1, 3, { hashes: 5 }), 'secure')
  assert.throws(() => denial([nsec3], 'test', 'test', 1, 0, { hashes: 5 }))
  assert.throws(() => denial([nsec3], 'test', 'test', 28, 0, { hashes: 0 }))
})
test('Upstream-Test prüft lokal, hält Transport fest und sperrt eine gemischte Auswahl im Backend', async () => {
  const result = await probeDnssec(source, async (s, p, q) => unsigned(p, q))
  assert.equal(result.status, 'failed')
  assert.equal(result.transport, 'HTTP/2')
  assert.equal(
    (
      await probeDnssec(source, async () => {
        throw Error()
      })
    ).status,
    'unknown',
  )
  const cfg = settings()
  const prev = cfg.value
  const server2 = 'tls://other.test'
  const update = { action: 'upstreams', dnssec: true, upstreams: [source, server2] }
  await assert.rejects(
    cfg.update(update, async (s) => ({ status: s === source ? 'supported' : 'failed' })),
    /Server 2/,
  )
  assert.equal(cfg.value, prev)
  await assert.rejects(
    cfg.update(update, async () => ({ status: 'unknown' })),
    /Server 1/,
  )
  await cfg.update(update, async () => ({ status: 'supported' }))
  const replica = settings()
  replica.install(cfg.exportData())
  assert.equal(replica.value.dnssec, true)
  await cfg.update({ ...update, dnssec: false })
  assert.equal(cfg.value.dnssec, false)
})
test('Keine Übernahme von AD, Richtlinienwechsel trennt Cache, EDE 5/6, CD und persistente Clusterstatistik', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-dnssec-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cfg = settings(dir)
  let offline = false
  const exchange = async (s, p, q) => {
    if (offline) throw Error('offline')
    return unsigned(p, q)
  }
  const dns = resolver(cfg, exchange, undefined, dir)
  const packet = securityQuery('host.test', 1)
  packet[3] = 32
  assert.equal((await dns.answer(packet, 'Test')).data[3] & 32, 0)
  assert.equal((await dns.answer(packet, 'Test')).event.kind, 'cached')
  await cfg.update({ action: 'upstreams', upstreams: cfg.value.upstreams, dnssec: true }, async () => ({
    status: 'supported',
  }))
  dns.revalidateCache()
  const invalid = await dns.answer(packet, 'Test')
  assert.equal(invalid.event.dnssec, 'bogus')
  assert.equal(invalid.event.status, 'SERVFAIL')
  assert.equal(invalid.event.ede, 6)
  assert.equal(invalid.data.readUInt16BE(parseQuery(packet).end + 15), 6)
  const bypass = Buffer.from(packet)
  bypass[3] = 16
  assert.equal((await dns.answer(bypass, 'Test')).data[3] & 32, 0)
  offline = true
  const missing = await dns.answer(packet, 'Test')
  assert.equal(missing.event.ede, 5)
  assert.equal(missing.event.dnssec, 'indeterminate')
  dns.checkpoint()
  dns.closePool()
  dns.closeQueries()
  const restored = resolver(settings(dir), exchange, undefined, dir)
  const snapshot = restored.snapshot()
  const current = report({ ...snapshot, cacheLimit: 2048 }).series
  for (const key of ['indeterminate', 'bogus'])
    assert.equal(
      current.reduce((n, r) => n + r[key], 0),
      1,
    )
  restored.closeQueries()
})
