import { generateKeyPairSync } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
const dir = join(homedir(), '.config', 'resolvia')
mkdirSync(dir, { recursive: true, mode: 0o700 })
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
writeFileSync(join(dir, 'release.key'), privateKey.export({ type: 'pkcs8', format: 'pem' }), {
  mode: 0o600,
  flag: 'wx',
})
console.log(publicKey.export({ type: 'spki', format: 'pem' }))
