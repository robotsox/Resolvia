import { createCipheriv, createDecipheriv, randomBytes, createHmac, timingSafeEqual } from 'node:crypto'
import { gzipSync, gunzipSync } from 'node:zlib'
import { httpsData } from './upstream.mjs'
import { snapshotLimit } from './blocklists.mjs'

const derive = (secret, key) =>
  createHmac('sha256', secret)
    .update('resolvia-ha-v1/' + key)
    .digest()
export const credential = (secret, node) => derive(secret, 'stats/' + node).toString('base64url')
export const authorized = (token, bearer) => {
  const expected = Buffer.from('Bearer ' + token),
    actual = Buffer.from(bearer)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}
function seal(secret, object) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', derive(secret, 'message'), iv)
  const data = Buffer.from(JSON.stringify(object))
  if (data.length > snapshotLimit) throw Error('Cluster-Konfiguration zu groß.')
  const encrypted = Buffer.concat([cipher.update(gzipSync(data, { level: 1 })), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64')
}
function open(secret, body) {
  const data = Buffer.from(body, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', derive(secret, 'message'), data.subarray(0, 12))
  cipher.setAuthTag(data.subarray(12, 28))
  return JSON.parse(
    gunzipSync(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]), {
      maxOutputLength: snapshotLimit,
    }),
  )
}
// Separate the short-lived bootstrap channel (existing pair secret) from
// the membership-specific channel. Bind replies to a single request.
export function mesh({ local, key, dispatch, allowPrivate, download = httpsData }) {
  const recent = new Map()
  async function send(peer, message, setup = false) {
    const from = local(),
      to = peer.name,
      secret = key(setup, to, true)
    if (!secret) throw Error('Kein Clusterzugang')
    const nonce = randomBytes(24).toString('base64url')
    const target = new URL('/cluster/v1/quorum', peer.origin)
    target.searchParams.set('from', from)
    if (setup) target.searchParams.set('setup', '1')
    const { data } = await download(target, {
      allowPrivate,
      timeout: message.value ? 60000 : (message.timeout ?? 2200),
      token: derive(secret, 'auth').toString('base64url'),
      limit: 65536,
      json: seal(secret, { from, to, nonce, at: Date.now(), message }),
    })
    const result = open(secret, JSON.parse(data))
    if (result.reply !== nonce) throw Error('Ungültige Quorumsantwort.')
    return result.data
  }
  async function receive(url, authorization, read) {
    const from = url.searchParams.get('from'),
      setup = url.searchParams.get('setup') === '1'
    const secret = key(setup, from, false)
    if (!secret || !authorized(derive(secret, 'auth').toString('base64url'), authorization)) throw Error()
    const request = open(secret, JSON.parse(await read(snapshotLimit * 2)))
    const { to, nonce, at, message } = request
    const now = Date.now()
    for (const [id, end] of recent) if (end <= now) recent.delete(id)
    if (
      request.from !== from ||
      to !== local() ||
      !Number.isFinite(at) ||
      Math.abs(at - now) > 90000 ||
      recent.has(nonce) ||
      recent.size >= 20000 ||
      secret !== key(setup, from, false)
    )
      throw Error()
    recent.set(nonce, now + 180000)
    return seal(secret, { reply: nonce, data: await dispatch(from, message, setup) })
  }
  return { send, receive }
}
