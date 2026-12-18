import { fork } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { loadEnv } from './src/listeners.mjs'
import { container, root, updater } from './src/release.mjs'
import { httpsData, endpoint } from './src/upstream.mjs'

loadEnv()
const hosted = process.env.KONSOLEH === '1'
const docker = container()
const dir = join(root, '.resolvia-updates')
const pending = join(dir, 'pending.resolvia')
if (!hosted && !docker && process.argv[2] !== '--worker') {
  // Keep the launcher separate from the replaceable application, including on startup failure.
  let child,
    stopping = false
  function run() {
    const trial = existsSync(pending)
    let ready = false
    child = fork(fileURLToPath(import.meta.url), ['--worker'])
    const timer = trial ? setTimeout(() => child.kill('SIGKILL'), 60000) : null
    child.on('message', (message) => {
      if (message === 'ready') {
        ready = true
        clearTimeout(timer)
      }
    })
    child.once('exit', (code, signal) => {
      clearTimeout(timer)
      if (stopping) return
      if (trial && !ready) {
        rmSync(pending, { force: true })
        writeFileSync(join(dir, 'failed'), '1')
        console.error('Update konnte nicht starten. Vorherige Version wird geladen.')
        return run()
      }
      if (code === 75 && existsSync(pending)) return run()
      process.exitCode = code ?? (signal ? 1 : 0)
    })
  }
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      stopping = true
      child.kill(signal)
    })
  run()
} else {
  const updates = updater({
    dir,
    docker,
    hosted,
    feed: process.env.UPDATE_URL,
    fetchPackage: async (url, limit) =>
      (await httpsData(endpoint(url, true), { timeout: 25000, limit })).data,
  })
  if (!hosted && !docker) {
    process.once('disconnect', () => process.exit(0))
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(0))
  }
  await updates.boot(async (base) => {
    const { start } = await import(pathToFileURL(join(base, 'src/start.mjs')))
    await start(process.env, updates, () => process.exit(75))
  })
  if (!hosted && !docker) process.send?.('ready')
}
