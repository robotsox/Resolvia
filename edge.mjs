import { loadEnv } from './src/listeners.mjs'
import { startWeb } from './src/http.mjs'
import { router } from './src/router.mjs'
loadEnv()
await startWeb(process.env, router(process.env))
