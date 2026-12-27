import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
// Files are local to each node and excluded from cluster configuration snapshots.
export function storage(dir, secret, name = 'failover', keyName = name) {
  const file = join(dir, name + '.enc')
  const keyFile = join(dir, keyName + '.key')
  function key() {
    if (secret) {
      if (!/^[a-f\d]{64}$/i.test(secret))
        throw Error('Der Speicherschlüssel muss aus 64 Hex-Zeichen bestehen.')
      return Buffer.from(secret, 'hex')
    }
    if (!existsSync(keyFile) && !existsSync(file) && !existsSync(join(dir, keyName + '.enc')))
      writeFileSync(keyFile, randomBytes(32), { mode: 0o600, flag: 'wx', flush: true })
    return readFileSync(keyFile)
  }
  return {
    load(temporary = false) {
      const path = temporary === true ? file + '.tmp' : file
      if (!existsSync(path)) return null
      const data = readFileSync(path)
      const cipher = createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12))
      cipher.setAuthTag(data.subarray(12, 28))
      return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString())
    },
    save(value) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key(), iv)
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()])
      const tmp = file + '.tmp'
      writeFileSync(tmp, Buffer.concat([iv, cipher.getAuthTag(), encrypted]), { mode: 0o600, flush: true })
      renameSync(tmp, file)
    },
    remove() {
      if (existsSync(file)) unlinkSync(file)
    },
  }
}
