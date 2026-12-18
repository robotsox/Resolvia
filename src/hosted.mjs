import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// The launcher is part of the base installation, never of the signed overlay.
async function newLoader() {
  const local = new URL('./release.mjs', import.meta.url)
  const base = existsSync(local) ? local : new URL('../../../src/release.mjs', import.meta.url)
  const { updater } = await import(base)
  return updater({ hosted: true, docker: false })
}

// konsoleH owns the HTTP socket. Keep it open across signed application upgrades.
export async function hostedApp(env, loader, create, makeLoader = newLoader) {
  let current,
    switching,
    drained,
    active = 0
  async function handle(req, res) {
    if (switching || !current) {
      res.writeHead(503, { 'Retry-After': '2', 'Cache-Control': 'no-store' })
      res.end('Resolvia startet neu.')
      return
    }
    active++
    try {
      await current.app(req, res)
    } finally {
      if (--active === 0) drained?.()
    }
  }
  async function boot() {
    const next = await makeLoader()
    let candidate
    try {
      await next.boot(async (base) => {
        const { createApplication } = await import(pathToFileURL(join(base, 'src/start.mjs')))
        candidate = await createApplication(env, next, restart)
      })
      current = candidate
    } catch (error) {
      await candidate?.stop()
      throw error
    }
  }
  async function replace() {
    if (active)
      await new Promise((resolve) => {
        drained = resolve
      })
    drained = undefined
    await current.stop()
    current = null
    try {
      await boot()
    } catch {
      // The launcher removes a failed trial before loading the last signed version.
      console.warn('Update konnte nicht starten. Vorherige Version wird geladen.')
      await boot()
    }
  }
  function restart() {
    switching ??= replace()
      .catch((e) => {
        console.error('Resolvia in konsoleH neu starten.', e.message)
      })
      .finally(() => {
        switching = null
      })
    return switching
  }
  current = await create(env, loader, restart)
  return { handle, restart, stop: () => current?.stop() }
}
