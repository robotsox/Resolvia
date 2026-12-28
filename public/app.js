const $ = (s) => document.querySelector(s)
const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const symbols = {
  edit: '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M7 7h-1a2 2 0 0 0 -2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2 -2v-1" /><path d="M20.385 6.585a2.1 2.1 0 0 0 -2.97 -2.97l-8.415 8.385v3h3l8.385 -8.415" /><path d="M16 5l3 3" />',
  globe:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0" /><path d="M3.6 9h16.8" /><path d="M3.6 15h16.8" /><path d="M11.5 3a17 17 0 0 0 0 18" /><path d="M12.5 3a17 17 0 0 1 0 18" />',
  dashboard:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M5 4h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1" /><path d="M5 16h4a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-2a1 1 0 0 1 1 -1" /><path d="M15 12h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1" /><path d="M15 4h4a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-2a1 1 0 0 1 1 -1" />',
  log: '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M13 5h8" /><path d="M13 9h5" /><path d="M13 15h8" /><path d="M13 19h5" /><path d="M3 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" /><path d="M3 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" />',
  zones:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M3 17a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2l0 -2" /><path d="M15 17a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2l0 -2" /><path d="M9 5a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2l0 -2" /><path d="M6 15v-1a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v1" /><path d="M12 9l0 3" />',
  rewrites:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M7 10h14l-4 -4" /><path d="M17 14h-14l4 4" />',
  shield:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M12 3a12 12 0 0 0 8.5 3a12 12 0 0 1 -8.5 15a12 12 0 0 1 -8.5 -15a12 12 0 0 0 8.5 -3" />',
  filters:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M11.46 20.846a12 12 0 0 1 -7.96 -14.846a12 12 0 0 0 8.5 -3a12 12 0 0 0 8.5 3a12 12 0 0 1 -.09 7.06" /><path d="M15 19l2 2l4 -4" />',
  upstreams:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M3 7a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v2a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-2" /><path d="M3 15a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v2a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3l0 -2" /><path d="M7 8l0 .01" /><path d="M7 16l0 .01" />',
  failover:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M18 4l3 3l-3 3" /><path d="M18 20l3 -3l-3 -3" /><path d="M3 7h3a5 5 0 0 1 5 5a5 5 0 0 0 5 5h5" /><path d="M21 7h-5a4.978 4.978 0 0 0 -3 1m-4 8a4.984 4.984 0 0 1 -3 1h-3" />',
  passkeys:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M16.555 3.843l3.602 3.602a2.877 2.877 0 0 1 0 4.069l-2.643 2.643a2.877 2.877 0 0 1 -4.069 0l-.301 -.301l-6.558 6.558a2 2 0 0 1 -1.239 .578l-.175 .008h-1.172a1 1 0 0 1 -.993 -.883l-.007 -.117v-1.172a2 2 0 0 1 .467 -1.284l.119 -.13l.414 -.414h2v-2h2v-2l2.144 -2.144l-.301 -.301a2.877 2.877 0 0 1 0 -4.069l2.643 -2.643a2.877 2.877 0 0 1 4.069 0" /><path d="M15 9h.01" />',
  updates:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2" /><path d="M7 11l5 5l5 -5" /><path d="M12 4l0 12" />',
  cluster:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M10 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" /><path d="M3 19a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" /><path d="M17 19a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" /><path d="M6.5 17.5l5.5 -4.5l5.5 4.5" /><path d="M12 7l0 6" />',
  retention:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0" /><path d="M12 12l3 2" /><path d="M12 7v5" />',
  clients:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M13 9a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1v10a1 1 0 0 1 -1 1h-6a1 1 0 0 1 -1 -1v-10" /><path d="M18 8v-3a1 1 0 0 0 -1 -1h-13a1 1 0 0 0 -1 1v12a1 1 0 0 0 1 1h9" /><path d="M16 9h2" />',
  profiles:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M10 13a2 2 0 1 0 4 0a2 2 0 0 0 -4 0" /><path d="M8 21v-1a2 2 0 0 1 2 -2h4a2 2 0 0 1 2 2v1" /><path d="M15 5a2 2 0 1 0 4 0a2 2 0 0 0 -4 0" /><path d="M17 10h2a2 2 0 0 1 2 2v1" /><path d="M5 5a2 2 0 1 0 4 0a2 2 0 0 0 -4 0" /><path d="M3 13v-1a2 2 0 0 1 2 -2h2" />',
  menu: '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M4 6l16 0" /><path d="M4 12l16 0" /><path d="M4 18l16 0" />',
  search:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0" /><path d="M21 21l-6 -6" />',
  moon: '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454l0 .008" />',
  sun: '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0" /><path d="M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7" />',
  refresh:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4" /><path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4" />',
  down: '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M6 9l6 6l6 -6" />',
  logout:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M14 8v-2a2 2 0 0 0 -2 -2h-7a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2 -2v-2" /><path d="M9 12h12l-3 -3" /><path d="M18 15l3 -3" />',
  close:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M18 6l-12 12" /><path d="M6 6l12 12" />',
  pulse: '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M3 12h4l3 8l4 -16l3 8h4" />',
  time: '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0" /><path d="M12 7v5l3 3" />',
  cache:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M4 6a8 3 0 1 0 16 0a8 3 0 1 0 -16 0" /><path d="M4 6v6a8 3 0 0 0 16 0v-6" /><path d="M4 12v6a8 3 0 0 0 16 0v-6" />',
  plus: '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M12 5l0 14" /><path d="M5 12l14 0" />',
  trash:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M4 7l16 0" /><path d="M10 11l0 6" /><path d="M14 11l0 6" /><path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12" /><path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3" />',
  arrow:
    '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M5 12l14 0" /><path d="M13 18l6 -6" /><path d="M13 6l6 6" />',
  copy: '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M7 9.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667l0 -8.666" /><path d="M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1" />',
  ban: '<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0" /><path d="M5.7 5.7l12.6 12.6" />',
}
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${symbols[name]}</svg>`
document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon)))
const pages = {
  dashboard: 'Dashboard',
  performance: 'Performance',
  log: 'Abfrageprotokoll',
  retention: 'Aufbewahrung',
  filters: 'Blocklisten',
  rewrites: 'DNS-Umschreibungen',
  zones: 'DNS-Zonen',
  upstreams: 'Upstream-Server',
  profiles: 'Clients & Gruppen',
  clients: 'Geräte verbinden',
  cache: 'DNS-Cache',
  cluster: 'Cluster',
  failover: 'DNS-Failover',
  updates: 'Updates',
  passkeys: 'Passkeys',
  widget: 'iPhone-Widget',
}
const navigation = [
  { section: 'Übersicht', ids: ['dashboard'] },
  { title: 'Performance & Cache', ids: ['performance', 'cache'] },
  { title: 'Abfragen', ids: ['log', 'retention'] },
  { section: 'DNS', title: 'Clients & Geräte', ids: ['profiles', 'clients'] },
  { ids: ['filters'] },
  { title: 'Lokales DNS', ids: ['rewrites', 'zones'] },
  { ids: ['upstreams'] },
  { section: 'System', title: 'Cluster & Failover', ids: ['cluster', 'failover'] },
  { title: 'Verwaltung', ids: ['updates', 'passkeys', 'widget'], symbol: 'shield' },
]
const menuIcon = (id) => icon(id === 'performance' ? 'pulse' : id === 'widget' ? 'clients' : id)
const sidebar = $('#sidebar')
const menuToggle = $('[data-click="menu"]')
const mobile = matchMedia('(max-width: 1000px)')
$('#mainMenu').innerHTML = navigation
  .map(({ section, title, ids, symbol }) => {
    const name = title || pages[ids[0]]
    const hint = title ? name + ' · ' + ids.map((id) => pages[id]).join(', ') : name
    return (
      (section ? `<small class="subheader">${section}</small>` : '') +
      `<a class="nav-link" href="#${ids[0]}" aria-label="${esc(name)}" title="${esc(hint)}">${menuIcon(symbol || ids[0])}<span class="nav-link-title">${esc(name)}</span></a>`
    )
  })
  .join('')
function sectionLinks(group) {
  if (group.ids.length === 1 || page === 'client') return ''
  return `<nav class="section-links" aria-label="${esc(group.title)}"><ul class="nav nav-tabs">${group.ids
    .map(
      (id) =>
        `<li class="nav-item"><a class="nav-link ${page === id ? 'active' : ''}" ${page === id ? 'aria-current="page"' : ''} href="#${id}">${menuIcon(id)}${esc(pages[id])}</a></li>`,
    )
    .join('')}</ul></nav>`
}
function updateMenu(open = false) {
  const overlay = mobile.matches && open
  sidebar.classList.toggle('open', overlay)
  sidebar.inert = mobile.matches && !overlay
  $('#shade').classList.toggle('open', overlay)
  const expanded = mobile.matches ? overlay : !$('#shell').classList.contains('compact')
  menuToggle.setAttribute('aria-expanded', String(expanded))
  menuToggle.setAttribute('aria-label', expanded ? 'Menü einklappen' : 'Menü öffnen')
  if (overlay) $('#mainMenu .active')?.focus()
}
mobile.addEventListener('change', () => updateMenu())
updateMenu()
const num = (n) => n.toLocaleString('de-AT', { maximumFractionDigits: n > 0 && n < 0.1 ? 4 : 1 })
const date = (t) => new Date(t).toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'short' })
const clock = (t) => new Date(t).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' })
const roles = { primary: 'Hauptserver', replica: 'Replikat', single: 'Einzelserver' }
const kinds = {
  forward: 'Weitergeleitet',
  blocked: 'Blockiert',
  cached: 'Cache',
  errors: 'Fehler',
  rewritten: 'Umgeschrieben',
}
const badge = (text, color = '') =>
  `<span class="badge ${color} bg-${{ forward: 'green', blocked: 'red', errors: 'red', warning: 'orange', cached: 'blue', rewritten: 'purple' }[color] ?? 'secondary'}-lt">${esc(text)}</span>`
const button = (action, label, symbol = '', style = '', id = '') =>
  `<button data-click="${action}" data-id="${esc(id)}" class="btn ${style} ${style === 'primary' ? 'btn-primary' : ''}">${symbol ? icon(symbol) : ''}${label}</button>`
const card = (title, body, action = '') =>
  `<section class="card"><div class="card-header"><h2 class="card-title">${title}</h2>${action}</div><div class="card-body">${body}</div></section>`
const empty = (text) => `<div class="empty">${text}</div>`
let state,
  page,
  period = 96,
  scope = '*',
  filter = '',
  query = '',
  timer,
  generation = 0
function notify(message) {
  clearTimeout(timer)
  $('#toast').textContent = message
  $('#toast').hidden = false
  timer = setTimeout(() => ($('#toast').hidden = true), 4200)
}
function theme(value) {
  document.documentElement.dataset.bsTheme = value
  document.documentElement.classList.toggle('dark', value === 'dark')
  $('[data-click="theme"]').innerHTML = icon(value === 'dark' ? 'sun' : 'moon')
  localStorage.theme = value
}
theme(localStorage.theme || 'light')
let pendingKey,
  promptOnShow = false
function stopLoginKey() {
  promptOnShow = false
  pendingKey?.abort()
  pendingKey = null
}
async function offerPasskeys() {
  if (!promptOnShow || !passkeySupported() || pendingKey || document.hidden || $('#login').hidden) return
  promptOnShow = false
  const request = new AbortController()
  pendingKey = request
  try {
    if (!(await usePasskey(null, request.signal))) return
    if (request.signal.aborted) return
    $('#auth').reset()
    await load()
  } catch {
    // Dismissal or unavailable passkey leaves the normal login form usable.
  } finally {
    if (pendingKey === request) stopLoginKey()
  }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void offerPasskeys()
})
function login(automatic = true) {
  if (!$('#login').hidden) return
  updateMenu()
  promptOnShow = automatic
  hideTip()
  scope = '*'
  probes.clear()
  calendar.close()
  $('#ipDialog')?.close()
  $('#stampDialog')?.close()
  $('#eraseDialog')?.close()
  period = 96
  dates = undefined
  query = filter = logFamily = ''
  logClient = logWatch = null
  logScope = '*'
  logLive = true
  logSeq++
  clearTimeout(searchDelay)
  searchDelay = undefined
  cacheName = ''
  cachePage = 0
  state = null
  activeClient = clientReport = null
  generation++
  $('#shell').hidden = true
  closeClientPicker()
  $('#content').replaceChildren()
  $('#login').hidden = false
  insight.close()
  $('dialog').close()
  $('#auth input').focus()
  void offerPasskeys()
}
const uiVersion = new URL(import.meta.url).searchParams.get('v')
async function readReports(response, progress) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let end
      while ((end = buffer.indexOf('\n')) >= 0) {
        const report = JSON.parse(buffer.slice(0, end))
        buffer = buffer.slice(end + 1)
        if (!report.pending) return report
        progress(report)
      }
    }
    throw Error('Die Verbindung wurde unterbrochen. Bitte lade die Statistik erneut.')
  } finally {
    void reader.cancel().catch(() => {})
  }
}
async function api(route, body, progress) {
  const response = await fetch('/api/' + route, {
    cache: 'no-store',
    method: body ? 'POST' : 'GET',
    headers: { 'X-Resolvia': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const version = response.headers.get('X-Resolvia-Version')
  if (version && uiVersion !== version && /^\d+\.\d+\.\d+$/.test(version)) {
    const url = new URL(location.href)
    if (url.searchParams.get('v') !== version) {
      url.searchParams.set('v', version)
      location.replace(url)
      throw Error('Neue Version wird geladen …')
    }
  }
  if (response.status === 401) login()
  if (progress && response.ok && response.headers.get('content-type')?.includes('application/x-ndjson'))
    return readReports(response, progress)
  const data = await response.json()
  if (!response.ok) throw Error(data.error || 'Anfrage fehlgeschlagen')
  return data
}
const chartTip = document.createElement('div')
chartTip.id = 'chart-tip'
chartTip.setAttribute('role', 'tooltip')
chartTip.hidden = true
document.body.append(chartTip)
let activeTip, tipX, tipY
function tipAttr(title, items) {
  return `data-tip="${esc(JSON.stringify([title, items]))}"`
}
function hideTip() {
  activeTip?.classList.remove('tip-active')
  activeTip = null
  chartTip.hidden = true
}
function showTip(target, x, y) {
  if (!target) return hideTip()
  if (activeTip !== target) {
    hideTip()
    activeTip = target
    target.classList.add('tip-active')
    const [title, items] = JSON.parse(target.dataset.tip)
    chartTip.innerHTML =
      `<strong>${esc(title)}</strong>` +
      items
        .map(
          ([color, label, value]) =>
            `<div><i class="swatch-${color}"></i>${esc(label)}<b>${esc(value)}</b></div>`,
        )
        .join('')
    chartTip.hidden = false
  }
  tipX = x
  tipY = y
  // The tooltip can overlap the pointer on narrow screens. Anchor it to
  // the actual measurement so that the selected point stays visible.
  if (innerWidth < 600) {
    const dot = target.querySelector('.focus-point')
    if (dot?.getAttribute('d')) y = dot.getBoundingClientRect().top
  }
  const w = chartTip.offsetWidth,
    h = chartTip.offsetHeight
  const clamp = (v, max) => Math.max(8, Math.min(v, max - 8))
  chartTip.style.left = clamp(x + 16 + w > innerWidth ? x - w - 16 : x + 16, innerWidth - w) + 'px'
  chartTip.style.top = clamp(y - h - 14 > 8 ? y - h - 14 : y + 22, innerHeight - h) + 'px'
}
function pointTip(event) {
  const target = event.target.closest('[data-tip]')
  if (target || activeTip) showTip(target, event.clientX, event.clientY)
}
document.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'touch') pointTip(e)
})
document.addEventListener('pointerdown', pointTip)
document.addEventListener('pointerout', (e) => {
  if (!e.relatedTarget && e.pointerType !== 'touch') hideTip()
})
window.addEventListener(
  'scroll',
  () => {
    if (activeTip && document.elementFromPoint(tipX, tipY)?.closest('[data-tip]') !== activeTip) hideTip()
  },
  true,
)
window.addEventListener('resize', hideTip)
window.addEventListener('blur', hideTip)
document.addEventListener('focusout', (e) => {
  if (e.target.contains(activeTip)) hideTip()
})
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-tip]')) pointTip(e)
})
document.addEventListener('focusin', (e) => {
  if (e.target.matches('[data-plot]:focus-visible')) navigatePlot(e.target, 0)
})
function navigatePlot(plot, step) {
  const targets = plot.hasAttribute('data-tip') ? [plot] : [...plot.querySelectorAll('[data-tip]')]
  const i = targets.indexOf(activeTip)
  const target = targets[Math.min(targets.length - 1, Math.max(0, i < 0 ? targets.length - 1 : i + step))]
  if (!target) return
  const rect = target.getBoundingClientRect()
  showTip(target, rect.left + rect.width / 2, rect.top + rect.height / 2)
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hideTip()
  if (e.target.matches('[data-plot]') && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault()
    navigatePlot(e.target, e.key === 'ArrowRight' ? 1 : -1)
  }
})
const plotAttr = 'data-plot tabindex="0" aria-describedby="chart-tip"'
const axisLabel = (t) =>
  state.period && state.period.to - state.period.from > 86400000
    ? new Date(t).toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit' })
    : clock(t)
const intervalTitle = ({ time, until = time + 900000 }) =>
  date(time) + ' – ' + (until - time >= 86400000 ? date(until) : clock(until))
const unavailable = (p) => p.until && p.available === p.until
function chart(points) {
  const top = Math.max(4, Math.ceil(Math.max(...points.map((p) => p.total)) / 4) * 4)
  const span = Math.max(1, points.length - 1)
  const x = (i) => (points.length === 1 ? 50 : (100 * i) / span)
  const y = (n) => 100 - (n * 100) / top
  const ticks = [100, 75, 50, 25, 0]
  const totals = ticks.map((n) => `<span>${num((top * n) / 100)}</span>`).join('')
  const lines = ticks
    .map((n) => `<path d="M0 ${100 - n}H100" stroke="var(--line)" stroke-dasharray="4 4"/>`)
    .join('')
  const labels = Array.from({ length: Math.min(7, points.length) }, (_, i) =>
    Math.round((i * (points.length - 1)) / Math.min(6, span)),
  )
    .map((i) => `<text text-anchor="middle" x="${x(i)}%" y="17">${axisLabel(points[i].time)}</text>`)
    .join('')
  const paths = ['total', 'blocked', 'cached']
    .map((key, i) => {
      const first = points.findIndex((p) => !unavailable(p))
      if (first < 0) return ''
      const line =
        points
          .slice(first)
          .map((p, j) => (j ? 'L' : 'M') + x(first + j) + ' ' + y(p[key]))
          .join(' ') + (first === points.length - 1 ? 'h0.01' : '')
      const color = ['#066fd1', '#d63939', '#2fb344'][i]
      return `<linearGradient id="area${i}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient><path d="${line}V100H${x(first)}Z" fill="url(#area${i})"/><path d="${line}" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`
    })
    .join('')
  // Keep the first and last points easy to hit without covering the axis on short series.
  const edge = (i) => (i === 0 ? -1 : i === points.length ? 101 : x(i - 0.5))
  const targets = points
    .map(
      (p, i) =>
        `<rect x="${edge(i)}" width="${edge(i + 1) - edge(i)}" height="100" ${tipAttr(
          intervalTitle(p),
          unavailable(p)
            ? [['blue', 'Keine Daten', '–']]
            : [
                ['blue', 'Alle Anfragen', num(p.total)],
                ['red', 'Blockiert', num(p.blocked)],
                ['green', 'Cache-Treffer', num(p.cached)],
              ],
        )}></rect>`,
    )
    .join('')
  // Scale only the data. Axis text keeps its natural size at every card width.
  return `<div class="chart" ${plotAttr} role="img" aria-label="Alle Anfragen, blockierte Anfragen und Cache-Treffer ${intervalText()}">
    <div class="chart-totals">${totals}</div>
    <svg class="chart-plot" viewBox="0 0 100 100" preserveAspectRatio="none">${lines}${paths}${targets}</svg>
    <svg class="chart-times">${labels}</svg>
  </div>`
}
const publicMarker =
  '<span class="badge cached public-name" title="Frei gewählter Name aus der öffentlichen DoH-Adresse">Öffentlich</span>'
const groups = [
  'Top Clients',
  'Top Upstreams',
  'Top-Domains',
  'Top zugelassene Domains',
  'Top blockierte Domains',
]
const outcomes = { 3: 'allowed', 4: 'blocked' }
const groupLabel = (i) => {
  const hours = state.config[['clientHours', 'retentionHours', 'domainHours'][Math.min(i, 2)]] ?? 24
  if (!isHistory()) return Math.min(period / 4, hours) + ' Std.'
  return periodText()
}
const inspectButton = (id, label = 'Details') => button('inspect', label + icon('arrow'), '', 'inspect', id)
function relationAttrs(field, name, alias = false, range = 'dashboard', outcome = '') {
  return `data-outcome="${outcome}" data-relation="${field}" data-name="${esc(name)}" data-alias="${!!alias}" data-range="${range}"`
}
function clientLabel(name, alias) {
  const host = !alias && Object.hasOwn(state?.clientNames ?? {}, name) && state.clientNames[name]
  return host ? esc(host) + '<span class="client-address">' + esc(name) + '</span>' : esc(name)
}
function addressLine(name, address) {
  if (!address?.ip || name === address.ip || name === 'Öffentlich · ' + address.ip) return ''
  return `<span class="d-block text-secondary small text-break" title="Öffentliche IP · ${date(address.time)}"><bdi>${esc(address.ip)}</bdi></span>`
}
function relationLink(field, name, alias, range, outcome, label) {
  return `<button type="button" class="relation-link" ${relationAttrs(field, name, alias, range, outcome)}><bdi>${label ? esc(label) : field === 'client' ? clientLabel(name, alias) : esc(name)}</bdi></button>`
}
function leaderCards(leaders, day, domainRanks) {
  const indices = domainRanks ? [0, 1, 3, 4] : [0, 1, 2]
  return indices
    .map((i) => {
      const rows = i < 3 ? leaders[i] : domainRanks[i - 3].map(([name, total]) => [name, total])
      return card(
        groups[i],
        (rows.length
          ? rows
              .map(([name, count, publicName, address], index) => {
                const row = `<small>${index + 1}</small><span title="${esc(name)}">${i === 0 ? clientLabel(name, publicName) + addressLine(name, address) : esc(name)}</span>${publicName ? publicMarker : ''}<b>${num(count)}</b>`
                if (i !== 1)
                  return `<button class="rank" ${relationAttrs(i === 0 ? 'client' : 'domain', name, publicName, day ?? 'dashboard', outcomes[i])}>${row}</button>`
                return day
                  ? `<div class="rank">${row}</div>`
                  : `<button class="rank" data-click="inspect" data-id="${i}" data-name="${esc(name)}">${row}</button>`
              })
              .join('')
          : empty(state.config.logging ? 'Noch keine Daten' : 'Protokollierung deaktiviert')) +
          (!day && rows.length ? inspectButton(i, 'Alle ansehen') : ''),
        '<small>' + (day ? 'UTC' : groupLabel(i)) + '</small>',
      )
    })
    .join('')
}
function scopeName() {
  return scope === '*' ? 'Gesamter Cluster' : scope || state.cluster.name
}
const insight = document.createElement('dialog')
insight.id = 'insight'
insight.setAttribute('aria-labelledby', 'detailTitle')
document.body.append(insight)
insight.addEventListener('close', () => {
  if (!insight.open) {
    hideTip()
    document.body.append(chartTip)
    insight.replaceChildren()
  }
})
function measured(m) {
  return !!m.checked && !m.retryAt && ['NOERROR', 'NXDOMAIN'].includes(m.result)
}
function transportName(server, transport) {
  return transport || { tls: 'DoT', quic: 'DoQ', tcp: 'TCP', udp: 'UDP' }[server.split(':')[0]]
}
function transportTag(name, fallback = false) {
  if (!name) return ''
  return (
    '<span class="query-tag transport">' +
    esc(name) +
    '</span>' +
    (fallback ? ' ' + badge('Fallback', 'warning') : '')
  )
}
function upstreamTags(rows) {
  const tags = [...new Set(rows.map((r) => r.transport).filter(Boolean))].map((t) => transportTag(t))
  const enabled = rows.filter((r) => r.dnssecActive).length
  if (enabled)
    tags.push(
      '<span class="query-tag secure" title="Aktuelle lokale Validierung für diesen Upstream">' +
        (enabled === rows.length ? 'DNSSEC aktiv' : 'DNSSEC teils aktiv') +
        '</span>',
    )
  return tags.length ? '<span class="upstream-tags">' + tags.join('') + '</span>' : ''
}
function timingRows(data) {
  // Cluster reports omit URL paths and query strings. Use configuration order
  // to distinguish multiple profiles on the same origin without exposing them.
  const seen = new Map()
  return data.upstreamTimings.map((m) => {
    const url = new URL(m.server)
    const protocol = protocols[url.protocol.slice(0, -1)][0]
    const node = m.node || (scope && scope !== '*' ? scope : state.cluster.name)
    const host = url.hostname.toLowerCase()
    const defaultPort = { 'udp:': 53, 'tcp:': 53, 'tls:': 853, 'quic:': 853, 'https:': 443, 'h3:': 443 }[
      url.protocol
    ]
    const name = host + (url.port && Number(url.port) !== defaultPort ? ':' + url.port : '')
    const key = JSON.stringify([node, protocol, name])
    const slot = (seen.get(key) ?? 0) + 1
    seen.set(key, slot)
    return {
      name: slot > 1 ? name + ' · #' + slot : name,
      protocol,
      node,
      hostname: host,
      dnssecActive: m.dnssecActive,
      transport: transportName(m.server, m.transport),
      result: !m.checked ? 'Ausstehend' : m.retryAt ? 'Pausiert · ' + m.result : m.result,
      latest: measured(m) ? m.ms : null,
      median: m.median,
      p95: m.p95,
      samples: m.samples,
      trace: m.trace ?? [],
      last: typeof m.checked === 'number' ? m.checked : null,
    }
  })
}
function groupTimings(rows) {
  const groups = new Map()
  for (const row of rows) {
    const key = timingKey(row)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  return [...groups.values()]
}
const traceDate = new Intl.DateTimeFormat('de-AT', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
const traceClock = new Intl.DateTimeFormat('de-AT', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const drillStack = []
insight.addEventListener('close', () => (drillStack.length = 0))
async function openRelation(link) {
  const { relation: field, name, alias, range } = link.dataset
  if (field === 'client' && !insight.open && !/^\d+$/.test(range) && !link.dataset.outcome)
    return openClient(name, alias === 'true')
  const filter = {
    field,
    name,
    ...(link.dataset.outcome && { outcome: link.dataset.outcome }),
    alias: alias === 'true',
    ...(range === 'dashboard' && { period: state.period ?? period }),
    range: /^\d+$/.test(range) ? Number(range) : range,
    view: page === 'log' ? logScope : ['dashboard', 'client', 'profiles'].includes(page) && range === 'dashboard' ? scope : '',
  }
  if (insight.open) {
    const table = $('.detail-table')
    drillStack.push({ children: [...insight.childNodes], scroll: table?.scrollTop || 0, focus: link })
    if (drillStack.length > 6) drillStack.shift()
  }
  await explore('relation', '', null, filter)
}
async function explore(id, search = '', initialSort, relation) {
  const index = relation ? (relation.field === 'client' ? 2 : 0) : Number(id)
  const ranked = Number.isInteger(index)
  const outcome = relation?.outcome ?? outcomes[index]
  const timings = id === 'timings'
  const byServer = timings && scope === '*'
  const title = relation
    ? (index === 2 ? 'Domains von ' : 'Clients für ') +
      `<bdi>${index === 2 ? clientLabel(relation.name, relation.alias) : esc(relation.name)}</bdi>` +
      (relation.alias ? ' ' + publicMarker : '')
    : ranked
      ? groups[index]
      : timings
        ? 'Upstream-Antwortzeiten'
        : id === 'latency'
          ? 'Antwortzeit im Verlauf'
          : 'Abfrageverlauf'
  const outcomeLabel = relation?.outcome ? (outcome === 'allowed' ? ' · Zugelassen' : ' · Blockiert') : ''
  const selected = relation ? relation.view : scope
  const data = page === 'client' ? clientReport : selected && page !== 'log' ? state.dashboard?.data : state
  if (!data) return
  const hours = Math.min(...['domainHours', 'clientHours', 'queryHours'].map((k) => state.config[k] ?? 24))
  const subtitle = relation
    ? typeof relation.range === 'number'
      ? new Date(relation.range).toLocaleDateString('de-AT', { timeZone: 'UTC' }) + ' UTC'
      : (relation.range === 'dashboard' ? periodText() : hours + ' Std.') + ' · Abfrageprotokoll'
    : ranked
      ? groupLabel(index)
      : timings
        ? periodText() + ' · bis zu 50 erfolgreiche Messungen je Knoten und Upstream'
        : periodText() + ' · ' + intervalText()
  insight.innerHTML = `<div class="rv-line"><div><h2 id="detailTitle">${title}${outcomeLabel}</h2><p>${esc(selected === '*' ? 'Gesamter Cluster' : selected || state.cluster.name)} · ${subtitle} · Stand ${clock(Date.now())}</p></div><button class="btn" aria-label="Schließen" autofocus>${icon('close')}</button></div><div id="detailView">Wird geladen …</div>`
  insight.querySelector('button').onclick = () => insight.close()
  const view = $('#detailView')
  if (!insight.open) insight.showModal()
  insight.scrollTop = 0
  if (drillStack.length) {
    const back = document.createElement('button')
    back.className = 'detail-back'
    back.innerHTML = icon('arrow') + 'Zurück'
    back.onclick = () => {
      const previous = drillStack.pop()
      insight.replaceChildren(...previous.children)
      previous.focus.focus({ preventScroll: true })
      $('.detail-table').scrollTop = previous.scroll
    }
    insight.prepend(back)
    back.focus()
  }
  if (relation && selected)
    view.textContent = 'Warte auf die ausgewählten Knoten … Das kann bis zu 25 Sekunden dauern.'
  let rows,
    columns,
    notes = []
  if (relation?.field === 'client' && page !== 'client') {
    const jump = document.createElement('button')
    jump.className = 'btn btn-sm mb-2'
    jump.textContent = 'Clientstatistik öffnen'
    jump.onclick = () => openClient(relation.name, relation.alias)
    view.before(jump)
  }
  let missing = page === 'client' ? clientReport.missing : selected && state.dashboard?.missing
  if (id === 'latency') {
    // A modal lives in the browser's top layer. The tooltip must belong to it.
    hideTip()
    insight.append(chartTip)
    view.innerHTML =
      (missing?.length ? '<p class="notice">Fehlende Berichte · ' + esc(missing.join(', ')) + '</p>' : '') +
      responseChart(periodSeries(data))
    return
  }
  if (ranked) {
    let report
    try {
      report = relation
        ? relation === clientReport?.filter && !(clientReport.truncated && !scope)
          ? clientReport
          : await api('relations', relation)
        : await api('rankings?' + periodQuery(true) + '&view=' + encodeURIComponent(scope))
    } catch (e) {
      view.textContent = e.message
      return
    }
    if (!view.isConnected || !insight.open) return
    Object.assign(state.clientNames, report.clientNames)
    missing = report.missing
    columns = {
      name: ['Client', 'Upstream', 'Domain'][index],
      total: 'Anfragen',
      ...(index !== 1 && { blocked: 'Blockiert', cached: 'Cache' }),
      errors: 'Fehler',
      avg: 'Ø Antwortzeit',
      last: 'Zuletzt',
    }
    if (outcome) {
      columns = {
        name: index === 0 ? 'Client' : 'Domain',
        total: outcome === 'allowed' ? 'Zugelassen' : 'Blockiert',
        ...(outcome === 'allowed' && { cached: 'Cache' }),
        avg: 'Ø Antwortzeit',
        last: 'Zuletzt',
      }
    }
    if (relation) {
      rows = report.rows.map((r) => ({ ...r, avg: r.total ? r.elapsed / 10 / r.total : null }))
      if (report.truncated)
        notes.push(
          selected
            ? 'Begrenzt auf 500 Einträge je Knoten und insgesamt.'
            : 'Die Auswertung ist auf 20.000 verschiedene Einträge begrenzt.',
        )
      if (!state.config.logging) notes.push('Protokollierung deaktiviert.')
      else
        notes.push(
          'Nur noch gespeicherte Einzelabfragen sind enthalten. Wähle einen Namen, um die Gegenrichtung zu öffnen.',
        )
    } else if (outcome) {
      rows = report.domainRanks[index - 3].map(([name, total, cached, elapsed, last]) => ({
        name,
        total,
        cached,
        avg: last ? elapsed / 10 / total : null,
        last: last || null,
      }))
      if (outcome === 'allowed')
        notes.push('Erfolgreiche Antworten seit 0.5.2 einschließlich Cache und Umschreibungen.')
      if (report.truncated) notes.push('Bis zu 500 Domains pro Kategorie und Host.')
    } else {
      rows = report.leaders[index].map(([name, total, alias, publicAddress], j) => {
        const [n, blocked, cached, errors, elapsed, last] = report.details?.[index]?.[j] ?? []
        return {
          name,
          total,
          alias,
          publicAddress,
          last: last || null,
          ...(n === total && n > 0 && { blocked, cached, errors, avg: elapsed / 10 / n }),
        }
      })
      if (report.truncated)
        notes.push('Ranglisten sind auf die häufigsten 500 Einträge je Host und insgesamt begrenzt.')
      if (rows.some((r) => r.avg == null)) notes.push('Für ältere Daten liegen teilweise nur Summen vor.')
      if (index === 1)
        notes.push(
          'Nach Hostname zusammengefasst. Tags zeigen den letzten Transport je Knoten und die aktuelle DNSSEC-Einstellung. Ø Antwortzeit misst die gesamte DNS-Auflösung ohne Cache-Treffer.',
        )
    }
  } else if (timings) {
    columns = {
      ...(!byServer && { name: 'Server', protocol: 'Protokoll' }),
      node: 'Knoten',
      transport: 'Transport',
      result: 'Status',
      latest: 'Zuletzt',
      median: 'Median',
      p95: 'P95',
      samples: 'Messungen',
      ...(byServer && { last: 'Zeitpunkt' }),
    }
    rows = timingRows(data)
    notes.push(
      'DNSSEC aktiv zeigt die aktuelle Einstellung des Knotens. Die HTTP-Version stammt aus der letzten Messung im Zeitraum.',
    )
  } else {
    columns = {
      time: 'Beginn',
      total: 'Anfragen',
      forward: 'Weitergeleitet',
      rewritten: 'Umgeschrieben',
      blocked: 'Blockiert',
      cached: 'Cache',
      ...(page !== 'client' && { rate: 'Trefferquote' }),
      errors: 'Fehler',
      avg: 'Ø Antwortzeit',
    }
    rows = periodSeries(data)
      .filter((p) => !unavailable(p))
      .map((r) => ({
        ...r,
        forward: r.total - r.blocked - r.cached - r.errors - (r.rewritten ?? 0),
        rate: r.eligible ? (r.cached * 100) / r.eligible : null,
        avg: r.total ? r.ms / r.total : null,
      }))
      .reverse()
  }
  if (missing?.length) notes.push('Fehlende Berichte · ' + missing.join(', '))
  const keys = Object.keys(columns)
  const upstreams = index === 1 ? timingRows(data) : []
  const format = (row, k) => {
    if (k === 'name' && index === 1)
      return esc(row.name) + upstreamTags(upstreams.filter((m) => m.hostname === row.name.toLowerCase()))
    if (timings && k === 'transport') return upstreamTags([row]) || '–'
    if (timings && k === 'protocol') return badge(row.protocol)
    const v = row[k]
    if (v == null) return '–'
    if (k === 'last' && timings) return traceDate.format(v)
    if (k === 'last' || k === 'time') return date(v)
    if (typeof v === 'number')
      return num(v) + (['avg', 'latest', 'median', 'p95'].includes(k) ? ' ms' : k === 'rate' ? ' %' : '')
    if (k === 'name' && index === 0 && !relation)
      return `<button type="button" class="relation-link" data-client="${esc(v)}" data-public="${!!row.alias}"><bdi>${clientLabel(v, row.alias)}</bdi></button>${row.alias ? ' ' + publicMarker : ''}${addressLine(v, row.publicAddress)}${page === 'profiles' ? eraseClientButton(v, row.alias) : ''}`
    if (k === 'name' && ranked && index !== 1)
      return (
        relationLink(index >= 2 ? 'domain' : 'client', v, row.alias, relation?.range, outcome) +
        (row.alias ? ' ' + publicMarker : '') +
        addressLine(v, row.publicAddress)
      )
    return esc(v) + (k === 'name' && row.alias ? ' ' + publicMarker : '')
  }
  let sort = ranked ? 'total' : timings ? 'latest' : initialSort || 'time',
    dir = timings ? 1 : -1,
    start = 0
  const size = 10
  view.innerHTML = `<div class="detail-tools">${ranked || timings ? '<input class="form-control" type="search" aria-label="Tabelle durchsuchen" placeholder="Suchen …">' : ''}<select class="form-select" aria-label="Sortieren nach">${keys.map((k) => `<option value="${k}">${columns[k]}</option>`).join('')}</select><button class="btn" aria-label="Sortierrichtung ändern"></button></div><div class="detail-table"></div><div class="detail-pages"><small aria-live="polite"></small><button class="btn">Zurück</button><button class="btn">Weiter</button></div>${notes.map((t) => '<p>' + esc(t) + '</p>').join('')}`
  const input = view.querySelector('input'),
    select = view.querySelector('select'),
    [order, prev, next] = view.querySelectorAll('button')
  const table = view.querySelector('.detail-table')
  function display() {
    const term = input?.value.trim().toLowerCase() || ''
    const filtered = rows.filter(
      (r) =>
        !term ||
        [
          r.name,
          r.publicAddress?.ip,
          r.protocol,
          r.transport,
          r.node,
          r.result,
          index === 0 && !r.alias && Object.hasOwn(state.clientNames, r.name)
            ? state.clientNames[r.name]
            : undefined,
        ].some((t) => t?.toLowerCase().includes(term)),
    )
    filtered.sort((a, b) => {
      const x = a[sort],
        y = b[sort]
      if (x == null || y == null) return Number(x == null) - Number(y == null)
      return dir * (typeof x === 'string' ? x.localeCompare(y, 'de', { numeric: true }) : x - y)
    })
    // Sort within each upstream and repeat its heading after a page break.
    const ordered = byServer ? groupTimings(filtered).flat() : filtered
    select.value = sort
    order.textContent = dir === 1 ? '↑' : '↓'
    const end = Math.min(start + size, filtered.length)
    const head = keys
      .map(
        (k) =>
          `<th scope="col" aria-sort="${sort === k ? (dir === 1 ? 'ascending' : 'descending') : 'none'}"><button data-sort="${k}">${columns[k]}${sort === k ? ' ' + order.textContent : ''}</button></th>`,
      )
      .join('')
    const body = ordered
      .slice(start, end)
      .map((r, i, pageRows) => {
        const previous = pageRows[i - 1]
        const header =
          byServer && (previous?.name !== r.name || previous.protocol !== r.protocol)
            ? `<tr class="timing-heading"><td colspan="${keys.length}"><b>${esc(r.name)}</b> ${badge(r.protocol)}</td></tr>`
            : ''
        return (
          header +
          '<tr>' +
          keys.map((k) => `<td data-label="${columns[k]}"><span>${format(r, k)}</span></td>`).join('') +
          '</tr>'
        )
      })
      .join('')
    table.innerHTML = body
      ? `<table class="table table-vcenter"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
      : empty('Keine Einträge gefunden.')
    table.scrollTop = 0
    prev.disabled = !start
    next.disabled = end >= filtered.length
    view.querySelector('small').textContent = filtered.length
      ? `${start + 1}–${end} von ${num(filtered.length)}`
      : '0 Einträge'
  }
  function change(key) {
    dir = key === sort ? -dir : ['name', 'protocol', 'node', 'result'].includes(key) ? 1 : -1
    sort = key
    start = 0
    display()
  }
  table.onclick = (e) => {
    if (e.target.dataset.sort) change(e.target.dataset.sort)
  }
  select.onchange = () => change(select.value)
  order.onclick = () => change(sort)
  prev.onclick = () => {
    start -= size
    display()
  }
  next.onclick = () => {
    start += size
    display()
  }
  if (input) {
    input.value = search
    input.oninput = () => {
      start = 0
      display()
    }
  }
  display()
}
// Coordinates scale with the panel. Keep ticks in HTML and strokes in CSS pixels.
function timeLine(points, field = 'detail') {
  const cache = field === 'ratio' || field === 'share'
  const base = field === 'ratio' ? 'eligible' : 'total'
  const values = points.map((p) => {
    if (unavailable(p) || !p[base]) return null
    return cache ? (100 * p.cached) / p[base] : p.ms / p.total
  })
  const peak = Math.max(0, ...values)
  const order = 10 ** Math.floor(Math.log10(Math.max(peak / 4, 0.1)))
  const step = cache ? 25 : Math.max(0.1, Math.ceil(peak / (4 * order)) * order)
  const x = (i) => (points.length === 1 ? 500 + i * 1000 : (1000 * i) / (points.length - 1))
  const y = (v) => 300 - (75 * v) / step
  const label = field === 'share' ? 'Anteil der Cache-Treffer' : cache ? 'Cache-Trefferquote' : 'Ø Antwortzeit'
  const unit = cache ? ' %' : ' ms'
  const id = field === 'detail' ? 'response-line' : field + '-line'
  const ticks = [4, 3, 2, 1, 0].map((n) => `<small>${num(n * step)}${unit}</small>`).join('')
  const divisions = Math.min(points.length - 1, 4)
  const times = Array.from({ length: divisions + 1 }, (_, i) => {
    const j = Math.round((i * (points.length - 1)) / Math.max(1, divisions))
    return `<small>${axisLabel(points[j].time)}</small>`
  }).join('')
  let line = '',
    area = '',
    markers = '',
    start
  for (const [i, v] of values.entries()) {
    if (v === null) continue
    if (values[i - 1] == null) start = i
    const segment = (i === start ? 'M' : 'L') + x(i) + ' ' + y(v)
    line += segment
    area += segment
    if (values[i + 1] == null) {
      area += 'V300H' + x(start) + 'Z'
      // A single populated interval must remain visible even between gaps.
      if (start === i || i === values.length - 1) markers += 'M' + x(i) + ' ' + y(v) + 'h0.01'
    }
  }
  const targets = points
    .map((p, i) => {
      const value = values[i]
      const left = Math.max(0, x(i - 0.5))
      const right = Math.min(1000, x(i + 0.5))
      const items = [[cache ? 'green' : 'blue', label, value === null ? 'Keine Daten' : num(value) + unit]]
      if (!unavailable(p)) {
        if (cache) items.push(['green', 'Cache-Treffer', num(p.cached)])
        items.push(['blue', field === 'ratio' ? 'Cachefähig' : 'Alle Anfragen', num(p[base] ?? 0)])
      }
      return `<g ${tipAttr(intervalTitle(p), items)}>
      <rect x="${left}" y="0" width="${right - left}" height="300" fill="transparent"/>
      <path class="guide" d="M${x(i)} 0V300"/>
      ${value === null ? '' : `<path class="focus-point" d="M${x(i)} ${y(value)}h0.01"/>`}
    </g>`
    })
    .join('')
  return `<div class="time-line${cache ? ' cache-line' : ''}" id="${id}"><div class="time-scale">${ticks}</div>
    <svg ${plotAttr} role="img" aria-label="${label} in ${cache ? 'Prozent' : 'Millisekunden'} ${intervalText()}" viewBox="0 0 1000 300" preserveAspectRatio="none">
      <defs><linearGradient id="${id}-fill" x2="0" y2="1"><stop stop-color="var(--curve)" stop-opacity=".2"/><stop offset="1" stop-color="var(--curve)" stop-opacity=".02"/></linearGradient></defs>
      <path class="grid-lines" d="M0 0H1000M0 75H1000M0 150H1000M0 225H1000M0 300H1000"/>
      <path d="${area}" fill="url(#${id}-fill)"/>
      <path class="curve" d="${line}"/><path class="end-point" d="${markers}"/>
      ${targets}
    </svg>
    <div class="time-axis">${times}</div></div>`
}
function responseChart(series) {
  const measured = series.filter((p) => p.total)
  if (!measured.length) return empty('Keine Abfragen im gewählten Zeitraum.')
  const means = measured.map((p) => p.ms / p.total)
  const count = measured.reduce((n, p) => n + p.total, 0)
  const mean = measured.reduce((n, p) => n + p.ms, 0) / count
  const metrics = [
    ['Ø Antwortzeit', mean],
    ['Schnellstes Intervall', Math.min(...means)],
    ['Langsamstes Intervall', Math.max(...means)],
  ]
  return `<div class="response-metrics">${metrics.map(([title, value]) => `<div><small>${title}</small><strong>${num(value)} ms</strong></div>`).join('')}</div>
    ${timeLine(series)}
    <p class="response-key">Durchschnitt ${intervalText()} · ${num(count)} ${count === 1 ? 'Anfrage' : 'Anfragen'} inklusive Cache-Treffern</p>`
}
const validationStates = [
  ['secure', 'Gültig', 'Signatur und Vertrauenskette bestätigt', 'green'],
  ['insecure', 'Unsigniert', 'Keine signierte Delegation', 'blue'],
  ['bogus', 'Ungültig', 'DNSSEC-Prüfung fehlgeschlagen', 'red'],
  ['indeterminate', 'Unbestimmt', 'Prüfung nicht abgeschlossen', 'yellow'],
]
function analytics(data) {
  const series = periodSeries(data)
  const counts = validationStates.map(([key]) => series.reduce((n, r) => n + (r[key] ?? 0), 0))
  const total = counts.reduce((a, b) => a + b, 0)
  const hint = total
    ? num(total) + ' Antworten mit DNSSEC-Status einschließlich Cache-Treffern.'
    : state.config.dnssec
      ? 'Noch keine Prüfergebnisse im gewählten Zeitraum.'
      : 'Aktiviere die lokale Prüfung unter „Upstream-Server“.'
  const metrics = validationStates
    .map(([key, label, help, color], i) => {
      const pct = total ? (100 * counts[i]) / total : 0
      return `<div class="validation-stat ${key}" ${plotAttr} ${tipAttr(help, [
        [color, label, num(counts[i])],
        [color, 'Anteil', total ? num(pct) + ' %' : '–'],
      ])}>
    <span>${label}</span><b>${num(counts[i])}</b><small>${total ? num(pct) + ' %' : '–'}</small>
    <progress max="100" value="${pct}" aria-label="${label}"></progress></div>`
    })
    .join('')
  const lists = leaderCards(data.leaders, undefined, data.domainRanks)
  return (
    card(
      'DNSSEC',
      `<div class="validation-grid">${metrics}</div><p>${hint} Lokale Regeln und Anfragen mit deaktivierter Prüfung sind ausgenommen.</p>`,
      `<a class="button btn" href="#upstreams">Prüfung ${state.config.dnssec ? 'aktiv' : 'aus'} ${icon('arrow')}</a>`,
    ) + `<div class="leaders split-leaders">${lists}</div>`
  )
}
let cacheName = '',
  cachePage = 0,
  cacheSeq = 0

const checked = (yes) => (yes ? 'checked' : '')
const lines = (text) =>
  text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
const checkField = (name, title, yes, value = 'on') => `<label class="form-label form-check">
<input class="form-check-input" type="checkbox" name="${name}" value="${esc(value)}" ${checked(yes)}>
<span class="form-check-label">${esc(title)}</span></label>`
const textLines = (name, title, values, hint, rows = 3) => `<label class="form-label">${title}
<textarea class="form-control" rows="${rows}" name="${name}" placeholder="${hint}" spellcheck="false">${esc((values ?? []).join('\n'))}</textarea></label>`
function groupEditor(p = {}) {
  const c = state.config
  const days = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
  const s = p.schedule
  const time = (n) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
  const sources = c.upstreams.filter((u) => !c.fallbacks.includes(u))
  return card(
    p.id ? 'Gruppe bearbeiten' : 'Neue Gruppe',
    `
  <form id="groupEditor" data-id="${esc(p.id ?? '')}">
    <label class="form-label">Gruppenname<input class="form-control" name="name" maxlength="50" required value="${esc(p.name ?? '')}" placeholder="Familie"></label>
    <ul class="nav nav-tabs" role="tablist" aria-label="Gruppeneinstellungen">
      ${[
        ['members', 'Geräte & Netze'],
        ['rules', 'Filter'],
        ['schedule', 'Zeitplan'],
        ['routing', 'DNS-Auflösung'],
      ]
        .map(
          ([key, title], i) =>
            `<li class="nav-item" role="presentation"><button type="button" class="btn nav-link ${i ? '' : 'active'}" role="tab" data-bs-toggle="tab" id="group-tab-${key}" data-bs-target="#group-${key}" aria-controls="group-${key}" aria-selected="${i === 0}">${title}</button></li>`,
        )
        .join('')}
    </ul>
    <div class="tab-content">
    <div id="group-members" class="tab-pane active" role="tabpanel" aria-labelledby="group-tab-members">
    <fieldset><legend class="form-label">Geräte mit DoH-Schlüssel</legend><div class="choices">${c.devices.map((d) => checkField('devices', d.name, p.devices?.includes(d.id), d.id)).join('') || '<a href="#clients">Gerät verbinden</a>'}</div></fieldset>
    <div class="group-grid">
    ${textLines('clients', 'Geräte mit Namen', p.clients, '192.0.2.10 Tablet')}
    ${textLines('ranges', 'IP-Adressen und Netze', p.ranges, '192.0.2.0/24\n2001:db8:1::/64')}
    </div>
    <div class="form-hint">Ein Eintrag pro Zeile. Bei VPNs trägst du das Clientnetz ein. Resolvia wählt zuerst den Geräteschlüssel, danach das genaueste Netz.</div>
    </div>
    <div id="group-rules" class="tab-pane" role="tabpanel" aria-labelledby="group-tab-rules">
    ${!c.filtering ? '<div class="alert alert-warning">Die Filterung ist für alle Gruppen ausgeschaltet.</div>' : ''}
    <div class="choices">${checkField('filtering', 'Filter anwenden', p.filtering !== false)}${checkField('safeSearch', 'SafeSearch für Google, Bing und YouTube', p.safeSearch)}</div>
    <fieldset><legend class="form-label">Blocklisten</legend>
      ${checkField('allLists', 'Alle aktiven und künftigen Listen verwenden', p.lists == null)}
      <div id="listChoices" class="choices" ${p.lists == null ? 'hidden' : ''}>${c.lists.map((l) => checkField('lists', l.name + (l.enabled ? '' : ' (inaktiv)'), p.lists?.includes(l.id), l.id)).join('') || '<a href="#filters">Blockliste hinzufügen</a>'}</div>
    </fieldset>
    <fieldset><legend class="form-label">Dienste sperren</legend><div class="choices">${state.serviceCatalog.map((k) => checkField('services', k, p.services?.includes(k), k)).join('')}</div></fieldset>
    <div class="group-grid">
    ${textLines('deny', 'Domains sperren', p.deny, 'spiele.example')}
    ${textLines('allow', 'Domains erlauben', p.allow, 'lernen.example')}
    </div>
    <div class="form-hint">Eine Domain pro Zeile. Die Freigabe gilt auch für Subdomains und hat Vorrang vor allen Sperren.</div>
    </div>
    <div id="group-schedule" class="tab-pane" role="tabpanel" aria-labelledby="group-tab-schedule">
    ${checkField('scheduled', 'Nur zu bestimmten Zeiten filtern', !!s)}
    <p class="form-hint">Ohne Zeitplan gelten die Filter rund um die Uhr. DNS-Umschreibungen und Upstreams gelten auch in Filterpausen.</p>
    <div id="filterTime" ${s ? '' : 'hidden'}>
    <div class="choices mb-2">${[1, 2, 3, 4, 5, 6, 0].map((d) => checkField('days', days[d], s?.days.includes(d) ?? true, d)).join('')}</div>
    <div class="group-grid">
      <label class="form-label">Von<input class="form-control" name="start" type="time" required value="${time(s?.start ?? 1200)}"></label>
      <label class="form-label">Bis<input class="form-control" name="end" type="time" required value="${time(s?.end ?? 420)}"></label>
      <label class="form-label">Zeitzone<input class="form-control" name="zone" required value="${esc(s?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone)}"></label>
    </div><div class="form-hint">Über Mitternacht zählt der Tag, an dem die Sperre beginnt.</div></div>
    </div>
    <div id="group-routing" class="tab-pane" role="tabpanel" aria-labelledby="group-tab-routing">
    <fieldset><legend class="form-label">Upstreams</legend><div class="choices">${sources.map((u) => checkField('upstreams', u, p.upstreams?.includes(u), u)).join('')}</div>
      <div class="form-hint">Ohne Auswahl gelten alle regulären Server. Ersatzserver gelten für alle Gruppen.</div></fieldset>
    ${textLines('rewrites', 'DNS-Umschreibungen', p.rewrites, 'nas.example 192.0.2.15\nwiki.example docs.example')}
    <div class="form-hint">Trage pro Zeile eine Domain und eine IP-Adresse oder einen Zielnamen ein.</div>
    </div></div>
    <div class="btn-list"><button class="btn btn-primary" type="submit">Gruppe speichern</button>
    <button class="btn" type="button" data-click="closeGroup">Abbrechen</button></div>
  </form>`,
  )
}
let activeClient, clientReport
function openClient(name, alias) {
  if (page === 'log') scope = logScope
  insight.close()
  activeClient = { name, alias }
  if (location.hash === '#client') {
    render()
    scrollTo(0, 0)
  } else location.hash = 'client'
}
function eraseClientButton(name, alias) {
  if (readonly()) return ''
  const title = 'Statistik löschen · ' + (alias ? '/dns-query/' : '') + name
  return `<button type="button" class="btn btn-icon btn-ghost-danger btn-sm flex-shrink-0" data-click="eraseClient"
    data-id="${esc(scope)}" data-name="${esc(name)}" data-alias="${!!alias}" title="${esc(title)}" aria-label="${esc(title)}">${icon('trash')}</button>`
}
function clientRows(selected, extra = []) {
  const clients = new Map()
  function add(name, alias, group = '', label = '') {
    const key = JSON.stringify([name, alias])
    if (!clients.has(key)) clients.set(key, { name, alias, group, label })
  }
  for (const device of state.config.devices)
    add(device.name, false, state.config.profiles.find((p) => p.devices.includes(device.id))?.name)
  for (const p of state.config.profiles) {
    for (const row of p.clients) {
      const [ip, ...parts] = row.split(/\s+/)
      add(ip, false, p.name, parts.join(' '))
    }
    for (const ip of p.ranges) if (!ip.includes('/')) add(ip, false, p.name)
  }
  for (const { ip, name } of state.config.clientLabels ?? []) add(ip, false, '', name)
  for (const [name, , alias, address] of selected?.leaders?.[0] ?? []) {
    add(name, !!alias)
    clients.get(JSON.stringify([name, !!alias])).address = address
  }
  for (const row of extra) {
    const alias = !!row.publicName
    add(row.client, alias)
    const client = clients.get(JSON.stringify([row.client, alias]))
    if (row.publicIP && !client.address) client.address = { ip: row.publicIP, time: row.time }
  }
  return [...clients.values()]
    .map(
      ({ name, alias, group, label, address }) =>
        `<div class="d-flex align-items-center gap-1"><button type="button" class="list-group-item list-group-item-action d-flex align-items-center gap-2 text-start h-100"
      data-client="${esc(name)}" data-public="${alias}">${icon('clients')}
      <span class="text-break me-auto"><bdi>${label ? esc(label) + '<small class="d-block">' + esc(name) + '</small>' : clientLabel(name, alias)}</bdi>${addressLine(name, address)}</span>
      ${alias ? publicMarker : group ? badge(group, 'cached') : ''}${icon('arrow')}</button>${eraseClientButton(name, alias)}</div>`,
    )
    .join('')
}
function filterDirectory() {
  const value = $('#findClient').value.trim().toLowerCase()
  const path = value.startsWith('/dns-query/')
  const term = path ? value.slice(11) : value
  let found = false
  for (const row of $('#clientDirectory').children) {
    row.hidden = (path && !row.querySelector('[data-public="true"]')) || !row.textContent.toLowerCase().includes(term)
    if (!row.hidden) found = true
  }
  $('#noClients').hidden = found
}
async function expandDirectory() {
  const directory = $('#clientDirectory')
  const note = $('#directoryNote')
  if (!directory || directory.dataset.loaded) return
  directory.dataset.loaded = 'true'
  note.textContent = 'Weitere Clients werden geladen …'
  try {
    const report = await api('rankings?' + periodQuery(true) + '&view=' + encodeURIComponent(scope))
    if (!directory.isConnected) return
    Object.assign(state.clientNames, report.clientNames)
    directory.report = report
    directory.innerHTML = clientRows(report, directory.additional?.values())
    filterDirectory()
    note.textContent = (report.missing?.length ? 'Fehlende Berichte · ' + report.missing.join(', ') + '. ' : '') +
      'Die Rangliste umfasst bis zu 500 Clients.'
  } catch {
    if (!directory.isConnected) return
    delete directory.dataset.loaded
    note.textContent = 'Weitere Clients konnten nicht geladen werden.'
  }
}
// Request log pages only on demand. A name and a public path can have the same spelling.
async function searchLoggedClients(btn) {
  const directory = $('#clientDirectory')
  const field = $('#findClient')
  const value = field.value.trim()
  const search = value.replace(/^\/dns-query\//i, '')
  const { rows, next, missing, clientNames } = await api('queries', {
    view: scope, search, before: directory.cursor || 0,
  })
  if (!directory.isConnected || value !== field.value.trim()) return
  directory.cursor = next
  directory.additional ??= new Map()
  for (const row of rows) {
    const key = JSON.stringify([row.client, !!row.publicName])
    if (!directory.additional.has(key)) directory.additional.set(key, row)
  }
  Object.assign(state.clientNames, clientNames)
  directory.innerHTML = clientRows(directory.report ?? (scope ? state.dashboard?.data : state), directory.additional.values())
  filterDirectory()
  btn.textContent = next ? 'Weitere Abfragen durchsuchen' : 'Protokoll erneut durchsuchen'
  $('#logSearchNote').textContent = (missing?.length ? 'Fehlende Berichte · ' + missing.join(', ') + '. ' : '') +
    (next ? 'Weitere Abfragen sind vorhanden.' : 'Ende des gespeicherten Protokolls.')
}
function clientDirectory(selected) {
  const rows = clientRows(selected)
  return card(
    'Clientstatistik',
    `<p class="mb-2">Suche nach Geräten, IP-Adressen oder öffentlichen DoH-Pfaden. Das gespeicherte Protokoll enthält auch Clients außerhalb der Rangliste.</p>
    <div class="d-flex flex-wrap gap-2 mb-2">
      <input class="form-control flex-fill w-auto" type="search" maxlength="255" id="findClient" aria-label="Client suchen" placeholder="Name, Gruppe oder IP-Adresse suchen …">
      ${state.config.logging ? button('searchLoggedClients', 'Protokoll durchsuchen') : ''}
    </div>
    <div id="directoryNote" role="status" class="text-secondary small mb-2"></div>
    <div id="logSearchNote" role="status" class="text-secondary small mb-2"></div>
    <div class="list-group" id="clientDirectory">${rows}</div><p id="noClients" ${rows ? 'hidden' : ''}>Keine passenden Clients.</p>`,
    '<div class="btn-list">' +
      (selected ? button('inspect', 'Rangliste', 'clients', 'btn-sm', '0') : '') +
      '<a class="btn btn-sm" href="#clients">Gerät verbinden</a></div>',
  )
}
function clientPage() {
  clientReport = null
  return `<div class="d-flex align-items-center flex-wrap gap-2">
    <a class="btn btn-sm" href="#profiles">Clients &amp; Gruppen</a>${icon('arrow')}
    <strong class="text-break">${clientLabel(activeClient.name, activeClient.alias)}</strong>
    ${activeClient.alias ? publicMarker : ''}
    ${button('clientLog', 'Live-Abfragen', 'log', 'btn-sm')}
    ${readonly() ? '<small class="ms-auto">Zum Löschen öffne die Statistik am Hauptserver.</small>' : button('eraseClient', 'Statistik löschen', 'trash', 'btn-sm btn-outline-danger ms-auto', scope)}</div>
    <div id="eraseStatus" class="notice" role="status" hidden></div>
    ${dashboardScope(true)}
    <div id="clientDashboard" class="d-grid gap-3"><p role="status">Abfragen werden ausgewertet …${scope ? ' Die Knoten haben bis zu 25 Sekunden Zeit zu antworten.' : ''}</p></div>`
}
async function showClient() {
  const target = $('#clientDashboard')
  const params = new URLSearchParams(periodQuery())
  const range =
    period === 'custom' ? { from: Number(params.get('from')), to: Number(params.get('to')) } : period
  function renderReport(report) {
    if (!target.isConnected) return
    const { stats, rows, missing = [], truncated } = report
    if (!stats)
      throw Error('Für die Clientstatistik müssen die beteiligten Knoten mindestens Version 0.7.7 verwenden.')
    state.period = { from: stats.from, to: stats.to }
    for (const point of stats.series)
      point.available = Math.min(point.until, Math.max(point.time, stats.available))
    clientReport = {
      ...stats,
      missing,
      rows,
      truncated,
      filter: { field: 'client', ...activeClient, period: state.period, range: 'dashboard', view: scope },
    }
    const notes = [
      missing.length && 'Fehlende Berichte · ' + missing.map(esc).join(', '),
      !state.config.logging && 'Die Protokollierung ist ausgeschaltet.',
      state.config.logging &&
        stats.partial &&
        'Das Abfrageprotokoll deckt den Zeitraum nicht vollständig ab. Prüfe die Aufbewahrung und die Protokollierung.',
      truncated && 'Die Domainranglisten berücksichtigen bis zu 500 Domains je Knoten und insgesamt.',
    ]
      .filter(Boolean)
      .map((text) => '<p class="notice">' + text + '</p>')
      .join('')
    const data = stats.series.some((p) => p.total)
      ? dashboardBody(clientReport, '', true)
      : card(
          'Clientstatistik',
          empty(
            report.pending
              ? 'Weitere Knoten antworten noch …'
              : 'Für diesen Client sind im gewählten Zeitraum keine Abfragen gespeichert.',
          ),
        )
    target.innerHTML =
      `<div class="d-flex gap-2 align-items-center flex-wrap text-secondary">
      <span class="text-break">Letzte öffentliche IP ${stats.publicAddress ? ipLink(stats.publicAddress.ip) : 'unbekannt'}${stats.publicAddress ? ' · ' + date(stats.publicAddress.time) : ''}</span>
      <span class="ms-auto">${esc(periodText())} · ${intervalText()} · Gespeicherte Abfragen · Stand ${clock(Date.now())}</span>
      ${period === 'custom' ? button('editDates', 'Ändern') : ''}</div>` +
      (report.pending
        ? '<div class="alert alert-info mb-0" role="status"><span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Zwischenstand · Warte auf ' +
          report.pending.map(esc).join(', ') +
          '</div>'
        : '') +
      notes +
      data
    if (report.pending) for (const button of target.querySelectorAll('button')) button.disabled = true
  }
  try {
    const report = await api(
      'relations',
      {
        field: 'client',
        ...activeClient,
        range: 'dashboard',
        view: scope,
        period: range,
        clientStats: true,
        progress: scope === '*',
      },
      renderReport,
    )
    renderReport(report)
  } catch (e) {
    if (target.isConnected) target.textContent = e.message
  }
}
function clientCharts(data) {
  const { rows, series } = data
  const domains = (field) =>
    rows
      .filter((r) => r[field])
      .sort((a, b) => b[field] - a[field])
      .map((r) => [r.name, r[field]])
  const ranking = (title, items) =>
    card(
      title,
      items.length
        ? items
            .slice(0, 10)
            .map(
              ([name, n], i) =>
                `<div class="rank"><small>${i + 1}</small><span title="${esc(name)}">${esc(name)}</span><b>${num(n)}</b></div>`,
            )
            .join('')
        : empty('Keine Einträge'),
    )
  return (
    '<div class="manage-grid">' +
    card(
      'Anteil der Cache-Treffer',
      timeLine(series, 'share') +
        '<p>Cache-Treffer im Verhältnis zu allen Anfragen dieses Clients.</p>',
    ) +
    card('Antwortzeit im Verlauf', timeLine(series, 'latency'), inspectButton('latency')) +
    '</div>' +
    `<div class="manage-grid">${ranking(groups[3], domains('allowed'))}${ranking(groups[4], domains('blocked'))}</div>
    <div class="leaders">${ranking(groups[1], data.upstreams)}${ranking('Protokolle', data.protocols)}${ranking('Abfragetypen', data.types)}</div>` +
    card(
      'Abgefragte Domains',
      '<p>Anfragen, Sperren und Antwortzeiten je Domain im gewählten Zeitraum.</p>',
      button('clientDomains', 'Domains anzeigen', 'globe'),
    ) +
    dailyTable(selectedDays(series))
  )
}
function profiles() {
  const selected = scope ? state.dashboard?.data : state
  const missing = scope ? (state.dashboard?.missing ?? []) : []
  const rows = state.config.profiles
    .map((p) => {
      const totals = selected?.profileTotals?.[p.id] ?? {}
      const devices = p.clients.length + p.devices.length
      const paused = p.pauseUntil > Date.now()
      const mode =
        !p.filtering || !state.config.filtering
          ? badge('Aus')
          : paused
            ? badge('Pause bis ' + clock(p.pauseUntil), 'warning')
            : p.schedule
              ? badge('Zeitplan', 'cached')
              : badge('Aktiv', 'forward')
      return `<tr><td data-label="Gruppe"><strong>${esc(p.name)}</strong><small>${devices === 1 ? '1 Gerät' : devices + ' Geräte'} · ${p.ranges.length === 1 ? '1 IP oder Netz' : p.ranges.length + ' IPs oder Netze'}</small></td>
      <td data-label="Filter">${mode}<small>${p.lists === null ? 'Alle aktiven Listen' : p.lists.length === 1 ? '1 Liste' : p.lists.length + ' Listen'} · ${p.services.length === 1 ? '1 Dienst' : p.services.length + ' Dienste'}</small></td>
      <td data-label="Abfragen">${num(totals.total ?? 0)}<small>${num(totals.blocked ?? 0)} blockiert · ${num(totals.cached ?? 0)} aus dem Cache</small></td>
      <td data-label="Ø Antwortzeit">${totals.total ? num(totals.ms / totals.total) + ' ms' : '–'}<small>${num(totals.errors ?? 0)} Fehler</small></td>
      ${
        readonly()
          ? ''
          : `<td><div class="btn-list">${button('editGroup', 'Bearbeiten', 'edit', 'btn-sm', p.id)}
      ${p.filtering ? button(paused ? 'resumeGroup' : 'pauseGroup', paused ? 'Fortsetzen' : '15 min pausieren', '', 'btn-sm', p.id) : ''}
      ${button('removeGroup', 'Löschen', 'trash', 'btn-sm danger', p.id)}</div></td>`
      }
    </tr>`
    })
    .join('')
  return (
    '<div id="groupPanel"></div><div id="groupOverview" class="d-grid gap-3">' +
    rangeInfo() +
    dashboardScope() +
    card(
      'Gruppen',
      `<p>Geräte ohne Gruppe verwenden die allgemeinen Einstellungen.</p>
    ${!selected?.profileTotals ? '<p class="notice">Für diese Auswahl fehlen Gruppenstatistiken.</p>' : missing.length ? '<p class="notice">Fehlende Berichte · ' + esc(missing.join(', ')) + '</p>' : ''}` +
        (rows
          ? `<div class="table-responsive profile-table"><table class="table table-vcenter"><thead><tr><th>Gruppe</th><th>Filter</th><th>Abfragen</th><th>Ø Antwortzeit</th>${readonly() ? '' : '<th>Aktionen</th>'}</tr></thead><tbody>${rows}</tbody></table></div>`
          : empty('Noch keine Gruppe. Ordne Geräte per IP-Adresse, Netz oder DoH-Schlüssel zu.')),
      readonly() ? '' : button('editGroup', 'Neue Gruppe', 'plus', 'primary'),
    ) +
    clientDirectory(selected) +
    '</div>'
  )
}
function groupInput(form, data) {
  const all = (k) => new FormData(form).getAll(k)
  const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
  return {
    name: data.name,
    clients: lines(data.clients),
    ranges: lines(data.ranges),
    devices: all('devices'),
    filtering: !!data.filtering,
    safeSearch: !!data.safeSearch,
    lists: data.allLists ? null : all('lists'),
    services: all('services'),
    deny: lines(data.deny),
    allow: lines(data.allow),
    rewrites: lines(data.rewrites),
    upstreams: all('upstreams'),
    schedule: data.scheduled
      ? { days: all('days').map(Number), zone: data.zone, start: minutes(data.start), end: minutes(data.end) }
      : null,
  }
}
function performancePage() {
  return '<div id="performanceView" class="d-grid gap-3"><p role="status">Messwerte werden geladen …</p></div>'
}
function clusterCache(nodes) {
  const labels = ['Knoten', 'Cache-Limit', 'Belegt', 'Auslastung', 'Vorgeladene Domains', 'Vorladeanfragen']
  const count = (value) => (Number.isSafeInteger(value) ? num(value) : '–')
  function row(n) {
    const here = n.node === state.cluster.name
    const stamp = n.seen ? new Date(n.seen).toLocaleTimeString('de-AT') : 'Kein aktueller Bericht'
    const used = n.capacity > 0 && n.cache != null ? (n.cache / n.capacity) * 100 : null
    const bar =
      used == null
        ? '–'
        : `<div class="d-flex align-items-center gap-2"><div class="progress progress-sm flex-fill" aria-hidden="true"><svg width="${used}%" height="100%" class="progress-bar"></svg></div><span>${used > 0 && used < 0.1 ? '&lt; 0,1' : num(used)} %</span></div>`
    const cells = [
      `<strong>${esc(n.node)}</strong> ${here ? badge('Hier', 'cached') : ''}<small class="text-secondary"> ${stamp}</small>`,
      n.capacity === 0 ? 'Aus' : count(n.capacity),
      count(n.cache),
      bar,
      n.preloaded == null ? '–' : badge(count(n.preloaded), 'cached'),
      count(n.warmed),
    ]
    return (
      '<tr>' +
      cells
        .map(
          (value, i) =>
            `<td class="${i ? 'text-xl-end' : 'text-break'}" data-label="${labels[i]}">${value}</td>`,
        )
        .join('') +
      '</tr>'
    )
  }
  return card(
    'Cache im Cluster',
    `<div class="table-responsive mt-0"><table aria-label="Cache je Knoten" class="table table-vcenter table-mobile-xl cluster-cache mb-0">
    <thead><tr>${labels.map((label, i) => `<th scope="col" class="${i ? 'text-end' : ''}">${label}</th>`).join('')}</tr></thead>
    <tbody>${nodes.map(row).join('')}</tbody></table></div>
    <p class="form-hint mt-3">Limit und Belegung in Einträgen. Jede vorgeladene Domain mit gültiger Antwort zählt einmal. Vorladeanfragen zählen seit dem Start des jeweiligen Knotens.</p>`,
    badge(nodes.filter((n) => n.capacity != null).length + ' von ' + nodes.length + ' mit Cache-Daten'),
  )
}
async function showPerformance() {
  const box = $('#performanceView')
  if (!box) return
  try {
    const { local: m, nodes } = await api('performance')
    if (!box.isConnected || activeTip) return
    const ms = (n) => (n == null ? '–' : num(Math.round(n * 1000) / 1000) + ' ms')
    const count = (n) => (n == null ? '–' : num(n))
    const pct = (n, total) => (total ? num((n * 100) / total) + ' %' : '–')
    const grid = (items) =>
      '<div class="row row-cards g-3">' +
      items
        .map(
          ([title, value, detail]) =>
            `<div class="col-6 col-xl-3"><section class="card h-100"><div class="card-body"><div class="subheader">${title}</div><div class="h1 my-2">${value}</div><div class="text-secondary small">${detail}</div></div></section></div>`,
        )
        .join('') +
      '</div>'
    const table = (headers, rows) =>
      `<div class="table-responsive"><table class="table table-vcenter mb-0"><thead><tr>${headers.map((h, i) => '<th class="' + (i ? 'text-end' : '') + '">' + h + '</th>').join('')}</tr></thead><tbody>${rows.map((row) => '<tr>' + row.map((v, i) => `<td class="${i ? 'text-end' : 'text-wrap text-break'}">${v}</td>`).join('') + '</tr>').join('')}</tbody></table></div>`
    const pair = (a, b) =>
      `<div class="row row-deck g-3"><div class="col-lg-6">${a}</div><div class="col-lg-6">${b}</div></div>`
    const max = Math.max(...m.series, 1)
    const points = m.series.map((v, i) => (i + 0.5) + ',' + (98 - (96 * v) / max))
    const line = points.length === 1 ? '0,' + points[0].split(',')[1] + ' 1,' + points[0].split(',')[1] : points.join(' ')
    const targets = m.series
      .map((v, i) => {
        const label =
          i === m.series.length - 1 ? 'Letzte Sekunde' : 'Vor ' + (m.series.length - i) + ' Sekunden'
        return `<rect x="${i}" width="1" height="100" fill="transparent" ${tipAttr(label, [['blue', 'Anfragen/s', num(v)]])}/>`
      })
      .join('')
    const distribution = (label, v) => [label, ms(v.p50), ms(v.p95), ms(v.p99)]
    const workers = [
      ['Hauptthread', num(m.cpu) + ' %', num(m.active)],
      ...m.workers.map((w, i) => ['DNS ' + (i + 1), num(w.cpu) + ' %', num(w.pending)]),
    ]
    const transports = { udp: 'UDP', tcp: 'TCP', tls: 'DoT', h2: 'HTTP/2', quic: 'QUIC' }
    const upstreams = nodes.flatMap((node) =>
      (node.upstreams ?? []).map((u) => [esc(u.name), esc(node.node), ms(u.p95)]),
    )
    const log = m.log
    if (log.cpu != null) workers.push(['Protokoll', num(log.cpu) + ' %', num(log.queued)])
    box.innerHTML =
      `<div class="d-flex align-items-center gap-2 flex-wrap">${badge(state.cluster.name, 'forward')}<span class="text-secondary">Live · Stand ${clock(Date.now())} · Aktualisierung alle 10 Sekunden</span></div>` +
      grid([
        ['Anfragen/s', num(m.qps), 'Spitze seit Start · ' + num(m.peak)],
        ['Antwortzeit P95', ms(m.latency.p95), 'Letzte ' + num(m.latency.count) + ' Antworten'],
        ['Event-Loop-Verzögerung', ms(m.lag), 'P95 der letzten Sekunde'],
        [
          'Protokollwarteschlange',
          num(log.queued ?? 0) + ' / 32',
          !state.config.logging
            ? 'Protokoll deaktiviert'
            : log.failed
              ? 'Schreibfehler'
              : log.fallback
                ? 'Speichert im Hauptthread'
                : num(log.pending) + ' Einträge im offenen Stapel',
        ],
      ]) +
      (nodes.length > 1 ? clusterCache(nodes) : '') +
      pair(
        card(
          'Anfragen pro Sekunde',
          targets
            ? `<div class="text-secondary small">${num(max)} Anfragen/s</div><svg class="w-100" height="116" viewBox="0 0 ${m.series.length} 100" preserveAspectRatio="none" ${plotAttr} role="img" aria-label="DNS-Anfragen pro Sekunde">
              <polyline points="${line}" stroke="var(--tblr-primary)" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" fill="none"/>
              ${targets}</svg><div class="d-flex justify-content-between small text-secondary"><span>Vor ${num(m.series.length)} s</span><span>Jetzt</span></div>`
            : empty('Noch keine Messung.'),
        ),
        card(
          'Antwortzeiten',
          table(
            ['Messung', 'P50', 'P95', 'P99'],
            [distribution('Resolver', m.latency), distribution('DNSSEC', m.validation)],
          ) +
            '<p class="form-hint mt-3">P95 ist die Zeit, in der 95 % der Messungen abgeschlossen waren. Jeweils bis zu 4096 Messungen seit dem Start. DNSSEC umfasst auch das Laden der Nachweise.</p>',
        ),
      ) +
      pair(
        card(
          'Prozessorlast',
          table(['Thread', 'CPU', 'Offen'], workers) +
            `<p class="form-hint mt-3">Bis zu ${m.limit} DNS-Worker bei Bedarf · ${num(m.failures)} Ausfälle · ${num(log.stalls ?? 0)} Wartephasen beim Speichern</p>`,
        ),
        card(
          nodes.length > 1 ? 'Lokaler Cache' : 'Cache und Vorladen',
          table(
            ['Kennzahl', 'Wert'],
            [
              ['Belegt', num(m.cache) + ' / ' + num(m.capacity)],
              ['Häufig genutzt', num(m.protected)],
              ['Verdrängt', num(m.evictions)],
              [
                'Vor Ablauf erneuert',
                num(m.refreshed) + ' / ' + num(m.prefetches) + ' · ' + pct(m.refreshed, m.prefetches),
              ],
              ['Vorgeladene Domains', count(m.preloaded)],
              ['Aus dem Cluster angefragt', num(m.warmed)],
            ],
          ) +
            '<p class="form-hint mt-3">Verdrängung und Erneuerung gelten für die Aufbewahrungszeit. Cluster-Anfragen zählen seit dem Start.</p>',
        ),
      ) +
      pair(
        card(
          'Verbindungen seit dem Start',
          table(
            ['Transport', 'Neu', 'Wiederverwendet'],
            Object.entries(m.counts).map(([k, v]) => [transports[k], num(v.opened), num(v.reused)]),
          ) +
            `<p class="form-hint mt-3">${num(m.hedges)} vorgezogene Ersatzanfragen an weitere Upstreams.</p>`,
        ),
        card(
          'Upstream-Zeiten je Knoten',
          upstreams.length ? table(['Upstream', 'Knoten', 'P95'], upstreams) : empty('Noch keine Berichte.'),
        ),
      ) +
      (nodes.length > 1
        ? card(
            'Cluster',
            table(
              ['Knoten', 'Anfragen/s', 'Spitze', 'P95', 'Stand'],
              nodes.map((n) => [
                esc(n.node),
                count(n.qps),
                count(n.peak),
                ms(n.p95),
                n.seen ? clock(n.seen) : 'Kein Bericht',
              ]),
            ),
          )
        : '')
  } catch (e) {
    if (box.isConnected) box.textContent = e.message
  }
}

function cacheOptions() {
  const c = state.config
  return card(
    'Cache-Verhalten',
    `<form id="cachePolicy"><fieldset ${readonly() ? 'disabled' : ''}>
    ${checkField('prefetch', 'Häufige Antworten vor Ablauf erneuern', c.prefetch)}
    ${checkField('warmup', 'Häufige Domains im Cluster vorladen', c.warmup)}
    <p class="form-hint">Die Knoten teilen häufige A- und AAAA-Anfragen ohne Gerätenamen und lösen sie selbst auf. Gruppen und interne Zonen bleiben ausgenommen.</p>
    ${checkField('negative', 'NXDOMAIN mit gültigem SOA-Eintrag bis zu 5 Minuten speichern', c.negative)}
    <label class="form-label">Bei einem Ausfall abgelaufene Antworten verwenden
    <select name="staleSeconds" class="form-select">${[...new Set([0, 60, 300, 900, 3600, 86400, c.staleSeconds])].map((n) => `<option value="${n}" ${n === c.staleSeconds ? 'selected' : ''}>${n ? num(n / 60) + ' Minuten' : 'Aus'}</option>`).join('')}</select></label>
    <p class="form-hint">Nur für positive Antworten. DNSSEC, interne Zonen und negative Antworten bleiben ausgenommen.</p>
    ${readonly() ? '' : '<button class="btn btn-primary mt-3" type="submit">Speichern</button>'}
  </fieldset></form>`,
  )
}

function cache() {
  return (
    `<div id="cacheMetrics"></div>` +
    cacheOptions() +
    card(
      'Gespeicherte Antworten',
      `<p>Durchsuche den Cache von ${esc(state.cluster.name)} ohne eine neue DNS-Abfrage.</p>
    <form id="cacheLookup"><input class="form-control" name="name" aria-label="Domain im Cache" placeholder="example.org" maxlength="254" value="${esc(cacheName)}" autocomplete="off">
    <button class="btn btn-primary primary" type="submit">${icon('search')}Domain prüfen</button>
    <button class="btn" type="button" data-click="cacheAll">Alle anzeigen</button></form>
    <div id="cacheResults" aria-live="polite">Cache wird geladen …</div>`,
      button('cachePurge', 'Cache leeren', 'trash', 'danger'),
    ) +
    card(
      'Cache-Größe',
      `<p>Beim regulären Neustart und Update übernimmt dieser Server noch gültige Antworten mit ihrer Restlaufzeit. Ein Eintrag entspricht einer DNS-Antwort. Beim Verkleinern bleiben häufig genutzte Antworten bevorzugt erhalten. Im manuellen Modus deaktiviert 0 den Cache.</p>
    <p>Aktives Limit auf ${esc(state.cluster.name)} · ${num(state.effectiveLimit ?? state.config.cacheLimit)} Einträge ${state.config.autoCache ? '(automatisch)' : ''}</p>
    ${
      readonly()
        ? '<p class="notice">Das Größenlimit legt der Hauptserver fest.</p>'
        : `<form id="cacheLimit">${checkField('autoCache', 'Limit nach verfügbarem Arbeitsspeicher bestimmen', state.config.autoCache)}<label class="form-label">Manuelles Limit pro Server<input class="form-control" type="number" min="0" max="65536" step="1" name="cacheLimit" required value="${state.config.cacheLimit ?? 2048}"></label>
    <button class="btn btn-primary primary">Größe speichern</button></form>`
    }
    <p>Trefferquote und Zähler gelten für die eingestellte Aufbewahrungsdauer. Vermiedene Anfragen sind frische Treffer plus zusammengefasste Anfragen abzüglich der Versuche zur vorzeitigen Erneuerung. Die tatsächliche Zahl hängt von den Upstreams ab.</p>`,
    )
  )
}
async function showCache(name = cacheName, index = cachePage) {
  const seq = ++cacheSeq
  const results = $('#cacheResults')
  try {
    const c = await api('cache', { action: 'inspect', name, page: index })
    if (seq !== cacheSeq || !results?.isConnected) return
    cacheName = c.name
    cachePage = c.page
    const rate = c.hits + c.misses ? num((100 * c.hits) / (c.hits + c.misses)) + ' %' : '–'
    const metrics = [
      ['cache', 'Einträge', num(c.total) + ' / ' + num(c.limit)],
      ['pulse', 'Trefferquote', rate],
      ['arrow', 'Treffer', num(c.hits)],
      ['time', 'Antwortdaten', num(c.bytes / 1024) + ' KiB'],
      ['refresh', 'Erneuert / versucht', num(c.refreshed) + ' / ' + num(c.prefetches)],
      ['ban', 'NXDOMAIN aus dem Cache', num(c.negativeHits)],
      ['retention', 'Nach Ablauf genutzt', num(c.staleHits)],
      ['upstreams', 'Vermiedene Anfragen', num(Math.max(0, c.hits - c.staleHits + c.shared - c.prefetches))],
    ]
    $('#cacheMetrics').innerHTML =
      `<div class="metrics">${metrics.map(([symbol, title, value]) => `<section class="card metric"><i>${icon(symbol)}</i><div><p>${title}</p><strong>${value}</strong></div></section>`).join('')}</div>`
    const label = c.name
      ? `<div class="rv-line"><b>${esc(c.name)}</b>${c.matched ? badge('Im Cache', 'forward') : badge('Nicht im Cache', 'warning')}</div>`
      : ''
    const rows = c.entries
      .map(
        (item) => `<tr>
      <td data-label="Domain">${esc(item.name)}<small>${esc(item.source)}</small>${item.profile ? badge(item.profile) : ''}</td>
      <td data-label="Typ">${badge(item.type, 'cached')}${item.negative ? badge('NXDOMAIN') : item.stale ? badge('Abgelaufen', 'warning') : ''}</td>
      <td data-label="IP-Adressen">${item.addresses.map(esc).join('<br>') || '–'}${item.aliases.map((alias) => '<small>Alias · ' + esc(alias) + '</small>').join('')}</td>
      <td data-label="Restlaufzeit">${num(item.ttl)} s<small>bis ${new Date(item.expires).toLocaleTimeString('de-AT')}</small></td>
      <td data-label="Treffer">${num(item.hits)}</td>
      <td data-label="">${button('cacheRemove', 'Entfernen', 'trash', 'danger', item.name)}</td>
    </tr>`,
      )
      .join('')
    const table = rows
      ? `<div class="table-responsive scroll"><table class="table table-vcenter"><thead><tr><th>Domain / Upstream</th><th>Typ</th><th>IP-Adressen</th><th>Restlaufzeit</th><th>Treffer</th><th>Aktion</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : empty(
          !c.limit
            ? 'Cache deaktiviert.'
            : c.name
              ? 'Keine gültige Antwort für diese Domain gespeichert.'
              : 'Der Cache ist leer.',
        )
    results.innerHTML =
      label +
      table +
      `<div class="rv-line"><small>${num(c.matched)} Einträge · ${num(c.misses)} ohne Treffer · ${num(c.evictions)} verdrängt</small>
      ${c.pages > 1 ? `<div class="toolbar">${c.page ? button('cacheBack', 'Zurück') : ''}${c.page + 1} / ${c.pages}${c.page + 1 < c.pages ? button('cacheNext', 'Weiter') : ''}</div>` : ''}</div>`
  } catch (e) {
    if (seq === cacheSeq && results?.isConnected) results.textContent = e.message
  }
}

const timingMetrics = { median: 'Median', p95: 'P95', latest: 'Zuletzt' }
const timingMs = (v) => (v == null ? '–' : num(v) + ' ms')
const timingKey = (m) => m.protocol + ' ' + m.name
let timingMetric = 'median',
  timingOpen,
  timingSelection,
  timingPosition

function timingLine(trace, from, to, peak, color) {
  const points = trace.map(([t, v]) => [
    from === to ? 50 : (100 * (t - from)) / (to - from),
    100 - (100 * v) / peak,
  ])
  if (!points.length) return ''
  // A non-scaling round cap also makes a single measurement visible.
  return `<polyline points="${points.join(' ')} ${points.at(-1)}" fill="none" stroke="${color}" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`
}
function timingPreview(m) {
  const p = m.trace
  const chart = p.length
    ? `<div><svg width="100%" height="38" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${timingLine(p, p[0][0], p.at(-1)[0], Math.max(1, ...p.map((x) => x[1])) * 1.1, 'var(--blue)')}</svg>
    <div class="d-flex justify-content-between text-secondary small"><span>${traceClock.format(p[0][0])}</span><span>${p.length > 1 ? traceClock.format(p.at(-1)[0]) : ''}</span></div></div>`
    : '<small>Kein Verlauf verfügbar</small>'
  return `<div><strong>${esc(m.name)}</strong><div class="text-secondary small">${esc(m.node)} · ${esc(m.protocol)}</div>${upstreamTags([m])}</div>${chart}
    <div class="d-flex flex-wrap justify-content-between gap-2">${Object.entries(timingMetrics)
      .map(
        ([key, label]) =>
          `<div><small class="text-secondary d-block">${label}</small><strong>${timingMs(m[key])}</strong></div>`,
      )
      .join('')}</div>`
}
function timingMatrix(box, groups, rows) {
  const nodes = [...new Set(rows.map((m) => m.node))]
  if (scope === '*') for (const n of state.dashboard.missing) if (!nodes.includes(n)) nodes.push(n)
  const max = Math.max(1, Math.ceil(Math.max(...rows.map((m) => m[timingMetric] ?? 0))))
  const options = Object.entries(timingMetrics)
    .map(
      ([key, label]) => `<option value="${key}" ${key === timingMetric ? 'selected' : ''}>${label}</option>`,
    )
    .join('')
  const entries = new Map(rows.map((m, i) => [m, i]))
  function cell(m) {
    if (!m) return '<td class="text-secondary" title="Kein Bericht für diesen Upstream">–</td>'
    const v = m[timingMetric]
    const warning = m.latest == null && m.result !== 'Ausstehend'
    const hint = [
      ['blue', 'Median', timingMs(m.median)],
      ['range', 'P95', timingMs(m.p95)],
      ['gray', 'Zuletzt', m.latest == null ? m.result : timingMs(m.latest)],
      ['gray', 'Messungen', m.samples ?? 0],
      ...(m.last ? [['gray', 'Zeitpunkt', traceDate.format(m.last)]] : []),
      ...(m.transport ? [['gray', 'Transport', m.transport]] : []),
    ]
    const label = m.name + ' · ' + m.node
    return `<td><button type="button" class="timing-value" data-sample="${entries.get(m)}" aria-pressed="false" data-heat="${v == null ? 0 : 1 + Math.round((7 * v) / max)}" ${tipAttr(label, hint)} aria-label="${esc(label + ' · ' + timingMetrics[timingMetric] + ' ' + timingMs(v) + ' · ' + m.result)}">${timingMs(v)}${warning ? `<small class="text-warning d-block">${esc(m.result)}</small>` : ''}</button></td>`
  }
  box.innerHTML = `<div class="timing-tools"><small>Wähle einen Upstream für den Verlauf oder einen Wert für die Messdetails.</small><select class="form-select w-auto" aria-label="Kennzahl für die Antwortzeiten">${options}</select></div>
    <div class="table-responsive latency-range"><table class="table table-vcenter mb-0" aria-label="Upstream-Antwortzeiten in Millisekunden">
    <thead><tr><th scope="col">Upstream</th>${nodes.map((n) => `<th scope="col">${esc(n)}</th>`).join('')}</tr></thead>
    <tbody>${groups
      .map((group, i) => {
        const m = group[0],
          byNode = new Map(group.map((row) => [row.node, row]))
        return `<tr><th scope="row"><button class="timing-link" type="button" data-history="${i}" aria-label="Verlauf für ${esc(m.name + ' · ' + m.protocol)}">${esc(m.name)} ${icon('arrow')}</button><small class="d-block text-secondary fw-normal">${esc(m.protocol)}</small></th>${nodes.map((n) => cell(byNode.get(n))).join('')}</tr>`
      })
      .join('')}</tbody></table></div>
    <div class="timing-tools mt-2"><small>Bis zu 50 erfolgreiche Messungen je Knoten und Upstream</small><small class="timing-key">${timingMetrics[timingMetric]} · 0 ms <i></i> ${timingMs(max)}</small></div>
    <div class="timing-preview" aria-live="polite"></div>`
  if (nodes.length > 3) box.querySelector('table').style.minWidth = 150 + 90 * nodes.length + 'px'
  const key = (m) => JSON.stringify([timingKey(m), m.node])
  function preview(m) {
    timingSelection = key(m)
    box.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false')
    box.querySelector('[data-sample="' + entries.get(m) + '"]').setAttribute('aria-pressed', 'true')
    box.querySelector('.timing-preview').innerHTML = timingPreview(m)
  }
  preview(rows.find((m) => key(m) === timingSelection) ?? rows.find((m) => m.samples) ?? rows[0])
  box.querySelector('select').onchange = (e) => {
    timingMetric = e.target.value
    timingMatrix(box, groups, rows)
    box.querySelector('select').focus({ preventScroll: true })
  }
  box
    .querySelectorAll('[data-sample]')
    .forEach((btn) => (btn.onclick = () => preview(rows[btn.dataset.sample])))
  box.querySelectorAll('[data-history]').forEach(
    (btn) =>
      (btn.onclick = () => {
        timingPosition = undefined
        timingHistory(box, groups, rows, Number(btn.dataset.history))
        box.querySelector('button').focus({ preventScroll: true })
      }),
  )
}
function timingHistory(box, groups, rows, index) {
  const group = groups[index]
  timingOpen = timingKey(group[0])
  const points = group.flatMap((m) => m.trace)
  const times = [...new Set(points.map((p) => p[0]))].sort((a, b) => a - b)
  const from = times[0],
    to = times.at(-1)
  const peak = Math.max(1, ...points.map((p) => p[1]))
  const step = 10 ** Math.floor(Math.log10(peak / 4))
  const max = 4 * Math.ceil(peak / (step * 4)) * step
  const color = (i) =>
    ['var(--tblr-blue)', 'var(--tblr-teal)', 'var(--tblr-purple)', 'var(--tblr-orange)'][i] ??
    'hsl(' + Math.round((i * 137.5) % 360) + ' 68% 50%)'
  const options = groups
    .map(
      ([m], i) =>
        `<option value="${i}" ${i === index ? 'selected' : ''}>${esc(m.name + ' · ' + m.protocol)}</option>`,
    )
    .join('')
  const ticks = Array.from({ length: 5 }, (_, i) => `<span>${num(((4 - i) * max) / 4)}</span>`).join('')
  const lines = group.map((m, i) => timingLine(m.trace, from, to, max, color(i))).join('')
  const clockLabel = (t) =>
    new Date(from).toDateString() === new Date(to).toDateString() ? traceClock.format(t) : traceDate.format(t)
  box.innerHTML = `<div class="timing-tools"><button type="button" class="btn btn-sm">Zurück zum Vergleich</button><select class="form-select w-auto" aria-label="Upstream für den Verlauf">${options}</select></div>
    ${
      times.length
        ? `<div class="text-secondary small mt-3">Antwortzeit in ms</div><div class="timing-graph">
      <div class="timing-y">${ticks}</div>
      <div class="timing-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" role="img" aria-label="Verlauf für ${esc(timingOpen)}">
        <path d="M0 0H100 M0 25H100 M0 50H100 M0 75H100 M0 100H100" stroke="var(--line)" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>${lines}</svg><i></i></div>
      <div class="timing-x"><span>${clockLabel(from)}</span><span>${to === from ? '' : clockLabel(to)}</span></div></div>
      <div class="timing-tools"><input type="range" class="form-range" aria-label="Messzeitpunkt" min="0" max="${times.length - 1}" ${times.length === 1 ? 'disabled' : ''}><strong></strong></div>
      <small class="text-secondary">Je Knoten siehst du die letzte Messung bis zum gewählten Zeitpunkt.</small>`
        : empty('Für diesen Zeitraum liegt kein Verlauf vor.')
    }
    <div class="timing-readout">${group.map((m, i) => `<div><div class="fw-semibold"><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="${color(i)}"/></svg> ${esc(m.node)}</div><strong class="d-block fs-3"></strong><small class="text-secondary d-block"></small>${upstreamTags([m])}${m.latest == null ? '<small class="d-block">' + esc(m.result) + '</small>' : ''}</div>`).join('')}</div>`
  box.querySelector('button').onclick = () => {
    timingOpen = timingPosition = undefined
    timingMatrix(box, groups, rows)
    box.querySelector('[data-history="' + index + '"]').focus({ preventScroll: true })
  }
  box.querySelector('select').onchange = (e) => {
    timingPosition = undefined
    timingHistory(box, groups, rows, Number(e.target.value))
    box.querySelector('select').focus({ preventScroll: true })
  }
  if (!times.length) return
  const plot = box.querySelector('.timing-plot')
  const slider = box.querySelector('input')
  const readout = box.querySelector('.timing-readout')
  const dots = group.map((_, i) => {
    const dot = document.createElement('span')
    dot.style.backgroundColor = color(i)
    plot.append(dot)
    return dot
  })
  let current
  function show(i) {
    if (i === current) return
    current = i
    const t = times[i]
    timingPosition = t === to ? undefined : t
    slider.value = i
    slider.setAttribute('aria-valuetext', traceDate.format(t))
    slider.nextElementSibling.textContent = traceDate.format(t)
    plot.querySelector('i').style.left = (to === from ? 50 : (100 * (t - from)) / (to - from)) + '%'
    group.forEach((m, j) => {
      const point = m.trace.findLast((p) => p[0] <= t)
      dots[j].hidden = !point
      if (point) {
        dots[j].style.left = (to === from ? 50 : (100 * (point[0] - from)) / (to - from)) + '%'
        dots[j].style.top = 100 - (100 * point[1]) / max + '%'
      }
      const row = readout.children[j]
      row.querySelector('strong').textContent = timingMs(point?.[1])
      row.querySelector('small').textContent = point ? traceDate.format(point[0]) : 'Keine Messung'
    })
  }
  function nearest(t) {
    return times.reduce((a, v, i) => (Math.abs(v - t) < Math.abs(times[a] - t) ? i : a), 0)
  }
  plot.onpointermove = plot.onpointerdown = (e) => {
    const rect = plot.getBoundingClientRect()
    show(nearest(from + ((to - from) * (e.clientX - rect.left)) / rect.width))
  }
  slider.oninput = () => show(Number(slider.value))
  show(nearest(timingPosition ?? to))
}
function mountTimings(data) {
  const box = $('#timingComparison')
  if (!box) return
  const rows = timingRows(data)
  if (!rows.length) {
    box.innerHTML = empty('Keine Server konfiguriert.')
    return
  }
  const groups = groupTimings(rows)
  const index = groups.findIndex(([m]) => timingKey(m) === timingOpen)
  if (index < 0) {
    timingOpen = undefined
    timingMatrix(box, groups, rows)
  } else timingHistory(box, groups, rows, index)
}
function performanceCharts(series, state) {
  const eligible = series.reduce((a, p) => a + p.eligible, 0)
  const hits = series.reduce((a, p) => a + p.cached, 0)
  const count = series.reduce((a, p) => a + p.total, 0)
  const sum = series.reduce((a, p) => a + p.ms, 0)
  const f = state.failover
  const health = f?.nodes?.length
    ? card(
        'DNS-Failover',
        f.nodes
          .map(
            (n) =>
              `<div class="item"><div><h3>${esc(n.address)}</h3><p>${n.published === null ? 'DNS unbekannt' : n.published ? 'Im DNS' : 'Aus dem DNS entfernt'}</p></div>${badge(!n.checked ? 'Ausstehend' : n.failed ? 'Fehler' : num(n.ms) + ' ms', !n.checked ? '' : n.failed ? 'errors' : 'forward')}</div>`,
          )
          .join(''),
        '<a class="button btn" href="#failover">Details</a>',
      )
    : ''
  return `<div class="manage-grid">${card('Cache-Trefferquote', timeLine(series, 'ratio') + `<p>${num(state.cacheSize)} von ${num(state.effectiveLimit ?? state.config.cacheLimit)} Einträgen · ${num(state.shared)} Anfragen im Zeitraum gebündelt</p>`, '<div class="chart-tools">' + badge(eligible ? num((100 * hits) / eligible) + ' %' : 'Keine Daten', 'forward') + inspectButton('series') + '</div>')}
  ${card('Antwortzeit im Verlauf', timeLine(series, 'latency') + '<p>Durchschnitt ' + intervalText() + ', einschließlich Cache-Treffern.</p>', '<div class="chart-tools">' + badge(count ? num(sum / count) + ' ms' : 'Keine Daten', 'cached') + inspectButton('latency') + '</div>')}</div>
  ${card('Upstream-Antwortzeiten', '<div id="timingComparison"></div>', '<div class="chart-tools">' + inspectButton('timings') + (scope ? '' : '<a class="button btn" href="#upstreams">Server prüfen</a>') + '</div>')}${health}`
}

const h3Labels = {
  proxy: ['HTTP/3 aktiv · Proxy', 'forward'],
  native: ['HTTP/3 aktiv · Nativ', 'forward'],
  off: ['DoH ausgeschaltet', ''],
  missing: ['Kein aktueller Bericht', ''],
  module: ['QUIC-Modul beim Prüfer fehlt', 'warning'],
  noTester: ['Kein Prüfer verfügbar', 'warning'],
  session: ['QUIC-Sitzung fehlgeschlagen', 'warning'],
  stream: ['Keine vollständige HTTP/3-Antwort', 'warning'],
  http: ['HTTP/3-Antwort prüfen', 'warning'],
  permission: ['Zugriff beim Prüfer verweigert', 'warning'],
  storage: ['Speicher beim Prüfer nicht beschreibbar', 'warning'],
  address: ['Öffentliche Adresse prüfen', 'warning'],
  access: ['Zugriff verweigert', 'errors'],
  dns: ['HTTP/3 erreichbar · DNS-Fehler', 'errors'],
  missingProof: ['DNS über HTTP/3 · Nachweis fehlt', 'warning'],
  wrongProof: ['DNS über HTTP/3 · Nachweis ungültig', 'warning'],
  identity: ['Knoten nicht bestätigt', 'warning'],
  timeout: ['Zeitüberschreitung', 'errors'],
  network: ['QUIC-Verbindung fehlgeschlagen', 'warning'],
  reset: ['HTTP/3-Stream abgebrochen', 'errors'],
  tls: ['TLS-Prüfung fehlgeschlagen', 'errors'],
  unreachable: ['UDP-Ziel nicht erreichbar', 'errors'],
  running: ['Prüfung läuft …', 'cached'],
  pending: ['Prüfung ausstehend', ''],
}
function localH3Tag() {
  const local = state.http3Checks?.find((r) => r.node === state.cluster.name)
  const [label, color] = h3Labels[local?.status] ?? h3Labels.pending
  return badge(label, color)
}
function h3Result(r) {
  const common = r.node === '@cluster'
  const pin = !!r.address
  const [label, color] = h3Labels[r.status] ?? h3Labels.missing
  const checked = r.checked
    ? new Date(r.checked).toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'medium' })
    : r.status === 'running'
      ? 'Warte auf Antwort'
      : 'Noch keine Messung'
  const by = r.by ? (r.by === r.node ? 'Selbsttest' : 'Geprüft von ' + r.by) : ''

  const title = pin ? r.address : common ? 'Cluster-Domain' : r.node
  const subtitle = pin
    ? (r.address.includes(':') ? 'IPv6' : 'IPv4') +
      ' · ' +
      (r.configured ? (r.published ? 'Failover + DNS' : 'Failover') : 'DNS')
    : r.origin
      ? new URL(r.origin).host
      : 'Keine öffentliche HTTPS-Adresse'
  const paused = r.storage
    ? '<small>Prüfer pausiert · ' + esc(r.storage === 'storage' ? 'Speicherfehler' : r.storage) + '</small>'
    : ''
  const row = `<div class="h3-result${pin ? ' h3-ip' : ''}"><div>${pin ? '' : icon(common ? 'globe' : 'cluster')}<b>${esc(title)}</b><small>${esc(subtitle)}</small>${paused}${r.noModule ? '<small>Kein QUIC-Modul zum Prüfen</small>' : ''}</div>
        <span>${badge(label, color)}${r.code ? '<small>' + esc(r.code) + '</small>' : ''}${(common || pin) && r.responder ? '<small>Antwort von ' + esc(r.responder) + '</small>' : ''}</span>
        <div><time>${esc(checked)}</time><small>${esc(by)}</small></div></div>`
  if (!common || !r.addresses) return row
  const list = r.addresses
  const active = list.filter((a) => ['native', 'proxy'].includes(a.status)).length
  const failed = list.some((a) => !['native', 'proxy', 'pending', 'running', 'off'].includes(a.status))
  const summary = list.length
    ? active + ' von ' + list.length + ' IPs bestätigt'
    : 'Keine öffentliche IP ermittelt'
  return (
    row +
    `<div class="h3-addresses"><div class="h3-summary"><strong>Einzelprüfung</strong>
    ${badge(summary, failed ? 'warning' : active && active === list.length ? 'forward' : '')}</div>
    ${r.incomplete ? '<p>Die DNS-Abfrage war unvollständig. Erneuter Versuch in einer Minute.</p>' : ''}
    ${r.truncated ? '<p>Die Anzeige ist auf 128 öffentliche IP-Adressen begrenzt.</p>' : ''}
    ${list.map(h3Result).join('')}</div>`
  )
}
function externalStatus() {
  const rows = state.http3Checks ?? []
  const nodes = rows.filter((r) => r.node !== '@cluster')
  const passed = nodes.filter((r) => ['native', 'proxy'].includes(r.status)).length
  return card(
    'DoH über HTTP/3 · Erreichbarkeit',
    '<p>Die Knoten testen ihre öffentlichen Adressen über QUIC. Bei einem Proxy regelt „DoH · HTTPS“ den Zugriff in Resolvia.</p>' +
      [...rows.filter((r) => r.node === '@cluster'), ...nodes].map(h3Result).join('') +
      '<p>Automatische Prüfung etwa alle 5 Minuten. Bei Fehlern wird früher erneut geprüft.</p>',
    '<div class="chart-tools h3-actions">' +
      badge(
        passed + ' von ' + nodes.length + ' Knoten bestätigt',
        passed && passed === nodes.length ? 'forward' : '',
      ) +
      button('checkHttp3', 'Jetzt prüfen', 'refresh') +
      '</div>',
  )
}
function protocolSettings() {
  const { available, modes, networks, inherited } = state.protocols
  const { dns, dot, doq, dohOrigin } = state.services
  const info = {
    DoH: ['DoH · HTTPS', 'HTTP/1.1 und HTTP/2 · auch hinter Pangolin'],
    DoH3: ['DoH · HTTP/3 nativ', 'Nur für direkte QUIC-Verbindungen'],
    UDP: ['DNS · UDP', dns ? 'Port ' + dns : 'DNS_PORT fehlt'],
    TCP: ['DNS · TCP', dns ? 'Port ' + dns : 'DNS_PORT fehlt'],
    DoT: ['DoT · TLS', dot ? 'TCP · Port ' + dot : 'DOT_PORT und TLS erforderlich'],
    DoQ: ['DoQ · QUIC', doq ? 'UDP · Port ' + doq : 'DOQ_PORT und TLS erforderlich'],
  }
  const rows = Object.entries(info)
    .map(([id, [title, detail]]) =>
      id === 'DoH3' && !available.DoH3 && !state.cluster.quorum?.writable
        ? '<div class="mode"><span><b>DoH · HTTP/3</b><small>Öffentlicher Endpunkt</small></span><span id="localH3Tag">' +
          localH3Tag() +
          '</span></div>'
        : `<label class="form-label mode"><span><b>${title}</b><small>${esc(detail)}${inherited && !available[id] && inherited[id] !== 'off' ? ' · Auf diesem Host nicht verfügbar' : ''}</small></span><select class="form-select" name="${id}" aria-label="${title}" ${(available[id] || state.cluster.quorum?.writable) && !inherited ? '' : 'disabled'}>${Object.entries(
            {
              off: 'Aus',
              private: id.startsWith('DoH') ? 'Mit Schlüssel' : 'Clientnetze',
              public: 'Öffentlich',
            },
          )
            .map(
              ([value, label]) =>
                `<option value="${value}" ${modes[id] === value ? 'selected' : ''}>${label}</option>`,
            )
            .join('')}</select></label>`,
    )
    .join('')
  const url = esc(dohOrigin ?? location.origin) + '/dns-query'
  return card(
    'Protokolle und Zugriff',
    `<p>${inherited ? 'Der Hauptserver verwaltet die Zugriffsmodi. Angezeigt sind die lokal verfügbaren Einstellungen.' : state.cluster.role === 'primary' ? 'Änderungen gelten auch für alle Replikate mit dem jeweiligen Anschluss.' : 'Änderungen gelten sofort für diesen Host.'} Öffentlicher Zugriff erlaubt DNS-Anfragen ohne Schlüssel aus allen erreichbaren Netzen. Schalte UDP nur zusammen mit TCP öffentlich.</p>
    ${[modes.DoH, modes.DoH3].includes('public') ? `<div class="toolbar"><input class="form-control" id="publicUrl" aria-label="Öffentliche DoH-Adresse" readonly value="${url}">${button('publicCopy', 'Kopieren', 'copy')}</div><p>Hänge einen Gerätenamen an die Adresse an. Mit /dns-query/iphone erscheint „iphone“ unter „Top Clients“. Öffentliche Namen sind frei wählbar und werden im Cluster zusammengezählt. Verwende keine persönlichen Daten oder Geheimnisse.</p>` : ''}
    <form class="manage" id="protocolForm"><div class="modes">${rows}</div>
    <p>Clientnetze · ${esc(networks)}<br>Öffentlich gelten 60 Anfragen pro Sekunde je Gegenstelle und 300 je Host. Hinter Pangolin teilen sich Geräte das Proxy-Limit. Der Proxy steuert externes HTTP/3.</p>
    ${inherited ? '' : '<button type="submit" class="btn btn-primary primary">Zugriff speichern</button><p class="danger" role="alert"></p>'}</form>`,
    badge(state.cluster.name, 'cached'),
  )
}
function passkeySupported() {
  return !!(
    window.isSecureContext &&
    window.PublicKeyCredential?.parseCreationOptionsFromJSON &&
    PublicKeyCredential.parseRequestOptionsFromJSON &&
    PublicKeyCredential.prototype.toJSON
  )
}
async function usePasskey(input, signal) {
  if (!passkeySupported())
    throw Error('Für Passkeys einen aktuellen Browser und HTTPS oder localhost verwenden.')
  if (!signal) stopLoginKey()
  const route = input ? 'passkey' : 'passkey/login'
  const options = input
    ? await api(route, { ...input, action: 'begin' })
    : await api(route, { action: 'begin', automatic: !!signal })
  if (signal?.aborted || options.available === false) return false
  try {
    const cred = input
      ? await navigator.credentials.create({
          publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
        })
      : await navigator.credentials.get({
          ...(signal ? { signal, mediation: 'required' } : {}),
          publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
        })
    if (signal?.aborted) return
    await api(route, { action: 'finish', challenge: options.challenge, response: cred.toJSON() })
    return true
  } catch (e) {
    if (e instanceof DOMException) throw Error('Passkey nicht verfügbar oder Vorgang abgebrochen.')
    throw e
  }
}
function widgetPage() {
  const store = state.widgets
  if (!store) return card('iPhone-Widget', empty('Richte für diesen Knoten eine öffentliche HTTPS-Adresse ein.'))
  if (store.failed) return card('iPhone-Widget', empty('Resolvia kann die Schlüsseldatei nicht lesen. Prüfe das Datenverzeichnis.'))
  const list = store.keys.map(({ id, name, created }) =>
    `<div class="list-group-item d-flex gap-2 align-items-center flex-wrap">
      <div class="me-auto text-break"><strong>${esc(name)}</strong><div class="text-secondary small">Erstellt am ${date(created)}</div></div>
      ${button('revokeWidget', 'Widerrufen', 'trash', 'btn-sm btn-outline-danger', id)}</div>`
  ).join('')
  return `<div class="row g-3">
    <div class="col-12 col-xl-6">${card('Scriptable einrichten', `
      <ol class="ps-3 mb-3">
        <li>Installiere <a href="https://scriptable.app/" target="_blank" rel="noopener noreferrer">Scriptable</a> auf dem iPhone.</li>
        <li class="mt-2">Kopiere das Skript und füge es in Scriptable unter „+“ ein. Nenne es „Resolvia“.</li>
        <li class="mt-2">Erstelle hier einen Schlüssel. Starte das Skript und gib den Schlüssel ein.</li>
        <li class="mt-2">Füge dem Home-Bildschirm ein Scriptable-Widget hinzu und wähle unter „Widget bearbeiten“ das Skript „Resolvia“.</li>
      </ol>
      <div class="btn-list">${button('copyWidgetScript', 'Skript kopieren', 'copy', 'primary')}
      <a class="btn" href="/Resolvia.js" download="Resolvia.js">Herunterladen</a></div>
      <div class="mt-3 text-secondary small text-break">Serveradresse · ${esc(store.origin)}</div>
      <p class="mt-3 mb-0">Ohne Parameter zeigt das Widget den gesamten Cluster. Für einen einzelnen Knoten trägst du seinen Namen bei „Parameter“ ein.</p>
      <div class="badge-list mt-2">${(state.hosts || []).map(n => badge(esc(n), 'cached')).join('')}</div>
      <p class="text-secondary small mt-3 mb-0">Die große Ansicht zeigt den Verlauf der letzten 24 Stunden, die Cache-Trefferquote und die IP-Verteilung. iOS legt fest, wann das Widget neue Werte lädt.</p>`)}</div>
    <div class="col-12 col-xl-6">${card('Widget-Schlüssel', `
      <p>Jeder Schlüssel gilt nur auf <strong class="text-break">${esc(state.cluster.name)}</strong>. Er erlaubt das Lesen zusammengefasster Statistiken für alle Knoten. Einzelabfragen und Einstellungen bleiben privat.</p>
      <form id="newWidgetKey" class="row g-2 align-items-end mb-3">
        <div class="col-12 col-sm"><label class="form-label" for="widgetName">Gerätename</label>
        <input id="widgetName" class="form-control" name="name" required maxlength="60" placeholder="Mein iPhone" autocomplete="off"></div>
        <div class="col-12 col-sm-auto"><button type="submit" class="btn btn-primary" ${store.keys.length >= 16 ? 'disabled' : ''}>${icon('plus')}Schlüssel erstellen</button></div>
      </form>
      <div id="widgetSecret" class="mb-3" hidden>
        <label class="form-label" for="widgetToken">Kopiere den Schlüssel jetzt. Er erscheint nur einmal.</label>
        <input class="form-control font-monospace" id="widgetToken" readonly autocomplete="off">
        <div class="btn-list mt-2">${button('copyWidgetKey', 'Schlüssel kopieren', 'copy', 'primary')}${button('hideWidgetKey', 'Ausblenden')}</div>
      </div>
      <div class="list-group list-group-flush">${list || '<div class="text-secondary">Noch keine Schlüssel erstellt.</div>'}</div>`,
      '<span class="ms-auto text-secondary small">' + store.keys.length + ' von 16</span>')}</div>
    </div>`
}
let widgetScript = ''
async function prepareWidget() {
  const btn = $('[data-click="copyWidgetScript"]')
  if (!btn) return
  btn.disabled = true
  try {
    const response = await fetch('/Resolvia.js', { cache: 'no-store' })
    const code = await response.text()
    if (!btn.isConnected) return
    if (!response.ok || !code.startsWith('// Variables used by Scriptable.')) throw Error()
    widgetScript = code.replace("const preset = ''", () => 'const preset = ' + JSON.stringify(state.widgets.origin))
    btn.disabled = false
  } catch {
    if (btn.isConnected) notify('Skript nicht verfügbar. Lade die Seite neu.')
  }
}
function passkeys() {
  const { keys, failed, origin } = state.passkeys
  const form = (id, fields, submit) =>
    `<form class="manage" id="${id}">${fields}<button class="btn btn-primary primary" type="submit">${submit}</button><p class="danger" role="alert"></p></form>`
  if (failed)
    return card(
      'Passkeys',
      '<p class="danger">Passkey-Speicher nicht lesbar. Datendatei und zugehörigen Schlüssel prüfen.</p>',
    )
  const canAdd = passkeySupported() && origin === location.origin && keys.length < 16
  return `<div class="manage-grid">${card(
    'Passkey hinzufügen',
    `<p>Melde dich mit Fingerabdruck, Gesichtserkennung oder Geräte-PIN an. Der Passkey gilt für ${esc(origin)}. Bewahre das Admin-Passwort für die Wiederherstellung auf.</p>` +
      (canAdd
        ? form(
            'registerKey',
            '<label class="form-label">Bezeichnung<input class="form-control" name="name" maxlength="60" placeholder="z. B. iPhone" required></label>',
            'Passkey erstellen',
          )
        : `<p class="notice">${keys.length >= 16 ? 'Maximal 16 Passkeys.' : 'Öffne ' + esc(origin) + ' in einem aktuellen Browser mit Passkey-Unterstützung.'}</p>`),
  )}
  ${card('Deine Passkeys', keys.length ? keys.map((k) => `<div class="item"><div><h3>${esc(k.name)}</h3><p>${esc(k.origin)}<br>Erstellt am ${date(k.created)}<br>${k.last ? 'Zuletzt verwendet am ' + date(k.last) : 'Noch nie verwendet'}</p></div>${button('removeKey', 'Entfernen', 'trash', '', k.id)}</div>`).join('') + '<div id="removeArea"></div>' : empty('Noch keine Passkeys registriert'), badge(state.cluster.name, 'cached'))}</div>`
}
const periods = new Map([
  [4, 'Letzte Stunde'],
  [24, 'Letzte 6 Stunden'],
  [96, 'Letzte 24 Stunden'],
  [672, 'Letzte 7 Tage'],
  [2880, 'Letzte 30 Tage'],
  ['custom', 'Benutzerdefiniert'],
])
let dates,
  loadingPeriod = false,
  refreshed = 0
const isHistory = () => period === 'custom' || period > 96
const periodText = () =>
  period === 'custom' ? dateRange() : period > 96 ? period / 96 + ' Tage' : period / 4 + ' Std.'
const periodSeries = (data) => (isHistory() ? data.series : data.series.slice(-period))
const intervalText = () => {
  const size = state.period ? (state.period.to - state.period.from) / 900000 : period
  return size <= 96
    ? 'je 15 Minuten'
    : size <= 672
      ? 'je Stunde'
      : size <= 2880
        ? 'je 6 Stunden'
        : 'je UTC-Tag'
}
function dayString(offset = 0) {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
function dateRange() {
  const format = (d) => new Date(d + 'T00:00').toLocaleDateString('de-AT')
  return format(dates.from) + (dates.from === dates.to ? '' : ' – ' + format(dates.to))
}
function periodQuery(fixed = false) {
  if (fixed && state.period) return 'period=custom&from=' + state.period.from + '&to=' + state.period.to
  if (period !== 'custom') return 'period=' + period
  // Local calendar boundaries include both selected days even across DST changes.
  const from = new Date(dates.from + 'T00:00'),
    end = new Date(dates.to + 'T00:00')
  end.setDate(end.getDate() + 1)
  const to = Math.min(end.getTime(), (Math.floor(Date.now() / 900000) + 1) * 900000)
  return 'period=custom&from=' + from.getTime() + '&to=' + to
}
function timeSelector() {
  return `<select class="form-select" id="period" aria-label="Zeitraum">${Array.from(periods, ([value, label]) => `<option value="${value}" ${period === value ? 'selected' : ''}>${label}</option>`).join('')}</select>`
}
const calendar = document.createElement('dialog')
calendar.id = 'calendar'
calendar.setAttribute('aria-labelledby', 'calendarTitle')
document.body.append(calendar)
function pickDates() {
  const min = dayString(-89),
    max = dayString()
  calendar.innerHTML = `<form id="dateRange">
    <h2 id="calendarTitle">Zeitraum auswählen</h2>
    <p>Bis zu 90 Tage, einschließlich des Endtags. Es gilt die lokale Zeit deines Geräts.</p>
    <div class="date-fields">
      <label class="form-label">Von<input class="form-control" type="date" name="from" min="${min}" max="${max}" value="${dates?.from ?? dayString(-6)}" required></label>
      <label class="form-label">Bis<input class="form-control" type="date" name="to" min="${min}" max="${max}" value="${dates?.to ?? max}" required></label>
    </div>
    <div class="date-actions"><button class="btn" type="button" data-click="closeDates">Abbrechen</button><button type="submit" class="btn btn-primary primary">Übernehmen</button></div>
  </form>`
  calendar.showModal()
}
async function setPeriod(value, input) {
  const old = { period, dates }
  period = value
  if (input) dates = input
  loadingPeriod = true
  const picker = $('#period')
  picker.disabled = true
  $('#content').setAttribute('aria-busy', 'true')
  picker.insertAdjacentHTML('beforebegin', '<small role="status">Lade Statistik …</small>')
  try {
    await load()
  } catch (error) {
    period = old.period
    dates = old.dates
    if (state) render()
    notify(error.message)
  } finally {
    loadingPeriod = false
    $('#content').removeAttribute('aria-busy')
  }
}
function rangeInfo() {
  if (!isHistory() || !state.period) return ''
  const c = state.config
  const keys = c.logging ? Object.keys(durations) : ['retentionHours']
  const limited = keys.filter(
    (k) => state.period.from < (Math.floor(Date.now() / 900000) + 1 - (c[k] ?? 24) * 4) * 900000,
  )
  return `<div class="range-info">
    <span>${periodText()} · ${intervalText()}</span>
    ${period === 'custom' ? button('editDates', 'Ändern') : ''}
    ${limited.length ? `<small>Nur gespeicherte Daten verfügbar. Kürzere <a href="#retention">Aufbewahrung</a> für ${limited.map((k) => durations[k] + ' (' + durationLabel(c[k] ?? 24) + ')').join(', ')}.</small>` : ''}
  </div>`
}
function dashboardScope(client = false) {
  if (state.cluster.role === 'single') return ''
  const names = [...new Set([...(state.hosts || []), scope])].filter(
    (n) => n && n !== '*' && n !== state.cluster.name,
  )
  const option = (id, title, sub) =>
    `<button class="btn" data-click="chooseScope" data-id="${esc(id)}" aria-pressed="${scope === id}">${icon(id === '*' ? 'cluster' : 'upstreams')}<span>${esc(title)}<small>${sub}</small></span>${scope === id ? '✓' : ''}</button>`
  return `<div class="scope"><details id="scope"><summary><i>${icon(scope === '*' ? 'cluster' : 'upstreams')}</i><span><small>Statistiken für</small>${esc(scopeName())}</span>${icon('down')}</summary>
    <div class="scope-menu">${option('*', 'Gesamter Cluster', names.length + 1 + ' Knoten')}
    <small>Einzelne Knoten</small>
    ${option('', state.cluster.name, 'Dieser Server')}
    ${names.map((n) => option(n, n, 'Cluster-Knoten')).join('')}</div></details>
    ${client ? '' : isHistory() ? '<small>Historische Auswertung · Aktualisierung jede Minute</small>' : scope ? '<small>Berichte alle 20 Sekunden · höchstens 90 Sekunden alt</small>' : ''}</div>`
}
function dashboard() {
  const selector = rangeInfo() + dashboardScope()
  const view = state.dashboard
  if (scope && !view?.data)
    return (
      selector +
      card(
        'Statistiken',
        empty(
          view?.error
            ? 'Keine Verbindung zum Hauptserver. Cluster-Zugang und Proxy prüfen.'
            : 'Kein aktueller Bericht für diesen Host.',
        ),
      )
    )
  const selected = scope
    ? { ...view.data, config: { cacheLimit: view.data.cacheLimit, logging: state.config.logging } }
    : state
  const note =
    scope && view.missing.length
      ? '<p class="notice">Fehlende Berichte · ' + esc(view.missing.join(', ')) + '</p>'
      : ''
  const detail = scope
    ? card(
        'Einbezogene Hosts',
        view.rows
          .map(
            (r) =>
              `<div class="item"><div><h3>${esc(r.node)}</h3><p>Bericht vom ${date(r.seen)} · ${num(r.cacheSize)} Cache-Einträge</p></div>${badge(num(r.total) + ' Anfragen · ' + periodText(), 'cached')}</div>`,
          )
          .join(''),
      )
    : ''
  return selector + note + dashboardBody(selected, detail)
}
function donut(values, colors) {
  const total = values.reduce((sum, n) => sum + n, 0)
  let offset = 0
  const parts = values.map((n, i) => {
    if (!n) return ''
    const fraction = (100 * n) / total
    const part = `<circle r="42" cx="52" cy="52" pathLength="100" stroke="${colors[i]}" stroke-dasharray="${fraction} 100" stroke-dashoffset="-${offset}"/>`
    offset += fraction
    return part
  })
  return `<svg viewBox="0 0 104 104" stroke-width="12" fill="none" aria-hidden="true"><circle cx="52" cy="52" r="42" stroke="var(--soft)"/>${parts.join('')}</svg>`
}
function splitChart(title, total, rows, caption, hint, missing) {
  const classified = rows[0][1] + rows[1][1]
  const unknown = Math.max(0, total - classified)
  const pct = (n) => {
    if (!classified) return '–'
    const smaller = (100 * Math.min(n, classified - n)) / classified
    if (smaller > 0 && smaller < 0.1) return n > classified / 2 ? '> 99,9 %' : '< 0,1 %'
    const rounded = Math.round(smaller * 10) / 10
    return num(n > classified / 2 ? 100 - rounded : rounded) + ' %'
  }
  const items = rows.map(([label, count, color]) => [color, label, num(count) + ' · ' + pct(count)])
  if (unknown) items.push(['gray', 'Ohne Zuordnung', num(unknown)])
  const description = items.map(([, label, value]) => label + ' ' + value).join(', ')
  const legend = rows.map(([label, count, color]) =>
    `<div class="split-row"><span class="status-dot bg-${color}"></span><span>${label}</span>
      <span class="text-secondary">${num(count)}</span><strong>${pct(count)}</strong></div>`,
  ).join('')
  return card(
    title,
    `<div class="split-chart">
      <div class="ring" ${plotAttr} role="img" aria-label="${esc(description)}" ${tipAttr(title, items)}>
        ${donut(rows.map(([, count]) => count), rows.map(([, , color]) => 'var(--tblr-' + color + ')'))}
        <div><strong>${pct(rows[1][1])}</strong>${classified ? caption : 'Keine Daten'}</div>
      </div>
      <div class="split-legend">${legend}</div>
    </div>
    <div class="text-secondary small mt-3">${hint}${unknown ? ' ' + num(unknown) + ' ' + missing : ''}</div>`,
    `<span class="text-secondary small ms-auto">${unknown ? num(classified) + ' von ' : ''}${num(total)} ${total === 1 ? 'Anfrage' : 'Anfragen'}</span>`,
  )
}
function requestCharts(total, sum) {
  const ipv4 = sum('ipv4'), ipv6 = sum('ipv6')
  const ipHint = !ipv4 && !ipv6 && total && state.services?.dohClientMode === 'off'
    ? 'Die Ermittlung der DoH-Quelladresse ist auf diesem Knoten ausgeschaltet (<code>DOH_CLIENT_IP</code>).'
    : 'Die IP-Version bezieht sich auf die Verbindung zum DNS-Server oder Proxy.'
  return '<div class="manage-grid request-charts">' + splitChart(
    'IP-Version der Clients',
    total,
    [['IPv4', ipv4, 'blue'], ['IPv6', ipv6, 'orange']],
    'IPv6',
    ipHint,
    'ohne erkennbare IP-Version.',
  ) + splitChart(
    'Anfragen nach Zugang',
    total,
    [['Bekannte Clients', sum('knownQueries'), 'teal'], ['Öffentliche Anfragen', sum('publicQueries'), 'purple']],
    'Öffentlich',
    'Als bekannt zählen Zugriffe mit Schlüssel oder über private DNS-Zugänge. Frei gewählte DoH-Pfade zählen als öffentlich.',
    'ohne Zuordnung, etwa aus älteren Versionen oder internen Tests.',
  ) + '</div>'
}
function dashboardBody(state, detail, client = false) {
  const series = periodSeries(state)
  const sum = (key) => series.reduce((a, b) => a + (b[key] ?? 0), 0)
  const total = sum('total'),
    blocked = sum('blocked'),
    cached = sum('cached'),
    errors = sum('errors'),
    rewritten = sum('rewritten')
  const values = [total - blocked - cached - errors - rewritten, blocked, cached, errors, rewritten]
  const colors = ['#066fd1', '#d63939', '#2fb344', '#f59f00', '#ae3ec9']
  const metrics = [
    ['pulse', 'DNS-Anfragen', num(total)],
    ['ban', 'Blockiert', num(blocked)],
    ['cache', 'Cache-Treffer', num(cached)],
    ['time', 'Ø Antwortzeit', total ? num(sum('ms') / total) + ' ms' : '–'],
  ]
  const missing = series.every(unavailable)
  const overview = `${missing ? '<p class="notice">Für diesen Zeitraum sind keine Zähler mehr gespeichert.</p>' : ''}<div class="metrics">${metrics.map(([symbol, title, value], i) => `<button data-click="inspect" data-id="${symbol === 'time' ? 'latency' : 'series'}" data-sort="${['total', 'blocked', 'cached', 'avg'][i]}" class="card metric"><i>${icon(symbol)}</i><span><span>${title}</span><strong>${missing ? '–' : value}</strong></span>${icon('arrow')}</button>`).join('')}</div>
    <div class="charts">
    ${card('Abfrageverlauf', `<div class="legend"><span>Alle Anfragen</span><span>Blockiert</span><span>Cache-Treffer</span>${inspectButton('series')}</div>${chart(series)}`)}
    ${card(
      'Antworten',
      `<div class="ring" ${plotAttr} aria-label="Antwortverteilung" ${tipAttr(
        num(total) + ' Anfragen · ' + periodText(),
        Object.values(kinds).map((text, i) => [
          ['blue', 'red', 'green', 'yellow', 'violet'][i],
          text,
          num(values[i]) + (total ? ' · ' + num((values[i] * 100) / total) + ' %' : ''),
        ]),
      )}>${donut(values, colors)}<div><strong>${total ? num((blocked / total) * 100) + ' %' : '–'}</strong>Blockquote</div></div>
    <div class="distribution">${Object.values(kinds)
      .map((text, i) => `<span>${text} <b>${num(values[i])}</b></span>`)
      .join('')}</div>`,
      inspectButton('series'),
    )}
    </div>
    ${requestCharts(total, sum)}
    `
  if (client) return overview + clientCharts(state)
  return (
    overview +
    `${performanceCharts(series, state)}
    ${analytics(state)}
    ${dailyTable(selectedDays(series))}
    ${detail || card('Letzte Abfragen', table(state.log.slice(0, 6)), '<a class="button btn" href="#log">Alle ansehen ' + icon('arrow') + '</a>')}`
  )
}
function table(rows) {
  if (!state.config.logging) return empty('Die Protokollierung ist deaktiviert.')
  if (!rows.length && page === 'dashboard' && isHistory())
    return empty('Keine gespeicherten Abfragen im gewählten Zeitraum.')
  if (!rows.length)
    return empty(
      query || filter || (page === 'log' && (logClient || logFamily))
        ? 'Keine passenden Abfragen.'
        : 'Noch keine Abfragen. Starte einen DNS-Test oder verbinde dein erstes Gerät.',
    )
  return `<div class="queries"><table class="table table-vcenter" aria-label="DNS-Abfragen">
    <thead><tr><th scope="col">Domain</th><th scope="col">Client</th><th scope="col">Typ</th><th scope="col">Status</th><th scope="col">Zeit</th></tr></thead>
    <tbody>${rows.map(queryRow).join('')}</tbody></table></div>`
}
const queryTime = new Intl.DateTimeFormat('de-AT', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const queryDate = new Intl.DateTimeFormat('de-AT', { day: '2-digit', month: '2-digit', year: 'numeric' })
function answerMarkup(event, addresses = []) {
  const tags = []
  const tag = (kind, symbol, text, description) =>
    tags.push(
      `<span class="query-tag ${kind}" title="${esc(description)}">${icon(symbol)}<bdi>${esc(text)}</bdi></span>`,
    )
  const validation = validationStates.find(([key]) => key === event.dnssec)
  if (validation) {
    const [key, label, help] = validation
    tag(key, key === 'secure' ? 'filters' : 'shield', 'DNSSEC · ' + label, help)
  }
  const block = event.block
  if (block?.manual) tag('manual', 'edit', 'Manuelle Sperrregel', 'Eigene Regel')
  for (const name of block?.lists ?? []) tag('list', 'ban', 'Blockliste · ' + name, 'Blockiert durch ' + name)
  const details =
    event.kind === 'blocked'
      ? [
          !block && 'Blockiergrund nicht erfasst',
          block?.alias && 'DNS-Alias · ' + block.alias,
          event.ede === 15 && 'EDE 15 (Blocked)',
        ]
      : [answerDetail(event, addresses)]
  const info = [...details, event.transport].filter(Boolean).join(' · ')
  if (info) tags.push('<small>' + esc(info) + '</small>')
  const ttl = event.ttl ?? event.negativeTtl
  if (Number.isInteger(ttl) && ttl >= 0) {
    const negative = event.ttl == null
    const help = negative
      ? 'Wie lange der Client die negative Antwort speichern durfte.'
      : 'Kürzeste TTL der Antwortdaten zum Zeitpunkt der Abfrage.'
    tags.push(`<span class="badge bg-secondary-lt text-nowrap" title="${help}">${negative ? 'Negativ-TTL' : 'TTL'} ${num(ttl)} s</span>`)
  }
  return `<span class="query-meta">${tags.join('')}</span>`
}
function answerDetail(event, addresses) {
  if (event.ede === 6 || event.ede === 5) return 'SERVFAIL · EDE ' + event.ede
  if (event.ede === 22) return 'EDE 22 · Kein Upstream erreichbar'
  if (event.ede === 0) return 'EDE 0 · Auflösung fehlgeschlagen'
  if (event.rewrite)
    return (
      [event.rewrite.name, event.rewrite.target, event.rewrite.addresses?.join(', ')]
        .filter(Boolean)
        .join(' → ') +
      (!event.rewrite.target && !event.rewrite.addresses?.length ? ' · kein Eintrag für ' + event.type : '')
    )
  return addresses.join(' · ') || event.source || event.status
}
function ipLink(ip) {
  // Keep the last two IPv6 groups visible when the prefix needs an ellipsis.
  const cut = ip.length > 16 ? ip.lastIndexOf(':', ip.lastIndexOf(':') - 1) : -1
  const label = cut > 0
    ? `<span class="text-truncate">${esc(ip.slice(0, cut))}</span><span class="flex-shrink-0">${esc(ip.slice(cut))}</span>`
    : esc(ip)
  return `<button class="relation-link ip-link" type="button" data-click="ipInfo" data-id="${esc(ip)}"
    aria-label="IP-Auskunft für ${esc(ip)}" title="${esc(ip)} · Bei öffentlichen IPs fragt Resolvia das gekürzte Netz bei RIPEstat ab."><bdi dir="ltr" class="font-monospace">${label}</bdi></button>`
}
const ipReasons = {
  disabled: 'IP-Ermittlung deaktiviert',
  verifying: 'Proxyprüfung läuft',
  relayUnknown: 'Wrapper konnte die Client-IP nicht bestätigen',
  unverified: 'Proxykette nicht bestätigt',
  invalid: 'Ungültige Proxyangabe',
  absent: 'Proxyangabe fehlt',
  nonPublic: 'Keine öffentliche IP',
}
function logClientInfo(e) {
  const direct = !e.publicName && e.ipVersion && ['UDP', 'TCP', 'DoT', 'DoQ'].includes(e.protocol)
  const ip = e.publicIP || (direct ? e.client : '')
  const label =
    !e.publicName && ip && e.client === 'Öffentlich · ' + ip
      ? 'Öffentlich'
      : direct
        ? (Object.hasOwn(state.clientNames ?? {}, e.client) && state.clientNames[e.client]) ||
          'Clientstatistik'
        : ''
  const link = relationLink('client', e.client, e.publicName, 'log', '', label)
  const family = e.ipVersion ? badge('IPv' + e.ipVersion, e.ipVersion === 6 ? 'warning' : 'cached') : ''
  const reason =
    e.protocol === 'Test'
      ? 'Interner Test'
      : e.ipVersion
        ? ipReasons.nonPublic
        : ipReasons[e.ipReason] || 'IP nicht erfasst'
  return `${link}${e.publicName ? publicMarker : ''}<span class="query-address small text-secondary">${family}${ip ? ipLink(ip) : esc(reason)}</span>`
}
async function showIP(ip, trigger) {
  if ($('#ipDialog')) return
  const dialog = document.createElement('dialog')
  dialog.id = 'ipDialog'
  dialog.className = 'p-3 p-sm-4'
  dialog.setAttribute('aria-labelledby', 'ipTitle')
  dialog.innerHTML = `<div class="d-flex align-items-center justify-content-between gap-2 mb-2">
    <h2 class="mb-0" id="ipTitle">IP-Auskunft</h2>
    <button class="btn btn-icon" autofocus aria-label="Schließen">${icon('close')}</button></div>
    <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
      ${badge(ip.includes(':') ? 'IPv6' : 'IPv4', ip.includes(':') ? 'warning' : 'cached')}
      <bdi class="font-monospace text-break" dir="ltr">${esc(ip)}</bdi>
      <button type="button" class="btn btn-sm" data-copy-ip>${icon('copy')}IP kopieren</button>
    </div>
    <div role="status">Netz wird geprüft …</div>`
  document.body.append(dialog)
  dialog.querySelector('button').onclick = () => dialog.close()
  const copy = dialog.querySelector('[data-copy-ip]')
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(ip)
      copy.textContent = 'Kopiert'
    } catch {
      copy.textContent = 'Kopieren fehlgeschlagen'
    }
  }
  dialog.onclose = () => {
    dialog.remove()
    const back = trigger.isConnected ? trigger : $('#logFamily')
    back?.focus({ preventScroll: true })
  }
  dialog.showModal()
  const status = dialog.querySelector('[role=status]')
  try {
    const info = await api('ip-info', { ip })
    if (!info.public) {
      status.textContent = 'Private oder reservierte Adresse. Resolvia hat keinen externen Dienst abgefragt.'
      return
    }
    const field = (title, value) =>
      `<div class="datagrid-item"><div class="datagrid-title">${title}</div><div class="datagrid-content text-break">${esc(value || 'Unbekannt')}</div></div>`
    const country =
      info.country && typeof Intl.DisplayNames === 'function'
        ? new Intl.DisplayNames(['de'], { type: 'region' }).of(info.country)
        : info.country
    const operators = info.operators
      .map(({ asn, name }) => ['AS' + asn, name].filter(Boolean).join(' · '))
      .join(', ')
    status.innerHTML = `<div class="datagrid">
      ${field('Abgefragtes Netz', info.network)}
      ${field('Netzbetreiber', operators)}
      ${field('Registrierungsland', country)}
      ${field('Vergabestelle', info.registry)}
    </div>
    ${info.incomplete ? '<div class="alert alert-warning mt-3 mb-0">RIPEstat hat die Anfrage nur teilweise oder gar nicht beantwortet.</div>' : ''}
    <div class="text-secondary small mt-3">Resolvia fragt bei RIPEstat nur das gekürzte Netz ab. Der Standort des Geräts kann vom Registrierungsland abweichen.</div>`
  } catch (error) {
    status.textContent = error.message || 'Die IP-Auskunft ist derzeit nicht verfügbar.'
  }
}
function queryRow(e) {
  const status = e.status === 'NXDOMAIN' && e.kind === 'forward' ? 'NXDOMAIN' : kinds[e.kind]
  return `<tr>
    <td class="query-domain">${relationLink('domain', e.domain, false, 'log')}${answerMarkup(e)}</td>
    <td class="query-client">${icon('clients')}${logClientInfo(e)}${e.deviceLabel ? '<small>' + esc(e.deviceLabel) + '</small>' : ''}${e.profile ? badge(e.profile, 'cached') : ''}</td>
    <td class="query-type">${esc(e.type)}<small>${esc(e.protocol)}</small></td>
    <td class="query-status">${badge(status, e.kind)}${e.stale ? badge('Abgelaufen', 'warning') : e.fallback ? badge('Ersatzserver') : e.kind === 'cached' && e.status === 'NXDOMAIN' ? badge('NXDOMAIN') : ''}<small>${num(e.ms)} ms</small></td>
    <td class="query-time">${queryTime.format(e.time)}<small>${queryDate.format(e.time)}</small>${page === 'log' && logScope ? '<small class="text-primary text-break">' + esc(e.node ?? state.cluster.name) + '</small>' : ''}</td>
  </tr>`
}
let logClient = null,
  logScope = '*',
  logNext = 0,
  logFamily = '',
  logLive = true,
  logWatch,
  logBusy = false,
  logCursors = [0],
  logSeq = 0,
  searchDelay
function logOptions(node, rows = []) {
  const selected = logClient ? JSON.stringify(logClient) : ''
  const options = new Map()
  function add(name, alias = false) {
    const key = JSON.stringify({ name, alias: !!alias })
    const label =
      !alias && Object.hasOwn(state.clientNames, name) ? state.clientNames[name] + ' · ' + name : name
    options.set(key, label + (alias ? ' · DoH-Pfad' : ''))
  }
  if (logClient) add(logClient.name, logClient.alias)
  for (const device of state.config.devices) add(device.name)
  for (const { ip } of state.config.clientLabels ?? []) add(ip)
  for (const [name, , alias] of rows) add(name, alias)
  if (!logScope || logScope === '*' || logScope === state.cluster.name)
    for (const event of state.log ?? []) add(event.client, event.publicName)
  for (const opt of node.options) {
    if (opt.value && !options.has(opt.value)) options.set(opt.value, opt.text)
  }
  node.replaceChildren(
    new Option('Alle Clients', ''),
    ...[...options]
      .sort((a, b) => a[1].localeCompare(b[1], 'de', { numeric: true }))
      .map(([key, label]) => new Option(label, key)),
  )
  node.value = selected
}
async function loadLogClients() {
  const node = $('#logClient')
  const view = logScope
  node.replaceChildren()
  logOptions(node)
  try {
    const data = await api('rankings?period=96' + (view && view !== state.cluster.name ? '&view=' + encodeURIComponent(view) : ''))
    if (!node.isConnected || !state || view !== logScope) return
    Object.assign(state.clientNames, data.clientNames)
    logOptions(node, data.leaders[0])
  } catch {
    if (node.isConnected && view === logScope) notify('Die Clientliste ist unvollständig.')
  }
}
// Check again after the network round trip. A reader may have scrolled,
// selected text or opened a dialog while the cluster was responding.
function canRefreshLog(target) {
  if (!target || document.hidden || $('dialog[open]') || searchDelay) return false
  if (target.querySelector(':focus-visible')) return false
  const selection = window.getSelection()
  if (selection && !selection.isCollapsed && selection.containsNode(target, true)) return false
  return target.getBoundingClientRect().top >= (window.visualViewport?.offsetTop ?? 0)
}
function liveStatus() {
  const status = $('#logStatus')
  if (!status) return
  delete status.dataset.retry
  status.textContent = !state.config.logging
    ? 'Protokollierung aus'
    : logCursors.length > 1
      ? 'Ältere Abfragen'
      : logLive
        ? 'Live · alle 2 Sekunden'
        : 'Pausiert'
  const toggle = $('[data-click="logLive"]')
  toggle.textContent = logLive && logCursors.length === 1 ? 'Pausieren' : 'Live starten'
  toggle.disabled = !state.config.logging
}
async function records(reset = false, poll = false) {
  if (!poll) logWatch = null
  if (reset) logCursors = [0]
  const target = $('#records'),
    seq = ++logSeq
  if (!target || !state) {
    logBusy = false
    return
  }
  if (!poll) liveStatus()
  logBusy = true
  if (!poll) {
    logNext = 0
    target.textContent = 'Abfragen werden geladen …'
  }
  const params = {
    view: logScope,
    before: logCursors.at(-1),
    search: query,
    kind: filter,
    ipVersion: logFamily,
    client: logClient ?? undefined,
    live: logLive,
    watch: logWatch,
  }
  try {
    const { rows, next, clientNames, watch, unchanged, missing = [] } = await api('queries', params)
    if (seq !== logSeq || !target.isConnected) return
    // Keep the cursor and watch token paired with the rows actually on screen.
    if (poll && (!logLive || !canRefreshLog(target))) return
    logWatch = watch
    if (poll && $('#logStatus').dataset.retry) liveStatus()
    if (unchanged) return
    logNext = next
    Object.assign(state.clientNames, clientNames)
    const options = $('#logClient')
    const known = new Set(Array.from(options.options, (o) => o.value))
    for (const row of rows) {
      const key = JSON.stringify({ name: row.client, alias: !!row.publicName })
      if (!known.has(key) && options.length < 1500) {
        known.add(key)
        options.add(new Option(row.client + (row.publicName ? ' · DoH-Pfad' : ''), key))
      }
    }
    const warning = missing.length
      ? '<div class="alert alert-warning py-2" role="status">Keine Daten von ' + esc(missing.join(', ')) +
        '. Prüfe die Verbindung und die Version der Knoten (ab 0.8.6).</div>'
      : ''
    const content = !rows.length && missing.length && !next
      ? empty('Für diese Auswahl liegen keine Abfragen vor.')
      : !rows.length && next
        ? empty('Keine Treffer in diesem Abschnitt. Mit „Weiter“ ältere Abfragen durchsuchen.')
        : table(rows)
    target.innerHTML = warning + content +
      `<div class="toolbar logPages"><small>Seite ${logCursors.length} · ${num(rows.length)} Einträge</small>
      ${logCursors.length > 1 ? button('logNew', 'Neueste') + button('logPrev', 'Zurück') : ''}
      ${next ? button('logNext', 'Weiter') : ''}</div>`
  } catch (e) {
    if (seq === logSeq && target.isConnected) {
      logWatch = null
      if (poll) {
        if (!canRefreshLog(target)) return
        const status = $('#logStatus')
        status.dataset.retry = 'true'
        status.textContent = 'Verbindung unterbrochen'
      } else target.textContent = e.message
    }
  } finally {
    if (seq === logSeq) logBusy = false
  }
}
setInterval(() => {
  if (
    page === 'log' &&
    state?.config.logging &&
    logLive &&
    logCursors.length === 1 &&
    !logBusy &&
    canRefreshLog($('#records'))
  )
    void records(false, true)
}, 2000)
function selectedDays(series) {
  const days = new Map()
  for (const p of series) {
    if (unavailable(p)) continue
    const time = Math.floor(p.time / 86400000) * 86400000
    const row = days.get(time) ?? { time, total: 0, blocked: 0, cached: 0, errors: 0, ms: 0 }
    for (const key of ['total', 'blocked', 'cached', 'errors', 'ms']) row[key] += p[key]
    days.set(time, row)
  }
  return [...days.values()].reverse()
}
function dailyTable(days, title = 'Tagesübersicht im Zeitraum') {
  if (!days?.length) return ''
  return card(
    title,
    `<div class="table-responsive scroll days"><table class="table table-vcenter"><thead><tr><th>Datum (UTC)</th><th>Anfragen</th><th>Blockiert</th><th>Cache</th><th>Fehler</th><th>Ø Antwortzeit</th></tr></thead><tbody>${days.map((d) => `<tr><td data-label="Datum (UTC)">${new Date(d.time).toLocaleDateString('de-AT', { timeZone: 'UTC' })}</td><td data-label="Anfragen">${num(d.total)}</td><td data-label="Blockiert">${num(d.blocked)}</td><td data-label="Cache">${num(d.cached)}</td><td data-label="Fehler">${num(d.errors)}</td><td data-label="Ø Antwortzeit">${d.total ? num(d.ms / d.total) + ' ms' : '–'}</td></tr>`).join('')}</tbody></table></div>`,
    '<a class="button btn" href="#retention">Aufbewahrung</a>',
  )
}
const durations = {
  retentionHours: 'Zähler und Upstreams',
  clientHours: 'Clients und IP-Adressen',
  domainHours: 'Domains',
  queryHours: 'Einzelne DNS-Abfragen',
}
const retentionPresets = [1, 2, 3, 6, 12, 24, 48, 72, 168, 336, 504, 720, 1440, 2160]
function durationLabel(hours) {
  if (hours === 1) return '1 Stunde'
  if (hours === 24) return '1 Tag (24 Stunden)'
  if (hours === 168) return '1 Woche (7 Tage)'
  if (hours % 168 === 0) return hours / 168 + ' Wochen (' + hours / 24 + ' Tage)'
  if (hours % 24 === 0) return hours / 24 + ' Tage'
  return hours + ' Stunden'
}
function retentionSelect(key, title, values, format) {
  const current = state.config[key] ?? (key === 'queryLimit' ? 250 : 24)
  // Older versions accepted any whole number. Keep those values on unrelated edits.
  const options = [...new Set([...values, current])].sort((a, b) => a - b)
  return `<label class="form-label">${title}<select class="form-select" name="${key}" required>${options
    .map(
      (n) =>
        `<option value="${esc(n)}" ${n === current ? 'selected' : ''}>${esc(format(n))}${values.includes(n) ? '' : ' · bisheriger Wert'}</option>`,
    )
    .join('')}</select></label>`
}
function effectiveRetention(config) {
  return durationLabel(Math.min(config.queryHours ?? 24, config.clientHours ?? 24, config.domainHours ?? 24))
}
function showRetentionDialog(trigger) {
  if ($('#eraseDialog') || readonly()) return
  const dialog = document.createElement('dialog')
  dialog.id = 'eraseDialog'
  dialog.className = 'p-3 p-sm-4'
  dialog.setAttribute('aria-labelledby', 'eraseTitle')
  const nodes = state.hosts?.length ? state.hosts : [state.cluster.name]
  const choices = [
    ['queries', 'Einzelabfragen', 'Abfrageprotokoll und daraus berechnete Clientstatistiken'],
    ['clients', 'Top Clients', 'Ranglisten mit Namen und öffentlichen IP-Adressen'],
    ['domains', 'Top Domains', 'Zugelassene und blockierte Domains'],
    ['upstreams', 'Upstream-Server', 'Ranglisten, Antwortzeiten und Messverlauf'],
    ['history', 'Zähler und Verlauf', 'Minutenwerte, Tagesstatistiken, Gruppen und Cache-Treffer'],
  ]
  dialog.innerHTML = `<div class="d-flex justify-content-between align-items-center gap-2 mb-3">
    <h2 id="eraseTitle" class="mb-0">Statistiken löschen</h2>
    <button class="btn btn-icon" aria-label="Schließen" autofocus>${icon('close')}</button></div>
    <div class="row g-2">
    <div class="col-12 col-sm-6">
    <label class="form-label" for="eraseNode">Server</label>
    <select id="eraseNode" class="form-select mb-3" ${nodes.length === 1 ? 'disabled' : ''}>
      ${nodes.map((n) => `<option value="${esc(n)}" ${n === state.cluster.name ? 'selected' : ''}>${esc(n)}</option>`).join('')}
      ${nodes.length > 1 ? '<option value="*">Gesamter Cluster</option>' : ''}
    </select></div>
    <div class="col-12 col-sm-6">
      <label class="form-label" for="erasePeriod">Zeitraum</label>
      <select class="form-select mb-3" id="erasePeriod">
        ${[...periods]
          .filter(([key]) => typeof key === 'number')
          .map(([key, title]) => `<option value="${key}">${title}</option>`)
          .join('')}
        <option value="all">Alle Zeiträume</option>
      </select>
    </div></div>
    <fieldset class="border rounded">
      <legend class="visually-hidden">Daten für alle Zeiträume</legend>
      <label class="form-check w-100 m-0 p-2 d-flex gap-2 align-items-center bg-body-tertiary">
        <input type="checkbox" class="form-check-input m-0 flex-shrink-0" id="eraseAll">
        <strong>Alles auswählen</strong></label>
      ${choices
        .map(
          ([part, title, hint]) => `<label class="form-check w-100 m-0 p-2 d-flex gap-2 border-top">
        <input class="form-check-input ms-0 flex-shrink-0" type="checkbox" name="part" value="${part}">
        <span class="form-check-label">${title}<span class="d-block text-secondary small">${hint}</span></span></label>`,
        )
        .join('')}
    </fieldset>
    <p class="small text-secondary mt-3">Die Zeiträume entsprechen den 15-Minuten-Blöcken im Dashboard. Einstellungen, Geräte und DNS-Cache bleiben erhalten.</p>
    <p class="small" role="status"></p>
    <div class="d-flex flex-wrap gap-2 justify-content-end">
      <button class="btn" id="eraseCancel">Abbrechen</button>
      <button class="btn btn-danger" id="eraseSelected" disabled>${icon('trash')}Auswahl löschen</button>
    </div>`
  document.body.append(dialog)
  const target = dialog.querySelector('#eraseNode')
  const periodField = dialog.querySelector('#erasePeriod')
  const all = dialog.querySelector('#eraseAll')
  const items = [...dialog.querySelectorAll('[name=part]')]
  const selected = () => items.filter((item) => item.checked).map((item) => item.value)
  const submit = dialog.querySelector('#eraseSelected')
  const status = dialog.querySelector('[role=status]')
  const cancel = dialog.querySelector('#eraseCancel')
  let busy = false
  dialog.onchange = (event) => {
    if (event.target === all) for (const item of items) item.checked = all.checked
    const parts = selected()
    all.indeterminate = parts.length > 0 && parts.length < items.length
    all.checked = parts.length === items.length
    submit.disabled = !parts.length
    status.textContent = parts.length
      ? 'Endgültig löschen · ' +
        target.selectedOptions[0].textContent +
        ' · ' +
        periodField.selectedOptions[0].textContent +
        '.' +
        (!parts.includes('queries') ? ' Einzelabfragen bleiben im Protokoll sichtbar.' : '')
      : ''
  }
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault()
  }
  dialog.querySelector('button').onclick = cancel.onclick = () => dialog.close()
  dialog.onclose = () => {
    dialog.remove()
    trigger.focus()
  }
  submit.onclick = async () => {
    if (busy || !selected().length) return
    busy = true
    const view = target.value
    const parts = selected()
    for (const control of dialog.querySelectorAll('button,select,fieldset')) control.disabled = true
    status.textContent = 'Resolvia löscht die ausgewählten Daten …'
    try {
      const { missing } = await api('erase-retention', {
        view,
        parts,
        period: periodField.value === 'all' ? 'all' : Number(periodField.value),
        confirmed: true,
      })
      if (missing.length)
        status.textContent =
          'Löschung nicht bestätigt für ' + missing.join(', ') + '. Prüfe die Knoten und ihre Version.'
      else {
        dialog.close()
        notify('Ausgewählte Daten gelöscht. Neue Anfragen zählen wieder.')
      }
      await load()
    } catch (error) {
      status.textContent = 'Löschung nicht bestätigt. ' + error.message
    } finally {
      busy = false
      for (const control of dialog.querySelectorAll('button,select,fieldset')) control.disabled = false
      target.disabled = nodes.length === 1
    }
  }
  dialog.showModal()
}
function retention() {
  const fields = Object.entries(durations)
    .map(([key, title]) => retentionSelect(key, title, retentionPresets, durationLabel))
    .join('')
  return card(
    'Aufbewahrung der Statistiken',
    `<p>Beim Verkürzen einer Frist werden ältere Einträge nach dem Speichern gelöscht. Replikate übernehmen die Fristen beim nächsten Abgleich.</p>
    <form id="retention" class="manage">
      <div class="retention-fields">${fields}</div>
      <div class="notice">Einzelabfragen bleiben höchstens <strong id="effectiveDuration" aria-live="polite">${effectiveRetention(state.config)}</strong> gespeichert. Es gilt die kürzeste Frist für Abfragen, Clients und Domains.</div>
      ${retentionSelect('queryLimit', 'Abfragen pro Seite', [10, 25, 50, 100, 250, 500, 1000], num)}
      <small>Die Anzahl pro Seite beeinflusst die Speicherung nicht.</small>
      <p class="danger" role="alert"></p>
      ${readonly() ? '' : '<button type="submit" class="btn btn-primary primary">Speichern</button>'}
    </form>
    <div class="border-top mt-4 pt-3 d-flex align-items-center gap-3 flex-wrap">
      <div class="me-auto"><h3 class="mb-1">Gespeicherte Daten</h3>
      <div class="text-secondary">${readonly() ? 'Öffne die Aufbewahrung am Hauptserver, um Daten zu löschen.' : 'Du kannst einzelne Bereiche oder alle Statistiken und Abfragen löschen.'}</div></div>
      ${readonly() ? '' : button('eraseRetention', 'Daten löschen …', 'trash', 'btn-outline-danger')}
    </div>`,
  )
}
function logs() {
  const local = state.cluster.name
  const nodes = state.hosts?.length ? state.hosts : [local]
  if (state.cluster.role === 'single') logScope = ''
  else if (!nodes.includes(logScope)) logScope = '*'
  const selector = logScope
    ? `<label class="form-label mb-0" for="logScope">Knoten</label>
      <select class="form-select w-auto mw-100" id="logScope">
        ${['*', ...nodes].map((node) =>
          `<option value="${esc(node)}" ${logScope === node ? 'selected' : ''}>${node === '*' ? 'Gesamter Cluster' : esc(node) + (node === local ? ' (lokal)' : '')}</option>`
        ).join('')}
      </select>`
    : badge(local, 'cached')
  return (
    card(
      'DNS-Abfragen',
      `<div class="d-flex gap-2 flex-wrap align-items-center mb-3">${selector}<span id="logStatus" role="status" class="text-secondary"></span>${button('logLive', 'Pausieren', '', 'btn-sm ms-auto')}</div>
      <div class="row g-2 mb-3">
      <div class="col-12 col-md-6 col-xl-3"><label class="form-label" for="logClient">Client</label><select class="form-select" id="logClient"></select></div>
      <div class="col-12 col-md-6 col-xl-4"><label class="form-label" for="search">Suche</label><input class="form-control" id="search" placeholder="Domain, IP, Client, Gruppe oder Liste" maxlength="255" value="${esc(query)}"></div>
      <div class="col-12 col-md-6 col-xl-3"><label class="form-label" for="logFamily">Client-IP</label><select class="form-select" id="logFamily">${[
        ['', 'Alle Adressen'],
        ['4', 'IPv4'],
        ['6', 'IPv6'],
        ['missing', 'Ohne öffentliche IP'],
        ['unknown', 'IP-Version unbekannt'],
      ]
        .map(
          ([value, label]) =>
            `<option value="${value}" ${logFamily === value ? 'selected' : ''}>${label}</option>`,
        )
        .join('')}</select></div>
      <div class="col-12 col-md-6 col-xl-2"><label class="form-label" for="filter">Status</label><select class="form-select" id="filter"><option value="">Alle Status</option>${Object.entries(
        kinds,
      )
        .map(([key, label]) => `<option value="${key}" ${filter === key ? 'selected' : ''}>${label}</option>`)
        .join('')}</select></div></div>
      <p class="text-secondary small">Die Live-Ansicht pausiert, sobald du an der ersten Abfrage vorbeiscrollst. Oben läuft sie weiter.</p>
      <p class="text-secondary small">IPv4 und IPv6 beziehen sich auf die Verbindung des Clients. Ein Klick auf eine öffentliche IP fragt das gekürzte Netz bei RIPEstat ab.</p>
      <div id="records" aria-live="polite">Abfragen werden geladen …</div>`,
      readonly() && logScope === local ? button('clearLog', 'Lokales Protokoll leeren', 'trash', 'btn-sm') : '',
    ) +
    card(
      'Protokollierung',
      '<p>Die einzelnen Abfragen werden auf diesem Server verschlüsselt gespeichert. Beim Deaktivieren werden das Protokoll und alle gespeicherten Ranglisten gelöscht.</p>',
      toggle('logging'),
    ) +
    retention() +
    dailyTable(state.daily, 'Tageshistorie dieses Servers') +
    (state.config.logging
      ? card(
          'Ranglisten dieses Servers',
          `<label class="form-label">Tag (UTC)<input class="form-control" type="date" id="rankDay" max="${new Date().toISOString().slice(0, 10)}" min="${new Date(Date.now() - Math.max(...Object.keys(durations).map((k) => state.config[k] ?? 24)) * 3600000).toISOString().slice(0, 10)}"></label><div id="archiveRanks"></div>`,
        )
      : '')
  )
}
const readonly = () => state.cluster.role === 'replica'
const toggle = (action) =>
  button(
    action,
    state.config[action] ? 'Aktiv' : 'Inaktiv',
    '',
    state.config[action] ? 'switch on' : 'switch',
  )
function intervalField(hours = 24) {
  return `<label class="form-label">Intervall (Stunden)<input class="form-control" type="number" name="refreshHours" min="0" max="720" step="1" value="${esc(hours)}" required></label>`
}
function listSchedule(l) {
  if (!l.enabled) return 'Automatik pausiert'
  if (l.refreshHours === 0) return 'Nur manuell'
  const next = l.retryAt || l.updated + (l.refreshHours ?? 24) * 3600000
  return (
    (l.retryAt ? 'Erneuter Versuch' : 'Nächster Abruf') +
    (next <= Date.now() ? ' fällig' : ' · ' + date(next))
  )
}
function subscription(l) {
  const toolbar = readonly()
    ? ''
    : `<div class="toolbar">
    ${button('toggle', l.enabled ? 'Pausieren' : 'Aktivieren', '', '', l.id)}
    ${button('refreshList', 'Aktualisieren', 'refresh', '', l.id)}
    ${button('remove', 'Entfernen', 'trash', '', l.id)}
  </div>`
  return `<details class="subscription"><summary class="list-line">
    <span><b>${esc(l.name)}</b><small>${esc(new URL(l.url).hostname)}</small></span>
    ${badge(l.error ? 'Fehler' : l.enabled ? 'Aktiv' : 'Pausiert', l.error ? 'errors' : l.enabled ? 'forward' : '')}
    <span>${num(l.count)}<small> Domains</small></span><span>${l.refreshHours === 0 ? 'Manuell' : num(l.refreshHours ?? 24) + ' Std.'}</span>
    <span>${date(l.updated)}</span>${icon('down')}</summary>
    <div class="list-more"><p>${esc(l.url)}</p>
    <p>Stand ${date(l.updated)} · ${listSchedule(l)}</p>
    ${l.error ? `<p class="danger">${esc(l.error)}</p>` : ''}
    <div class="rv-line"><form class="interval" data-id="${esc(l.id)}">${intervalField(l.refreshHours)}${readonly() ? '' : '<button class="btn">Speichern</button>'}</form>
    ${toolbar}</div></div></details>`
}
const rewriteTypes = { A: 'IPv4', AAAA: 'IPv6', CNAME: 'Alias' }
const rewriteExamples = { A: '10.42.42.53', AAAA: 'fdcc:ad94:bacf:61a3::2', CNAME: 'server.home.arpa' }
const scopes = {
  private: 'Private Netze',
  custom: 'Benutzerdefiniert',
  clients: 'Einzelne Clients',
  all: 'Alle Clients',
}
const networkMode = (r) => (Array.isArray(r.networks) ? 'custom' : (r.networks ?? 'private'))
function rewriteClients() {
  const ips = new Map()
  for (const profile of state.config.profiles) {
    for (const entry of profile.clients) {
      const [ip, ...label] = entry.trim().split(/\s+/)
      const address = ip.includes(':') ? new URL('http://[' + ip + ']').hostname.slice(1, -1) : ip
      ips.set(address, label.join(' '))
    }
  }
  for (const entry of state.config.clientLabels) ips.set(entry.ip, entry.name)
  const devices = new Map(state.config.devices.map((d) => [d.id, d.name]))
  return { ips, devices }
}
function clientSelection(rule) {
  const { ips, devices } = rewriteClients()
  const selected = rule.clients ?? { ips: [], devices: [], paths: [] }
  const group = (title, kind, entries, values) =>
    !entries.length && kind !== 'path'
      ? ''
      : `<optgroup label="${title}" data-kind="${kind}">${[...entries]
          .map(
            ([value, label]) =>
              `<option value="${kind}:${esc(value)}" ${values.includes(value) ? 'selected' : ''}>${esc(label)}</option>`,
          )
          .join('')}</optgroup>`
  return `<div data-net="clients" ${rule.clients ? '' : 'hidden'}>
    <label class="form-label" for="clientPicker">Clients auswählen</label>
    <div class="mb-2">
      <select class="form-select" id="clientPicker" name="selection" multiple data-bs-toggle="combobox" data-placeholder="Gerät, IP oder Pfad …" data-bs-search-placeholder="Clients suchen …" data-bs-no-results-text="Keine passenden Clients" data-bs-tags-overflow="wrap">
      ${group(
        'Geräte mit DoH-Schlüssel',
        'device',
        [...devices].map(([id, name]) => [id, 'Schlüssel · ' + name]),
        selected.devices,
      )}
      ${group(
        'Bekannte IP-Adressen',
        'ip',
        [...ips].map(([ip, name]) => [ip, name + ' · ' + ip]),
        selected.ips,
      )}
      ${group(
        'Öffentliche DoH-Pfade ohne Schlüssel',
        'path',
        selected.paths.map((name) => [name, '/dns-query/' + name]),
        selected.paths,
      )}
      </select>
      <div class="form-hint mt-2" id="suggestionStatus" role="status"></div>
    </div>
    ${textLines(
      'extraIPs',
      'Weitere IP-Adressen oder DoH-Pfade',
      selected.ips.filter((ip) => !ips.has(ip)),
      '192.0.2.10\n/dns-query/tablet',
      2,
    )}
    <div class="form-hint mt-2">Ein Eintrag pro Zeile. Ein passender Schlüssel, eine IP-Adresse oder ein Pfad genügt.</div>
    <div id="publicPathWarning" class="alert alert-warning mt-2 mb-0" role="status" hidden>Jeder, der denselben öffentlichen Pfad verwendet, erhält diese Antwort. Für private Ziele wähle nur Geräteschlüssel oder vertrauenswürdige IP-Adressen.</div>
  </div>`
}

function selectedClients(form) {
  const clients = { devices: [], ips: [], paths: [] }
  for (const { value } of form.elements.selection.selectedOptions) {
    if (value.startsWith('device:')) clients.devices.push(value.slice(7))
    if (value.startsWith('ip:')) clients.ips.push(value.slice(3))
    if (value.startsWith('path:')) clients.paths.push(value.slice(5))
  }
  for (const entry of lines(form.elements.extraIPs.value)) {
    if (entry.startsWith('/dns-query/')) clients.paths.push(entry.slice(11).normalize('NFC').trim())
    else
      clients.ips.push(
        ...entry
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      )
  }
  return clients
}

function closeClientPicker() {
  const select = $('#clientPicker')
  if (select) tabler.Combobox.getInstance(select)?.dispose()
}

async function suggestClients() {
  const select = $('#clientPicker')
  if (!select || select.closest('[hidden]') || select.dataset.ready) return
  select.dataset.ready = 'true'
  const form = select.form
  const picker = tabler.Combobox.getOrCreateInstance(select)
  const warning = $('#publicPathWarning'),
    status = $('#suggestionStatus')
  const updateWarning = () => {
    warning.hidden = !selectedClients(form).paths.length
    form.querySelector('[role=alert]').textContent = ''
  }
  select.addEventListener('change', updateWarning)
  form.elements.extraIPs.addEventListener('input', updateWarning)
  updateWarning()
  status.textContent = 'Öffentliche DoH-Pfade werden geladen …'
  try {
    const { names, missing } = await api(
      'rankings?only=publicNames' + (state.cluster.role === 'single' ? '' : '&view=*'),
    )
    if (!select.isConnected) return
    const paths = select.querySelector('[data-kind="path"]')
    const known = new Set([...paths.children].map((option) => option.value))
    for (const name of names)
      if (!known.has('path:' + name)) paths.append(new Option('/dns-query/' + name, 'path:' + name))
    if (!paths.childElementCount) paths.remove()
    picker.refresh()
    status.textContent = missing?.length
      ? 'Von einigen Knoten fehlen aktuelle Berichte.'
      : names.length
        ? 'Öffentliche Pfade stammen aus den Top-Clients der letzten 24 Stunden.'
        : 'In den Top-Clients der letzten 24 Stunden gibt es keine öffentlichen Pfade.'
  } catch {
    status.textContent = 'DoH-Pfade konnten nicht geladen werden. Du kannst sie unten eintragen.'
  }
}

function rewriteEditor(rule = {}, removing = false) {
  const title = removing ? 'Regel löschen' : rule.id ? 'Regel bearbeiten' : 'Neue Regel'
  const mode = networkMode(rule)
  const fields = removing
    ? `<p>Die Regel für <b>${esc(rule.name)}</b> (${esc(rule.type)} → ${esc(rule.value)}) löschen? Clients können die bisherige Antwort bis zum Ende der TTL behalten.</p>`
    : `<div class="rewrite-fields">
      <label class="form-label">Domain<input class="form-control" name="name" required placeholder="nas.home.arpa" value="${esc(rule.name ?? '')}"></label>
      <label class="form-label">Typ<select class="form-select" name="type">${Object.entries(rewriteTypes)
        .map(([k, v]) => `<option value="${k}" ${rule.type === k ? 'selected' : ''}>${k} · ${v}</option>`)
        .join('')}</select></label>
      <label class="form-label">Ziel<input class="form-control" name="value" required placeholder="${rewriteExamples[rule.type ?? 'A']}" value="${esc(rule.value ?? '')}"></label>
      <label class="form-label">TTL (Sekunden)<input class="form-control" type="number" required name="ttl" min="0" max="86400" value="${rule.ttl ?? 300}"></label>
    </div>
    <div class="net-options">
      <label class="form-label">Freigabe<select class="form-select" name="networkMode">${Object.entries(
        scopes,
      )
        .map(([k, v]) => `<option value="${k}" ${mode === k ? 'selected' : ''}>${v}</option>`)
        .join('')}</select></label>
      <div data-net="private" ${mode === 'private' ? '' : 'hidden'}><strong>Nur private Quelladressen</strong><p>10.0.0.0/8 · 172.16.0.0/12 · 192.168.0.0/16 · fc00::/7 · Loopback</p></div>
      <label class="form-label" data-net="custom" ${mode === 'custom' ? '' : 'hidden'}>IP-Adressen oder CIDR-Netze
        <textarea class="form-control" name="ranges" rows="2" ${mode === 'custom' ? 'required' : 'disabled'} placeholder="10.42.42.0/24, fdcc:ad94:bacf:61a3::/64">${mode === 'custom' ? esc(rule.networks.join('\n')) : ''}</textarea>
        <small>Mit Komma oder Zeilenumbruch trennen. Nur diese Netze erhalten die Umschreibung.</small>
      </label>
      ${clientSelection(rule)}
      <div data-net="all" ${mode === 'all' ? '' : 'hidden'}><strong class="danger">Auch öffentlich abrufbar</strong><p>Alle Clients erhalten dieses Ziel, auch bei unbekannter Quelladresse.</p></div>
      <label class="form-label accept"><input class="form-check-input" type="checkbox" name="enabled" ${rule.enabled === false ? '' : 'checked'}>Regel aktiv</label>
    </div>`
  return card(
    title,
    `<form id="rewriteForm" class="manage" autocomplete="off" data-id="${esc(rule.id ?? '')}" data-action="${removing ? 'removeRewrite' : 'rewrite'}">
    ${fields}<div class="rewrite-footer">
    <div class="toolbar"><button class="btn" type="button" data-click="closeRewrite">Abbrechen</button>
    <button type="submit" class="btn ${removing ? 'btn-outline-danger danger' : 'btn-primary primary'}">${removing ? 'Regel löschen' : 'Regel speichern'}</button></div></div><p role="alert" class="danger"></p>
  </form>`,
  )
}
function rewriteRows(term = '', filter = '') {
  const { ips, devices } = rewriteClients()
  const targets = (r) =>
    r.clients
      ? [
          ...r.clients.paths.map((name) => 'Öffentlich · /dns-query/' + name),
          ...r.clients.devices.map((id) => 'Schlüssel · ' + devices.get(id)),
          ...r.clients.ips.map((ip) => (ips.has(ip) ? ips.get(ip) + ' · ' + ip : ip)),
        ]
      : Array.isArray(r.networks)
        ? r.networks
        : []
  const rows = state.config.rewrites.filter(
    (r) =>
      (!filter || networkMode(r) === filter) &&
      [r.name, r.value, r.type, scopes[networkMode(r)], ...targets(r)].some((v) =>
        v.toLowerCase().includes(term.trim().toLowerCase()),
      ),
  )
  if (!rows.length)
    return empty(term || filter ? 'Keine passenden Regeln.' : 'Noch keine DNS-Umschreibungen eingerichtet.')
  return (
    `<table class="table table-vcenter rewrite-table" aria-label="DNS-Umschreibungen"><thead><tr><th>Domain</th><th>Typ</th><th>Ziel</th><th>Freigabe</th><th>TTL</th><th>Status</th>${readonly() ? '' : '<th>Aktionen</th>'}</tr></thead><tbody>` +
    rows
      .map((r) => {
        const mode = networkMode(r)
        const action = (key, title, symbol) =>
          `<button class="btn" data-click="${key}" data-id="${r.id}" title="${title}" aria-label="${title} · ${esc(r.name)}">${icon(symbol)}</button>`
        const entries = targets(r)
        const nets =
          mode === 'custom' || mode === 'clients'
            ? (entries.slice(0, 2).map(esc).join('<br>') || 'Keine Clients ausgewählt') +
              (entries.length > 2
                ? `<details><summary>+${entries.length - 2} weitere</summary>${entries.slice(2).map(esc).join('<br>')}</details>`
                : '')
            : `<span class="net-label ${mode}">${icon(mode === 'private' ? 'filters' : 'globe')}${scopes[mode]}</span>`
        return `<tr class="rewrite-row"><td><bdi>${esc(r.name)}</bdi></td><td>${badge(r.type, 'cached')}</td>
      <td class="rewrite-value" data-label="Ziel"><bdi>${esc(r.value)}</bdi></td>
      <td data-label="Freigabe"><div>${nets}</div></td><td data-label="TTL">${num(r.ttl)} s</td>
      <td>${badge(r.enabled ? 'Aktiv' : 'Pausiert', r.enabled ? 'forward' : '')}</td>
      ${readonly() ? '' : `<td><div class="rewrite-actions">${action('editRewrite', 'Bearbeiten', 'edit')}${action('deleteRewrite', 'Löschen', 'trash')}</div></td>`}</tr>`
      })
      .join('') +
    '</tbody></table>'
  )
}
function rewrites() {
  const rules = state.config.rewrites
  const editing = !readonly() && !rules.length
  const doh = {
    direct: 'DoH verwendet die direkte Verbindung.',
    proxy: state.services.hosted
      ? 'Bei konsoleH gilt die über den Unix-Socket erkannte Client-IP nur für die Statistik.'
      : 'DoH wertet die vom vertrauenswürdigen Proxy angegebene Client-IP aus.',
    konsoleh:
      'Die öffentliche Client-IP aus konsoleH gilt nur für die Statistik. Für interne Freigaben kannst du Geräteschlüssel verwenden.',
    off: 'DoH-Regeln mit Geräteschlüssel oder öffentlichem Pfad funktionieren auch ohne Client-IP. Für IP-Regeln hinter Pangolin trage die Proxy-IP in DOH_CLIENT_IP ein.',
  }
  return (
    `<div id="rewriteEditor" ${editing ? '' : 'hidden'}>${editing ? rewriteEditor() : ''}</div>` +
    card(
      `Lokale DNS-Regeln <small>· ${rules.filter((r) => r.enabled).length} von ${rules.length} aktiv</small>`,
      `<div class="rewrite-tools"><label class="form-label">${icon('search')}<input class="form-control" type="search" id="rewriteSearch" aria-label="Regeln durchsuchen" placeholder="Domain, Ziel, Client oder Netz suchen"></label>
      <select class="form-select" id="rewriteFilter" aria-label="Nach Freigabe filtern"><option value="">Alle Freigaben</option>${Object.entries(
        scopes,
      )
        .map(([k, v]) => `<option value="${k}">${v}</option>`)
        .join('')}</select></div>
      <div id="rewriteRows">${rewriteRows()}</div>
      <div class="rewrite-info">${icon('filters')}<p>${doh[state.services.dohClientMode ?? 'off']}</p></div>
      <details class="rewrite-help"><summary>Wie werden Regeln und Rückwärtsabfragen ausgewertet?</summary>
      <p>Blocklisten gelten zuerst. Unter den für den Client freigegebenen Regeln haben exakte Namen Vorrang vor Platzhaltern wie *.home.arpa. Ohne passende Regel gilt die normale DNS-Auflösung.</p>
      <p>Für private IP-Adressen erzeugen aktive A- und AAAA-Regeln ohne Platzhalter automatisch lokale PTR-Einträge mit derselben Freigabe. Bei mehreren Namen gilt der erste passende. Für weitere private PTR-Einträge kannst du <a href="#zones">DNS-Zonen</a> einrichten.</p></details>`,
      readonly() ? '' : button('addRewrite', 'Neue Regel', 'plus', 'primary'),
    )
  )
}
function filters() {
  const { lists, deny, allow } = state.config
  const { sources, mib, entries, storedMiB } = state.listLimits
  const used = lists.reduce((total, list) => total + list.count, 0)
  return (
    card(
      'DNS-Filter',
      `<p>${num(state.count)} eindeutige Sperreinträge aus aktiven Listen und eigenen Regeln. Ausnahmen haben Vorrang.</p>`,
      toggle('filtering'),
    ) +
    card(
      'Abonnierte Listen',
      `${lists.length ? '<div class="list-line list-head"><span>Liste / Quelle</span><span>Status</span><span>Domains</span><span>Intervall</span><span>Letzter Abruf</span></div>' + lists.map(subscription).join('') : empty('Noch keine Blockliste abonniert.')}
  ${readonly() ? '' : `<details class="list-add" ${lists.length ? '' : 'open'}><summary>${icon('plus')}Liste hinzufügen</summary><form id="add"><label class="form-label">Name<input class="form-control" name="name" maxlength="70" required placeholder="Meine Blockliste"></label><label class="form-label">HTTPS-Adresse<input class="form-control" type="url" name="url" required placeholder="https://example.org/hosts.txt"></label>${intervalField()}<button class="btn btn-primary primary">${icon('plus')}Hinzufügen</button></form><p>Domains, Hosts-Dateien und einfache ||domain.tld^ Regeln. Automatischer Abruf alle 1 bis 720 Stunden. 0 bedeutet nur manuell. Standard sind 24 Stunden. Pausierte Listen zählen zum Limit.</p></details>`}
  <p id="listFeedback" role="status" aria-live="polite"></p>
  <p>${num(used)} von ${num(entries)} Einträgen · ${lists.length} von ${sources} Listen · bis ${mib} MiB pro Download und ${storedMiB} MiB gespeichert.</p>`,
    ) +
    card(
      'Eigene Regeln',
      `<p>Eine Domain pro Zeile. Jede Regel gilt auch für Subdomains.</p><form id="rules"><label class="form-label">Blockieren<textarea class="form-control" name="deny" placeholder="ads.example.org">${esc(deny.join('\n'))}</textarea></label><label class="form-label">Erlauben<textarea class="form-control" name="allow" placeholder="video.ads.example.org">${esc(allow.join('\n'))}</textarea></label><button class="btn btn-primary primary">Regeln speichern</button></form>`,
    )
  )
}
const strategies = {
  latency: [
    'Niedrigste Latenz',
    'Bevorzugt schnelle Server mit stabilen Antwortzeiten und wenigen Fehlern. Neue Server werden zunächst ausprobiert.',
  ],
  priority: ['Priorität', 'Beginnt beim ersten verfügbaren Server der Liste.'],
  roundRobin: ['Round Robin', 'Wechselt mit jeder neuen Anfrage zum nächsten verfügbaren Server.'],
  parallel: [
    'Schnellste Antwort',
    'Sendet die Domain gleichzeitig an alle verfügbaren Server. Die erste gültige Antwort zählt. Das erhöht Datenverkehr und die Zahl der Empfänger.',
  ],
}
const protocols = {
  udp: ['DNS · UDP', '1.1.1.1', '9.9.9.9', '8.8.8.8'],
  tcp: ['DNS · TCP', '1.1.1.1', '9.9.9.9', '8.8.8.8'],
  https: ['DoH · HTTPS', 'cloudflare-dns.com/dns-query', 'dns.quad9.net/dns-query', 'dns.google/dns-query'],
  tls: ['DoT · TLS', 'one.one.one.one', 'dns.quad9.net', 'dns.google'],
  quic: ['DoQ · QUIC', 'unfiltered.adguard-dns.com', 'dns.adguard-dns.com'],
  h3: ['DoH · HTTP/3', 'cloudflare-dns.com/dns-query', 'dns.google/dns-query'],
}
function timeBadge(url) {
  const m = state.upstreamTimings.find((t) => t.server === url)
  if (!m) return badge('Ungespeichert')
  if (!m.checked) return ''
  if (m.retryAt)
    return (
      badge('Pausiert', 'errors') +
      '<small>' +
      esc(m.result) +
      ' · ' +
      num(m.ms) +
      ' ms</small><small>Prüfung ' +
      new Date(m.retryAt).toLocaleTimeString('de-AT') +
      '</small>'
    )
  const good = m.result === 'NOERROR' || m.result === 'NXDOMAIN'
  return (
    badge((good ? '' : m.result + ' · ') + num(m.ms) + ' ms', good ? 'forward' : 'errors') +
    `<small>${m.jitter !== undefined ? 'Schwankung ' + num(m.jitter) + ' ms · Fehler ' + num(m.failureRate * 100) + ' %<br>' : ''}${transportTag(transportName(url, m.transport))} ${m.test ? 'Test' : 'Anfrage'} · ${new Date(m.checked).toLocaleTimeString('de-AT')}</small>`
  )
}
function upstreamRow(url, reserve = state.config.fallbacks.includes(url)) {
  const scheme = url.split('://')[0]
  const target = url.slice(scheme.length + 3)
  const presets = protocols[scheme].slice(1)
  const options = Object.entries(protocols)
    .map(([key, [label]]) => `<option value="${key}" ${key === scheme ? 'selected' : ''}>${label}</option>`)
    .join('')
  return `<div class="upstream-row">
    <label class="form-label">Protokoll<select class="form-select" name="scheme">${options}</select></label>
    <div><label class="form-label">Server<select class="form-select" name="preset">${presets.map((v) => `<option ${v === target ? 'selected' : ''}>${v}</option>`).join('')}<option value="" ${presets.includes(target) ? '' : 'selected'}>Eigene Adresse</option></select></label>
    <input class="form-control" name="target" aria-label="Eigene Serveradresse ohne Protokoll" placeholder="${esc(presets[0])}" maxlength="2000" value="${esc(target)}" ${presets.includes(target) ? 'hidden' : ''} required></div>
    <div class="speed"><div class="timing">${timeBadge(url)}</div><div class="probe" aria-live="polite"></div></div>
    <div class="toolbar"><button class="btn" type="button" aria-label="Priorität erhöhen" data-click="upPriority">↑</button><button class="btn" type="button" aria-label="Priorität senken" data-click="downPriority">↓</button><button class="btn" type="button" aria-label="Server entfernen" data-click="removeUpstream">${icon('trash')}</button></div>
    <div class="reserve">${checkField('reserve', 'Nur als Ersatzserver verwenden', reserve)}</div>
    <div class="probe-nodes"></div></div>`
}
function selectedUpstream(row) {
  const scheme = row.querySelector('[name=scheme]').value
  const host = row.querySelector('[name=target]').value.trim()
  const url = scheme + '://' + host
  try {
    return new URL(url).href
  } catch {
    return url
  }
}
function displayTimes() {
  for (const row of document.querySelectorAll('.upstream-row')) {
    row.querySelector('.timing').innerHTML = timeBadge(selectedUpstream(row))
  }
}
const probes = new Map()
const probeReasons = {
  timeout: 'Zeitüberschreitung',
  refused: 'Verbindung abgelehnt',
  tls: 'TLS-Prüfung fehlgeschlagen',
  lookup: 'Servername nicht aufgelöst',
  network: 'Verbindung fehlgeschlagen',
  policy: 'Lokale Netzregel',
  proof: 'Nachweis ungültig oder fehlt',
  response: 'Nachweis nicht verfügbar',
}
const probeLabels = {
  supported: 'DNSSEC möglich',
  failed: 'DNSSEC fehlgeschlagen',
  unknown: 'DNSSEC unbestimmt',
  missing: 'Kein Bericht',
  legacy: 'Update erforderlich',
  pending: 'Prüfung läuft …',
}
function probeRow(url, { node, status, reason, ms, transport, dnssecActive }) {
  const scheme = url.split(':')[0]
  const fallback = transport && scheme === 'h3' && transport !== 'HTTP/3'
  const protocol = transportName(url, transport)
  const message = probeReasons[reason]
  const port =
    scheme === 'tls' && ['timeout', 'refused', 'network'].includes(reason)
      ? ' · TCP ' + (new URL(url).port || 853)
      : ''
  return `<div class="probe-node" role="row"><span role="cell">${icon('cluster')}<b>${esc(node)}</b></span>
    <div role="cell">${badge(status === 'supported' && dnssecActive ? 'DNSSEC aktiv' : probeLabels[status], status === 'supported' ? 'forward' : status === 'failed' ? 'errors' : '')}${message ? '<small>' + esc(message + port) + '</small>' : ''}</div>
    <span role="cell">${transportTag(protocol, fallback) || '–'}</span>
    <span role="cell">${ms == null ? '–' : num(ms) + ' ms'}</span></div>`
}
function probeTable(url, values) {
  if (!values?.length) return ''
  return `<div role="table" aria-label="DNSSEC-Prüfung nach Knoten"><div class="probe-node probe-head" role="row">
    <span role="columnheader">Knoten</span><span role="columnheader">DNSSEC</span><span role="columnheader">Transport</span><span role="columnheader">Antwortzeit</span></div>
    ${values.map((v) => probeRow(url, v)).join('')}</div>`
}
function renderProbes() {
  const form = $('#upstreams')
  if (!form) return
  let ready = true,
    pending = false
  for (const row of form.querySelectorAll('.upstream-row')) {
    const url = selectedUpstream(row)
    const result = probes.get(url)
    const supported = result?.status === 'supported'
    ready &&= supported
    pending ||= result?.status === 'pending'
    const values = result?.nodes
    const passed = values?.filter((n) => n.status === 'supported').length
    const title =
      values?.length > 1
        ? 'DNSSEC · ' + passed + ' von ' + values.length + ' Knoten'
        : supported && values?.[0]?.dnssecActive
          ? 'DNSSEC aktiv'
          : (probeLabels[result?.status] ?? 'Adresse eingeben')
    row.querySelector('.probe').innerHTML = badge(
      title,
      supported ? 'forward' : result?.status === 'failed' ? 'errors' : '',
    )
    row.querySelector('.probe-nodes').innerHTML = probeTable(url, values)
  }
  const toggle = form.elements.dnssec
  toggle.disabled = readonly() || (!ready && !toggle.checked)
  const submit = form.querySelector('button[type=submit]')
  if (submit) submit.disabled = readonly() || (toggle.checked && !ready)
  $('#probeHint').textContent = ready
    ? 'Alle angezeigten DNSSEC-Prüfungen waren erfolgreich.'
    : pending
      ? 'Die Knoten prüfen die Server. Der erste Clusterbericht kann bis zu 36 Sekunden dauern.'
      : 'Für DNSSEC muss jeder Knoten alle Server erfolgreich prüfen. Auswahl ändern, erneut messen oder DNSSEC deaktivieren.'
}
function checkServers(force = false) {
  const rows = document.querySelectorAll('.upstream-row')
  const sources = new Set(Array.from(rows, selectedUpstream))
  for (const url of probes.keys()) if (!sources.has(url)) probes.delete(url)
  const servers = [...sources].filter((server) => {
    const old = probes.get(server)
    return (
      URL.canParse(server) &&
      new URL(server).hostname &&
      old?.status !== 'pending' &&
      (force ||
        !(old?.until > Date.now()) ||
        (old.retrySync <= Date.now() &&
          state.config.upstreams.includes(server) &&
          old.nodes.some((n) => !!n.dnssecActive !== state.config.dnssec)))
    )
  })
  const batch = { status: 'pending' }
  for (const server of servers) probes.set(server, batch)
  renderProbes()
  if (!servers.length) return
  const known = [
    ...new Set([
      state.cluster.name,
      ...(state.hosts ?? []),
      ...(state.cluster.peers ?? []).map((n) => n.name),
    ]),
  ]
  api('upstream-dnssec', { servers })
    .catch(() => ({ nodes: known.map((node) => ({ node, results: [] })) }))
    .then(({ nodes }) => {
      servers.forEach((url, index) => {
        if (probes.get(url) !== batch) return
        const rows = nodes.map(({ node, results }) => ({
          node,
          ...(results[index] ?? { status: 'missing' }),
        }))
        const status =
          rows.length && rows.every((r) => r.status === 'supported')
            ? 'supported'
            : rows.some((r) => r.status === 'failed')
              ? 'failed'
              : 'unknown'
        probes.set(url, {
          status,
          nodes: rows,
          retrySync: Date.now() + 30000,
          until: Date.now() + (status === 'supported' ? 300000 : 30000),
        })
      })
      renderProbes()
    })
}
function upstreams() {
  return (
    card(
      'Upstream-Server auswählen',
      `<p>Unerreichbare Server pausieren bis zur nächsten erfolgreichen Prüfung. Ohne Antwort startet nach 100 ms der nächste Server, im Parallelmodus starten alle sofort. UDP und TCP sind unverschlüsselt.</p>
    <p>Ersatzserver springen ein, wenn alle regulären Server ausfallen. Sie gelten für alle Gruppen. Bei der Auswahl nach Antwortzeit zählen auch Fehler und Schwankungen.</p>
    <form id="upstreams">
    <label class="form-label">Auswahlstrategie<select class="form-select" name="strategy">${Object.entries(
      strategies,
    )
      .map(
        ([key, [label]]) =>
          `<option value="${key}" ${key === state.config.strategy ? 'selected' : ''}>${label}</option>`,
      )
      .join('')}</select></label>
    <p id="strategyInfo" class="notice">${strategies[state.config.strategy][1]}</p>
    <label class="form-label accept"><input class="form-check-input" type="checkbox" name="dnssec" ${state.config.dnssec ? 'checked' : ''} ${readonly() ? 'disabled' : ''}>DNSSEC lokal validieren</label>
    <p>Prüft Signaturen bis zur DNS-Wurzel. Ungültige oder nicht prüfbare Antworten führen zu SERVFAIL. Nachweislich unsignierte Domains bleiben erreichbar. Nutze Upstreams, die DNSSEC-Daten vollständig liefern.</p>
    ${state.cluster.role === 'primary' ? '<p>Die Knoten erhalten die ausgewählten Serveradressen inklusive Pfad bereits beim Test vor dem Speichern.</p>' : ''}
    <p id="probeHint" role="status" class="notice"></p>
    <div id="serverRows">${state.config.upstreams.map((u) => upstreamRow(u)).join('')}</div>
    ${readonly() ? '' : `<div class="rv-line"><button class="btn" type="button" data-click="addUpstream">${icon('plus')}Server hinzufügen</button><button class="btn btn-primary primary" type="submit">Speichern</button></div>`}
    </form>
    <p>DoH nutzt HTTP/2 und wechselt bei Ankündigung auf HTTP/3. Die Auswahl HTTP/3 bevorzugt QUIC. Bei Verbindungsproblemen wechselt Resolvia zum selben Server über TLS mit HTTP/2 oder HTTP/1.1.</p><p>Bis zu vier Server. Eigene Adressen ohne Protokoll eintragen, bei DoH mit Pfad. Die Dauer enthält den Verbindungsaufbau, falls eine neue Verbindung nötig war.</p>
    <p>Jeder Knoten prüft example.org (A) mit Signaturen und Vertrauenskette. Die Zeilen zeigen den tatsächlichen Transport und die Antwortzeit dieser Testabfrage. Eigene Adressen werden beim Verlassen des Felds geprüft. „Zeiten messen“ wiederholt die Prüfung und fragt example.org (A) parallel bei allen gespeicherten Servern ab. Lokaler Cache und Statistiken bleiben unverändert.</p>`,
      button('measure', 'Zeiten messen', 'time'),
    ) +
    card(
      'Lokaler DNS-Cache',
      `<p>${num(state.cacheSize)} gespeicherte Antworten auf diesem Server.</p>`,
      '<a class="button btn" href="#cache">Cache öffnen ' + icon('arrow') + '</a>',
    )
  )
}
function zoneEditor(z = {}) {
  return card(
    z.id ? 'Zone bearbeiten' : 'Neue Weiterleitung',
    `
  <form class="manage" id="zoneForm" data-id="${z.id ?? ''}">
    <div class="rewrite-fields">
    <label class="form-label">Zone oder Netz<input class="form-control" name="name" required maxlength="254" value="${esc(z.name ?? '')}" placeholder="192.168.50.0/24" autocomplete="off"></label>
    <label class="form-label">Protokoll<select class="form-select" name="protocol"><option value="udp">UDP</option><option value="tcp" ${z.protocol === 'tcp' ? 'selected' : ''}>TCP</option></select></label>
    <label class="form-label">DNS-Server im LAN<input class="form-control" name="server" required placeholder="192.168.50.1" value="${esc(z.server ?? '')}" autocomplete="off"></label>
    <label class="form-label">Port<input class="form-control" type="number" name="port" required min="1" max="65535" value="${z.port ?? 53}"></label>
    </div>
    <p>Beispiel für dasselbe Netz als Reverse-Zone ist <code>50.168.192.in-addr.arpa</code>. Für eine interne Domain kannst du etwa <code>lan.example</code> eintragen.</p>
    <div class="rewrite-footer"><label class="form-label accept"><input class="form-check-input" type="checkbox" name="enabled" ${z.enabled !== false ? 'checked' : ''}>Aktiv</label>
    <button class="btn" type="button" data-click="closeZone">Abbrechen</button><button type="submit" class="btn btn-primary primary">Zone speichern</button></div>
    <p role="alert" class="danger"></p>
  </form>`,
  )
}
function zones() {
  const rules = state.config.zones
  const editing = !readonly() && !rules.length
  const rows = rules
    .map((z) => {
      const action = (key, title, symbol) =>
        `<button class="btn" data-click="${key}" data-id="${z.id}" title="${title}" aria-label="${title} · ${esc(z.name)}">${icon(symbol)}</button>`
      return `<tr class="rewrite-row"><td><bdi>${esc(z.name)}</bdi></td><td>${badge(/\.(in-addr|ip6)\.arpa$/.test(z.name) ? 'Reverse' : 'Domain', 'cached')}</td>
      <td data-label="DNS-Server"><bdi>${esc(z.server)}</bdi></td>
      <td data-label="Verbindung">${z.protocol.toUpperCase()} · ${z.port}</td>
      <td>${!z.enabled ? badge('Pausiert') : state.privateUpstreams ? badge('Aktiv', 'forward') : badge('Gesperrt', 'blocked')}</td>
      ${readonly() ? '' : `<td><div class="rewrite-actions">${action('editZone', 'Bearbeiten', 'edit')}${action('deleteZone', 'Löschen', 'trash')}</div></td>`}</tr>`
    })
    .join('')
  return (
    (!state.privateUpstreams
      ? '<p class="notice">Private DNS-Ziele sind auf diesem Knoten gesperrt. Setze <code>ALLOW_PRIVATE_UPSTREAMS=1</code> in der Serverumgebung und starte den Dienst neu. Zonen können bereits gespeichert werden.</p>'
      : '') +
    `<div id="zoneEditor" ${editing ? '' : 'hidden'}>${editing ? zoneEditor() : ''}</div>` +
    card(
      'Weiterleitungszonen',
      `<p>Resolvia fragt für passende Netze den angegebenen DNS-Server nach Gerätenamen. Die Namen erscheinen in Top Clients und im Abfrageprotokoll. <a href="#clients">Manuelle Anzeigenamen</a> haben Vorrang.</p>
    ${rows ? `<div class="zone-rows"><table class="table table-vcenter rewrite-table" aria-label="Weiterleitungszonen"><thead><tr><th>Zone</th><th>Typ</th><th>DNS-Server</th><th>Verbindung</th><th>Status</th>${readonly() ? '' : '<th>Aktionen</th>'}</tr></thead><tbody>${rows}</tbody></table></div>` : empty('Noch keine Zonen eingerichtet.')}
    <div class="rewrite-info">${icon('filters')}<p>Nur Clients mit ermittelter privater Quell-IP erhalten Antworten aus den Zonen. Die genaueste Zone entscheidet. Pausierte und unerreichbare Zonen werden nicht an andere Server weitergeleitet.</p></div>
    <p>Wähle unter „DNS testen“ den Typ PTR und gib die IP eines Geräts ein. Das Ziel muss den PTR-Eintrag kennen und darf für diese Zone nicht auf Resolvia zurückverweisen.</p>`,
      readonly() ? '' : button('addZone', 'Neue Zone', 'plus', 'primary'),
    )
  )
}
function ipDiagnosis(result) {
  if (!result)
    return 'Prüfe, welche Adresse dieser Knoten für deinen Browser erkennt. Die Prüfung zeigt nur IP-Adressen.'
  const peer = result.unix ? 'Unix-Socket' : (result.peer ?? 'Unbekannt')
  const note = result.policy
    ? 'Diese Adresse gilt auch für IP-Regeln.'
    : result.ip
      ? 'Die Adresse gilt nur für die Statistik. IP-Regeln bleiben gesperrt.'
      : result.unix && !result.enabled
        ? 'Für die Erkennung über den Unix-Socket setze DOH_CLIENT_IP=konsoleh und starte die Anwendung neu.'
        : result.unix
          ? 'Der Wrapper liefert keine bestätigte öffentliche Adresse. Prüfe die Weiterleitung der Client-IP.'
          : 'Prüfe DOH_CLIENT_IP und die Weiterleitung durch deinen Proxy.'
  const row = (key, value) =>
    `<div class="col-12 col-md-6"><div class="text-secondary small">${esc(key)}</div><div class="text-break">${esc(value)}</div></div>`
  return `<div class="row g-3">
    ${row('Client-IP', result.ip ?? 'Unbekannt')}
    ${row('Verbindung zum Server', peer)}
    ${result.headers.map((h) => row(h.name, h.addresses.join(' → ') || (h.present ? 'Ungültig' : 'Fehlt'))).join('')}
    </div><div class="mt-3">${badge(result.source ?? 'Keine bestätigte Quelle', result.ip ? 'forward' : 'warning')} <span class="text-secondary">${esc(note)}</span></div>`
}
function clients() {
  const names = (state.config.clientLabels ?? []).map((r) => r.ip + ' ' + r.name).join('\n')
  const labels = card(
    'LAN-Anzeigenamen',
    `<p>Top Clients und das Abfrageprotokoll zeigen Namen aus exakten A- und AAAA-Regeln oder <a href="#zones">DNS-Zonen</a>. Hier kannst du eigene Namen für private IP-Adressen vergeben. Sie haben Vorrang und ändern keine DNS-Antworten.</p>
    <form class="manage" id="clientLabels"><label class="form-label">Eine IP-Adresse und ein Name pro Zeile<textarea class="form-control" name="labels" placeholder="10.42.42.20 NAS im Büro" spellcheck="false">${esc(names)}</textarea></label>
    ${readonly() ? '' : '<button type="submit" class="btn btn-primary primary">Anzeigenamen speichern</button>'}<p class="danger" role="alert"></p></form>`,
  )
  return (
    protocolSettings() +
    card(
      'DoH · Client-IP',
      '<div id="ipDiagnosis" role="status">' + ipDiagnosis() + '</div>',
      button('checkIP', 'Client-IP prüfen', 'refresh', 'btn-sm'),
    ) +
    '<div id="externalStatus">' +
    externalStatus() +
    '</div>' +
    labels +
    deviceKeys()
  )
}
async function showStamps(trigger, id) {
  const device = state.config.devices.find((d) => d.id === id)
  if (!device || $('#stampDialog')) return
  const dialog = document.createElement('dialog')
  dialog.id = 'stampDialog'
  dialog.setAttribute('aria-labelledby', 'stampTitle')
  dialog.innerHTML = `<div class="d-flex align-items-center justify-content-between gap-2 mb-3">
    <h2 class="mb-0 text-break" id="stampTitle">DNS-Stamps · ${esc(device.name)}</h2>
    <button class="btn btn-icon" aria-label="Schließen" autofocus>${icon('close')}</button></div>
    <div class="stamp-list"></div>
    <div role="status" class="text-secondary mt-3">Resolvia ermittelt die IP-Adressen …</div>
    <textarea class="form-control mt-2" aria-label="DNS-Stamp zum Kopieren" rows="4" readonly hidden spellcheck="false"></textarea>`
  document.body.append(dialog)
  dialog.querySelector('button').onclick = () => dialog.close()
  dialog.onclose = () => {
    dialog.remove()
    trigger.focus()
  }
  dialog.showModal()
  const status = dialog.querySelector('[role=status]')
  const fallback = dialog.querySelector('textarea')
  const list = dialog.querySelector('.stamp-list')
  let copied, resetCopy
  try {
    const { host, stamps, nodes = [], missing = [] } = await api('endpoint', { id, stamps: true })
    if (!dialog.open) return
    const domain = !stamps[0].ip
    const clustered = state.cluster.role === 'primary'
    function rows(entries, container = list) {
      const group = document.createElement('div')
      group.className = 'list-group'
      for (const { ip, stamp, name, host: nodeHost } of entries) {
        const label = nodeHost || ip || host
        const tag =
          name || (ip ? (ip.includes(':') ? 'IPv6' : 'IPv4') : clustered ? 'Cluster-Domain' : 'Domain')
        const row = document.createElement('div')
        row.className = 'list-group-item d-flex flex-wrap gap-2 align-items-center justify-content-between'
        row.innerHTML = `<div class="text-break">${badge(tag, name ? 'rewritten' : ip ? '' : 'cached')}
          <div class="fw-semibold mt-1">${esc(label)}</div></div>
          <button class="btn ${ip || name ? '' : 'btn-primary'}" aria-label="Stamp für ${esc(label)} kopieren">${icon('copy')}Kopieren</button>`
        const copy = row.querySelector('button')
        copy.onclick = async () => {
          clearTimeout(resetCopy)
          if (copied) copied.lastChild.textContent = 'Kopieren'
          fallback.hidden = true
          fallback.value = ''
          try {
            await navigator.clipboard.writeText(stamp)
            status.textContent = 'Stamp für ' + label + ' kopiert.'
            copied = copy
            copy.lastChild.textContent = 'Kopiert'
            resetCopy = setTimeout(() => (copy.lastChild.textContent = 'Kopieren'), 1800)
          } catch {
            status.textContent = 'Kopiere den markierten Stamp für ' + label + ' von Hand.'
            fallback.value = stamp
            fallback.hidden = false
            fallback.focus()
            fallback.select()
          }
        }
        group.append(row)
      }
      container.append(group)
    }
    if (domain && clustered)
      list.innerHTML = '<p class="mb-2">Für das DNS-Failover wähle die gemeinsame Domain.</p>'
    rows(stamps.slice(0, 1))
    if (nodes.length || missing.length) {
      list.insertAdjacentHTML(
        'beforeend',
        '<h3 class="mt-3 mb-1">Einzelne Knoten</h3><p class="mb-2">Bei einem Ausfall muss dein Gerät selbst den Knoten wechseln.</p>',
      )
      if (nodes.length) rows(nodes)
      if (missing.length)
        list.insertAdjacentHTML(
          'beforeend',
          `<p class="mt-2">Für ${esc(missing.join(', '))} fehlt eine gültige HTTPS-Adresse.</p>`,
        )
    }
    const targets = nodes.filter((n) => !n.ip)
    if (domain) targets.unshift({ name: '', host })
    if (targets.length) {
      list.insertAdjacentHTML(
        'beforeend',
        '<h3 class="mt-3 mb-1">Feste IP-Adressen</h3><p class="mb-2">Diese Stamps umgehen das DNS-Failover.</p>',
      )
      const select = document.createElement('select')
      select.className = 'form-select mb-2'
      select.setAttribute('aria-label', 'IP-Adressen für Domain oder Knoten anzeigen')
      for (const target of targets) select.add(new Option(target.host, target.name))
      if (targets.length > 1) list.append(select)
      const pins = document.createElement('div')
      pins.setAttribute('role', 'status')
      list.append(pins)
      let sequence = 0
      async function showAddresses() {
        const current = ++sequence
        const target = targets[select.selectedIndex]
        fallback.value = status.textContent = ''
        fallback.hidden = true
        pins.textContent = 'Resolvia ermittelt die IP-Adressen …'
        try {
          const result = target.name
            ? await api('endpoint', { id, stamps: true, node: target.name })
            : { host, stamps }
          if (!dialog.open || current !== sequence) return
          if (result.host !== target.host)
            throw Error('Die Adresse hat sich geändert. Öffne die DNS-Stamps erneut.')
          pins.replaceChildren()
          if (result.stamps.length > 1) rows(result.stamps.slice(1), pins)
          else pins.textContent = 'Resolvia konnte keine IP-Adressen ermitteln.'
        } catch (error) {
          if (current === sequence) pins.textContent = error.message
        }
      }
      select.onchange = showAddresses
      void showAddresses()
    }
    list.insertAdjacentHTML(
      'beforeend',
      '<p class="mt-3 mb-0">Jeder Stamp enthält den Geräteschlüssel. Halte ihn geheim.</p>',
    )
    status.textContent = ''
  } catch (error) {
    status.textContent = error.message
  }
}
function deviceKeys() {
  if (readonly() && state.cluster.managed)
    return card(
      'Geräte verbinden',
      `<p>Persönliche DoH-Adressen und Schlüssel verwaltest du auf dem Hauptserver.</p>
      ${state.config.devices.map((d) => `<div class="item"><h3>${relationLink('client', d.name, false, 'log')}</h3>${badge('Synchronisiert', 'forward')}</div>`).join('') || empty('Noch keine Geräte eingerichtet.')}`,
    )
  const { secure } = state.services
  const { DoH, DoH3 } = state.protocols.modes
  const h3 = DoH3 !== 'off'
  return (
    card(
      'DNS over HTTPS',
      `<p>${secure ? 'Kopiere die persönliche Adresse in die DoH-Einstellungen deines Geräts. Halte den darin enthaltenen Zugangsschlüssel geheim.' : 'Lokal läuft HTTP. Aktiviere HTTPS vor der Nutzung auf anderen Geräten.'}</p>
    <div class="toolbar"><input class="form-control" id="endpoint" aria-label="DoH-Adresse" readonly value="${esc(state.services.dohOrigin ?? location.origin)}/dns-query/••••••••">${button('show', 'Anzeigen')}${button('copy', 'Kopieren', 'copy')}</div><p>Für Clients mit Unterstützung für HTTP-Header steht /dns-query mit einem Bearer-Token zur Verfügung.</p>`,
      badge(
        !h3 && DoH === 'off' ? 'Aus' : h3 ? 'HTTP/3' : secure ? 'HTTPS' : 'Lokal',
        secure ? 'forward' : '',
      ),
    ) +
    card(
      'Geräteschlüssel',
      `<p>Verwende pro Gerät eine eigene DoH-Adresse, um es in „Top Clients“ zu erkennen. Der Standardzugang fasst alle Geräte mit demselben Hauptschlüssel zusammen.</p>
    ${state.config.devices.map((d) => `<div class="item"><h3>${relationLink('client', d.name, false, 'log')}</h3><div class="toolbar">${button('copy', 'Adresse kopieren', 'copy', '', d.id)}${button('stamps', 'DNS-Stamps', 'globe', '', d.id)}${readonly() ? '' : button('revoke', 'Widerrufen', 'trash', '', d.id)}</div></div>`).join('')}
    ${readonly() ? '<p>Geräte werden auf dem Hauptserver verwaltet.</p>' : '<form id="device"><label class="form-label">Gerätename<input class="form-control" name="name" required maxlength="50" placeholder="Laptop"></label><button class="btn btn-primary primary">Gerät hinzufügen</button></form>'}`,
    )
  )
}
function failoverStatus() {
  const f = state.failover
  if (!f) return ''
  const c = f.config
  const mode = { off: 'Pausiert', preview: 'Vorschau', active: 'Automatik' }[f.mode]
  const healthy = f.nodes.filter((n) => n.active && !n.failed).length
  const body = f.nodes
    .map((n) => {
      const result =
        n.votes?.ok === null
          ? badge('Keine Mehrheit', 'warning')
          : !n.checked
            ? badge('Ausstehend')
            : n.failed
              ? n.active === false
                ? badge('Ausgefallen', 'errors')
                : badge('Prüfung fehlgeschlagen', 'warning')
              : n.active
                ? badge('Erreichbar', 'forward')
                : badge('In Prüfung', 'cached')
      const streak = !n.checked
        ? ''
        : n.failed
          ? Math.min(n.failed, c.failures) + ' / ' + c.failures + ' Fehlversuche'
          : n.active
            ? ''
            : n.ok + ' / ' + c.successes + ' Erfolge'
      const dns =
        n.published === null
          ? badge('Unbekannt')
          : n.published
            ? badge('Eingetragen', 'forward')
            : badge('Nicht eingetragen')
      return `<tr><td data-label="IP-Adresse">${esc(n.address)}<small>${n.type}</small></td>
    <td data-label="DoH-Status">${result}<small>${esc(streak)}</small>${n.votes ? `<small>${n.votes.up} erreichbar · ${n.votes.down} Fehler · ${n.votes.required} nötig</small>` : ''}</td>
    <td data-label="Hetzner DNS">${dns}<small>${n.planned ? esc(n.planned) : ''}</small></td>
    <td data-label="Antwortzeit">${n.checked ? num(n.ms) + ' ms' : '–'}</td>
    <td data-label="Letzte Prüfung">${n.checked ? new Date(n.checked).toLocaleTimeString('de-AT') : '–'}<small class="danger">${esc(n.issue)}</small></td></tr>`
    })
    .join('')
  return card(
    'Serverstatus',
    `
    ${f.error ? `<p class="notice danger" role="alert">${esc(f.error)}</p>` : ''}
    ${
      c
        ? `<div class="rv-line fail-summary"><span>${badge(mode, f.mode === 'active' ? 'forward' : 'cached')} <b>${esc(c.host)}</b></span><span>${healthy} von ${f.nodes.length} erreichbar</span></div>
    <div class="table-responsive scroll"><table class="table table-vcenter"><thead><tr><th>IP-Adresse</th><th>DoH-Status</th><th>Hetzner DNS</th><th>Antwortzeit</th><th>Letzte Prüfung</th></tr></thead><tbody>${body}</tbody></table></div>
    <p>${f.busy ? 'Prüfung läuft …' : f.last ? 'Stand vom ' + date(f.last) : 'Noch keine abgeschlossene Prüfung.'} ${f.next ? 'Nächste Prüfung um ' + new Date(f.next).toLocaleTimeString('de-AT') + ' Uhr.' : ''}</p>
    ${!healthy && f.last && !f.busy ? '<p>Kein bestätigtes Ziel erreichbar. Die DNS-Einträge bleiben unverändert.</p>' : ''}`
        : empty(
            'Noch keine Server eingerichtet. Speichere die Vorschau, um Erreichbarkeit und DNS-Einträge zu prüfen.',
          )
    }
  `,
    c ? button('checkFailover', f.busy ? 'Prüfung läuft' : 'Jetzt prüfen', 'refresh') : '',
  )
}

function addressRow(value = '') {
  return `<div class="iprow"><input class="form-control" aria-label="Server-IP" name="address" required maxlength="45" placeholder="IPv4- oder IPv6-Adresse" value="${esc(value)}"><button class="btn" type="button" aria-label="IP-Adresse entfernen" data-click="removeIP">${icon('trash')}</button></div>`
}
function failover() {
  const q = state.cluster.quorum
  if (!q)
    return card(
      'DNS-Failover ab 3 Knoten',
      `<p class="notice">DNS-Failover ist erst mit mindestens drei Cluster-Knoten und aktivierter automatischer Masterwahl verfügbar. Eine bisherige Überwachung auf diesem Server pausiert.</p>
    <div class="toolbar"><a class="button btn" href="#cluster">Cluster einrichten</a>${!readonly() && (state.failover?.config || state.failover?.loadFailed) ? button('resetFailover', 'Alte Konfiguration löschen', 'trash', 'danger') : ''}</div>`,
      badge('Inaktiv', 'warning'),
    )
  if (readonly())
    return (
      `<div id="failoverStatus">${electionStatus()}</div>` +
      card(
        'DNS-Failover',
        `<p>Alle erreichbaren Knoten prüfen die Ziele. Änderungen und den letzten Prüfbericht findest du beim gewählten Master.</p><p>${esc(state.failover?.config?.host ?? 'Noch keine Domain konfiguriert')}</p>`,
      )
    )
  const f = state.failover
  const c = f.config ?? {}
  const fields = [
    ['interval', 'Intervall (s)', (c.interval ?? 20000) / 1000, 5, 3600],
    ['timeout', 'Zeitlimit (s)', (c.timeout ?? 5000) / 1000, 1, 30],
    ['failures', 'Fehler bis zum Entfernen', c.failures ?? 3, 1, 20],
    ['successes', 'Erfolge bis zur Aufnahme', c.successes ?? 2, 1, 20],
    ['ttl', 'TTL für neue Einträge (s)', c.ttl ?? 60, 60, 86400],
    ['port', 'DoH-Port', c.port ?? 443, 1, 65535],
  ]
  return `<div id="failoverStatus" aria-live="polite">${electionStatus()}${failoverStatus()}</div>
  <form id="failoverForm" autocomplete="off">
    ${card(
      'Hetzner Console',
      `
      <div class="fo-grid">
        <label class="form-label">DNS-Zone<input class="form-control" name="zone" required value="${esc(c.zone ?? '')}" placeholder="tl-systems.eu"></label>
        <label class="form-label">Gemeinsame Domain<input class="form-control" name="host" required value="${esc(c.host ?? '')}" placeholder="dns.tl-systems.eu"></label>
        <label class="form-label wide">Hetzner API-Token<input class="form-control" name="token" autocomplete="new-password" type="password" maxlength="512" ${f.hasToken ? '' : 'required'} placeholder="${f.hasToken ? 'Gespeichert · leer lassen zum Beibehalten' : 'Token des Hetzner-Projekts eingeben'}"></label>
      </div>
      <p>Für die Vorschau reicht Lesezugriff auf die Zone. Die Automatik benötigt Schreibzugriff.</p>`,
      f.hasToken ? badge('Token hinterlegt', 'forward') : '',
    )}
    ${card(
      'Server im Cluster',
      `<p>Mindestens zwei öffentliche IP-Adressen. Jede Adresse wird über die gemeinsame Domain per HTTPS geprüft.</p>
      <div id="addresses">${(c.addresses ?? ['', '']).map(addressRow).join('')}</div>
      <p>Entfernst du hier eine IP, endet ihre Überwachung. Ihr DNS-Eintrag bleibt bestehen.</p>`,
      '<button class="btn" type="button" data-click="addIP">' + icon('plus') + 'IP hinzufügen</button>',
    )}
    ${card(
      'Überwachung',
      `
      <div class="fo-grid">
        <label class="form-label">Betriebsmodus<select class="form-select" name="mode">
          <option value="preview">Vorschau · nur prüfen</option>
          <option value="active" ${f.mode === 'active' ? 'selected' : ''}>Automatik · DNS ändern</option>
          <option value="off" ${f.config && f.mode === 'off' ? 'selected' : ''}>Pausiert</option>
        </select></label>
        <label class="form-label">Testdomain<input class="form-control" name="probeName" required value="${esc(c.probeName ?? 'example.org')}"></label>
      </div>
      <details><summary>Prüfintervalle, Schwellwerte und Zugang</summary>
        <div class="fo-grid">${fields.map(([name, label, value, min, max]) => `<label class="form-label">${label}<input class="form-control" type="number" required name="${name}" value="${value}" min="${min}" max="${max}"></label>`).join('')}
        <label class="form-label">DoH-Anmeldung<select class="form-select" name="auth"><option value="auto">Signierte Anfrage</option><option value="device" ${f.hasProbeKey ? 'selected' : ''}>Eigener Geräteschlüssel</option></select></label>
        <label class="form-label" id="probeKey" ${f.hasProbeKey ? '' : 'hidden'}>DoH-Geräteschlüssel<input class="form-control" type="password" autocomplete="new-password" name="probeKey" placeholder="${f.hasProbeKey ? 'Gespeichert · leer lassen zum Beibehalten' : 'Nur den Schlüssel aus der DoH-Adresse'}"></label>
        </div>
        <p>Signierte Prüfungen verwenden automatisch den gemeinsamen Prüfschlüssel.</p>
      </details>
      <p class="notice">Keinen externen Beobachter parallel betreiben. Jede IP braucht eine Mehrheit pro Prüfrunde. Ohne bestätigtes gesundes Ziel bleiben alle DNS-Einträge bestehen.</p>
      <div class="rv-line fo-actions">
        ${f.config || f.loadFailed ? '<button class="btn btn-outline-danger danger" data-click="resetFailover" type="button">Konfiguration löschen</button>' : '<span></span>'}
        <button class="btn btn-primary primary" type="submit">Konfiguration speichern</button>
      </div>
      <p class="danger" id="failoverError" role="alert"></p>`,
    )}
  </form>`
}

const nodeField = (value = '') =>
  `<label class="form-label">Knotenname<input class="form-control" name="name" maxlength="60" required value="${esc(value)}" placeholder="dns-2" autocomplete="off"></label>`
function managementForm(action, fields, label, disabled = false) {
  return `<form class="manage" data-manage="${action}" autocomplete="off">
    ${fields}<button type="submit" class="btn btn-primary primary" ${disabled ? 'disabled' : ''}>${label}</button>
    <p class="danger" role="alert"></p></form>`
}
const syncErrors = {
  validation: 'Der empfangene Stand ist ungültig.',
  protocols: 'Protokolle konnten nicht aktiviert werden. Ports und TLS prüfen.',
  install: 'Einstellungen konnten nicht übernommen werden. Konfiguration und Speicher prüfen.',
  activation: 'Aktivierung fehlgeschlagen. Dienst und Datenspeicher prüfen.',
  download: 'Abruf fehlgeschlagen. Verbindung zum Hauptserver prüfen.',
}
function peerRow(p, revoke) {
  const [label, color] = {
    waiting: ['Wartet auf Kontakt', ''],
    offline: ['Kein Kontakt', 'errors'],
    legacy: ['Unbestätigt', 'warning'],
    error: ['Fehler', 'errors'],
    pending: ['Ausstehend', 'cached'],
    partial: ['Teilweise aktiv', 'warning'],
    synced: ['Synchron', 'forward'],
  }[p.status] ?? ['Unbekannt', '']
  const detail = {
    synced: 'Alle gemeinsamen Einstellungen bestätigt.',
    pending: 'Bestätigung des aktuellen Stands steht aus.',
    offline: 'Seit mehr als 90 Sekunden keine Rückmeldung.',
    partial: 'Konfiguration übernommen. Lokal nicht verfügbar: ' + (p.unavailable ?? []).join(', '),
    legacy: 'Für die Versions- und Statusmeldung das Replikat auf mindestens 0.4.6 aktualisieren.',
    error: syncErrors[p.failure],
  }[p.status]
  const time = (t) => new Date(t).toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'medium' })
  const drift = p.version && p.version !== state.updates?.version
  return `<div class="item peer"><div><h3>${esc(p.name)} ${badge(p.version ? 'v' + p.version : 'Version unbekannt', drift ? 'warning' : 'cached')}</h3>
 ${detail ? `<p>${esc(detail)}</p>` : ''}
 ${drift ? '<p>Andere Version als der Hauptserver.</p>' : ''}
 ${p.seen ? `<small>Letzter Kontakt · ${time(p.seen)}</small>` : ''}
 ${p.confirmedAt ? `<small>Stand bestätigt · ${time(p.confirmedAt)}</small>` : ''}
 </div><div class="toolbar">${badge(label, color)}${revoke(p.name)}</div></div>`
}
function electionSetup(c) {
  const count = c.managed && c.role === 'primary' ? 1 + c.peers.length : null
  const intro =
    '<p>DNS-Failover ist ab drei Knoten verfügbar. Bei drei Knoten reichen zwei Stimmen, um einen Master zu wählen und Änderungen zu bestätigen.</p>'
  if (!count || count < 3 || count > 9)
    return card(
      'Automatische Masterwahl',
      intro +
        '<p>Am Hauptserver eines über die Oberfläche eingerichteten Clusters mit 3 bis 9 Mitgliedern aktivieren.</p>',
      badge(count ? count + ' Knoten' : 'Inaktiv', 'warning'),
    )
  const fields = c.peers
    .map(
      (p, i) =>
        `<label class="form-label">${esc(p.name)}<input class="form-control" name="origin${i}" value="${esc(p.origin ?? '')}" type="url" required placeholder="https://dns-02.example.org"></label>`,
    )
    .join('')
  return card(
    'Automatische Masterwahl',
    intro +
      `<p>Alle Server brauchen dieselbe Version, eine eigene feste HTTPS-Adresse und gegenseitigen Zugriff auf /cluster/v1/quorum. Offene Einladungen zuerst widerrufen.</p>
    <p class="notice">Die Gruppe bleibt nach der Aktivierung fest. Einladungen, Austritt und Auflösung sind dann gesperrt. Vorher alle Datenverzeichnisse sichern und externe Beobachter stoppen. Bestehendes Failover startet pausiert.</p>` +
      managementForm(
        'elect',
        `<input class="form-control" type="hidden" name="instance" value="${esc(c.instance)}"><div class="fo-grid">${fields}</div>
    <label class="form-label accept"><input class="form-check-input" type="checkbox" name="confirmed" required>Ich vertraue allen Mitgliedern. Sie erhalten den gemeinsamen DoH-Hauptschlüssel, die Gerätezugänge und den Hetzner-Token verschlüsselt und können als Master die DNS-Einstellungen verwalten.</label>`,
        'Masterwahl aktivieren',
      ),
    badge(Math.floor(count / 2) + 1 + ' Stimmen nötig', 'cached'),
  )
}
function electionStatus() {
  const q = state.cluster.quorum
  const master = q.nodes.find((p) => p.name === q.master)
  const quorum = q.online >= q.required && !!master
  const title = !q.started
    ? 'Einrichtung läuft'
    : q.online < q.required
      ? 'Kein Quorum'
      : !master
        ? 'Wahl läuft'
        : 'Quorum erreicht'
  const note = !q.started
    ? 'Für die Einrichtung müssen sich zuerst alle Knoten erreichen. Prüfe feste Adressen und Proxy.'
    : !quorum
      ? 'Die DNS-Auflösung läuft mit dem letzten bestätigten Stand weiter. Gemeinsame Änderungen und Hetzner-Failover sind gesperrt.'
      : 'Nur der gewählte Master verwaltet die gemeinsamen DNS-Einstellungen und ändert Hetzner-Einträge.'
  return card(
    'Automatische Masterwahl',
    `<div class="vote-metrics">
    <div><small>Aktueller Master</small><strong>${quorum ? esc(q.master) : '–'}</strong>${quorum && master.name !== state.cluster.name ? `<a href="${esc(master.origin)}/#cluster" rel="noreferrer">Master öffnen ↗</a>` : ''}</div>
    <div><small>Erreichbare Knoten</small><strong>${q.online} von ${q.count}</strong><small>${q.acknowledgements} bestätigt · ${q.required} nötig</small></div>
    <div><small>Amtszeit</small><strong>${q.term}</strong><small>${q.elected ? 'Zuletzt gewählt · ' + date(q.elected) : 'Erste Wahl ausstehend'}</small></div></div>
    <p class="${quorum ? '' : 'notice'}">${note}</p>`,
    badge(title, quorum ? 'forward' : 'warning'),
  )
}
function electionNodes() {
  const q = state.cluster.quorum
  return card(
    'Erreichbarkeit und Synchronisierung',
    q.nodes
      .map((n) => {
        const missing = n.missing?.join(', ')
        const status = !n.online
          ? 'Offline'
          : !n.current
            ? 'Abgleich offen'
            : missing
              ? 'Teilweise aktiv'
              : 'Synchron'
        const reach = q.nodes
          .filter((p) => p.name !== n.name)
          .map(
            (p) =>
              `<span class="peer-link">${n.online ? (n.reachable?.includes(p.name) ? '✓' : '×') : '–'} ${esc(p.name)}</span>`,
          )
          .join('')
        return `<div class="vote-node"><div><h3>${esc(n.name)} ${n.name === q.master ? badge('Master', 'cached') : ''}</h3><small>${esc(n.version ? 'v' + n.version : 'Version unbekannt')} · Stand ${n.revision ?? '–'}${missing ? ' · Lokal fehlt ' + esc(missing) : ''}</small></div><div>${reach}</div>${badge(status, !n.online ? 'errors' : n.current && !missing ? 'forward' : 'warning')}</div>`
      })
      .join('') +
      '<p>✓ erreichbar · × keine Bestätigung · – keine Meldung. Jede Zeile zeigt die Sicht des jeweiligen Knotens. Die Mitglieder der Wahlgruppe sind fest.</p>',
    badge('Stand ' + q.revision),
  )
}
function clusterStatus() {
  const c = state.cluster
  if (c.quorum) return electionStatus() + electionNodes()
  if (c.role === 'replica')
    return card(
      'Synchronisierung',
      `<h3>${esc(c.primary)}</h3><p>Letzte erfolgreiche Prüfung · ${c.last ? date(c.last) : 'Noch keine seit dem Start'}</p><p>Automatisch alle 30 Sekunden.</p><p class="danger">${esc(syncErrors[c.failure] ?? c.error)}</p>`,
      button('sync', 'Jetzt prüfen', 'refresh'),
    )
  if (c.role !== 'primary') return ''
  const revoke = (name) => (c.managed ? button('removePeer', 'Widerrufen', 'trash', 'danger', esc(name)) : '')
  const peers = c.peers.map((p) => peerRow(p, revoke)).join('')
  const synced = c.peers.filter((p) => p.status === 'synced').length
  const pending = (c.invites ?? [])
    .map(
      (i) =>
        `<div class="item"><div><h3>${esc(i.name)}</h3><p>Gültig bis ${date(i.until)}</p></div><div class="toolbar">${badge('Eingeladen', 'cached')}${revoke(i.name)}</div></div>`,
    )
    .join('')
  return card(
    'Replikate',
    peers + pending || empty('Noch keine Replikate verbunden.'),
    badge(
      synced + ' von ' + c.peers.length + ' synchron',
      synced && synced === c.peers.length ? 'forward' : 'cached',
    ),
  )
}
function clusterRemoval(c) {
  if (!c.managed) return ''
  const primary = c.role === 'primary'
  const title = primary ? 'Cluster löschen' : 'Cluster verlassen'
  const summary = primary
    ? 'Alle Einladungen und Replikatzugänge werden ungültig. Dieser Server behält seine Einstellungen.'
    : 'Dieser Server verwendet wieder die lokalen Einstellungen und Gerätezugänge von vor dem Beitritt.'
  const details = primary
    ? 'Replikate ab 0.4.2 wechseln beim nächsten erfolgreichen Abgleich zu ihren früheren lokalen Einstellungen. Offline-Knoten verwenden bis dahin den letzten Stand.'
    : 'Der synchronisierte Stand, Cache und Abfrageprotokoll dieses Knotens werden entfernt. Falls der Hauptserver nicht erreichbar ist, widerrufe dort den Zugang separat.'
  return card(
    title,
    `<p>${summary}</p>
    <p>${details}</p>
    <p class="notice">Prüfe vorher die gemeinsame DNS-Adresse und das Failover. Resolvia lässt die Hetzner-Einträge und die Failover-Konfiguration unverändert. Eine aktive Automatik läuft weiter.</p>
    <details class="cluster-removal"><summary>${icon('trash')}${title}</summary>
    ${managementForm(
      primary ? 'dissolve' : 'leave',
      `<input class="form-control" type="hidden" name="instance" value="${esc(c.instance)}">
       <label class="form-label">Gib zur Bestätigung den Knotennamen „${esc(c.name)}“ ein<input class="form-control" name="name" maxlength="60" required autocomplete="off"></label>
       <label class="form-label accept"><input class="form-check-input" type="checkbox" name="confirmed" required>${primary ? 'Ich möchte den gesamten Cluster auflösen.' : 'Ich möchte diesen Knoten vom Cluster trennen.'}</label>`,
      primary ? 'Cluster endgültig löschen' : 'Austritt bestätigen',
    )}
    </details>`,
  )
}
function cluster() {
  const c = state.cluster
  const head = card(
    'Dieser Server',
    `<div class="item"><div><h3>${esc(c.name)} ${badge('v' + state.updates.version, 'cached')}</h3><p>${esc(c.origin ?? location.origin)}</p></div>${badge(roles[c.role], 'cached')}</div>
    <p>Der Hauptserver verteilt Blocklisten, Regeln, Geräte, Zugriffsmodi, Upstreams, Cache-Größe, Aufbewahrung und Failover-Einstellungen. Öffentliche Freigaben gelten auf allen dafür eingerichteten Knoten. DNS-Umschreibungen, ihre Clientnetze und LAN-Anzeigenamen werden synchronisiert. Admin-Passwörter, Passkeys, Ports, Proxy-Vertrauen und DNS_CLIENTS bleiben lokal. Bei aktiver Wahl erhalten alle Mitglieder die gemeinsamen Zugangsdaten verschlüsselt.</p>
    ${c.cleanupFailed ? '<p class="notice danger">Lokale Einstellungen sind aktiv. Die veraltete Datei replica.json konnte nicht entfernt werden. Bitte Dateirechte prüfen.</p>' : ''}
    <p id="clusterNotice" class="notice" role="status" hidden></p>
    ${c.legacy ? '<p class="notice">Dieser Cluster wird über Umgebungsvariablen verwaltet. Um den Server zu trennen, entferne CLUSTER_PRIMARY und CLUSTER_TOKEN aus der Umgebung und starte den Dienst neu.</p>' : ''}`,
  )
  const status = '<div id="clusterStatus">' + clusterStatus() + '</div>'
  if (c.quorum) return status + head
  if (c.role === 'single') {
    return (
      head +
      (!c.secure
        ? '<p class="notice">Für die Cluster-Einrichtung braucht jeder Server eine feste HTTPS-Adresse. Setze PUBLIC_ORIGIN auf die externe Adresse und öffne die Oberfläche über HTTPS.</p>'
        : '') +
      `<div class="manage-grid">${card('Cluster erstellen', '<p>Dieser Server übernimmt die Verwaltung. Bestehende Regeln und Geräte bleiben erhalten.</p>' + managementForm('create', nodeField(c.name) + `<label class="form-label">Gemeinsame DoH-Adresse<input class="form-control" name="dohOrigin" type="url" required value="${esc(c.secure ? state.services.dohOrigin : '')}" placeholder="https://dns.tl-systems.eu"></label>`, 'Cluster erstellen', !c.secure))}
    ${card('Cluster beitreten', '<p>Verwende den Namen und den Einmalcode aus der Einladung des Hauptservers.</p>' + managementForm('join', nodeField() + '<label class="form-label">Feste Adresse des Hauptservers<input class="form-control" type="url" name="primary" required placeholder="https://dns-1.tl-systems.eu"></label><label class="form-label">Einmalcode<input class="form-control" name="code" type="password" required autocomplete="off" maxlength="64"></label><label class="form-label accept"><input class="form-check-input" type="checkbox" name="confirmed" required>Die Einstellungen und DoH-Zugänge des Hauptservers auf diesem Knoten verwenden. Die lokale Konfiguration bleibt auf der Festplatte.</label>', 'Cluster beitreten', !c.secure))}</div>`
    )
  }
  return (
    head +
    status +
    electionSetup(c) +
    (c.role === 'primary' && c.managed
      ? card(
          'Replikat einladen',
          '<p>Der Code gilt zehn Minuten für genau einen Knoten. Gib ihn nur an dessen Administrator weiter.</p>' +
            managementForm('invite', nodeField(), 'Einladung erstellen') +
            '<div id="invitation" hidden></div><div id="withdraw"></div>',
        )
      : '') +
    clusterRemoval(c)
  )
}
function updateNotice() {
  const target = $('#updateNotice'),
    u = state?.updates
  if (!target) return
  target.hidden = page === 'updates' || !u?.newer || u.pending
  target.innerHTML = target.hidden
    ? ''
    : `<span>Resolvia ${esc(u.latest)} ist verfügbar.</span><a class="button btn" href="#updates">${u.docker ? 'Docker-Update' : 'Zum Update'} ${icon('arrow')}</a>`
}
function updates() {
  const u = state.updates
  if (!u) return card('Updates', empty('Updates sind hier nicht verfügbar.'))
  const summary = card(
    'Installierte Version',
    `<div class="item"><h3>Resolvia ${esc(u.version)}</h3>${badge(u.docker ? 'Container' : u.hosted ? 'konsoleH' : 'Node.js', 'cached')}</div>
    ${u.failed ? '<p class="notice danger">Die neue Version konnte nicht starten. Die vorherige Version wurde wieder geladen.</p>' : ''}
    <p>GitHub-Prüfung beim Start und alle sechs Stunden.${u.docker ? '' : ' Diese Seite prüft beim Öffnen erneut, wenn der letzte Abruf länger als eine Minute zurückliegt.'}</p>
    ${u.latest && !u.error ? '<p>Zuletzt von GitHub gemeldet · <strong>Resolvia ' + esc(u.latest) + '</strong></p>' : ''}
    <p>${u.busy ? 'GitHub wird geprüft …' : u.checked ? 'Letzte Prüfung · ' + new Date(u.checked).toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'medium' }) : 'Erste Prüfung steht aus.'}</p>
    ${u.error ? '<p class="notice danger">' + esc(u.error) + '</p>' : ''}`,
  )
  if (u.pending)
    return (
      summary +
      card(
        'Update vorbereitet',
        u.hosted
          ? 'Resolvia startet automatisch neu. Bitte anschließend erneut anmelden.'
          : 'Der Dienst startet neu. Bitte anschließend erneut anmelden.',
      )
    )
  if (u.docker)
    return (
      summary +
      card(
        u.newer ? 'Resolvia ' + esc(u.latest) + ' verfügbar' : 'Über Docker aktualisieren',
        `<p>Setze das Image in Docker Compose auf <code>robotsox/resolvia:${esc(u.newer ? u.latest : u.version)}</code>. Behalte das Datenvolume und deine .env bei.</p><pre>docker compose pull resolvia
docker compose up -d --wait resolvia</pre>`,
      )
    )
  const info = u.available
  return (
    summary +
    card(
      info
        ? 'Resolvia ' + esc(info.version) + ' verfügbar'
        : u.busy
          ? 'Prüfung läuft …'
          : u.error
            ? 'Prüfung nicht abgeschlossen'
            : u.checked
              ? 'Bei der letzten Prüfung war kein Update verfügbar'
              : 'Updates von GitHub',
      `<p>Neue Pakete werden im Hintergrund heruntergeladen und auf ihre Signatur geprüft. Erst deine Bestätigung startet die Installation.</p>
    <form class="manage" id="checkRelease"><button type="submit" class="btn btn-primary primary" ${u.busy ? 'disabled' : ''}>${u.busy ? 'Prüfung läuft …' : 'Jetzt prüfen'}</button><p class="danger" role="alert"></p></form>
    <div id="releasePreview" aria-live="polite">${
      info
        ? badge('Heruntergeladen · Signatur gültig', 'forward') +
          '<p class="releaseHash">SHA-256 · ' +
          esc(info.hash) +
          '</p><p class="notice">' +
          (u.hosted
            ? 'Resolvia startet nach der Installation automatisch im laufenden Node.js-Prozess neu. Die Sitzung endet.'
            : 'Der Neustart unterbricht DNS kurzzeitig und beendet diese Sitzung.') +
          '</p>' +
          managementForm(
            'install',
            `<input class="form-control" type="hidden" name="hash" value="${esc(info.hash)}">`,
            'Update installieren',
          )
        : ''
    }</div>`,
    )
  )
}
async function submitManagement(form, data) {
  const action = form.dataset.manage
  if (form.id === 'checkRelease') {
    const button = form.querySelector('button')
    button.textContent = 'Prüfung läuft …'
    try {
      await api('updates', { action: 'check' })
      await load()
    } finally {
      button.textContent = 'Jetzt prüfen'
    }
    return
  }
  if (action === 'install') {
    const result = await api('updates', { action, ...data })
    if (!result.restart) return load()
    $('#releasePreview').textContent = 'Neustart läuft …'
    const ready = async () => {
      try {
        const res = await fetch('/', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
        if (res.ok) return location.reload()
      } catch {}
      setTimeout(ready, 1500)
    }
    setTimeout(ready, 3500)
    return
  }
  if (['leave', 'dissolve'].includes(action) && data.name !== state.cluster.name)
    throw Error('Bitte den Knotennamen exakt eingeben.')
  const result = await api('cluster', {
    ...data,
    action,
    confirmed: data.confirmed === 'on',
    code: data.code?.trim(),
  })
  await load()
  if (action === 'leave' && !result.notified && $('#clusterNotice')) {
    $('#clusterNotice').hidden = false
    $('#clusterNotice').textContent =
      'Lokal ausgetreten. Der Hauptserver hat den Austritt nicht bestätigt. Bitte dort den Zugang von ' +
      data.name +
      ' widerrufen, falls er noch vorhanden ist.'
  }
  if (action === 'invite' && $('#invitation')) {
    const box = $('#invitation')
    box.hidden = false
    box.dataset.node = result.name
    box.innerHTML = `<p>Einladung für <b>${esc(result.name)}</b> · ${esc(result.primary)} · gültig bis ${date(result.until)}</p><div class="toolbar"><input class="form-control" id="joinCode" readonly aria-label="Einmalcode" value="${esc(result.code)}">${button('copyCode', 'Code kopieren', 'copy')}</div><p>Nach Verlassen der Seite wird der Code nicht mehr angezeigt.</p>`
  } else
    notify(
      {
        create: 'Cluster erstellt',
        join: 'Beitritt und erste Synchronisierung abgeschlossen',
        revoke: 'Zugang widerrufen',
        dissolve: 'Cluster gelöscht. Dieser Server läuft einzeln weiter.',
        leave: 'Cluster verlassen. Lokale Einstellungen sind aktiv.',
      }[action],
    )
}
function render() {
  if (!state) return
  closeClientPicker()
  const timingScroll = $('.latency-range')
  const timingFocus = $('#timingComparison :focus')
  const historyFocus = !!$('.timing-readout')
  hideTip()
  const hash = location.hash.slice(1)
  const enteringUpdates = hash === 'updates' && page !== 'updates'
  page = hash === 'client' && activeClient ? 'client' : Object.hasOwn(pages, hash) ? hash : 'dashboard'
  const title = page === 'client' ? 'Clientstatistik' : pages[page]
  document.title = title + ' · Resolvia'
  const group = navigation.find(({ ids }) => ids.includes(page === 'client' ? 'profiles' : page))
  $('#mainMenu')
    .querySelectorAll('a')
    .forEach((el) => {
      const active = el.hash === '#' + group.ids[0]
      el.classList.toggle('active', active)
      if (active) el.setAttribute('aria-current', el.hash === '#' + page ? 'page' : 'true')
      else el.removeAttribute('aria-current')
    })
  const c = state.cluster
  $('#node').innerHTML =
    `<div class="led"></div><div><h3>${esc(c.name)}</h3><p>${roles[c.role]} · ${esc(state.updates?.version ?? 'Online')}</p></div>`
  const locked =
    readonly() && ['profiles', 'filters', 'rewrites', 'zones', 'log', 'retention', 'upstreams'].includes(page)
  $('#content').classList.toggle('wide-rewrites', ['rewrites', 'zones'].includes(page))
  $('#content').innerHTML =
    `<div class="rv-line heading page-header"><h1 class="page-title">${esc(page === 'client' ? title : group.title || title)}</h1><div class="page-actions">${button('test', 'DNS testen', 'pulse', 'primary')}${['dashboard', 'profiles', 'client'].includes(page) ? timeSelector() : ''}</div></div>
  ${sectionLinks(group)}
  <div id="updateNotice" class="toolbar notice" role="status" hidden></div>
  ${state.storageError ? '<p class="notice">Statistiken konnten nicht geladen oder gespeichert werden. Bitte das Datenvolume prüfen.</p>' : ''}
  ${locked ? '<p class="notice">Dieses Replikat übernimmt seine Einstellungen vom Hauptserver.</p>' : ''}
  ${{ dashboard, client: clientPage, performance: performancePage, profiles, log: logs, retention, filters, rewrites, zones, upstreams, clients, cache, cluster, failover, updates, passkeys, widget: widgetPage }[page]()}`
  updateNotice()
  if (page === 'dashboard') {
    mountTimings(scope ? state.dashboard?.data : state)
    if (timingScroll && $('.latency-range'))
      $('.latency-range').scrollTo(timingScroll.scrollLeft, timingScroll.scrollTop)
    if (timingFocus && historyFocus === !!$('.timing-readout')) {
      const selector = timingFocus.matches('[data-sample]')
        ? '[aria-pressed=true]'
        : timingFocus.matches('[data-history]')
          ? '[data-history="' + timingFocus.dataset.history + '"]'
          : timingFocus.tagName
      $('#timingComparison ' + selector)?.focus({ preventScroll: true })
    }
  } else timingOpen = timingPosition = undefined
  if (page === 'widget') void prepareWidget()
  if (page === 'profiles') $('#findClient')?.addEventListener('focus', expandDirectory)
  if (page === 'client') void showClient()
  if (page === 'log') {
    void loadLogClients()
    void records(true)
  }
  if (page === 'upstreams') checkServers()
  if (
    enteringUpdates &&
    state.updates &&
    !state.updates.busy &&
    !state.updates.pending &&
    !state.updates.docker &&
    Date.now() - state.updates.checked > 60000
  )
    $('#checkRelease')?.requestSubmit()
  if (page === 'cache') void showCache()
  if (page === 'performance') void showPerformance()
  if (locked)
    $('#content')
      .querySelectorAll(
        'form input,textarea,form button,form select,button[data-click]:not([data-click="checkIP"],[data-click="ipInfo"],[data-click="inspect"],[data-click="chooseScope"],[data-click="editDates"],[data-click="measure"],[data-click="checkHttp3"],[data-click="test"],[data-click="clearLog"],[data-click="clientLog"],[data-click="logLive"],[data-click="clearCache"])',
      )
      .forEach((el) => (el.disabled = true))
}
async function load(auto = false) {
  const seq = ++generation
  if (location.hash === '#client' && !activeClient) history.replaceState(null, '', '#profiles')
  const onDashboard = !location.hash || ['#dashboard', '#profiles'].includes(location.hash)
  if (onDashboard) refreshed = Date.now()
  const data = await api(
    'state' + (onDashboard ? '?' + periodQuery() + '&view=' + encodeURIComponent(scope) : ''),
  )
  if (seq !== generation) return
  // The ten-second state refresh can also rebuild the entire log on replicas.
  // Defer incidental configuration changes while reading, never a change of identity.
  if (
    auto && page === 'log' && state?.config.logging && data.config.logging &&
    state.cluster.instance === data.cluster.instance && state.cluster.role === data.cluster.role &&
    JSON.stringify(state.hosts) === JSON.stringify(data.hosts) &&
    !canRefreshLog($('#records'))
  ) return
  const stamps = $('#stampDialog')
  if (stamps && state) {
    const sources = (s) =>
      JSON.stringify([
        s.cluster.instance,
        s.cluster.role,
        s.cluster.origin,
        s.services.dohOrigin,
        s.cluster.peers?.map((p) => [p.name, p.origin]),
        s.config.devices,
      ])
    if (sources(state) !== sources(data)) stamps.close()
  }
  if (onDashboard && isHistory() && !data.period)
    throw Error('Dieser Knoten benötigt Resolvia 0.5.5 oder neuer.')
  if (
    state &&
    (state.cluster.instance !== data.cluster.instance ||
      state.cluster.role !== data.cluster.role ||
      JSON.stringify(state.hosts) !== JSON.stringify(data.hosts) ||
      JSON.stringify(state.cluster.peers?.map((n) => n.name)) !==
        JSON.stringify(data.cluster.peers?.map((n) => n.name)))
  ) {
    probes.clear()
    $('#eraseDialog')?.close()
    insight.close()
    scope = data.cluster.role === 'single' ? '' : '*'
    if (scope && (!location.hash || ['#dashboard', '#profiles'].includes(location.hash)) && !data.dashboard) {
      state = data
      return load()
    }
    auto = false
    if (state.cluster.role === 'replica' && data.cluster.role === 'single')
      notify('Cluster getrennt. Lokale Einstellungen sind aktiv.')
  }
  if (
    auto &&
    data.cluster.role === 'replica' &&
    [
      'clients',
      'profiles',
      'filters',
      'rewrites',
      'zones',
      'upstreams',
      'failover',
      'cache',
      'log',
      'retention',
    ].includes(page)
  ) {
    const shared = (s) => JSON.stringify([s.config, s.protocols, s.failover, s.services.dohOrigin])
    if (shared(state) !== shared(data)) auto = false
  }
  if (data.cluster.role === 'single') scope = ''
  if (
    state &&
    (state.config.dnssec !== data.config.dnssec ||
      JSON.stringify(state.config.upstreams) !== JSON.stringify(data.config.upstreams))
  ) {
    probes.clear()
    if (page === 'upstreams') auto = false
  }
  if (auto && page === 'client' && data.config.logging === state?.config.logging) return
  const updateChanged = JSON.stringify(state?.updates) !== JSON.stringify(data.updates)
  const logChanged =
    state?.config.logging !== data.config.logging || state?.config.queryLimit !== data.config.queryLimit
  state = data
  if (auto && updateChanged) updateNotice()
  if (auto && ((page === 'updates' && updateChanged) || (page === 'log' && logChanged))) auto = false
  stopLoginKey()
  $('#login').hidden = true
  $('#shell').hidden = false
  if (auto && page === 'performance') await showPerformance()
  else if (auto && page === 'upstreams') {
    displayTimes()
    // A replica may have answered the probe before its next configuration sync.
    const pendingSync = data.config.upstreams.some((url) => {
      const probe = probes.get(url)
      return (
        probe?.status === 'supported' &&
        probe.nodes.some((n) => !!n.dnssecActive !== data.config.dnssec) &&
        Date.now() >= probe.retrySync
      )
    })
    if (pendingSync) checkServers()
  } else if (auto && page === 'cache' && $('#cacheResults')) await showCache()
  else if (auto && page === 'clients' && $('#externalStatus')) {
    $('#externalStatus').innerHTML = externalStatus()
    if ($('#localH3Tag')) $('#localH3Tag').innerHTML = localH3Tag()
  } else if (
    auto &&
    page === 'profiles' &&
    !$('#groupEditor') &&
    !insight.open &&
    !$('#clientDirectory')?.additional &&
    !$('#clientDirectory[data-loaded]:hover') &&
    !$('#findClient:focus') &&
    !$('#findClient')?.value &&
    !$('#scope[open]') &&
    !$('#period:focus')
  )
    render()
  else if (auto && page === 'log' && $('#records')) {
    if (!state.config.logging) void records(true)
  } else if (auto && page === 'failover' && $('#failoverStatus'))
    $('#failoverStatus').innerHTML = electionStatus() + (readonly() ? '' : failoverStatus())
  else if (auto && page === 'cluster' && $('#clusterStatus')) {
    $('#clusterStatus').innerHTML = clusterStatus()
    const invite = $('#invitation')
    if (invite && !state.cluster.invites?.some((i) => i.name === invite.dataset.node))
      invite.replaceChildren()
  } else if (
    !auto ||
    (page === 'dashboard' &&
      !$('#scope[open]') &&
      !insight.open &&
      !activeTip &&
      !$('#timingComparison select:focus, #timingComparison input:active') &&
      !$('#timingComparison .timing-plot:hover') &&
      !$('#period:focus'))
  )
    render()
}
async function save(data) {
  const feedback = ['add', 'refresh'].includes(data.action) && $('#listFeedback')
  if (feedback) {
    feedback.className = ''
    feedback.textContent = 'Blockliste wird geladen und geprüft …'
  }
  try {
    await api('settings', data)
  } catch (error) {
    if (feedback) {
      feedback.className = 'danger'
      feedback.textContent = error.message
    }
    throw error
  }
  await load()
  notify(data.action === 'sync' ? 'Synchronisierung abgeschlossen' : 'Änderungen übernommen')
}
async function clientTest(query, method) {
  const media = 'application/dns-message'
  const packet = Uint8Array.from(atob(query.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  )
  const post = method === 'POST'
  const headers = { Accept: media }
  if (post) headers['Content-Type'] = media
  try {
    const reply = await fetch('/dns-query' + (post ? '' : '?dns=' + query), {
      method,
      headers,
      body: post ? packet : undefined,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    })
    if (reply.type === 'opaqueredirect') return 'Weiterleitung · Proxy prüfen'
    if (!reply.ok)
      return (
        'HTTP ' +
        reply.status +
        ({
          403: ' · Zugriff oder Schlüssel prüfen',
          404: ' · Adresse, Proxy oder DoH-Schalter prüfen',
          429: ' · Anfragelimit erreicht',
        }[reply.status] ?? '')
      )
    if (reply.headers.get('content-type')?.split(';')[0] !== media) return 'Keine DNS-Antwort · Proxy prüfen'
    const bytes = new Uint8Array(await reply.arrayBuffer())
    // The test query ends with an empty OPT. The reply can replace it or omit it.
    const question = packet.subarray(0, packet.length - 11)
    if (
      bytes.length < question.length ||
      bytes.length > 65535 ||
      !(bytes[2] & 128) ||
      bytes[4] !== 0 ||
      bytes[5] !== 1 ||
      question.some((v, i) => (i < 2 || i >= 12) && bytes[i] !== v)
    )
      return 'Ungültige DNS-Antwort'
    const code = bytes[3] & 15
    const status =
      ['NOERROR', 'FORMERR', 'SERVFAIL', 'NXDOMAIN', 'NOTIMP', 'REFUSED'][code] ?? 'RCODE ' + code
    return 'HTTP 200 · ' + status + ' · Antworten ' + (bytes[6] * 256 + bytes[7])
  } catch {
    return 'Verbindung fehlgeschlagen · DNS, TLS oder Netzwerk prüfen'
  }
}
document.addEventListener('submit', async (e) => {
  e.preventDefault()
  const form = e.target
  const data = Object.fromEntries(new FormData(form))
  const submit = form.querySelector('button[type="submit"]') ?? form.querySelector('button')
  submit.disabled = true
  try {
    if (form.id === 'newWidgetKey') {
      const result = await api('widget-keys', { action: 'create', name: data.name.trim() })
      if (!form.isConnected) return
      state.widgets.keys = result.keys
      render()
      $('#widgetSecret').hidden = false
      $('#widgetToken').value = result.token
      $('#widgetToken').select()
      $('#widgetSecret').scrollIntoView({ block: 'nearest' })
    } else if (form.id === 'groupEditor') {
      await save({ action: 'profile', id: form.dataset.id || undefined, profile: groupInput(form, data) })
    } else if (form.id === 'cachePolicy') {
      await save({
        action: 'cachePolicy',
        prefetch: !!data.prefetch,
        warmup: !!data.warmup,
        negative: !!data.negative,
        staleSeconds: Number(data.staleSeconds),
      })
    } else if (form.id === 'dateRange') {
      if (data.from > data.to) {
        const field = form.elements.to
        field.setCustomValidity('Der Endtag muss am oder nach dem Starttag liegen.')
        field.reportValidity()
        form.oninput = () => field.setCustomValidity('')
        return
      }
      calendar.close()
      await setPeriod('custom', data)
    } else if (form.id === 'zoneForm') {
      await save({
        action: 'zone',
        id: form.dataset.id || undefined,
        ...data,
        server: data.server.trim(),
        port: Number(data.port),
        enabled: data.enabled === 'on',
      })
    } else if (form.id === 'clientLabels') {
      const { labels } = data
      const clientLabels = labels
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [ip, ...words] = line.split(/\s+/)
          return { ip, name: words.join(' ') }
        })
      await api('settings', { action: 'clientLabels', clientLabels })
      await load()
      notify('LAN-Anzeigenamen gespeichert')
    } else if (form.id === 'rewriteForm') {
      form.querySelector('[role=alert]').textContent = ''
      const action = form.dataset.action
      const { networkMode, ranges, name, type, value } = data
      let clients = null
      if (networkMode === 'clients') {
        clients = selectedClients(form)
        if (!clients.ips.length && !clients.devices.length && !clients.paths.length)
          throw Error('Wähle einen Client aus oder trage eine IP-Adresse oder einen DoH-Pfad ein.')
      }
      const networks =
        networkMode === 'custom'
          ? ranges
              .split(/[,\n]/)
              .map((s) => s.trim())
              .filter(Boolean)
          : networkMode
      await api('settings', {
        action,
        ...(form.dataset.id && { id: form.dataset.id }),
        ...(action === 'rewrite' && {
          name,
          type,
          value,
          networks,
          clients,
          ttl: Number(data.ttl),
          enabled: data.enabled === 'on',
        }),
      })
      await load()
      notify(action === 'rewrite' ? 'DNS-Umschreibung gespeichert' : 'DNS-Umschreibung gelöscht')
    } else if (form.classList.contains('interval')) {
      await save({ action: 'listInterval', id: form.dataset.id, refreshHours: Number(data.refreshHours) })
    } else if (form.id === 'add') {
      await save({ action: 'add', ...data, refreshHours: Number(data.refreshHours) })
    } else if (form.id === 'retention') {
      const hours = Object.fromEntries(Object.keys(durations).map((key) => [key, Number(data[key])]))
      if (
        Object.keys(hours).some((key) => hours[key] < state.config[key]) &&
        !confirm('Ältere Statistiken werden dauerhaft gelöscht. Aufbewahrung verkürzen?')
      )
        return
      await api('settings', {
        action: 'retention',
        ...hours,
        queryLimit: Number(data.queryLimit),
      })
      await load()
      notify('Aufbewahrungsdauer gespeichert')
    } else if (form.id === 'protocolForm') {
      const modes = Object.fromEntries(Object.keys(state.protocols.modes).map((k) => [k, data[k] || 'off']))
      if (
        modes.UDP === 'public' &&
        modes.TCP !== 'public' &&
        !confirm('Ohne öffentliches TCP können große UDP-Antworten ausfallen. Trotzdem speichern?')
      )
        return
      if (
        modes.DoH === 'off' &&
        state.protocols.modes.DoH !== 'off' &&
        !confirm(
          'DoH ausschalten? Die Hetzner-Failover-Prüfung kann diesen Knoten dann als ausgefallen melden.',
        )
      )
        return
      const opened = Object.keys(modes).filter(
        (k) => modes[k] === 'public' && state.protocols.modes[k] !== 'public',
      )
      if (
        opened.length &&
        !confirm(
          opened.join(', ') +
            (state.cluster.role === 'primary' ? ' im gesamten Cluster' : '') +
            ' ohne Schlüssel und Netzbeschränkung freigeben? Öffentliche DNS-Server können für Angriffe missbraucht werden.',
        )
      )
        return
      await api('protocols', {
        modes,
        confirmed: !!opened.length,
      })
      await load()
      notify('DNS-Zugriff aktualisiert')
    } else if (form.id === 'registerKey') {
      await usePasskey(data)
      await load()
      notify('Passkey gespeichert')
    } else if (form.id === 'deleteKey') {
      await api('passkey', {
        action: 'remove',
        id: data.keyId,
      })
      await load()
      notify('Passkey entfernt')
    } else if (form.id === 'cacheLookup') {
      await showCache(data.name.trim(), 0)
    } else if (form.id === 'cacheLimit') {
      const limit = Number(data.cacheLimit)
      if (
        !data.autoCache &&
        limit < state.cacheSize &&
        !confirm('Das neue Limit kann gespeicherte Antworten entfernen. Fortfahren?')
      )
        return
      await save({ action: 'cacheLimit', cacheLimit: limit, autoCache: !!data.autoCache })
    } else if (form.classList.contains('manage')) {
      form.querySelector('[role=alert]').textContent = ''
      await submitManagement(form, data)
    } else if (form.id === 'auth') {
      $('#loginError').textContent = ''
      stopLoginKey()
      await api('login', data)
      form.reset()
      await load()
    } else if (form.id === 'test') {
      $('#result').textContent = 'Abfrage läuft …'
      const { event, addresses, query } = await api('test', data)
      $('#result').innerHTML =
        `<p>Intern · ${badge(kinds[event.kind], event.kind)} ${esc(event.status)} · ${num(event.ms)} ms</p><p>${answerMarkup(event, addresses)}</p>`
      if (data.client) {
        const target = document.createElement('p')
        $('#result').append(target)
        target.textContent = 'DoH-Anfragen laufen …'
        const results = await Promise.all(
          ['GET', 'POST'].map(async (m) => m + ' · ' + (await clientTest(query, m))),
        )
        target.innerHTML = results.map(esc).join('<br>')
      }
      await load(true)
    } else if (form.id === 'failoverForm') {
      $('#failoverError').textContent = ''
      const addresses = new FormData(form)
        .getAll('address')
        .map((ip) => ip.trim())
        .join(',')
      if (
        data.mode === 'active' &&
        !confirm(
          'Automatische Änderungen der A- und AAAA-Einträge für ' + data.host + ' bei Hetzner einschalten?',
        )
      )
        return
      await api('failover', {
        ...data,
        addresses,
        automatic: data.auth === 'auto',
        confirmed: data.mode === 'active',
        action: 'save',
      })
      form.elements.token.value = ''
      form.elements.probeKey.value = ''
      await load()
      notify('Failover-Konfiguration gespeichert')
    } else if (form.id === 'upstreams') {
      const rows = Array.from(form.querySelectorAll('.upstream-row'))
      if (rows.some((row) => row.querySelector('[name=target]').value.includes('://')))
        throw Error('Adresse ohne Protokoll angeben.')
      const upstreams = rows.map(selectedUpstream)
      if (new Set(upstreams).size !== rows.length)
        throw Error('Jeden Server pro Protokoll nur einmal auswählen.')
      const fallbacks = rows
        .filter((row) => row.querySelector('[name=reserve]').checked)
        .map(selectedUpstream)
      await save({
        action: 'upstreams',
        upstreams,
        fallbacks,
        strategy: data.strategy,
        dnssec: data.dnssec === 'on',
      })
    } else await save({ action: form.id, ...data })
  } catch (error) {
    if (form.classList.contains('manage')) form.querySelector('[role=alert]').textContent = error.message
    else if (form.id === 'auth') $('#loginError').textContent = error.message
    else if (form.id === 'test') $('#result').textContent = error.message
    else if (form.id === 'failoverForm' && $('#failoverError'))
      $('#failoverError').textContent = error.message
    else notify(error.message)
  } finally {
    submit.disabled = false
    if (form.id === 'upstreams') renderProbes()
  }
})
document.addEventListener('click', async (e) => {
  if (loadingPeriod && e.target.closest('#content button')) return
  const device = e.target.closest('[data-client]')
  if (device) return openClient(device.dataset.client, device.dataset.public === 'true')
  const relation = e.target.closest('button[data-relation]')
  if (relation) {
    await openRelation(relation)
    return
  }
  const picker = $('#scope[open]')
  if (picker && !picker.contains(e.target)) picker.open = false
  const btn = e.target.closest('button[data-click]')
  if (btn?.dataset.click !== 'profile') $('#logout').hidden = true
  if (e.target === $('#shade') || e.target.closest('#sidebar a')) {
    updateMenu()
    if (mobile.matches) menuToggle.focus()
  }
  if (!btn) return
  const { click: action, id } = btn.dataset
  if (
    $('#groupEditor') &&
    ['editGroup', 'resumeGroup', 'pauseGroup', 'removeGroup', 'chooseScope', 'editDates'].includes(action) &&
    !confirm('Änderungen an der Gruppe verwerfen?')
  )
    return
  btn.disabled = true
  try {
    switch (action) {
      case 'copyWidgetScript':
        await navigator.clipboard.writeText(widgetScript)
        notify('Skript kopiert. Füge es in Scriptable ein.')
        break
      case 'copyWidgetKey':
        await navigator.clipboard.writeText($('#widgetToken').value)
        notify('Schlüssel kopiert.')
        break
      case 'hideWidgetKey':
        $('#widgetToken').value = ''
        $('#widgetSecret').hidden = true
        break
      case 'revokeWidget': {
        const key = state.widgets.keys.find(k => k.id === id)
        if (!key || !confirm('Schlüssel für „' + key.name + '“ widerrufen? Dieses Widget kann danach keine neuen Daten abrufen.')) break
        const result = await api('widget-keys', { action: 'revoke', id })
        if (btn.isConnected) {
          state.widgets.keys = result.keys
          render()
          notify('Schlüssel widerrufen.')
        }
        break
      }
      case 'editGroup':
        $('#groupOverview').hidden = true
        $('#groupPanel').innerHTML = groupEditor(state.config.profiles.find((p) => p.id === id))
        $('#filterTime')
          .querySelectorAll('input')
          .forEach((el) => (el.disabled = $('#filterTime').hidden))
        $('#groupEditor input').focus()
        $('#groupPanel').scrollIntoView({ block: 'start' })
        break
      case 'closeGroup':
        $('#groupPanel').replaceChildren()
        $('#groupOverview').hidden = false
        break
      case 'removeGroup':
        if (confirm('Gruppe löschen? Die Geräte verwenden danach die übrigen Regeln.'))
          await save({ action: 'removeProfile', id })
        break
      case 'pauseGroup':
      case 'resumeGroup':
        await save({ action: 'pauseProfile', id, minutes: action === 'pauseGroup' ? 15 : 0 })
        break
      case 'editDates':
        pickDates()
        break
      case 'closeDates':
        calendar.close()
        break
      case 'addZone':
      case 'editZone':
      case 'deleteZone': {
        const rule = state.config.zones.find((r) => r.id === id)
        if (id && !rule) return notify('Zone nicht mehr vorhanden.')
        if (action === 'deleteZone') {
          if (
            confirm(
              'Zone ' +
                rule.name +
                ' löschen? Ohne passende Zone können Anfragen wieder reguläre Upstreams erreichen.',
            )
          )
            await save({ action: 'removeZone', id })
          break
        }
        const panel = $('#zoneEditor')
        panel.innerHTML = zoneEditor(rule)
        panel.hidden = false
        panel.querySelector('input').focus()
        break
      }
      case 'closeZone':
        $('#zoneEditor').hidden = true
        $('#zoneEditor').replaceChildren()
        break
      case 'addRewrite':
      case 'editRewrite':
      case 'deleteRewrite': {
        const panel = $('#rewriteEditor')
        const rule = state.config.rewrites.find((r) => r.id === id)
        if (id && !rule) return notify('Regel nicht mehr vorhanden. Bitte neu laden.')
        closeClientPicker()
        panel.innerHTML = rewriteEditor(rule, action === 'deleteRewrite')
        panel.hidden = false
        void suggestClients()
        scrollTo(0, 0)
        panel.querySelector('input:enabled,select:enabled')?.focus({ preventScroll: true })
        break
      }
      case 'closeRewrite':
        closeClientPicker()
        $('#rewriteEditor').replaceChildren()
        $('#rewriteEditor').hidden = true
        break
      case 'chooseScope':
        picker.open = false
        scope = id
        try {
          await load()
        } catch (e) {
          scope = ''
          render()
          throw e
        }
        break
      case 'eraseRetention':
        showRetentionDialog(btn)
        break
      case 'searchLoggedClients':
        await searchLoggedClients(btn)
        break
      case 'eraseClient': {
        if (scope !== id || readonly() || !['client', 'profiles'].includes(page)) break
        const client = page === 'client' ? activeClient : { name: btn.dataset.name, alias: btn.dataset.alias === 'true' }
        if (!client?.name) break
        const label =
          (client.alias ? 'Öffentlicher DoH-Pfad' : 'Client') + ' „' + client.name + '“'
        if (
          !confirm(
            label +
              ' · ' +
              scopeName() +
              '\n\nAlle gespeicherten Einzelabfragen und Ranglisteneinträge dieses Clients für alle Zeiträume löschen? Geräteschlüssel, Gruppen und zusammengefasste Zähler bleiben erhalten. Neue Anfragen zählen wieder.',
          )
        )
          break
        const info = $('#eraseStatus')
        if (info) {
          info.hidden = false
          info.textContent = 'Gespeicherte Clientdaten werden gelöscht …'
        } else notify('Gespeicherte Clientdaten werden gelöscht …')
        try {
          const { missing } = await api('erase-client', { ...client, view: id, confirmed: true })
          const message = missing.length
            ? 'Löschung nicht bestätigt · ' +
              missing.join(', ') +
              '. Prüfe die Knoten und wiederhole den Vorgang bei Bedarf.'
            : 'Clientstatistik gelöscht. Neue Anfragen zählen wieder.'
          if (info?.isConnected && activeClient === client && id === scope) {
            render()
            $('#eraseStatus').hidden = false
            $('#eraseStatus').textContent = message
          } else {
            if (page === 'profiles' && id === scope) {
              const search = $('#findClient')?.value
              insight.close()
              await load().catch(() => {})
              if (search && $('#findClient')) {
                $('#findClient').value = search
                filterDirectory()
                void expandDirectory()
              }
            }
            notify(message)
          }
        } catch (error) {
          if (info) info.textContent = 'Löschung nicht bestätigt. ' + error.message
          throw error
        }
        break
      }
      case 'clientDomains':
        await explore('relation', '', null, clientReport.filter)
        break
      case 'inspect':
        await explore(id, btn.dataset.name, btn.dataset.sort)
        break
      case 'ipInfo':
        void showIP(id, btn)
        break
      case 'clientLog':
        logScope = scope
        logClient = { ...activeClient }
        query = filter = logFamily = ''
        logLive = true
        location.hash = 'log'
        break
      case 'logLive':
        logLive = !logLive || logCursors.length > 1
        if (logLive) await records(true)
        else {
          liveStatus()
          if (logBusy) await records(true)
        }
        break
      case 'logNew':
        await records(true)
        break
      case 'logPrev':
        if (logCursors.length > 1) logCursors.pop()
        await records()
        $('#search')?.scrollIntoView({ block: 'center' })
        break
      case 'logNext':
        if (!logNext) break
        logCursors.push(logNext)
        await records()
        $('#search')?.scrollIntoView({ block: 'center' })
        break
      case 'keyLogin':
        $('#loginError').textContent = ''
        try {
          await usePasskey()
          $('#auth').reset()
          await load()
        } catch (e) {
          $('#loginError').textContent = e.message
        }
        break
      case 'publicCopy':
        await navigator.clipboard.writeText($('#publicUrl').value)
        notify('Adresse kopiert')
        break
      case 'removeKey':
        $('#removeArea').innerHTML =
          `<form id="deleteKey" class="manage"><input class="form-control" type="hidden" name="keyId" value="${esc(id)}"><p>${esc(state.passkeys.keys.find((k) => k.id === id).name)} entfernen? Die damit angemeldeten Sitzungen enden sofort.</p><button type="submit" class="btn btn-primary primary">Entfernen bestätigen</button><p role="alert" class="danger"></p></form>`
        $('#deleteKey button[type=submit]').focus()
        break
      case 'cacheAll':
        $('#cacheLookup input').value = ''
        await showCache('', 0)
        break
      case 'cacheBack':
      case 'cacheNext':
        await showCache(cacheName, Math.max(0, cachePage + (action === 'cacheNext' ? 1 : -1)))
        break
      case 'cachePurge':
      case 'cacheRemove': {
        const all = action === 'cachePurge'
        if (
          !confirm(
            all
              ? 'Alle Cache-Einträge auf diesem Server löschen?'
              : 'Alle Antworttypen für ' + id + ' aus dem Cache dieses Servers entfernen?',
          )
        )
          break
        const { removed } = await api('cache', {
          action: all ? 'clear' : 'remove',
          name: all ? '' : id,
          confirmed: true,
        })
        await load(true)
        notify(removed === 1 ? 'Ein Eintrag entfernt' : num(removed) + ' Einträge entfernt')
        break
      }
      case 'copyCode':
        await navigator.clipboard.writeText($('#joinCode').value)
        notify('Einmalcode kopiert')
        break
      case 'removePeer':
        $('#withdraw').innerHTML =
          '<p class="notice">Zugang von ' +
          esc(id) +
          ' sperren? Bereits übertragene Daten bleiben auf dem Knoten.</p>' +
          managementForm(
            'revoke',
            '<input class="form-control" type="hidden" name="name" value="' + esc(id) + '">',
            'Zugang widerrufen',
          )
        $('#withdraw button[type=submit]').focus()
        break
      case 'menu':
        if (!mobile.matches) $('#shell').classList.toggle('compact')
        updateMenu(!sidebar.classList.contains('open'))
        break
      case 'theme':
        theme(localStorage.theme === 'dark' ? 'light' : 'dark')
        break
      case 'profile':
        $('#logout').hidden = !$('#logout').hidden
        break
      case 'logout':
        await api('logout', {})
        login(false)
        break
      case 'refresh':
        await load(page === 'failover' || page === 'cache')
        notify('Ansicht aktualisiert')
        break
      case 'test':
        $('#result').replaceChildren()
        $('#clientTarget').textContent = location.origin + '/dns-query'
        $('#clientTest').checked = state.protocols.modes.DoH === 'public'
        $('#dnsTest').showModal()
        break
      case 'close':
        $('#dnsTest').close()
        break
      case 'addIP':
        if ($('#addresses').children.length >= 64) return notify('Maximal 64 IP-Adressen')
        $('#addresses').insertAdjacentHTML('beforeend', addressRow())
        $('#addresses').lastElementChild.querySelector('input').focus()
        break
      case 'removeIP':
        if ($('#addresses').children.length <= 2) return notify('Mindestens zwei IP-Adressen erforderlich')
        btn.closest('.iprow').remove()
        break
      case 'checkFailover':
        await api('failover', { action: 'check' })
        await load(true)
        setTimeout(() => {
          if (state && page === 'failover') load(true).catch(() => notify('Status nicht verfügbar'))
        }, 1500)
        break
      case 'resetFailover':
        if (
          confirm(
            'Überwachung beenden und die gespeicherte Konfiguration samt Token löschen? Vorhandene DNS-Einträge bleiben bestehen.',
          )
        ) {
          await api('failover', { action: 'reset' })
          await load()
        }
        break
      case 'checkIP': {
        const target = $('#ipDiagnosis')
        target.textContent = 'Resolvia prüft die Verbindung …'
        try {
          target.innerHTML = ipDiagnosis(await api('client-ip', {}))
        } catch (e) {
          target.textContent = e.message
        }
        break
      }
      case 'checkHttp3': {
        const { started, rows } = await api('http3-check', {})
        if (!state || page !== 'clients') break
        state.http3Checks = rows
        $('#externalStatus').innerHTML = externalStatus()
        if ($('#localH3Tag')) $('#localH3Tag').innerHTML = localH3Tag()
        notify(
          started
            ? 'HTTP/3-Prüfung gestartet. Die Ergebnisse aktualisieren sich automatisch.'
            : 'Bitte 15 Sekunden zwischen Prüfungen warten.',
        )
        break
      }
      case 'measure': {
        const prev = btn.innerHTML
        btn.textContent = 'Messung läuft …'
        try {
          checkServers(true)
          const measured = await api('upstream-test', {})
          if (!state || page !== 'upstreams') break
          state.upstreamTimings = measured.timings
          displayTimes()
          notify('Gespeicherte Server geprüft')
        } finally {
          btn.innerHTML = prev
        }
        break
      }
      case 'addUpstream': {
        const list = $('#serverRows')
        if (list.children.length >= 4) return notify('Maximal vier Server')
        const used = Array.from(list.children).map(selectedUpstream)
        const next = Object.entries(protocols)
          .flatMap(([scheme, items]) => items.slice(1).map((host) => scheme + '://' + host))
          .find((url) => !used.includes(url))
        list.insertAdjacentHTML('beforeend', upstreamRow(next))
        checkServers()
        break
      }
      case 'removeUpstream':
      case 'upPriority':
      case 'downPriority': {
        const row = btn.closest('.upstream-row')
        if (action === 'removeUpstream') {
          if ($('#serverRows').children.length === 1) return notify('Mindestens ein Server ist erforderlich.')
          row.remove()
        } else if (action === 'upPriority') row.previousElementSibling?.before(row)
        else row.nextElementSibling?.after(row)
        checkServers()
        break
      }
      case 'stamps':
        await showStamps(btn, id)
        break
      case 'copy':
        await navigator.clipboard.writeText((await api('endpoint', { id })).url)
        notify('DoH-Adresse kopiert')
        break
      case 'show':
        if (btn.textContent === 'Anzeigen') {
          $('#endpoint').value = (await api('endpoint', {})).url
          btn.textContent = 'Verbergen'
        } else render()
        break
      case 'filtering':
      case 'logging':
        if (
          action === 'logging' &&
          state.config.logging &&
          !confirm('Protokollierung deaktivieren und gespeicherte Abfragen und Ranglisten löschen?')
        )
          break
        await save({ action, enabled: !state.config[action] })
        break
      default:
        if (
          ['remove', 'clearLog', 'revoke'].includes(action) &&
          !confirm(
            {
              remove: 'Blockliste entfernen?',
              clearLog: 'Protokoll und alle gespeicherten Ranglisten dieses Servers löschen?',
              revoke: 'Geräteschlüssel widerrufen?',
            }[action],
          )
        )
          break
        await save({ action: action === 'refreshList' ? 'refresh' : action, id })
    }
  } catch (error) {
    notify(error.message)
  } finally {
    btn.disabled = false
  }
})
document.addEventListener(
  'toggle',
  (e) => {
    if (e.target.matches?.('details.cluster-removal') && !e.target.open) {
      const form = e.target.querySelector('form')
      form.reset()
      form.querySelector('[role=alert]').textContent = ''
    }
  },
  true,
)
document.addEventListener('input', (e) => {
  if (e.target.id !== 'findClient') return
  const directory = $('#clientDirectory')
  if (directory.additional) {
    directory.cursor = 0
    directory.additional = null
    directory.innerHTML = clientRows(directory.report ?? (scope ? state.dashboard?.data : state))
    $('[data-click="searchLoggedClients"]').textContent = 'Protokoll durchsuchen'
    $('#logSearchNote').textContent = ''
  }
  filterDirectory()
  void expandDirectory()
})
document.addEventListener(
  'invalid',
  (e) => {
    const pane = e.target.closest('#groupEditor .tab-pane:not(.active)')
    if (pane) document.getElementById(pane.getAttribute('aria-labelledby')).click()
  },
  true,
)
document.addEventListener('change', (e) => {
  if (e.target.id === 'period' && $('#groupEditor') && !confirm('Änderungen an der Gruppe verwerfen?')) {
    e.target.value = period
    return
  }
  if (e.target.name === 'scheduled') {
    $('#filterTime').hidden = !e.target.checked
    $('#filterTime')
      .querySelectorAll('input')
      .forEach((el) => (el.disabled = !e.target.checked))
  }
  if (e.target.name === 'allLists') $('#listChoices').hidden = e.target.checked
  if (e.target.form?.id === 'retention' && Object.hasOwn(durations, e.target.name)) {
    $('#effectiveDuration').textContent = effectiveRetention(Object.fromEntries(new FormData(e.target.form)))
  }
  if (e.target.name === 'networkMode') {
    const form = e.target.form
    for (const hint of form.querySelectorAll('[data-net]')) hint.hidden = hint.dataset.net !== e.target.value
    form.elements.ranges.disabled = e.target.value !== 'custom'
    form.elements.ranges.required = !form.elements.ranges.disabled
    if (e.target.value === 'clients') void suggestClients()
  }
  if (e.target.id === 'rewriteFilter')
    $('#rewriteRows').innerHTML = rewriteRows($('#rewriteSearch').value, e.target.value)
  if (e.target.form?.id === 'rewriteForm' && e.target.name === 'type')
    e.target.form.elements.value.placeholder = rewriteExamples[e.target.value]
  if (e.target.name === 'strategy') $('#strategyInfo').textContent = strategies[e.target.value][1]
  const row = e.target.closest('.upstream-row')
  if (row && e.target.name === 'scheme') {
    row.outerHTML = upstreamRow(
      e.target.value + '://' + protocols[e.target.value][1],
      row.querySelector('[name=reserve]').checked,
    )
  } else if (row && e.target.name === 'preset') {
    const target = row.querySelector('[name=target]')
    target.hidden = !!e.target.value
    target.value = e.target.value
    if (!target.hidden) target.focus()
    displayTimes()
  }
  if (row) checkServers()
  if (e.target.name === 'dnssec') renderProbes()
  if (e.target.name === 'auth' && $('#probeKey')) $('#probeKey').hidden = e.target.value === 'auto'
  if (e.target.id === 'rankDay') {
    const field = e.target,
      day = field.valueAsNumber,
      box = $('#archiveRanks')
    box.replaceChildren()
    if (!field.validity.valid || !Number.isFinite(day)) return
    api('history?names=1&day=' + day)
      .then(({ leaders: rows, clientNames }) => {
        if (!state) return
        Object.assign(state.clientNames, clientNames)
        if (field.isConnected && field.valueAsNumber === day)
          box.innerHTML = '<div class="leaders">' + leaderCards(rows, day) + '</div>'
      })
      .catch((e) => notify(e.message))
  }
  if (e.target.id === 'period') {
    if (e.target.value === 'custom') {
      e.target.value = String(period)
      pickDates()
    } else void setPeriod(Number(e.target.value))
  }
  if (e.target.id === 'logScope') {
    logScope = e.target.value
    render()
    $('#logScope')?.focus()
  }
  if (e.target.id === 'logFamily') {
    logFamily = e.target.value
    void records(true)
  }
  if (e.target.id === 'logClient') {
    logClient = e.target.value ? JSON.parse(e.target.value) : null
    void records(true)
  }
  if (e.target.id === 'filter') {
    filter = e.target.value
    void records(true)
  }
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'rewriteSearch')
    $('#rewriteRows').innerHTML = rewriteRows(e.target.value, $('#rewriteFilter').value)
  if (e.target.name === 'target') {
    displayTimes()
    renderProbes()
  }
  if (e.target.id === 'search') {
    query = e.target.value
    clearTimeout(searchDelay)
    ++logSeq
    searchDelay = setTimeout(() => {
      searchDelay = undefined
      void records(true)
    }, 250)
  }
})
document.addEventListener('keydown', (e) => {
  if (!state) return
  if (e.key === 'Escape' && sidebar.classList.contains('open')) {
    updateMenu()
    menuToggle.focus()
    return
  }
  if (e.key === 'Escape' && $('#scope[open]')) {
    $('#scope').open = false
    $('#scope summary').focus()
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
    e.preventDefault()
    $('#find').focus()
  }
  if (e.key === 'Enter' && e.target === $('#find')) {
    query = e.target.value
    logClient = null
    filter = logFamily = ''
    e.target.value = ''
    e.target.blur()
    location.hash = 'log'
    render()
  }
})
window.addEventListener('hashchange', () => {
  $('#ipDialog')?.close()
  $('#stampDialog')?.close()
  $('#eraseDialog')?.close()
  insight.close()
  calendar.close()
  if (state?.period || !location.hash || ['#dashboard', '#profiles', '#client'].includes(location.hash))
    load().catch((e) => notify(e.message))
  else render()
  scrollTo(0, 0)
})
load().catch((e) => {
  login()
  if (e.message !== 'Bitte anmelden') notify(e.message)
})
setInterval(() => {
  if (
    state &&
    !document.hidden &&
    !calendar.open &&
    !loadingPeriod &&
    !(
      ['dashboard', 'profiles'].includes(page) &&
      isHistory() &&
      (Date.now() - refreshed < 60000 || insight.open)
    )
  )
    load(true).catch(() => {
      if (state) $('#node').textContent = 'Verbindung unterbrochen'
    })
}, 10000)
