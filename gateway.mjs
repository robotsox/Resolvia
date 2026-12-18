import { listeners, loadEnv } from './src/listeners.mjs'
import { forward, endpoint } from './src/upstream.mjs'
import { resolver } from './src/resolver.mjs'

loadEnv()
const env = process.env
if (!env.DNS_PORT && !env.DOT_PORT && !env.DOQ_PORT) throw Error('DNS_PORT, DOT_PORT oder DOQ_PORT setzen')
if (!env.DOH_URL?.split(',').every((url) => endpoint(url).protocol === 'https:') || !env.DOH_TOKEN)
  throw Error('DOH_URL und DOH_TOKEN prüfen')
const settings = {
  value: { cache: false, upstreams: env.DOH_URL.split(',') },
  blocked: () => false,
  blockReason: () => undefined,
  rewrite: () => undefined,
}
const dns = resolver(settings, (source, packet, q) =>
  forward(source, packet, q, { token: env.DOH_TOKEN, timeout: 16000 }),
)
await listeners(env, dns.answer)
console.log('Resolvia-Gateway aktiv')
