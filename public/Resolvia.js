// Variables used by Scriptable.
// icon-color: deep-blue; icon-glyph: layer-group;
// Resolvia · Im Editor einmal starten. Optionaler Widget-Parameter: Knotenname.
const preset = '' // Die Kopierfunktion im Portal setzt hier die Serveradresse ein.
const account = 'resolvia.widget.' + Script.name()
const ink = '#F6FAFF',
  muted = '#AABFD6',
  cyan = '#52DEFF',
  violet = '#B79AFF'
const mint = '#4DE6BC',
  coral = '#FF8895',
  amber = '#FFCA76'
const color = (hex, opacity = 1) => new Color(hex, opacity)
const pct = (n) => (n == null ? '–' : String(n).replace('.', ',') + ' %')
const clock = (t) => {
  const d = new Date(t)
  return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':')
}
function count(n) {
  if (n >= 1000000000) return (n / 1e9).toFixed(1).replace('.', ',') + ' Mrd.'
  if (n >= 1000000) return (n / 1e6).toFixed(2).replace('.', ',') + ' Mio.'
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

function draw(d, family) {
  const small = family === 'small',
    large = family === 'large'
  const w = small ? 158 : 338,
    h = large ? 354 : 158
  const ctx = new DrawContext()
  ctx.size = new Size(w, h)
  ctx.opaque = false
  ctx.respectScreenScale = true
  function text(value, x, y, width, size, tint = ink, bold = false, right = false) {
    ctx.setTextColor(color(tint))
    ctx.setFont(bold ? Font.boldRoundedSystemFont(size) : Font.mediumRoundedSystemFont(size))
    if (right) ctx.setTextAlignedRight()
    else ctx.setTextAlignedLeft()
    ctx.drawTextInRect(String(value), new Rect(x, y, width, size * 1.35))
  }
  function dot(x, y, r, tint, alpha = 1) {
    ctx.setFillColor(color(tint, alpha))
    ctx.fillEllipse(new Rect(x - r, y - r, 2 * r, 2 * r))
  }
  function path(points, tint, width, alpha = 1) {
    const p = new Path()
    p.move(new Point(...points[0]))
    for (const pt of points.slice(1)) p.addLine(new Point(...pt))
    if (!width) p.closeSubpath()
    ctx.addPath(p)
    if (width) {
      ctx.setStrokeColor(color(tint, alpha))
      ctx.setLineWidth(width)
      ctx.strokePath()
    } else {
      ctx.setFillColor(color(tint, alpha))
      ctx.fillPath()
    }
  }
  function arc(x, y, value, tint) {
    if (value == null || value <= 0) return
    const n = Math.ceil(value)
    const points = []
    for (let i = 0; i <= n; i++) {
      const a = ((i / n) * value * Math.PI) / 50
      points.push([x + 14 * Math.sin(a), y - 14 * Math.cos(a)])
    }
    path(points, tint, 4)
    for (const pt of [points[0], points[n]]) dot(pt[0], pt[1], 2, tint)
  }
  function chart(x, y, width, height) {
    const values = d.history
    const max = Math.max(1, ...values)
    const pts = values.map((v, i) => [x + (width * i) / (values.length - 1), y + height * (1 - v / max)])
    for (const fraction of [0, 0.5, 1]) {
      const row = y + fraction * height
      path(
        [
          [x, row],
          [x + width, row],
        ],
        ink,
        0.6,
        0.14,
      )
    }
    // Eight translucent bands follow the line down to the baseline.
    const band = (i) => pts.map(([a, b]) => [a, b + ((y + height - b) * i) / 8])
    for (let j = 0; j < 8; j++) path([...band(j), ...band(j + 1).reverse()], cyan, 0, (8 - j) * 0.032)
    path(pts, cyan, 4, 0.14)
    path(pts, cyan, small ? 1.35 : 1.8)
    const [ex, ey] = pts[pts.length - 1]
    dot(ex, ey, 6, cyan, 0.2)
    dot(ex, ey, 2.7, cyan)
  }
  const pad = small ? 13 : 17
  const ok = d.reporting === d.expected
  const status = ok ? mint : amber
  const label = d.scope === '*' ? 'Resolvia' : d.scope
  const title = label.length > 16 ? label.slice(0, 15) + '…' : label
  const time = clock(d.time)
  for (let i = 2; i >= 0; i--) {
    const y = 12 + i * 4
    path(
      [
        [pad, y + 4],
        [pad + 8, y],
        [pad + 16, y + 4],
        [pad + 8, y + 8],
      ],
      [cyan, '#448CFA', '#756AEF'][i],
      0,
    )
  }
  text(
    small && title.length > 10 ? title.slice(0, 9) + '…' : title,
    pad + 22,
    11,
    small ? 70 : 150,
    small ? 11 : 14,
    ink,
    true,
  )
  dot(w - (small ? 48 : 146), 20, 5, status, 0.15)
  dot(w - (small ? 48 : 146), 20, 2.7, status)
  const nodes = d.reporting + '/' + d.expected
  text(
    small ? nodes : nodes + ' Knoten  ·  ' + time,
    w - (small ? 42 : 138),
    13,
    small ? 34 : 124,
    10.5,
    status,
    true,
  )
  const latency = d.latency == null ? '–' : String(d.latency).replace('.', ',') + ' ms'
  const number = count(d.total)
  if (small) {
    text(number, pad, 30, 134, number.length > 8 ? 20 : 25, ink, true)
    text('Anfragen · 24 h', pad, 59, 100, 10, muted)
    text(time, 104, 59, 41, 10, muted, false, true)
    chart(pad, 79, 130, 24)
    text('Blockiert', pad, 112, 62, 10, muted)
    text('Cache', 87, 112, 60, 10, muted)
    text(pct(d.blockRate), pad, 125, 64, 14, coral, true)
    text(pct(d.cacheRate), 87, 125, 62, 14, mint, true)
    return ctx.getImage()
  }
  const rate = (x, y, title, value, tint) => {
    text(title, x, y, 100, 10.5, muted)
    text(value, x, y + 14, 100, 15, tint, true)
  }
  if (large) {
    text('DNS-ANFRAGEN  ·  24 H', pad, 47, 177, 10, muted, true)
    text(number, pad, 60, 198, number.length > 8 ? 28 : 33, ink, true)
    text('Ø Antwortzeit', 204, 54, 117, 11, muted, false, true)
    text(latency, 196, 70, 125, 19, ink, true, true)
    chart(pad, 112, 302, 70)
    text('Vor 24 h', pad, 189, 75, 10, muted)
    text('Vor 12 h', 150, 189, 70, 10, muted)
    text('Jetzt', 256, 189, 65, 10, muted, false, true)
    for (const [x, name, value, tint] of [
      [34, 'Blockiert', d.blockRate, coral],
      [192, 'Cache-Treffer', d.cacheRate, mint],
    ]) {
      arc(x, 239, 100, '#29425F')
      arc(x, 239, value, tint)
      rate(x + 25, 222, name, pct(value), tint)
    }
    path(
      [
        [pad, 271],
        [321, 271],
      ],
      ink,
      0.6,
      0.16,
    )
    text('Fehler  ' + count(d.errors), pad, 326, 115, 10, muted)
    text(
      d.unclassified ? count(d.unclassified) + ' ohne IP-Version' : 'Alle IP-Versionen erfasst',
      121,
      326,
      200,
      10,
      muted,
      false,
      true,
    )
  } else {
    text(number, pad, 34, 150, number.length > 8 ? 21 : 26, ink, true)
    text('Anfragen · 24 h', pad, 65, 130, 10, muted)
    chart(166, 40, 151, 34)
    rate(pad, 83, 'Blockiert', pct(d.blockRate), coral)
    rate(121, 83, 'Cache-Treffer', pct(d.cacheRate), mint)
    rate(231, 83, 'Ø Antwortzeit', latency, ink)
  }
  const y = large ? 282 : 119
  text('IPv4  ' + pct(d.ipv4), pad, y, 130, 11, cyan, true)
  text('IPv6  ' + pct(d.ipv6), 190, y, 131, 11, violet, true, true)
  const boundary = pad + (304 * (d.ipv4 || 0)) / 100
  const lineY = y + (large ? 23 : 21)
  path(
    [
      [pad, lineY],
      [321, lineY],
    ],
    '#29425F',
    5,
  )
  if (d.ipv4)
    path(
      [
        [pad, lineY],
        [boundary, lineY],
      ],
      cyan,
      5,
    )
  if (d.ipv6)
    path(
      [
        [boundary, lineY],
        [321, lineY],
      ],
      violet,
      5,
    )
  return ctx.getImage()
}

async function fetchReport(configured, scope) {
  const request = new Request(configured.origin + '/api/widget?view=' + encodeURIComponent(scope))
  request.headers = { Authorization: 'Bearer ' + configured.key, 'X-Resolvia': '1' }
  request.onRedirect = () => null
  request.timeoutInterval = 10
  const body = await request.loadString()
  const status = request.response.statusCode
  if (status === 401 || status === 403)
    throw Error('Schlüssel und Server prüfen. Öffne Scriptable zum Einrichten.')
  if (status === 503) throw Error('Kein aktueller Bericht. Prüfe Knoten und Verbindung.')
  if (status !== 200 || !body.trim().startsWith('{')) throw Error('Serveradresse und Version prüfen.')
  const d = JSON.parse(body)
  if (d.version !== 1 || d.scope !== scope || !Array.isArray(d.history) || d.history.length !== 96)
    throw Error('Unbekannter Bericht.')
  return d
}

async function setup(previous) {
  const a = new Alert()
  a.title = 'Resolvia verbinden'
  a.message =
    'Öffne im Portal „Verwaltung → iPhone-Widget“. Verwende die Adresse des Knotens, auf dem du den Schlüssel erstellt hast.'
  a.addTextField('https://dns.example.org', previous?.origin || preset)
  a.addSecureTextField('Widget-Schlüssel', '')
  a.addAction('Verbinden')
  a.addCancelAction('Abbrechen')
  if ((await a.presentAlert()) < 0) return null
  const origin = a.textFieldValue(0).trim().replace(/\/$/, '')
  const key = a.textFieldValue(1).trim()
  if (
    !/^https:\/\/(?:[a-z0-9.-]+|\[[0-9a-f:]+\])(?::\d{1,5})?$/i.test(origin) ||
    !/^rvw_[\w-]{43}$/.test(key)
  )
    throw Error('Gib die HTTPS-Adresse ohne Pfad und den Widget-Schlüssel ein.')
  return { origin, key }
}

async function main() {
  const widget = new ListWidget()
  widget.backgroundColor = color('#0B162B')
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60000)
  try {
    let conf = Keychain.contains(account) ? JSON.parse(Keychain.get(account)) : null
    let configuring = false
    if (config.runsInApp) {
      if (conf) {
        const a = new Alert()
        a.title = 'Resolvia'
        a.message = conf.origin
        a.addAction('Vorschau')
        a.addAction('Neu verbinden')
        a.addDestructiveAction('Vom iPhone entfernen')
        a.addCancelAction('Abbrechen')
        const choice = await a.presentSheet()
        if (choice < 0) return
        if (choice === 2) {
          Keychain.remove(account)
          return
        }
        configuring = choice === 1
      } else configuring = true
      if (configuring) {
        conf = await setup(conf)
        if (!conf) return
      }
    }
    if (!conf) throw Error('Starte Resolvia einmal in Scriptable.')
    const scope = (args.widgetParameter || '').trim() || '*'
    if (scope !== '*' && !/^[\w.-]{1,60}$/.test(scope)) throw Error('Knotenname prüfen.')
    const report = await fetchReport(conf, scope)
    if (configuring) Keychain.set(account, JSON.stringify(conf))
    const gradient = new LinearGradient()
    gradient.colors = [color('#162F50'), color('#0A1629'), color('#151833')]
    gradient.locations = [0, 0.58, 1]
    gradient.startPoint = new Point(0, 0)
    gradient.endPoint = new Point(1, 1)
    widget.backgroundGradient = gradient
    widget.url = conf.origin + '/#dashboard'
    widget.setPadding(0, 0, 0, 0)
    const image = widget.addImage(draw(report, config.runsInApp ? 'large' : config.widgetFamily))
    image.resizable = true
    image.applyFittingContentMode()
    image.centerAlignImage()
  } catch (e) {
    // Network errors may include request details. Show only our own messages.
    const msg = /^(Schlüssel|Kein aktueller|Serveradresse|Gib die|Starte Resolvia|Knotenname)/.test(e.message)
      ? e.message
      : 'Abruf fehlgeschlagen. Prüfe Verbindung und Serveradresse.'
    widget.addText('Resolvia').textColor = color(cyan)
    widget.addSpacer(6)
    const hint = widget.addText(msg)
    hint.font = Font.mediumSystemFont(12)
    hint.textColor = color(ink)
  }
  if (config.runsInApp) await widget.presentLarge()
  else Script.setWidget(widget)
}
await main()
Script.complete()
