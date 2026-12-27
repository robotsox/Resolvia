// Run only against the isolated CI Compose service with a fresh volume.
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { makeQuery } from '../src/wire.mjs'
assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Nur im isolierten CI-Test ausführen')
const origin = 'http://127.0.0.1:3000'
const headers = { origin, 'x-resolvia': '1' }
const call = async (path, body) => {
  const response = await fetch(origin + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers,
    body: JSON.stringify(body),
  })
  assert.equal(response.status, 200, path)
  return response
}
const password = process.env.ADMIN_PASSWORD
headers.cookie = (await call('login', { password })).headers.get('set-cookie').split(';')[0]
const state = async () => (await call('state')).json()
const before = process.argv[2] === 'before'
if (before) {
  // Match existing installations: the root including /tmp is read-only,
  // only the data mount is writable. Never attach the running service's volume.
  const image = execFileSync('docker', ['compose', 'images', '-q', 'resolvia'], { encoding: 'utf8' }).trim()
  const input = execFileSync(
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
      'subjectAltName=DNS:localhost',
      '-keyout',
      '-',
      '-out',
      '-',
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  )
  const fixture = readFileSync(new URL('./quic-fixture.mjs', import.meta.url), 'utf8')
  execFileSync(
    'docker',
    [
      'run',
      '--rm',
      '-i',
      '--read-only',
      '--network',
      'none',
      '--cap-drop',
      'ALL',
      '--tmpfs',
      '/app/data:rw,noexec,nosuid,nodev,size=16m,mode=0700,uid=1000,gid=1000',
      image,
      'node',
      '--input-type=module',
      '-e',
      fixture,
    ],
    { input, timeout: 30000, stdio: ['pipe', 'inherit', 'inherit'] },
  )
  assert.equal((await state()).daily.length, 0)
  await call('settings', { action: 'rules', deny: 'block.test', allow: '' })
  await call('settings', {
    action: 'retention',
    retentionHours: 168,
    clientHours: 72,
    domainHours: 12,
  })
  const query = makeQuery('block.test').toString('base64url')
  const response = await fetch(origin + '/dns-query?dns=' + query, {
    headers: { authorization: 'Bearer ' + process.env.DOH_TOKEN },
  })
  assert.equal(response.status, 200)
  assert.equal(Buffer.from(await response.arrayBuffer()).readUInt16BE(2) & 15, 3)
} else assert.equal(process.argv[2], 'after')
const data = await state()
assert.equal(data.storageError, false)
assert.equal(data.config.clientHours, 72)
assert.equal(
  data.series.reduce((s, v) => s + v.blocked, 0),
  1,
)
assert.equal(
  data.perMinute.reduce((s, v) => s + v.total, 0),
  before ? 1 : 2,
)
assert(data.leaders[0].some(([name, n]) => name === 'Standardzugang' && n === 1))
assert(data.leaders[2].some(([name, n]) => name === 'block.test' && n === 1))
assert.equal(data.log.length, before ? 1 : 2)
assert.equal(data.log.at(-1).domain, 'block.test')
assert.equal((await (await call('queries', {})).json()).rows.at(-1).client, 'Standardzugang')
if (before) {
  await call('settings', { action: 'upstreams', upstreams: ['udp://127.0.0.1:19553'] })
  // Exactly one answer. A second upstream request after restart cannot succeed.
  const fixture = spawn(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'resolvia',
      'node',
      '--input-type=module',
      '-e',
      `
    import {createSocket} from 'node:dgram'
    import {parseQuery,localReply} from './src/wire.mjs'
    const sock=createSocket('udp4')
    setTimeout(()=>process.exit(1),10000).unref()
    sock.once('message',(p,r)=>{
      const data=Buffer.concat([localReply(p,parseQuery(p),0),Buffer.from('c00c000100010000012c000401020304','hex')])
      data.writeUInt16BE(1,6)
      sock.send(data,r.port,r.address,()=>sock.close())
    })
    sock.bind(19553,'127.0.0.1',()=>console.log('ready'))
  `,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
  const done = once(fixture, 'exit')
  await Promise.race([
    once(fixture.stdout, 'data'),
    done.then(() => {
      throw Error('DNS fixture failed')
    }),
  ])
}
const answer = await (await call('test', { name: 'cache.test' })).json()
assert.deepEqual(answer.addresses, ['1.2.3.4'])
assert.equal(answer.event.kind, before ? 'forward' : 'cached')
const [upstream] = (await state()).upstreamTimings
assert.equal(upstream.samples, 1)
assert.equal(upstream.trace.length, 1)
assert.equal(upstream.trace[0][1], upstream.p95)
console.log(process.argv[2], 'restart: cache, upstream timings, statistics and retention verified')
