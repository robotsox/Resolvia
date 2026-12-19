import { createHash, randomUUID, verify } from 'node:crypto'
const source = 'https://raw.githubusercontent.com/robotsox/Resolvia/updates/'
const publicKey = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAtn3JUzr/xKn5VPB+oMiF1JOu5d5aMU4aBLlXDVXak1w=
-----END PUBLIC KEY-----`
const versionNumber = (version) => {
  if (typeof version !== 'string' || !/^(?:0|[1-9]\d{0,3})(?:\.(?:0|[1-9]\d{0,3})){2}$/.test(version))
    throw Error('Ungültige Versionsnummer.')
  return version.split('.').reduce((n, x) => n * 10000 + Number(x), 0)
}
async function download(name, limit) {
  // The branch manifest changes in place. Keep immutable package URLs stable.
  const url = new URL(source + name)
  if (name === 'latest.json') url.searchParams.set('check', randomUUID())
  const res = await fetch(url, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
    headers: { 'user-agent': 'Resolvia-Updater' },
  })
  if (!res.ok || !res.body || Number(res.headers.get('content-length')) > limit) {
    await res.body?.cancel()
    throw Error('GitHub-Download fehlgeschlagen.')
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of res.body) {
    bytes += chunk.length
    if (bytes > limit) throw Error('Update zu groß.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
export function githubUpdates(loader, get = download, key = publicKey) {
  let checked = 0,
    busy = false,
    error = '',
    ready = null,
    latest = ''
  function state() {
    const { version, docker, hosted, pending, failed } = loader.state()
    return {
      version,
      docker,
      hosted,
      pending,
      failed,
      checked,
      busy,
      error,
      latest,
      newer: !!latest && versionNumber(latest) > versionNumber(version),
      available: ready?.info ?? null,
    }
  }
  async function check() {
    const { version, docker, pending } = loader.state()
    if (busy || pending) return
    busy = true
    try {
      const meta = JSON.parse(await get('latest.json', 4096))
      const signed = Buffer.from(JSON.stringify(['Resolvia', meta.version, meta.sha256]))
      if (
        !/^[a-f0-9]{64}$/.test(meta.sha256) ||
        !verify(null, signed, key, Buffer.from(meta.signature, 'base64'))
      )
        throw Error()
      const next = versionNumber(meta.version)
      if (next < versionNumber(version) || (latest && next < versionNumber(latest))) {
        error =
          'GitHub meldet einen älteren Stand (' + meta.version + '). Bitte die Prüfung später wiederholen.'
        return
      }
      if (next === versionNumber(version)) {
        latest = meta.version
      } else if (docker) {
        latest = meta.version
      } else if (ready?.info.hash !== meta.sha256) {
        if (ready && next <= versionNumber(ready.info.version)) throw Error()
        const bytes = await get('Resolvia-' + meta.version + '.resolvia', 4194304)
        if (createHash('sha256').update(bytes).digest('hex') !== meta.sha256) throw Error()
        // The original, immutable launcher verifies signature, runtime and file paths.
        const info = await loader.action({ action: 'check', file: bytes.toString('base64') })
        if (info.version !== meta.version || info.hash !== meta.sha256) throw Error()
        ready = { info, bytes }
        latest = info.version
      }
      error = ''
    } catch (e) {
      error = e.message?.includes('Basisinstallation')
        ? 'Vollständiges Update der Basisinstallation erforderlich.'
        : 'GitHub oder die Signaturprüfung ist fehlgeschlagen. Die installierte Version bleibt aktiv.'
    } finally {
      checked = Date.now()
      busy = false
    }
  }
  async function action(input) {
    if (loader.state().docker) throw Error('Container über das Image aktualisieren.')
    if (busy) throw Error('Updateprüfung läuft bereits.')
    if (input.action === 'check' && Object.keys(input).length === 1) {
      await check()
      return state()
    }
    if (
      input.action !== 'install' ||
      !ready ||
      input.hash !== ready.info.hash ||
      Object.hasOwn(input, 'file')
    )
      throw Error('Update erneut prüfen.')
    busy = true
    try {
      // Revalidate immediately before activation, including after the launcher's ten-minute staging window.
      const info = await loader.action({ action: 'check', file: ready.bytes.toString('base64') })
      if (info.hash !== input.hash || info.version !== ready.info.version)
        throw Error('Update erneut prüfen.')
      const result = await loader.action({ action: 'install', hash: input.hash })
      return loader.state().hosted ? { restart: true } : result
    } finally {
      busy = false
    }
  }
  function schedule() {
    const initial = setTimeout(() => {
      if (!checked) void check()
    }, 5000).unref()
    const periodic = setInterval(check, 6 * 3600000).unref()
    return () => {
      clearTimeout(initial)
      clearInterval(periodic)
    }
  }
  return { state, action, schedule, check }
}
