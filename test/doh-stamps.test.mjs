import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dohStamps } from '../src/doh-stamps.mjs'

function decode(stamp) {
  assert.match(stamp, /^sdns:\/\/[A-Za-z0-9_-]+$/)
  const data = Buffer.from(stamp.slice(7), 'base64url')
  assert.equal(data[0], 2)
  assert.equal(data.readBigUInt64LE(1), 0n)
  let offset = 9
  const field = () => {
    const n = data[offset++]
    return data.toString('utf8', offset, (offset += n))
  }
  const fields = [field(), field(), field(), field()]
  assert.equal(offset, data.length)
  return fields
}

test('DoH-Stamps behalten Host, Port und Gerätepfad für jede IP bei', async () => {
  const calls = []
  const resolver = {
    async resolve4(host) {
      calls.push(host)
      return ['192.0.2.1', '192.0.2.2', '192.0.2.1']
    },
    async resolve6(host) {
      calls.push(host)
      return ['2001:db8::1', '2001:db8::2']
    },
  }
  const path = '/dns-query/client.key_a-B'
  const { host, stamps } = await dohStamps('https://dns.example:8443' + path, resolver)
  assert.deepEqual(calls, ['dns.example', 'dns.example'])
  assert.equal(host, 'dns.example:8443')
  assert.deepEqual(
    stamps.map((s) => s.ip),
    ['', '192.0.2.1', '192.0.2.2', '2001:db8::1', '2001:db8::2'],
  )
  for (const { ip, stamp } of stamps)
    assert.deepEqual(decode(stamp), [ip.includes(':') ? '[' + ip + ']' : ip, '', host, path])
})

test('Der Domain-Stamp bleibt bei fehlenden DNS-Antworten verfügbar', async () => {
  const url = 'https://dns.example/dns-query/key'
  const fail = async () => {
    throw Error('DNS')
  }
  const { stamps } = await dohStamps(url, { resolve4: fail, resolve6: fail })
  assert.equal(stamps.length, 1)
  assert.deepEqual(decode(stamps[0].stamp), ['', '', 'dns.example', '/dns-query/key'])
  const partial = await dohStamps(url, { resolve4: fail, resolve6: async () => ['2001:db8::1'] })
  assert.equal(partial.stamps.length, 2)
  await assert.rejects(dohStamps('http://localhost/dns-query/key'), /HTTPS/)
  const literal = await dohStamps('https://[2001:db8::1]/dns-query/key', {})
  assert.deepEqual(decode(literal.stamps[0].stamp), ['[2001:db8::1]', '', '[2001:db8::1]', '/dns-query/key'])
})
