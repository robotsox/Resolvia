// Fixed local workload, no upstream network or production data.
import { settings } from '../src/settings.mjs'
import { resolver } from '../src/resolver.mjs'
import { inspectReply, makeQuery, localReply } from '../src/wire.mjs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const directory = mkdtempSync(join(tmpdir(), 'resolvia-benchmark-'))
const cfg = settings()
await cfg.update({ action: 'rules', allow: '', deny: 'ads.example' })
await cfg.update({
  action: 'rewrite',
  name: 'nas.home.arpa',
  value: '192.168.50.5',
  type: 'A',
  ttl: 120,
  enabled: true,
  networks: 'private',
})
const rr = Buffer.from('c00c000100010000003c000401020304', 'hex')
const dns = resolver(
  cfg,
  async (_, packet, q) => {
    const data = Buffer.concat([localReply(packet, q, 0), rr])
    data.writeUInt16BE(1, 6)
    return { data, ...inspectReply(data, q) }
  },
  undefined,
  process.argv.includes('--disk') ? directory : undefined,
)
const clients = Array.from({ length: 64 }, (_, i) => '192.168.50.' + (i + 1))
async function measure(kind, names) {
  const packets = names.map((name) => makeQuery(name))
  const n = 30000
  const results = []
  for (let run = 0; run < 8; run++) {
    const begin = performance.now()
    for (let i = 0; i < n; i++) {
      const packet = packets[i % packets.length]
      packet.writeUInt16BE(i)
      const { data, event } = await dns.answer(packet, 'UDP', clients[i % 64])
      if (i >= packets.length) assert.equal(event.kind, kind)
      assert.equal(data.readUInt16BE(), i)
    }
    if (run) results.push(Math.round((n * 1000) / (performance.now() - begin)))
  }
  console.log(kind, results.sort((a, b) => a - b)[3], 'queries/s')
}
try {
  await measure(
    'cached',
    Array.from({ length: 256 }, (_, i) => 'www.' + i + '.example.org'),
  )
  await measure('blocked', ['pixel.ads.example'])
  await measure('rewritten', ['nas.home.arpa'])
  await cfg.update({ action: 'cacheLimit', cacheLimit: 0 })
  await measure(
    'forward',
    Array.from({ length: 256 }, (_, i) => 'www.' + i + '.example.net'),
  )
  assert(!dns.snapshot().storageError)
} finally {
  dns.closePool()
  dns.closeQueries()
  rmSync(directory, { recursive: true, force: true })
}
