import { isIP } from 'node:net'
import { setImmediate } from 'node:timers/promises'
import { StringDecoder } from 'node:string_decoder'
import { pipeline } from 'node:stream/promises'
import { createGunzip } from 'node:zlib'
import { domain } from './wire.mjs'
import { endpoint } from './upstream.mjs'

const MiB = 1024 * 1024
export const listLimits = { sources: 16, mib: 64, entries: 2_000_000, storedMiB: 124 }
// Leave room for rules, devices, access hashes and list metadata in a cluster snapshot.
export const snapshotLimit = (listLimits.storedMiB + 4) * MiB
const legacy = 'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/domains/pro.txt'
export function listURL(value) {
  const url = endpoint(value, true)
  if (url.href === legacy) url.pathname = '/gh/hagezi/dns-blocklists@latest/wildcard/pro-onlydomains.txt'
  return url
}

function parseLine(line, values, strict) {
  const comment = line.indexOf('#')
  line = (comment < 0 ? line : line.slice(0, comment)).trim()
  if (!line || line.startsWith('!')) return
  const parts = line.split(/\s+/)
  const hosts = parts.length > 1 && isIP(parts[0])
  if (!hosts && parts.length !== 1) {
    if (strict) throw Error('Bitte eine Domain pro Zeile angeben.')
    return
  }
  for (const word of hosts ? parts.slice(1) : parts) {
    const candidate = word.replace(/^\|\|([^\^]+)\^$/, '$1').replace(/^\*\./, '')
    // Threat feeds include literal DNS labels that IDNA rejects as URL hostnames.
    const literal =
      !strict && candidate.length <= 253 && /^(?:[a-zA-Z0-9_-]{1,63}\.)+[a-zA-Z0-9_-]{1,63}$/.test(candidate)
    const name = literal ? candidate.toLowerCase() : domain(candidate)
    if (!name || isIP(name) || !name.includes('.') || name.endsWith('.localhost')) {
      if (strict) throw Error('Ungültige Domain: ' + word.slice(0, 80))
      continue
    }
    values.add(name)
  }
}
export function parseList(text, strict = false) {
  const values = new Set()
  for (const line of text.split('\n')) parseLine(line, values, strict)
  return [...values]
}
export function storedBytes(entries) {
  // Normalized DNS names are ASCII without quotes or backslashes.
  let bytes = 2
  for (const entry of entries) bytes += entry.length + 3
  return bytes
}

export async function downloadList(download, url, remaining, availableBytes) {
  const limit = listLimits.mib * MiB
  const sizeError = () =>
    Error('Blockliste größer als ' + listLimits.mib + ' MiB. Bitte eine kleinere Variante wählen.')
  const values = new Set()
  function line(text) {
    if (text.length > 65536) throw Error('Blockliste enthält eine überlange Zeile.')
    parseLine(text, values, false)
    if (values.size > remaining)
      throw Error(
        'Maximal ' +
          listLimits.entries.toLocaleString('de-DE') +
          ' Einträge insgesamt. Für diese Liste sind noch ' +
          remaining.toLocaleString('de-DE') +
          ' verfügbar.',
      )
  }
  function full() {
    return Error(
      'Alle gespeicherten Listen zusammen dürfen höchstens ' + listLimits.storedMiB + ' MiB belegen.',
    )
  }
  async function* bounded(source) {
    let size = 0
    for await (const chunk of source) {
      if ((size += chunk.length) > limit) throw sizeError()
      yield chunk
    }
  }
  async function parse(source) {
    const decoder = new StringDecoder('utf8')
    let carry = '',
      first = true,
      last = performance.now()
    for await (const buf of bounded(source)) {
      for (let pos = 0; pos < buf.length; pos += 32768) {
        let text = decoder.write(buf.subarray(pos, pos + 32768))
        if (first) {
          text = text.trimStart()
          if (!text) continue
          if (text.startsWith('<')) throw Error('HTML statt einer Blockliste erhalten.')
          first = false
        }
        const lines = (carry + text).split('\n')
        carry = lines.pop()
        if (carry.length > 65536) throw Error('Blockliste enthält eine überlange Zeile.')
        for (const row of lines) line(row)
        if (performance.now() - last >= 5) {
          await setImmediate()
          last = performance.now()
        }
      }
    }
    line(carry + decoder.end())
  }
  async function consume(res) {
    const encoding = res.headers['content-encoding']?.toLowerCase() || 'identity'
    const gzip = encoding === 'gzip' || (encoding === 'identity' && url.pathname.endsWith('.gz'))
    if (Number(res.headers['content-length']) > limit) {
      res.destroy()
      throw sizeError()
    }
    if (!gzip && encoding !== 'identity') {
      res.destroy()
      throw Error('Nicht unterstützte Komprimierung der Blockliste.')
    }
    if (gzip) await pipeline(res, bounded, createGunzip(), parse)
    else await pipeline(res, parse)
  }
  const reply = await download(url, { limit, timeout: 90000, consume })
  if (reply?.data) await parse([reply.data])
  if (!values.size) throw Error('Keine gültigen Domains gefunden.')
  const entries = [...values]
  values.clear()
  const bytes = storedBytes(entries)
  if (bytes > availableBytes) throw full()
  return { entries, bytes }
}
