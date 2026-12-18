// Run only against the isolated CI Compose service with a fresh volume.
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
if (process.argv[2] === 'before') {
  assert.equal((await state()).daily.length, 0)
  await call('settings', { action: 'rules', deny: 'block.test', allow: '' })
  await call('settings', {
    action: 'retention',
    retentionHours: 168,
    clientHours: 72,
    domainHours: 12,
    password,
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
  1,
)
assert.deepEqual(data.leaders[0], [['Standardzugang', 1]])
assert.deepEqual(data.leaders[2], [['block.test', 1]])
assert.equal(data.log.length, 1)
assert.equal(data.log[0].domain, 'block.test')
assert.equal((await (await call('queries', {})).json()).rows[0].client, 'Standardzugang')
console.log(process.argv[2], 'restart: statistics and retention verified')
