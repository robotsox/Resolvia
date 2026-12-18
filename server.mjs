import { startWeb, webOptions } from './src/http.mjs'
import { settings } from './src/settings.mjs'
import { resolver } from './src/resolver.mjs'
import { listeners, loadEnv } from './src/listeners.mjs'
import { cluster as makeCluster } from './src/cluster.mjs'
import { failoverAdmin } from './src/failover-admin.mjs'
import { web } from './src/web.mjs'

loadEnv()
const env = process.env
const { hosted, origin, h3 } = webOptions(env)
const config = settings(
  env.DATA_DIR || 'data',
  env.ALLOW_PRIVATE_UPSTREAMS === '1',
  undefined,
  !!env.CLUSTER_PRIMARY,
)
const dns = resolver(config)
const cluster = makeCluster(env, config, dns)
if (cluster.sync) {
  const poll = () => cluster.sync().catch((e) => console.warn(e.message))
  if (!config.ready) await cluster.sync()
  else void poll()
  setInterval(poll, 30000).unref()
}
const dohOrigin = env.DOH_ORIGIN ? new URL(env.DOH_ORIGIN).origin : origin
if (env.DOH_ORIGIN && !dohOrigin.startsWith('https://')) throw Error('DOH_ORIGIN benötigt HTTPS')
const services = {
  dohOrigin,
  hosted,
  h3,
  doq: env.DOQ_PORT || null,
  secure: origin.startsWith('https://'),
  dns: env.DNS_PORT || null,
  dot: env.DOT_PORT || null,
}
const failover = cluster.sync
  ? null
  : failoverAdmin({
      dir: env.DATA_DIR || 'data',
      secret: env.FAILOVER_SECRET,
      dohToken: env.DOH_TOKEN,
    })
const app = web({
  failover,
  cluster,
  settings: config,
  dns,
  origin,
  password: env.ADMIN_PASSWORD,
  token: env.DOH_TOKEN,
  services,
})
await startWeb(env, app)
await listeners(env, dns.answer)
if (!cluster.sync) {
  setInterval(() => config.refreshDue(), 3600000).unref()
  void config.refreshDue()
}
