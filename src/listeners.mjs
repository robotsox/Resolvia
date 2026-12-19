import { createSocket } from 'node:dgram'
import { createServer, isIP, BlockList } from 'node:net'
import { createServer as createTLS } from 'node:tls'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { doq } from './quic.mjs'
import { frame } from './wire.mjs'

export function loadEnv() {
  try {
    process.loadEnvFile()
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}
export function port(s) {
  if (!/^\d+$/.test(s) || +s < 1 || +s > 65535) throw Error('Ungültiger Port')
  return +s
}
export function certificates(env) {
  return { key: readFileSync(env.TLS_KEY), cert: readFileSync(env.TLS_CERT), minVersion: 'TLSv1.2' }
}
export function access(ranges = '127.0.0.1/32,::1/128') {
  const acl = new BlockList()
  for (const range of ranges.split(',')) {
    const [address, bits] = range.trim().split('/')
    const family = isIP(address)
    if (!family || (bits !== undefined && (!/^\d+$/.test(bits) || Number(bits) === 0)))
      throw Error('Ungültiges Clientnetz')
    acl.addSubnet(address, Number(bits ?? (family === 6 ? 128 : 32)), family === 6 ? 'ipv6' : 'ipv4')
  }
  return (address) => acl.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')
}

export async function listeners(env, answer, { only, accept } = {}) {
  const host = env.DNS_HOST || '127.0.0.1'
  if (!isIP(host)) throw Error('DNS_HOST muss eine IP-Adresse sein')
  const allow = access(env.DNS_CLIENTS)
  const permit = (kind, address) => (accept ? accept(kind, address) : allow(address))
  const enabled = (kind) => !only || only === kind
  const services = []
  function handle(socket, tls) {
    if (!permit(tls ? 'DoT' : 'TCP', socket.remoteAddress)) return socket.destroy()
    socket.setTimeout(30000, () => socket.destroy())
    socket.on('error', () => socket.destroy())
    let buffer = Buffer.alloc(0),
      pending = 0
    socket.on('data', (chunk) => {
      buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk
      while (buffer.length >= 2) {
        const size = buffer.readUInt16BE()
        if (size < 12 || pending >= 64 || socket.writableLength > 262144) return socket.destroy()
        if (buffer.length < size + 2) break
        const packet = buffer.subarray(2, 2 + size)
        buffer = buffer.subarray(2 + size)
        pending++
        answer(packet, tls ? 'DoT' : 'TCP', socket.remoteAddress)
          .then(({ data }) => {
            if (!socket.destroyed) socket.write(frame(data))
          })
          .catch(() => socket.destroy())
          .finally(() => pending--)
      }
    })
  }
  async function bind(server, number) {
    const clients = new Set()
    server.on('connection', (client) => {
      clients.add(client)
      client.once('close', () => clients.delete(client))
    })
    server.disconnectClients = () => {
      for (const client of clients) client.destroy()
    }
    server.maxConnections = 128
    server.listen(port(number), host)
    await once(server, 'listening')
    services.push(server)
  }
  try {
    if (env.DNS_PORT && enabled('UDP')) {
      const udp = createSocket(isIP(host) === 6 ? 'udp6' : 'udp4')
      udp.on('message', (packet, remote) => {
        if (!permit('UDP', remote.address)) return
        answer(packet, 'UDP', remote.address)
          .then(({ data }) => udp.send(data, remote.port, remote.address, () => {}))
          .catch(() => {})
      })
      udp.bind(port(env.DNS_PORT), host)
      await once(udp, 'listening')
      udp.on('error', (e) => console.error('UDP', e.code))
      services.push(udp)
    }
    if (env.DNS_PORT && enabled('TCP')) {
      await bind(
        createServer((socket) => handle(socket, false)),
        env.DNS_PORT,
      )
    }
    if (env.DOT_PORT && enabled('DoT'))
      await bind(
        createTLS({ ...certificates(env), ALPNProtocols: ['dot'], handshakeTimeout: 8000 }, (socket) =>
          handle(socket, true),
        ),
        env.DOT_PORT,
      )
    if (env.DOQ_PORT && enabled('DoQ'))
      services.push(
        await doq(certificates(env), port(env.DOQ_PORT), host, (addr) => permit('DoQ', addr), answer),
      )
    return services
  } catch (error) {
    for (const service of services) service.close()
    throw error
  }
}
