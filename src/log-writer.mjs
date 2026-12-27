import { Worker, parentPort, workerData } from 'node:worker_threads'
import { DatabaseSync } from 'node:sqlite'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { deflateRawSync, inflateRawSync } from 'node:zlib'

export function unpack(data, key, maxOutputLength = 2 * 1024 * 1024) {
  const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
  cipher.setAuthTag(data.subarray(-16))
  const packed = Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()])
  // A batch can include 128 queries with up to 16 escaped list names and an alias each.
  return JSON.parse(inflateRawSync(packed, { maxOutputLength }).toString())
}
export function pack(rows, key) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const data = cipher.update(deflateRawSync(JSON.stringify(rows), { level: 1 }))
  return Buffer.concat([iv, data, cipher.final(), cipher.getAuthTag()])
}
export function writeBatch(insert, key, rows) {
  insert.run(
    rows.at(-1).seq,
    Math.min(...rows.map((r) => r.time)),
    Math.max(...rows.map((r) => r.time)),
    pack(rows, key),
  )
}

if (parentPort && workerData?.job === 'query-writer') {
  const { path, key, state } = workerData
  let db
  let last = process.threadCpuUsage(),
    at = performance.now()
  setInterval(() => {
    const now = performance.now(),
      next = process.threadCpuUsage()
    Atomics.store(
      state,
      1,
      Math.min(100, Math.round((next.user + next.system - last.user - last.system) / ((now - at) * 10))),
    )
    last = next
    at = now
  }, 1000).unref()
  function signal(n) {
    Atomics.store(state, 0, n)
    Atomics.notify(state, 0)
  }
  try {
    db = new DatabaseSync(path, { allowExtension: false })
    db.exec('PRAGMA synchronous=NORMAL; PRAGMA secure_delete=ON; PRAGMA busy_timeout=1000')
    const insert = db.prepare('INSERT OR IGNORE INTO batches VALUES(?,?,?,?)')
    parentPort.on('message', ({ id, rows }) => {
      if (Atomics.load(state, 0) < 0) return
      try {
        if (!rows) {
          db.close()
          parentPort.close()
        } else writeBatch(insert, key, rows)
        signal(id)
      } catch {
        signal(-1)
        parentPort.close()
      }
    })
  } catch {
    signal(-1)
    parentPort.close()
  }
}

// Keep unacknowledged batches until SQLite commits them. A read, purge or
// shutdown is a barrier. Saturation applies backpressure instead of losing rows.
export function logWriter(path, key, insert, warn) {
  const state = new Int32Array(new SharedArrayBuffer(8))
  const queue = new Map()
  let worker,
    id = 0,
    stalls = 0,
    fallback = false
  function reap() {
    const done = Atomics.load(state, 0)
    for (const n of queue.keys()) {
      if (n > done) break
      queue.delete(n)
    }
    return done
  }
  function drain() {
    if (!worker) return
    const deadline = Date.now() + 5000
    let done = reap()
    while (done >= 0 && done < id && Date.now() < deadline) {
      Atomics.wait(state, 0, done, Math.max(1, deadline - Date.now()))
      done = reap()
    }
    if (done === id) return
    fallback = true
    worker.terminate()
    worker = null
    try {
      for (const rows of queue.values()) writeBatch(insert, key, rows)
      queue.clear()
    } catch {
      warn()
    }
  }
  return {
    send(rows) {
      if (!worker && !fallback) {
        try {
          worker = new Worker(new URL('./log-writer.mjs', import.meta.url), {
            workerData: { job: 'query-writer', state, path, key },
            execArgv: [],
          })
          worker.on('error', () => {
            Atomics.store(state, 0, -1)
            Atomics.notify(state, 0)
          })
          worker.unref()
        } catch {
          fallback = true
        }
      }
      if (reap() < 0 || queue.size >= 32) {
        stalls++
        drain()
      }
      if (!worker) return writeBatch(insert, key, rows)
      queue.set(++id, rows)
      worker.postMessage({ id, rows })
    },
    drain,
    status() {
      reap()
      return { queued: queue.size, stalls, fallback, cpu: worker ? Atomics.load(state, 1) : null }
    },
    close() {
      drain()
      if (worker) {
        worker.postMessage({ id: ++id })
        drain()
        worker = null
      }
    },
  }
}
