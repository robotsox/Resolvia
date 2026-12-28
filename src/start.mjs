import { workerCount } from './dns-workers.mjs'
import { hostedApp } from './hosted.mjs'
import { githubUpdates } from './github-updates.mjs'
import { startWeb, webOptions } from './http.mjs'
import { resolver } from './resolver.mjs'
import { protocolManager } from './protocols.mjs'
import { membership, manageCluster } from './cluster-admin.mjs'
import { highAvailability, restoredSettings } from './ha.mjs'
import { failoverAdmin } from './failover-admin.mjs'
import { http3Checks } from './http3-check.mjs'
import { statistics } from './statistics.mjs'
import { widgetKeys } from './widget.mjs'
import { passkeys } from './passkeys.mjs'
import { web } from './web.mjs'

export async function start(env, updates, restart) {
  for (const signal of ['SIGINT', 'SIGTERM']) {
    if (!process.listenerCount(signal)) process.once(signal, () => process.exit(0))
  }
  if (webOptions(env).hosted && !updates.state().docker) {
    const service = await hostedApp(env, updates, createApplication)
    return { http: await startWeb(env, service.handle), servers: [] }
  }
  const service = await createApplication(env, updates, restart)
  const http = await startWeb(env, service.app, () => service.protocols.mode('DoH3') !== 'off')
  return { http, servers: service.servers }
}

export async function createApplication(env, updates, restart) {
  const { hosted, origin, h3 } = webOptions(env)
  const stored = membership(env)
  const dir = env.DATA_DIR || 'data'
  const config = restoredSettings(env, stored)
  const dns = resolver(config, undefined, undefined, dir, {
    workers: workerCount(env, hosted),
    forceWorkers: !!Number(env.DNS_WORKERS),
  })
  dns.startMetrics()
  let failover,
    protocols,
    cancelGithub,
    stats,
    stopped = false
  const timers = [],
    jobs = new Set()
  const active = () => !stopped && !updates.state().pending
  function periodic(fn, delay, run = false) {
    const tick = () => {
      if (!active()) return
      const job = Promise.resolve()
        .then(fn)
        .catch((e) => console.warn(e.message))
        .finally(() => jobs.delete(job))
      jobs.add(job)
    }
    timers.push(setInterval(tick, delay).unref())
    if (run) tick()
  }
  function flush() {
    dns.checkpoint()
    dns.closeQueries()
  }
  async function stop() {
    stopped = true
    for (const timer of timers) clearInterval(timer)
    cancelGithub?.()
    await Promise.allSettled([...jobs])
    stats?.reset()
    await failover?.close()
    await protocols?.close()
    process.off('exit', flush)
    try {
      flush()
    } finally {
      dns.closePool()
    }
  }
  try {
    protocols = protocolManager(env, dns.answer)
    if (stored.replica && config.inheritedModes) await protocols.inherit(config.inheritedModes)
    let cluster
    const observer = () =>
      failoverAdmin({
        cluster: () => cluster,
        dir,
        secret: env.FAILOVER_SECRET,
        dohToken: env.DOH_TOKEN,
        signingKey: () => (cluster.state().managed ? cluster.probeSecret : env.DOH_TOKEN),
      })
    const classic = manageCluster({ ...env, PUBLIC_ORIGIN: origin }, config, dns, stored, {
      protocols,
      version: updates.state().version,
      monitorState: () => failover?.state(),
      canJoin: () => !failover.state().config && !failover.state().loadFailed && !failover.editing,
      onForget: (name) => stats.forget(name),
      onDetach: () => stats.reset(),
      onJoin: () => void stats.publish(),
    })
    failover = observer()
    cluster = await highAvailability({
      env,
      classic,
      config,
      dns,
      protocols,
      observer: () => failover,
      active,
      version: updates.state().version,
      reset: () => stats?.reset(),
    })
    const checks = http3Checks(cluster, protocols, undefined, undefined, {
      canProbe: await import('@currentspace/http3').then(
        (m) => typeof m.connectAsync === 'function',
        () => false,
      ),
      failover: () => failover?.state().config,
    })
    stats = statistics(cluster, dns, config, Date.now, checks)
    const poll = () => !cluster.ha && cluster.sync?.().catch((e) => console.warn(e.message))
    if (cluster.sync && !config.ready) await cluster.sync()

    if (env.DOH_ORIGIN && !new URL(env.DOH_ORIGIN).origin.startsWith('https://'))
      throw Error('DOH_ORIGIN benötigt HTTPS')
    const services = {
      get dohOrigin() {
        return new URL(cluster.dohOrigin).origin
      },
      hosted,
      dohClientMode: ['direct', 'konsoleh'].includes(env.DOH_CLIENT_IP)
        ? env.DOH_CLIENT_IP
        : env.DOH_CLIENT_IP
          ? 'proxy'
          : 'off',
      h3,
      doq: env.DOQ_PORT || null,
      secure: origin.startsWith('https://'),
      dns: env.DNS_PORT || null,
      dot: env.DOT_PORT || null,
    }
    const github = githubUpdates(updates)
    const app = web({
      clientIPMode: env.DOH_CLIENT_IP,
      protocols,
      stats,
      passkeys: passkeys(dir, origin),
      widgets: widgetKeys(dir),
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
    process.once('exit', flush)
    periodic(() => dns.checkpoint(false), 30000)
    periodic(dns.flushQueries, 1000)
    periodic(dns.maintain, 1000)
    periodic(cluster.tick, 1500, true)
    periodic(poll, 30000, true)
    periodic(stats.publish, 20000, true)
    periodic(checks.tick, 10000)
    const refresh = () => {
      if (cluster.ha) {
        if (
          cluster.leader &&
          config.value.lists.some(
            (l) =>
              l.enabled &&
              l.refreshHours !== 0 &&
              Date.now() >= (l.retryAt || l.updated + (l.refreshHours ?? 24) * 3600000),
          )
        )
          return cluster.change('refresh')
        return
      }
      return config.refreshDue(Date.now(), () => active() && !cluster.ha && !cluster.sync && !cluster.joining)
    }
    periodic(refresh, 60000, true)
    cancelGithub = github.schedule()
    return { app, protocols, servers, stop }
  } catch (e) {
    await stop()
    throw e
  }
}
