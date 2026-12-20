import { createSocket } from 'node:dgram'
import { randomInt } from 'node:crypto'
import { parseQuery } from './wire.mjs'

// A connected socket accepts only its peer. One outstanding request per
// socket, no ID reuse during its lifetime, bounded rotation of source ports.
export function udpPool(metrics) {
  const sockets = new Set()
  let closed = false
  function drop(entry) {
    if (!sockets.delete(entry)) return
    clearTimeout(entry.timer)
    entry.socket.close()
  }
  function query(target, port, body, signal, q) {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted()
      if (closed) return reject(Error('UDP-Pool geschlossen'))
      const key = target.address + '|' + port,
        id = body.readUInt16BE()
      const idle = []
      for (const e of sockets) if (!e.busy && e.key === key && !e.used.has(id)) idle.push(e)
      // Even serial clients spread traffic over independent OS-assigned ports.
      let entry =
        idle.length >= 8 || (idle.length && sockets.size >= 32) ? idle[randomInt(idle.length)] : undefined
      if (entry) metrics.udp.reused++
      else {
        metrics.udp.opened++
        const socket = createSocket(target.family === 6 ? 'udp6' : 'udp4')
        entry = { key, socket, used: new Set(), created: Date.now() }
        sockets.add(entry)
        const current = entry
        socket.on('error', (err) => (current.busy ? current.busy(err) : drop(current)))
      }
      const { socket, used } = entry
      const fresh = !used.size
      used.add(id)
      clearTimeout(entry.timer)
      entry.busy = finish
      function receive(data) {
        if (data.length < 12 || data.readUInt16BE() !== id || !(data[2] & 128)) return
        if (data.length < q.end || !data.subarray(12, q.end).equals(body.subarray(12, q.end))) {
          try {
            const answer = Buffer.from(data.subarray(0, q.end))
            answer.writeUInt16BE(0, 2)
            answer.fill(0, 6, 12)
            const other = parseQuery(answer)
            if (other.name !== q.name || other.type !== q.type) return
          } catch {
            return
          }
        }
        finish(null, data)
      }
      function abort() {
        finish(Error('Zeitüberschreitung'))
      }
      function finish(err, data) {
        if (entry.busy !== finish) return
        entry.busy = null
        socket.off('message', receive)
        signal.removeEventListener('abort', abort)
        if (err || closed || sockets.size > 32 || used.size >= 64 || Date.now() - entry.created >= 15000)
          drop(entry)
        else {
          socket.unref()
          entry.timer = setTimeout(() => drop(entry), 5000).unref()
        }
        if (err) reject(err)
        else resolve(data)
      }
      function send() {
        if (entry.busy === finish)
          socket.send(body, (err) => {
            if (err) finish(err)
          })
      }
      signal.addEventListener('abort', abort, { once: true })
      socket.ref().on('message', receive)
      try {
        if (fresh) socket.connect(port, target.address, send)
        else send()
      } catch (err) {
        finish(err)
      }
    })
  }
  return {
    query,
    close() {
      closed = true
      for (const e of sockets)
        if (e.busy) e.busy(Error('UDP-Pool geschlossen'))
        else drop(e)
    },
  }
}
