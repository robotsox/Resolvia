import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync, writeFileSync, lstatSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { sourceAddress, publicIP } from './public-ip.mjs'

export const relayHeader = 'x-resolvia-relay'

// Only the dedicated frontend creates this key. It never needs access to
// the resolver's data directory, device tokens or cluster credentials.
function relayKey(origin, create, home) {
  const name = createHash('sha256').update(origin).digest('hex').slice(0, 24)
  const file = join(home, '.resolvia-relay-' + name + '.key')
  if (create) {
    try {
      writeFileSync(file, randomBytes(32), { flag: 'wx', mode: 0o600 })
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
    }
  }
  const stat = lstatSync(file)
  if (
    !stat.isFile() ||
    stat.size !== 32 ||
    stat.mode & 0o077 ||
    (process.getuid && stat.uid !== process.getuid())
  )
    throw Error('Ungültiger Schlüssel für die IP-Weitergabe.')
  return readFileSync(file)
}

function mac(key, proof, method, path, body) {
  return createHmac('sha256', key)
    .update(JSON.stringify(['Resolvia-DoH-IP-v1', proof, method, path]))
    .update(body)
    .digest()
}

export function relaySigner(origin, home = homedir()) {
  const key = relayKey(origin, true, home)
  return (ip, method, path, body) => {
    const proof = [Date.now(), randomBytes(12).toString('base64url'), ip || '-'].join(';')
    return proof + ';' + mac(key, proof, method, path, body).toString('base64url')
  }
}

export function relayVerifier(origin, home = homedir()) {
  let key,
    retry = 0
  const used = new Map()
  return (value, method, path, body) => {
    if (typeof value !== 'string' || value.length > 128) return
    const parts = value.split(';')
    if (parts.length !== 4) return
    const [time, nonce, ip, signature] = parts
    const now = Date.now()
    if (
      !/^\d{13}$/.test(time) ||
      Math.abs(now - Number(time)) > 15000 ||
      !/^[\w-]{16}$/.test(nonce) ||
      !/^[\w-]{43}$/.test(signature) ||
      used.has(nonce)
    )
      return
    if (!key) {
      if (now < retry) return
      try {
        key = relayKey(origin, false, home)
      } catch {
        retry = now + 1000
        return
      }
    }
    const expected = mac(key, parts.slice(0, 3).join(';'), method, path, body)
    if (!timingSafeEqual(expected, Buffer.from(signature, 'base64url'))) return
    for (const [id, until] of used) {
      if (until >= now) break
      used.delete(id)
    }
    if (used.size >= 32768) return
    used.set(nonce, now + 30000)
    const address = sourceAddress(ip)
    return { ip: address && publicIP(address) ? address : undefined }
  }
}
