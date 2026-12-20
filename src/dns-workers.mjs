import { Worker, workerData, parentPort } from 'node:worker_threads'
import { availableParallelism, totalmem } from 'node:os'
import { readFileSync } from 'node:fs'
import { dnsTransport } from './upstream.mjs'
import { parseQuery } from './wire.mjs'
import { dnssecValidator } from './dnssec.mjs'

export function workerCount(env = {}, hosted = false) {
  if (hosted) return 0
  const raw = env.DNS_WORKERS ?? 'auto'
  if (!/^(auto|[0-8])$/.test(raw)) throw Error('DNS_WORKERS muss auto oder 0 bis 8 sein.')
  let cores = availableParallelism()
  try {
    const [quota, period] = readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').trim().split(' ').map(Number)
    if (quota > 0 && period > 0) cores = Math.min(cores, Math.ceil(quota / period))
  } catch {}
  const memory = Math.min(totalmem(), process.constrainedMemory() || Infinity)
  return Math.max(
    0,
    Math.min(cores - 1, Math.floor(memory / 134217728) - 1, raw === 'auto' ? 3 : Number(raw)),
  )
}
export function cpuSampler() {
  let last = process.threadCpuUsage(),
    at = performance.now()
  return () => {
    const now = performance.now(),
      next = process.threadCpuUsage()
    const fraction = (next.user + next.system - last.user - last.system) / Math.max(1, (now - at) * 1000)
    at = now
    last = next
    return Math.min(100, Math.max(0, Math.round(fraction * 100)))
  }
}

if (parentPort && workerData?.job === 'dns') {
  const transport = dnsTransport(workerData.allowPrivate)
  const validator = dnssecValidator(transport.exchange)
  const cpu = cpuSampler()
  setInterval(() => parentPort.postMessage({ cpu: cpu(), metrics: transport.metrics }), 1000).unref()
  parentPort.on('message', async (msg) => {
    if (msg.clear) {
      validator.clear()
      return
    }
    const { id, source, options, result } = msg
    try {
      const packet = Buffer.from(msg.packet),
        q = parseQuery(packet)
      if (result) {
        result.reply.data = Buffer.from(result.reply.data)
        const value = await validator.validateResponse(result, packet, q)
        parentPort.postMessage({ id, value })
      } else {
        const value = await transport.exchange(source, packet, q, options)
        parentPort.postMessage({ id, value })
      }
    } catch (e) {
      parentPort.postMessage({ id, error: e.message, code: e.code })
    }
  })
}

// Only misses are distributed. Policy, cache, in-flight coalescing, health and
// query accounting stay local and consistent across all listeners.
export function dnsWorkers(count, allowPrivate) {
  let seq = 0,
    closed = false,
    failures = 0
  const pool = []
  function start() {
    const worker = new Worker(new URL('./dns-workers.mjs', import.meta.url), {
      workerData: { job: 'dns', allowPrivate },
      execArgv: [],
    })
    const slot = { worker, jobs: new Map(), cpu: 0, completed: 0 }
    pool.push(slot)
    function remove() {
      if (!pool.includes(slot)) return
      pool.splice(pool.indexOf(slot), 1)
      if (!closed) failures++
      for (const job of slot.jobs.values()) job.reject(Error('DNS-Worker beendet'))
      slot.jobs.clear()
    }
    worker
      .on('exit', remove)
      .on('error', remove)
      .on('message', ({ cpu, metrics, id, value, error, code }) => {
        if (cpu !== undefined) {
          Object.assign(slot, { cpu, metrics })
          return
        }
        const job = slot.jobs.get(id)
        if (!job) return
        slot.jobs.delete(id)
        if (!slot.jobs.size) worker.unref()
        slot.completed++
        if (error) return job.reject(Object.assign(Error(error), { code }))
        const reply = value.reply ?? value
        if (reply.data)
          reply.data = Buffer.from(reply.data.buffer, reply.data.byteOffset, reply.data.byteLength)
        job.resolve(value)
      })
      .unref()
    return slot
  }
  function run(msg) {
    if (closed || !count || failures >= 3) return
    let slot = pool.reduce((a, b) => (!a || a.jobs.size > b.jobs.size ? b : a), null)
    if (!slot || (slot.jobs.size >= 2 && pool.length < count)) {
      try {
        slot = start()
      } catch {
        failures++
        return
      }
    }
    if (slot.jobs.size >= 64) return
    return new Promise((resolve, reject) => {
      const id = ++seq
      slot.jobs.set(id, { resolve, reject })
      try {
        slot.worker.ref()
        slot.worker.postMessage({ ...msg, id })
      } catch (e) {
        slot.jobs.delete(id)
        if (!slot.jobs.size) slot.worker.unref()
        reject(e)
      }
    })
  }
  return {
    run,
    clear() {
      for (const s of pool) s.worker.postMessage({ clear: true })
    },
    status: () => ({
      limit: count,
      failures,
      workers: pool.map(({ jobs, cpu, completed, metrics }) => ({
        pending: jobs.size,
        cpu,
        completed,
        metrics,
      })),
    }),
    close() {
      closed = true
      for (const s of pool) void s.worker.terminate()
    },
  }
}
