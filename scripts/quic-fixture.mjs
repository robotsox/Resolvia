// Run via node --input-type=module -e from the application root.
// The ephemeral localhost certificate and key arrive only on stdin.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { http3 } from './src/quic.mjs'
import { checkHttp3, http3Checks } from './src/http3-check.mjs'
import { parseQuery, localReply } from './src/wire.mjs'

const pem = readFileSync(0, 'utf8')
const key = Buffer.from(pem.match(/-----BEGIN PRIVATE KEY-----[^]+?-----END PRIVATE KEY-----/)[0])
const cert = Buffer.from(pem.match(/-----BEGIN CERTIFICATE-----[^]+?-----END CERTIFICATE-----/)[0])
const target = async () => ({ address: '127.0.0.1', family: 4 })
const checks = http3Checks({}, { mode: () => 'private' })
const permit = checks.send().permit
const server = await http3({ key, cert }, async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const packet = Buffer.concat(chunks)
  const marker = checks.redeem(req.headers.authorization.slice('Bearer h3check.'.length), packet, 'DoH3')
  assert(marker)
  const reply = localReply(packet, parseQuery(packet), 0)
  reply.writeUInt16BE(1, 6)
  res.setHeader('content-type', 'application/dns-message')
  res.setHeader('x-resolvia-http3', marker)
  res.end(Buffer.concat([reply, Buffer.from('c00c000100010000003c0004c0000201', 'hex')]))
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
try {
  const fallback = join(process.env.DATA_DIR, '.quic-tmp')
  assert.equal(tmpdir(), fallback)
  assert.equal(statSync(fallback).mode & 0o777, 0o700)
  const origin = 'https://localhost:' + server.address().port
  const result = await checkHttp3({ origin, id: permit.id }, target, cert)
  assert.equal(result.status, 'native', result.code || result.status)
  assert.equal(result.proof, permit.proof)
  console.log('HTTP/3: private temporary directory, TLS and authenticated DoH successfully verified')
} finally {
  server.close()
}
