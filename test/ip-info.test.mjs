import test from 'node:test'
import assert from 'node:assert/strict'
import { ipInfo } from '../src/ip-info.mjs'

test('Für private, reservierte und ungültige Adressen bleibt die Auskunft lokal', async () => {
  let calls = 0
  const deny = () => {
    calls++
    throw Error()
  }
  for (const ip of ['10.0.0.1', '::ffff:127.0.0.1', '::1', 'fd00::1', 'fe80::a', '192.0.2.1', '2001:db8::1'])
    assert.equal((await ipInfo(ip, deny)).public, false)
  for (const ip of ['https://example.org', 'fd00::1%lo', '::1:foo', null, {}])
    await assert.rejects(ipInfo(ip, deny), /Ungültig/)
  assert.equal(calls, 0)
})
test('RIPEstat erhält nur das gekürzte Netz. Die Auskunft trennt Routing und Registrierung', async () => {
  for (const [ip, network] of [
    ['::ffff:1.1.1.1', '1.1.1.0/24'],
    ['2606:4700:4700::1111', '2606:4700:4700::/48'],
    ['2606::abcd:1', '2606::/48'],
    ['2606:1:2:3:4:5:6:7', '2606:1:2::/48'],
  ]) {
    const urls = []
    const info = await ipInfo(ip, async (url, opts) => {
      urls.push([url.origin, url.searchParams.get('resource'), opts.redirect])
      const data = url.pathname.includes('prefix-overview')
        ? { announced: true, asns: [{ asn: 123, holder: 'Beispiel' }] }
        : { rirs: [{ country: 'AT', rir: 'RIPE NCC' }] }
      return Response.json({ status: 'ok', data })
    })
    assert.deepEqual(urls, Array(2).fill(['https://stat.ripe.net', network, 'error']))
    assert.equal(info.country, 'AT')
    assert.deepEqual(info.operators, [{ asn: 123, name: 'Beispiel' }])
    assert.equal(info.incomplete, false)
  }
})
test('Ausfälle und mehrdeutige Netze liefern keine erfundenen Angaben', async () => {
  const info = await ipInfo('1.1.1.1', async (url) =>
    url.pathname.includes('prefix-overview')
      ? new Response('err', { status: 503 })
      : Response.json({ status: 'ok', data: { rirs: [{ country: 'DE' }, { country: 'AT' }] } }),
  )
  assert.equal(info.incomplete, true)
  assert.equal(info.country, '')
  assert.deepEqual(info.operators, [])
})
