import { makeQuery, parseQuery, status } from './wire.mjs'

export const strategies = ['priority', 'latency', 'roundRobin', 'parallel']
export function hedgeDelay(samples) {
  if (samples.length < 8) return 100
  const sorted = samples.map((s) => s.ms).sort((a, b) => a - b)
  return Math.max(12, Math.min(100, Math.ceil(sorted[Math.ceil(sorted.length * 0.95) - 1] * 1.25)))
}
export function upstreamPool(settings, exchange, { retryMs = 5000, hedgeMs } = {}) {
  const health = new Map()
  let cursor = 0,
    testing = false,
    sequence = 0
  let duplicates = 0,
    allowance = 4
  function state(source) {
    if (!health.has(source)) health.set(source, { active: 0, failures: 0, seq: 0, samples: [] })
    return health.get(source)
  }
  // Keep the measurements separate from live request counts and retry timers.
  function retained(s, from, to) {
    const keep = (t) => t >= from && t < to
    const sample = s.sample && keep(s.sample.checked) ? s.sample : undefined
    if (sample === s.sample && s.samples.every((row) => keep(row.time))) return s
    const samples = s.samples.filter((row) => keep(row.time))
    let average, jitter
    for (const { ms } of samples) {
      jitter = (jitter ?? 0) * 0.8 + Math.abs(ms - (average ?? ms)) * 0.2
      average = average === undefined ? ms : 0.8 * average + 0.2 * ms
    }
    return { sample, samples, average, jitter, failureRate: undefined }
  }
  function clearMeasurements(from = 0) {
    for (const s of health.values()) Object.assign(s, retained(s, 0, from))
  }
  function pruneMeasurements() {
    const cutoff = Date.now() - (settings.value.retentionHours ?? 24) * 3600000
    for (const [server, s] of health) {
      if (!settings.value.upstreams.includes(server)) {
        clearTimeout(s.timer)
        health.delete(server)
        continue
      }
      const current = retained(s, cutoff, Infinity)
      if (current !== s) Object.assign(s, current)
    }
  }
  function measurements(before = Infinity) {
    pruneMeasurements()
    if (settings.value.logging === false) return []
    const rows = []
    for (const [server, s] of health) {
      const { samples, sample, average, jitter, failureRate } = retained(s, 0, before)
      if (sample || samples.length) rows.push({ server, samples, sample, average, jitter, failureRate })
    }
    return rows
  }
  function restore(rows) {
    if (settings.value.logging === false) return
    for (const { server, samples, sample, average, jitter, failureRate } of rows) {
      if (!settings.value.upstreams.includes(server)) continue
      Object.assign(state(server), { samples: samples.slice(-50), sample, average, jitter, failureRate })
    }
    pruneMeasurements()
  }
  function timings(since = 0, until = Infinity) {
    const servers = settings.value.upstreams
    pruneMeasurements()
    return servers.map((server) => {
      const { sample, average, retryAt, samples } = state(server)
      // Preserve completion order for the time axis, sort a copy for percentiles.
      const window = samples.filter((s) => s.time >= since && s.time < until).sort((a, b) => a.time - b.time)
      const sorted = window.map((s) => s.ms).sort((a, b) => a - b)
      const last = window.at(-1)
      const n = sorted.length
      return {
        server,
        dnssecActive: settings.value.dnssec === true,
        ...(sample?.checked >= since && sample.checked < until
          ? sample
          : last && { checked: last.time, ms: last.ms, result: last.result, transport: last.transport }),
        trace: window.map((s) => [s.time, s.ms]),
        average,
        failureRate: state(server).failureRate ?? 0,
        jitter: state(server).jitter ?? 0,
        fallback: settings.value.fallbacks?.includes(server) ?? false,
        retryAt: until > Date.now() ? retryAt : 0,
        samples: n,
        ...(n && {
          median: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
          p95: sorted[Math.ceil(n * 0.95) - 1],
        }),
      }
    })
  }
  function check(source) {
    const packet = makeQuery('example.org')
    return measured(source, packet, parseQuery(packet), true)
  }
  function pause(source, s) {
    if (s.timer) return
    const delay = Math.min(30000, retryMs * 2 ** Math.min(s.failures++, 3))
    s.retryAt = Date.now() + delay
    s.timer = setTimeout(() => {
      s.timer = null
      if (settings.value.upstreams.includes(source)) void check(source).catch(() => {})
      else health.delete(source)
    }, delay)
    s.timer.unref()
  }
  async function measured(source, packet, q, test = false) {
    const s = state(source),
      seq = ++sequence,
      started = performance.now()
    let result = 'Keine Antwort',
      transport,
      received = false,
      success = false
    s.active++
    try {
      const answer = await exchange(source, packet, q, { allowPrivate: settings.allowPrivate })
      transport = answer.transport
      received = true
      result = status(answer.code)
      success = test ? answer.code === 0 && answer.addresses.length > 0 : [0, 3].includes(answer.code)
      if (test && answer.code === 0 && !answer.addresses.length) result = 'Keine A-Antwort'
      return answer
    } catch (error) {
      if (['AbortError', 'TimeoutError'].includes(error.name) || error.message === 'Zeitüberschreitung')
        result = 'Zeitüberschreitung'
      else if (
        /^(HTTP\/[23] (?:\d{3}|ohne Antwort)|Unerwartete HTTPS-Antwort \(\d{3}\))$/.test(error.message)
      )
        result = error.message
      else if (/CERT|TLS|UNABLE_TO_VERIFY/.test(error.code)) result = 'TLS-Prüfung fehlgeschlagen'
      else if (['ENOTFOUND', 'EAI_AGAIN'].includes(error.code)) result = 'Hostname nicht aufgelöst'
      else if (error.code === 'ECONNREFUSED') result = 'Verbindung abgelehnt'
      throw error
    } finally {
      s.active--
      const ms = Math.round((performance.now() - started) * 10) / 10
      if (success) {
        s.samples.push({ time: Date.now(), ms, result, transport })
        if (s.samples.length > 50) s.samples.shift()
      }
      if (seq > s.seq && settings.value.upstreams.includes(source) && health.get(source) === s) {
        s.failureRate = (s.failureRate ?? 0) * 0.8 + (success ? 0 : 0.2)
        if (success) s.jitter = (s.jitter ?? 0) * 0.8 + Math.abs(ms - (s.average ?? ms)) * 0.2
        s.seq = seq
        s.sample = { result, ms, transport, checked: Date.now(), test }
        if (success) {
          s.average = s.average === undefined ? ms : 0.8 * s.average + 0.2 * ms
          clearTimeout(s.timer)
          s.timer = null
          s.retryAt = null
          s.failures = 0
        } else if (!received || test || s.retryAt) pause(source, s)
        // A SERVFAIL or REFUSED can be specific to the queried domain.
      }
    }
  }
  async function benchmark() {
    if (testing) throw Error('Eine Messung läuft bereits.')
    testing = true
    try {
      await Promise.allSettled(settings.value.upstreams.map(check))
      return timings()
    } finally {
      testing = false
    }
  }
  function score(s) {
    return s.average === undefined ? -1 : s.average + (s.jitter ?? 0) + (s.failureRate ?? 0) * 500
  }
  async function request(packet, q, selected) {
    allowance = Math.min(8, allowance + 0.05)
    const reserve = settings.value.fallbacks ?? []
    const primary = selected?.length
      ? selected
      : reserve.length
        ? settings.value.upstreams.filter((u) => !reserve.includes(u))
        : settings.value.upstreams
    const result = await attempt(packet, q, primary)
    if (!reserve.length || (result && [0, 3].includes(result.reply.code))) return result
    const backup = await attempt(packet, q, reserve)
    return backup ? { ...backup, fallback: true } : result
  }
  function attempt(packet, q, servers) {
    const mode = settings.value.strategy ?? 'priority'
    if (servers.length === 1) {
      const source = servers[0],
        s = state(source)
      if (s.retryAt || s.active >= 128) return Promise.resolve(null)
      return measured(source, packet, q).then(
        (reply) => ({ source, reply }),
        () => null,
      )
    }
    let targets = servers.filter((url) => !state(url).retryAt && state(url).active < 128)
    if (!targets.length) return Promise.resolve(null)
    if (mode === 'latency') targets.sort((a, b) => score(state(a)) - score(state(b)))
    if (mode === 'roundRobin') {
      const position = cursor++ % targets.length
      targets = targets.slice(position).concat(targets.slice(0, position))
    }
    return new Promise((resolve) => {
      let running = 0,
        done = false,
        timer,
        speculative = false,
        failed = null
      function complete(result) {
        if (done) return
        done = true
        clearTimeout(timer)
        resolve(result)
      }
      function next() {
        if (done) return
        clearTimeout(timer)
        while (targets.length) {
          const source = targets.shift(),
            s = state(source)
          if (s.retryAt || s.active >= 128 || !settings.value.upstreams.includes(source)) continue
          running++
          measured(source, packet, q)
            .then(
              (reply) => {
                if ([0, 3].includes(reply.code)) complete({ source, reply })
                else failed = { source, reply }
              },
              () => {},
            )
            .finally(() => {
              running--
              if (!done) next()
            })
          if (mode !== 'parallel') {
            if (targets.length && mode === 'latency') {
              if (!speculative)
                timer = setTimeout(
                  () => {
                    if (done || allowance < 1 || speculative) return
                    allowance--
                    duplicates++
                    speculative = true
                    next()
                  },
                  hedgeMs ?? hedgeDelay(s.samples),
                )
            } else if (targets.length) timer = setTimeout(next, hedgeMs ?? 100)
            break
          }
        }
        if (!running && !targets.length) complete(failed)
      }
      next()
    })
  }
  function closePool() {
    for (const entry of health.values()) clearTimeout(entry.timer)
    health.clear()
  }
  return {
    timings,
    benchmark,
    request,
    closePool,
    measurements,
    restore,
    clearMeasurements,
    hedges: () => duplicates,
  }
}
