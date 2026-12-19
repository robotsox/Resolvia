export const interval = 900000
export function bounds(period, now = Date.now()) {
  const end = (Math.floor(now / interval) + 1) * interval
  if ([672, 2880].includes(period)) return { from: end - period * interval, to: end }
  const { from, to } = period ?? {}
  if (
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    from % interval ||
    to % interval ||
    from >= to ||
    to > end ||
    from < Math.floor(now / 86400000) * 86400000 - 90 * 86400000 ||
    to - from > 90 * 86400000
  )
    throw Error('Ungültiger Zeitraum.')
  return { from, to }
}
export function parsePeriod(params, now = Date.now()) {
  const value = params.get('period') ?? '96'
  if (value === 'custom') {
    const from = Number(params.get('from')),
      to = Number(params.get('to'))
    return bounds({ from, to }, now)
  }
  if (params.has('from') || params.has('to')) throw Error('Ungültiger Zeitraum.')
  const n = Number(value)
  return [4, 24, 96].includes(n) ? n : bounds(n, now)
}
// UTC boundaries keep partially selected days and daily totals consistent.
export function grid({ from, to }) {
  const n = (to - from) / interval
  const step = interval * (n <= 96 ? 1 : n <= 672 ? 4 : n <= 2880 ? 24 : 96)
  const rows = []
  for (let t = from; t < to;) {
    const until = Math.min(to, (Math.floor(t / step) + 1) * step)
    rows.push({ time: t, until })
    t = until
  }
  return rows
}
