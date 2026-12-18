import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { failoverAdmin } from '../src/failover-admin.mjs'

const input = {
  action: 'save',
  automatic: true,
  zone: 'example.org',
  host: 'dns.example.org',
  addresses: '1.1.1.1,8.8.8.8',
  mode: 'preview',
  token: 'fake-hetzner-token-for-tests',
  failures: 1,
  successes: 1,
}
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'resolvia-admin-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const changes = []
  const records = [{ value: '8.8.8.8' }]
  const provider = (config, token) => ({
    verifyZone: async () => {
      if (token !== input.token) throw Error('Hetzner API HTTP 401')
    },
    read: async () => ({ records: [...records] }),
    async change(type, op, items) {
      changes.push(op)
      if (op === 'add_records') records.push(...items)
      else
        for (const i of items)
          records.splice(
            records.findIndex((r) => r.value === i.value),
            1,
          )
    },
  })
  const probe = async (_, ip) => {
    if (ip === '8.8.8.8') throw Error('internal secret error')
  }
  function make(options = {}) {
    const service = failoverAdmin({
      dir,
      dohToken: 'a'.repeat(48),
      provider,
      probe,
      log: () => {},
      ...options,
    })
    t.after(service.close)
    return service
  }
  return { make, changes, dir }
}
async function settle(service) {
  for (let i = 0; i < 100; i++) {
    const s = service.state()
    if (s.last && !s.busy) return s
    await sleep(5)
  }
  throw Error('Prüfung nicht abgeschlossen')
}
test('Admin-Vorschau zeigt DNS und Verfügbarkeit, ohne Token offenzulegen oder zu schreiben', async (t) => {
  const { make, changes, dir } = fixture(t)
  const service = make()
  await service.update(input)
  const status = await settle(service)
  assert.deepEqual(
    status.nodes.map((n) => [n.active, n.published, n.planned]),
    [
      [true, false, 'Hinzufügen'],
      [false, true, 'Entfernen'],
    ],
  )
  assert.equal(changes.length, 0)
  assert(!JSON.stringify(status).includes(input.token))
  assert(!JSON.stringify(status).includes('internal secret'))
  assert(!readFileSync(join(dir, 'failover.enc')).includes(input.token))
  assert.equal(statSync(join(dir, 'failover.key')).mode & 0o777, 0o600)
  await assert.rejects(service.update({ ...input, token: 'invalid-token-replacement' }), /verweigert/)
  assert.equal(service.state().config.host, input.host)
  service.close()
  const restored = make()
  await restored.update({ ...input, token: '', mode: 'off' })
  assert(restored.state().hasToken)
  assert.equal(restored.state().next, 0)
  await restored.update({ action: 'check' })
  await settle(restored)
  assert.equal(changes.length, 0)
  await restored.update({ action: 'reset' })
  assert(!existsSync(join(dir, 'failover.enc')))
  assert(!restored.state().config)
})
test('Automatik erfordert Bestätigung, gleicht DNS ab und prüft Zieladressen', async (t) => {
  const { make, changes } = fixture(t)
  const service = make()
  await assert.rejects(service.update({ ...input, addresses: '127.0.0.1,1.1.1.1' }), /öffentliche/)
  await assert.rejects(service.update({ ...input, mode: 'active' }), /bestätigen/)
  await service.update({ ...input, mode: 'active', confirmed: true })
  const status = await settle(service)
  assert.equal(status.error, '')
  assert.deepEqual(changes, ['add_records', 'remove_records'])
  assert.deepEqual(
    status.nodes.map((n) => [n.published, n.planned]),
    [
      [true, ''],
      [false, ''],
    ],
  )
})
test('Externer Schlüssel, gesperrte Daten und Wechsel des Prüfziels', async (t) => {
  const { make } = fixture(t)
  const a = make({ secret: 'ab'.repeat(32) })
  const probeKey = 'device-key-for-the-resolvia-test-1234'
  await a.update({ ...input, automatic: false, probeKey, mode: 'off' })
  assert(!JSON.stringify(a.state()).includes(probeKey))
  await assert.rejects(a.update({ ...input, automatic: false, host: 'dns2.example.org' }), /erneut/)
  a.close()
  const b = make({ secret: 'cd'.repeat(32) })
  assert(b.state().loadFailed)
  await assert.rejects(b.update(input), /wiederherstellen/)
})
