import { createHash, verify } from 'node:crypto'
import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../', import.meta.url))
const pkg = JSON.parse(readFileSync(join(root, 'package.json')))
const publicKey = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAtn3JUzr/xKn5VPB+oMiF1JOu5d5aMU4aBLlXDVXak1w=
-----END PUBLIC KEY-----`
export const maxSize = 4 * 1024 * 1024
export const sha = (data) => createHash('sha256').update(data).digest('hex')
export function container(env = process.env) {
  return (
    env.RESOLVIA_CONTAINER === '1' ||
    !!env.container ||
    existsSync('/.dockerenv') ||
    existsSync('/run/.containerenv')
  )
}
export function runtimeHash(base = root) {
  const lock = JSON.parse(readFileSync(join(base, 'package-lock.json')))
  delete lock.packages[''].version
  return sha(
    JSON.stringify(lock.packages) +
      sha(readFileSync(join(base, 'server.mjs'))) +
      sha(readFileSync(join(base, 'src/release.mjs'))),
  )
}
const versionNumber = (v) => {
  if (typeof v !== 'string' || !/^(?:0|[1-9]\d{0,3})(?:\.(?:0|[1-9]\d{0,3})){2}$/.test(v))
    throw Error('Ungültige Versionsnummer.')
  return v.split('.').reduce((n, x) => n * 10000 + Number(x), 0)
}
export function unpack(bytes, current, key = publicKey) {
  if (
    bytes.length > maxSize ||
    bytes.length <= 64 ||
    !verify(null, bytes.subarray(64), key, bytes.subarray(0, 64))
  )
    throw Error('Signatur des Updatepakets ungültig.')
  const payload = JSON.parse(bytes.subarray(64))
  if (payload.product !== 'Resolvia' || payload.runtime !== runtimeHash())
    throw Error('Dieses Paket benötigt ein vollständiges Update der Basisinstallation.')
  if (versionNumber(payload.version) <= versionNumber(current))
    throw Error('Das Paket enthält keine neuere Version.')
  const files = Object.entries(payload.files)
  if (
    files.length > 128 ||
    !Object.hasOwn(payload.files, 'src/start.mjs') ||
    !Object.hasOwn(payload.files, 'public/index.html') ||
    !files.every(
      ([path, b]) =>
        /^(src\/[a-z\d-]+\.mjs|public\/[\w-]+\.(?:html|css|js|svg|woff2|txt))$/i.test(path) &&
        typeof b === 'string',
    )
  )
    throw Error('Ungültiger Dateiinhalt.')
  return payload
}
export function updater({
  dir = join(root, '.resolvia-updates'),
  docker = container(),
  hosted = false,
  feed,
  fetchPackage,
  key = publicKey,
} = {}) {
  const pending = join(dir, 'pending.resolvia'),
    current = join(dir, 'current.resolvia')
  let version = pkg.version,
    stage,
    busy = false,
    restarting = false,
    failed = false
  const state = () => ({ version, docker, hosted, feed: !!feed && !docker, pending: restarting, failed })
  async function boot(start) {
    let temp
    if (!docker && existsSync(current)) {
      const bytes = readFileSync(current)
      if (!verify(null, bytes.subarray(64), key, bytes.subarray(0, 64)))
        throw Error('Gespeichertes Update beschädigt.')
      if (versionNumber(JSON.parse(bytes.subarray(64)).version) > versionNumber(version))
        version = unpack(bytes, version, key).version
    }
    const test = !docker && existsSync(pending)
    let selected = root
    try {
      if (!docker && (test || version !== pkg.version)) {
        const release = test
          ? unpack(readFileSync(pending), version, key)
          : unpack(readFileSync(current), pkg.version, key)
        version = release.version
        temp = mkdtempSync(join(dir, 'run-'))
        process.once('exit', () => rmSync(temp, { force: true, recursive: true }))
        for (const sub of ['src', 'public']) mkdirSync(join(temp, sub))
        for (const [path, b] of Object.entries(release.files))
          writeFileSync(join(temp, path), Buffer.from(b, 'base64'), { flag: 'wx' })
        selected = temp
      }
      failed = !docker && existsSync(join(dir, 'failed'))
      await start(selected)
      if (test) {
        renameSync(pending, current)
        rmSync(join(dir, 'failed'), { force: true })
        failed = false
      }
    } catch (error) {
      if (test) {
        rmSync(pending, { force: true })
        writeFileSync(join(dir, 'failed'), '1')
      }
      throw error
    }
  }
  async function action(input) {
    if (docker) throw Error('Container über das Image aktualisieren.')
    if (busy || restarting) throw Error('Update läuft bereits.')
    busy = true
    try {
      if (input.action === 'check') {
        stage = null
        const bytes =
          typeof input.file === 'string'
            ? Buffer.from(input.file, 'base64')
            : feed
              ? await fetchPackage(feed, maxSize)
              : null
        if (!bytes) throw Error('Signiertes Paket auswählen.')
        const next = unpack(bytes, version, key)
        stage = { bytes, hash: sha(bytes), until: Date.now() + 600000 }
        return { hash: stage.hash, version: next.version }
      }
      if (input.action !== 'install' || !stage || stage.hash !== input.hash || stage.until < Date.now())
        throw Error('Update erneut prüfen.')
      unpack(stage.bytes, version, key)
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeFileSync(pending + '.tmp', stage.bytes, { mode: 0o600 })
      renameSync(pending + '.tmp', pending)
      restarting = true
      stage = null
      return { restart: !hosted }
    } finally {
      busy = false
    }
  }
  return { state, action, boot }
}
