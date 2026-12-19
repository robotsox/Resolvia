import { createServer as tcp } from 'node:net'
import { createServer as tls } from 'node:tls'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import * as upstream from '../src/upstream.mjs'
import { localReply, frame, makeQuery, parseQuery } from '../src/wire.mjs'

const dir = mkdtempSync(join(tmpdir(), 'resolvia-stream-'))
try {
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-keyout',
      dir + '/key',
      '-out',
      dir + '/cert',
    ],
    { stdio: 'ignore' },
  )
  const ca = readFileSync(dir + '/cert')
  for (const protocol of ['tcp', 'tls']) {
    let connections = 0
    const respond = (socket) => {
      connections++
      let buf = Buffer.alloc(0)
      socket.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk])
        if (buf.length < 2 || buf.length < 2 + buf.readUInt16BE()) return
        const packet = buf.subarray(2)
        socket.write(frame(localReply(packet, parseQuery(packet), 3)))
        buf = Buffer.alloc(0)
      })
    }
    const server =
      protocol === 'tcp' ? tcp(respond) : tls({ key: readFileSync(dir + '/key'), cert: ca }, respond)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const target = protocol + '://127.0.0.1:' + server.address().port
    const transport = upstream.dnsTransport?.(true, ca)
    const exchange = transport?.exchange ?? upstream.forward
    const times = []
    try {
      for (let i = 0; i < 220; i++) {
        const packet = makeQuery(i + '.example.org'),
          q = parseQuery(packet)
        const begin = performance.now()
        const reply = await exchange(target, packet, q, { allowPrivate: true, ca })
        if (i >= 20) times.push(performance.now() - begin)
        assert.equal(reply.code, 3)
        assert.equal(reply.data.readUInt16BE(), q.id)
      }
      times.sort((a, b) => a - b)
      console.log(
        protocol,
        connections,
        'connections for 220 requests, ms p50',
        times[99].toFixed(3),
        'p95',
        times[189].toFixed(3),
      )
    } finally {
      transport?.close()
      server.close()
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
