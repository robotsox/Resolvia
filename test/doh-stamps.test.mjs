import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deviceStamps, dohStamps } from '../src/doh-stamps.mjs'

function decode(stamp) {
  assert.match(stamp, /^sdns:\/\/[A-Za-z0-9_-]+$/)
  const data = Buffer.from(stamp.slice(7), 'base64url')
  assert.equal(data[0], 2)
  assert.equal(data.readBigUInt64LE(1), 0n)
  let offset = 9
  const field = () => {
    const n = data[offset++]
    const start = offset
    offset += n
    return data.toString('utf8', start, offset)
  }
  const fields = [field(), field(), field(), field()]
  assert.equal(offset, data.length)
  return fields
}

test('Cluster-Stamps wechseln nur den Host und lösen Knoten erst bei Auswahl auf', async () => {
  const calls = []
  const resolver = {
    async resolve4(host) {
      calls.push(host)
      return ['192.0.2.1']
    },
    async resolve6() {
      return ['2001:db8::1']
    },
  }
  const path = '/dns-query/client.device_key'
  const url = 'https://dns.example' + path
  const cluster = {
    role: 'primary',
    name: 'one',
    origin: 'https://one.example',
    peers: [
      { name: 'two', origin: 'https://two.example:8443' },
      { name: 'home', origin: 'https://home.example', online: false },
      { name: 'same', origin: 'https://dns.example' },
      { name: 'copy', origin: 'https://one.example' },
    ],
  }
  const { stamps, nodes, missing } = await deviceStamps(url, cluster, undefined, resolver)
  assert.deepEqual(calls, ['dns.example'])
  assert.deepEqual(missing, [])
  assert.deepEqual(decode(stamps[0].stamp), ['', '', 'dns.example', path])
  assert.deepEqual(
    nodes.map((n) => n.name),
    ['one', 'two', 'home'],
  )
  assert.deepEqual(
    nodes.map((n) => decode(n.stamp)),
    [
      ['', '', 'one.example', path],
      ['', '', 'two.example:8443', path],
      ['', '', 'home.example', path],
    ],
  )
  const pins = await deviceStamps(url, cluster, 'two', resolver)
  assert.deepEqual(calls, ['dns.example', 'two.example'])
  assert.deepEqual(decode(pins.stamps[1].stamp), ['192.0.2.1', '', 'two.example:8443', path])
  assert.deepEqual(decode(pins.stamps[2].stamp), ['[2001:db8::1]', '', 'two.example:8443', path])
})

test('Nur bekannte HTTPS-Knoten erhalten Stamps, Einzelserver behalten ihre bisherige Auswahl', async () => {
  const url = 'https://192.0.2.1/dns-query/key'
  const cluster = {
    role: 'primary',
    name: 'one',
    origin: 'https://[2001:db8::1]:8443',
    peers: [
      undefined,
      'http://dns.example',
      'https://user@dns.example',
      'https://dns.example/a',
      'https://dns.example?x=1',
      'https://dns.example:0',
    ].map((origin, i) => ({ name: 'bad' + i, origin })),
  }
  const { nodes, missing } = await deviceStamps(url, cluster)
  assert.equal(nodes.length, 1)
  assert.deepEqual(decode(nodes[0].stamp), ['[2001:db8::1]', '', '[2001:db8::1]:8443', '/dns-query/key'])
  assert.deepEqual(
    missing,
    cluster.peers.map((p) => p.name),
  )
  for (const value of ['bad1', 'https://other.example', 'unknown'])
    await assert.rejects(deviceStamps(url, cluster, value), /Knoten nicht verfügbar/)
  cluster.role = 'single'
  assert.deepEqual((await deviceStamps(url, cluster)).nodes, [])
  await assert.rejects(deviceStamps(url, cluster, 'one'), /Knoten nicht verfügbar/)
})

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
