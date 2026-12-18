import { randomBytes } from 'node:crypto'
import { storage } from './storage.mjs'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from './webauthn.mjs'

const timeout = 120000
export function passkeys(dir, origin, now = Date.now) {
  const store = storage(dir, null, 'passkeys')
  const site = new URL(origin)
  // WebAuthn uses localhost for development even if the server binds to 127.0.0.1.
  if (site.protocol === 'http:' && site.hostname === '127.0.0.1') site.hostname = 'localhost'
  const rpID = site.hostname
  const challenges = new Map()
  let data,
    failed = false
  try {
    data = store.load() ?? { user: randomBytes(32).toString('base64url'), keys: [] }
  } catch {
    failed = true
  }
  const save = (keys) => {
    const next = { user: data.user, keys }
    store.save(next)
    data = next
  }
  function state() {
    return {
      origin: site.origin,
      failed,
      keys: failed
        ? []
        : data.keys.map(({ id, name, created, last, origin }) => ({ id, name, created, last, origin })),
    }
  }
  async function begin(requestOrigin, sid, name, approval) {
    if (failed || requestOrigin !== site.origin) throw Error()
    const register = sid !== undefined && approval === undefined
    if (register && (typeof name !== 'string' || !name.trim() || name.length > 60 || data.keys.length >= 16))
      throw Error()
    const options = register
      ? await generateRegistrationOptions({
          rpName: 'Resolvia',
          rpID,
          userName: 'Admin',
          userID: Buffer.from(data.user, 'base64url'),
          timeout,
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
          excludeCredentials: data.keys.filter((k) => k.origin === site.origin).map(({ id }) => ({ id })),
        })
      : await generateAuthenticationOptions({ rpID, userVerification: 'required', timeout })
    for (const [key, c] of challenges) if (c.until <= now()) challenges.delete(key)
    if (challenges.size >= 128) throw Error()
    challenges.set(options.challenge, { sid, name, approval, until: now() + timeout })
    return options
  }
  async function finish(requestOrigin, { challenge, response }, sid, active = () => true, approval) {
    const c = challenges.get(challenge)
    if (!c || failed || c.sid !== sid || c.approval !== approval || requestOrigin !== site.origin)
      throw Error()
    challenges.delete(challenge)
    if (c.until <= now()) throw Error()
    const opts = {
      response,
      expectedChallenge: challenge,
      expectedOrigin: site.origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    }
    if (sid !== undefined && approval === undefined) {
      const result = await verifyRegistrationResponse(opts)
      if (!result.verified || !active() || data.keys.length >= 16) throw Error()
      const { id, publicKey, counter } = result.registrationInfo.credential
      if (data.keys.some((k) => k.id === id)) throw Error()
      save([
        ...data.keys,
        {
          id,
          publicKey: Buffer.from(publicKey).toString('base64url'),
          counter,
          origin: site.origin,
          name: c.name.trim(),
          created: now(),
          last: 0,
        },
      ])
      return
    }
    const key = data.keys.find((k) => k.id === response.id && k.origin === site.origin)
    if (!key || response.response.userHandle !== data.user) throw Error()
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      ...opts,
      credential: { id: key.id, counter: key.counter, publicKey: Buffer.from(key.publicKey, 'base64url') },
    })
    if (!verified || !active() || !data.keys.includes(key)) throw Error()
    save(
      data.keys.map((k) => (k === key ? { ...k, counter: authenticationInfo.newCounter, last: now() } : k)),
    )
    return key.id
  }
  function remove(id) {
    if (failed || !data.keys.some((k) => k.id === id)) throw Error()
    save(data.keys.filter((k) => k.id !== id))
  }
  return { state, begin, finish, remove }
}
