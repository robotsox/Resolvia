import { monitorEventLoopDelay } from 'node:perf_hooks'
import { cpuSampler } from './dns-workers.mjs'

function sample() {
  const values = new Float64Array(4096)
  let count = 0
  return {
    add(value) {
      values[count++ % values.length] = value
    },
    read() {
      const data = values.slice(0, Math.min(count, values.length)).sort()
      const p = (n) => data[Math.ceil(data.length * n) - 1] ?? null
      return { count: data.length, p50: p(0.5), p95: p(0.95), p99: p(0.99) }
    },
  }
}
export function telemetry() {
  const latency = sample(),
    validation = sample(),
    series = []
  let rate = 0,
    peak = 0,
    cpu = 0,
    lag = null,
    last = performance.now(),
    monitor
  const usage = cpuSampler()
  function tick() {
    const time = performance.now()
    const qps = Math.round((rate * 1000) / (time - last))
    last = time
    rate = 0
    peak = Math.max(peak, qps)
    series.push(qps)
    if (series.length > 60) series.shift()
    cpu = usage()
    lag = monitor.count ? monitor.percentile(95) / 1e6 - 10 : null
    monitor.reset()
  }
  let timer
  return {
    start() {
      monitor = monitorEventLoopDelay({ resolution: 10 })
      monitor.enable()
      timer = setInterval(tick, 1000).unref()
    },
    stop() {
      clearInterval(timer)
      monitor?.disable()
    },
    add(ms) {
      rate++
      latency.add(ms)
    },
    validated: validation.add,
    read() {
      return {
        qps: series.at(-1) ?? 0,
        series: [...series],
        peak,
        cpu,
        lag: lag === null ? null : Math.max(0, lag),
        latency: latency.read(),
        validation: validation.read(),
      }
    },
  }
}
