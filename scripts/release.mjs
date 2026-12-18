import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { sign } from 'node:crypto'
import { root, runtimeHash, unpack, sha } from '../src/release.mjs'
const version = JSON.parse(readFileSync(join(root, 'package.json'))).version
const files = {}
for (const folder of ['src', 'public']) {
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    if (!entry.isFile() || entry.name === 'release.mjs' || entry.name.startsWith('.')) continue
    files[folder + '/' + entry.name] = readFileSync(join(root, folder, entry.name), 'base64')
  }
}
const data = Buffer.from(JSON.stringify({ product: 'Resolvia', version, runtime: runtimeHash(), files }))
const key = readFileSync(join(homedir(), '.config', 'resolvia', 'release.key'))
const bytes = Buffer.concat([sign(null, data, key), data])
unpack(bytes, '0.0.0')
const file = 'Resolvia-' + version + '.resolvia'
writeFileSync(file, bytes, { flag: 'wx' })
const hash = sha(bytes)
const signature = sign(null, Buffer.from(JSON.stringify(['Resolvia', version, hash])), key).toString('base64')
writeFileSync('latest.json', JSON.stringify({ version, sha256: hash, signature }) + '\n', { flag: 'wx' })
console.log(file, hash)
