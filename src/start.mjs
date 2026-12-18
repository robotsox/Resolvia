import { githubUpdates } from './github-updates.mjs'
import { startWeb, webOptions } from './http.mjs'
import { settings } from './settings.mjs'
import { resolver } from './resolver.mjs'
import { protocolManager } from './protocols.mjs'
import { membership, manageCluster } from './cluster-admin.mjs'
import { failoverAdmin } from './failover-admin.mjs'
import { statistics } from './statistics.mjs'
import { passkeys } from './passkeys.mjs'
import { web } from './web.mjs'

export async function start(env, updates, restart) {
  const { hosted, origin, h3 } = webOptions(env)
  const stored = membership(env)
  const dir = env.DATA_DIR || 'data'
  const config = settings(dir, env.ALLOW_PRIVATE_UPSTREAMS === '1', undefined, stored.replica)
  const dns = resolver(config, undefined, undefined, dir)
  setInterval(dns.checkpoint, 30000).unref()
  setInterval(dns.flushQueries, 1000).unref()
  process.once('exit', () => {
    dns.checkpoint()
    dns.closeQueries()
  })
  for (const signal of ['SIGINT', 'SIGTERM']) {
    if (!process.listenerCount(signal)) process.once(signal, () => process.exit(0))
  }
  const observer = () =>
    failoverAdmin({
      dir,
      secret: env.FAILOVER_SECRET,
      dohToken: env.DOH_TOKEN,
      signingKey: () => (cluster.state().managed ? cluster.probeSecret : env.DOH_TOKEN),
    })
  let failover
  const cluster = manageCluster({ ...env, PUBLIC_ORIGIN: origin }, config, dns, stored, {
    canJoin: () => !failover.state().config && !failover.state().loadFailed && !failover.editing,
    onForget: (name) => stats.forget(name),
    onDetach: (replica) => {
      stats.reset()
      if (replica) failover = observer()
    },
    onJoin: () => {
      failover.close()
      failover = null
      void stats.publish()
    },
  })
  failover = stored.replica ? null : observer()
  const stats = statistics(cluster, dns, config)
  const poll = () => cluster.sync?.().catch((e) => console.warn(e.message))
  if (cluster.sync && !config.ready) await cluster.sync()
  else void poll()
  setInterval(poll, 30000).unref()
  if (env.DOH_ORIGIN && !new URL(env.DOH_ORIGIN).origin.startsWith('https://'))
    throw Error('DOH_ORIGIN benötigt HTTPS')
  const services = {
    get dohOrigin() {
      return new URL(cluster.dohOrigin).origin
    },
    hosted,
    h3,
    doq: env.DOQ_PORT || null,
    secure: origin.startsWith('https://'),
    dns: env.DNS_PORT || null,
    dot: env.DOT_PORT || null,
  }
  setInterval(stats.publish, 20000).unref()
  void stats.publish()
  const protocols = protocolManager(env, dns.answer)
  const github = githubUpdates(updates)
  const app = web({
    protocols,
    stats,
    passkeys: passkeys(dir, origin),
    failover: { state: () => failover?.state(), update: (input) => failover.update(input) },
    cluster,
    settings: config,
    dns,
    origin,
    password: env.ADMIN_PASSWORD,
    token: env.DOH_TOKEN,
    services,
    updates: github,
    restart,
  })
  const servers = await protocols.start()
  const http = await startWeb(env, app, () => protocols.mode('DoH3') !== 'off')
  const refresh = () => {
    if (!cluster.sync && !cluster.joining) void config.refreshDue()
  }
  setInterval(refresh, 3600000).unref()
  refresh()
  github.schedule()
  return { http, servers }
}
