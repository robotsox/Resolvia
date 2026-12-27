import { totalmem } from 'node:os'
import { getHeapStatistics } from 'node:v8'
import { domain, makeQuery, readName, localReply, inspectReply } from './wire.mjs'

export function capacity(
  bytes = Math.min(totalmem(), process.constrainedMemory() || Infinity, getHeapStatistics().heap_size_limit),
  available = process.availableMemory(),
) {
  // Budget at most 1/16 of the runtime limit and 1/8 of available memory.
  const budget = Math.min(bytes / 16, available / 8)
  return Math.max(256, Math.min(65536, 2 ** Math.floor(Math.log2(budget / 6144))))
}

// Use a bounded protected segment. Repeated one-off misses evict each other
// before displacing frequently requested answers.
export class AnswerCache extends Map {
  cold = new Set()
  hot = new Set()
  // Only scan warm entries at report time. A and AAAA share a domain.
  #preloaded = new Set()
  preloadedDomains(now, wall = Date.now()) {
    const names = new Set()
    for (const key of this.#preloaded) {
      const item = this.get(key)
      if (item.at + item.ttl * 1000 > now && (!item.expires || item.expires > wall)) names.add(item.name)
    }
    return names.size
  }
  delete(key) {
    this.#preloaded.delete(key)
    this.cold.delete(key)
    this.hot.delete(key)
    const removed = super.delete(key)
    if (removed) this.changed?.(key)
    return removed
  }
  clear() {
    this.#preloaded.clear()
    this.cold.clear()
    this.hot.clear()
    super.clear()
    this.resetChanges?.()
  }
  set(key, value) {
    if (value.preloaded) this.#preloaded.add(key)
    else this.#preloaded.delete(key)
    super.set(key, value)
    this.changed?.(key)
    if (!this.hot.has(key)) this.cold.add(key)
    return this
  }
  touch(key, item, limit) {
    super.delete(key)
    super.set(key, item)
    if (item.hits < 2 || item.negative) {
      this.cold.delete(key)
      this.cold.add(key)
      return
    }
    if ((item.hits & 7) !== 0 && this.hot.has(key)) return
    this.cold.delete(key)
    this.hot.delete(key)
    this.hot.add(key)
    this.balance(limit)
  }
  balance(limit) {
    while (this.hot.size > Math.floor(limit * 0.75)) {
      const key = this.hot.values().next().value
      this.hot.delete(key)
      this.cold.add(key)
    }
  }
  evict(limit) {
    this.balance(limit)
    this.delete(this.cold.values().next().value ?? this.hot.values().next().value)
  }
}

// Fold ASCII in the wire labels only. The full header (except ID), profile,
// question type, EDNS flags and payload size remain part of the key.
export function cacheKey(packet, q, prefix = '') {
  if (!q.cacheable) return null
  let body = packet
  for (let i = 12; i < q.end - 5; i++) {
    const byte = packet[i]
    if (byte >= 65 && byte <= 90) {
      if (body === packet) body = Buffer.from(packet)
      body[i] = byte + 32
    }
  }
  return prefix + body.toString('base64', 2)
}
export function echoQuestion(data, packet, q) {
  data.writeUInt16BE(q.id)
  packet.copy(data, 12, 12, q.end - 4)
  return data
}

// Only reuse a CNAME at the original owner. Never promote glue or addresses
// for another name. Re-encode without pointers into the original packet.
export function aliasEntry(packet, q, reply, prefix) {
  if (
    ![1, 28].includes(q.type) ||
    q.flags !== 256 ||
    packet.length !== q.end ||
    q.edns ||
    reply.signed ||
    reply.dnssec ||
    !reply.aliases.length ||
    !reply.ttl
  )
    return
  const p = reply.data
  const owner = readName(p, q.end)
  if (owner.name !== q.name || p.readUInt16BE(owner.end) !== 5 || p.readUInt16BE(owner.end + 2) !== 1) return
  const start = owner.end + 10
  const alias = readName(p, start)
  if (
    alias.end !== start + p.readUInt16BE(start - 2) ||
    !alias.name ||
    domain(alias.name) !== alias.name ||
    alias.name.includes('\\')
  )
    return
  const target = makeQuery(alias.name).subarray(12, -4)
  const request = Buffer.from(packet)
  request.writeUInt16BE(5, q.end - 4)
  const question = { ...q, type: 5, label: 'CNAME' }
  const rr = Buffer.from('c00c00050001000000000000', 'hex')
  rr.writeUInt32BE(reply.ttl, 6)
  rr.writeUInt16BE(target.length, 10)
  const data = Buffer.concat([localReply(request, question, 0), rr, target])
  data.writeUInt16BE(1, 6)
  return [cacheKey(request, question, prefix), { ...inspectReply(data, question), data }]
}
