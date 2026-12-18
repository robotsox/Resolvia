import { setTimeout as sleep } from 'node:timers/promises'
import { loadEnv } from './src/listeners.mjs'
import { failoverSettings, hetzner, monitor, probeNode } from './src/failover.mjs'

loadEnv()
const config = failoverSettings(process.env)
const api = hetzner(config, process.env.HCLOUD_TOKEN)
const service = monitor(config, api, (address) => probeNode(config, address, process.env.DOH_TOKEN))
console.log('Resolvia DNS-Failover', config.host, config.apply ? 'aktiv' : 'Vorschau')
while (true) {
  try {
    await service.tick()
  } catch (error) {
    console.error('Failover-Prüfung fehlgeschlagen', error.message)
  }
  await sleep(config.interval)
}
