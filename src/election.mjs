// Fixed membership. Each entry is a complete snapshot, so a follower can
// catch up in one append. Only an entry from the current term may be committed.
const later = (a, b) => a.term > b.term || (a.term === b.term && a.index > b.index)
const same = (a, b) => a.term === b.term && a.index === b.index && a.id === b.id
const denied = () => Error('Kein bestätigter Master mit Quorum. Bitte den Clusterstatus prüfen.')
export function election({
  store,
  send,
  read,
  stage,
  apply,
  now = Date.now,
  random = Math.random,
  active = () => true,
}) {
  let hard = store.load()
  const { name, members } = hard
  const peers = members.filter((p) => p.name !== name)
  const required = Math.floor(members.length / 2) + 1
  const seen = new Map(),
    transfers = new Set()
  let leader = null,
    deadline,
    acknowledgements = 0,
    confirmed = -Infinity,
    candidate = false,
    polling = false,
    writing = false,
    applying = false,
    applied = null,
    fault = false
  const latest = () => hard.pending ?? hard.commit
  const ready = () => same(hard.commit, applied ?? {}) && !fault
  const owns = (t) => active() && !fault && hard.term === t && leader === name
  const writable = () =>
    owns(hard.term) && ready() && hard.commit.term === hard.term && !hard.pending && now() - confirmed < 5500
  function save(changes) {
    const next = { ...hard, ...changes }
    try {
      store.save(next)
    } catch (e) {
      fault = true
      throw e
    }
    hard = next
  }
  function reset() {
    deadline = now() + 8000 + Math.floor(random() * 5000)
  }
  reset()
  function follow(term, peer = null) {
    if (term > hard.term) save({ term, vote: null })
    confirmed = -Infinity
    acknowledgements = 0
    candidate = false
    leader = peer
    reset()
  }
  function remember(peer) {
    if (hard.lastMaster !== peer || hard.lastTerm !== hard.term)
      save({ lastMaster: peer, lastTerm: hard.term, elected: now() })
  }
  async function install() {
    if (applying || ready()) return
    applying = true
    try {
      while (!ready() && !fault) {
        const entry = hard.commit
        await apply(read(entry.id))
        applied = entry
      }
    } finally {
      applying = false
    }
  }
  function report() {
    return {
      term: hard.term,
      entry: latest(),
      commit: hard.commit,
      applied: ready(),
      leader,
      started: hard.started,
      reachable: [name, ...peers.filter((p) => recent(p.name)).map((p) => p.name)],
    }
  }
  function recent(peer) {
    return now() - (seen.get(peer)?.at ?? -Infinity) < 6000
  }
  async function ask(peer, msg) {
    const at = now()
    try {
      const r = await send(peer, msg)
      if (!active() || fault) return
      if (r.term > hard.term) follow(r.term)
      if (at >= (seen.get(peer.name)?.at ?? -Infinity)) seen.set(peer.name, { ...r, at })
      return r
    } catch {
      return
    }
  }
  // Count each fixed peer at most once in a round. A vote is
  // durable before we reply. Stale candidates cannot displace fresher logs.
  async function receive(from, m) {
    if (!active() || fault || !peers.some((p) => p.name === from)) throw denied()
    if (m.op === 'ping') return report()
    if (!hard.started || !Number.isSafeInteger(m.term) || m.term < hard.term) return report()
    if (m.term > hard.term) follow(m.term)
    if (m.op === 'vote') {
      if ((!hard.vote || hard.vote === from) && !later(latest(), m.entry)) {
        save({ vote: from })
        reset()
        return { ...report(), vote: true }
      }
    }
    if (m.op === 'append' && (!leader || leader === from)) {
      follow(m.term, from)
      remember(from)
      if (m.confirmed >= required && m.confirmed <= members.length) {
        acknowledgements = m.confirmed
        confirmed = now()
      }
      const e = m.entry
      if (!same(e, latest())) {
        if (e.term !== hard.term || !later(e, latest()) || e.index <= hard.commit.index) return report()
        if (e.id !== latest().id && e.id !== hard.commit.id) {
          if (!m.value) return { ...report(), need: true }
          stage(e.id, m.value, [hard.commit.id, latest().id])
        }
        save({ pending: e })
      }
      if (same(e, m.commit) && hard.pending) save({ commit: e, pending: null })
      await install()
      if (m.term === hard.term && leader === from && same(latest(), e)) return { ...report(), ack: true }
    }
    return report()
  }
  async function append(p, msg) {
    let r = await ask(p, msg)
    if (r?.need && owns(msg.term) && same(msg.entry, latest()) && !transfers.has(p.name)) {
      transfers.add(p.name)
      const payload = read(msg.entry.id)
      const transfer = ask(p, { ...msg, value: payload }).finally(() => transfers.delete(p.name))
      let timer
      try {
        r = await Promise.race([
          transfer,
          new Promise((resolve) => {
            timer = setTimeout(resolve, 2400)
          }),
        ])
      } finally {
        clearTimeout(timer)
      }
    }
    return r
  }
  async function round() {
    const term = hard.term,
      entry = latest(),
      commit = hard.commit,
      at = now()
    if (!owns(term)) return false
    // Slow catch-up transfers run independently of the heartbeat deadline.
    const message = { op: 'append', term, entry, commit, confirmed: writable() ? acknowledgements : 0 }
    const responses = await Promise.all(peers.map((p) => append(p, message)))
    if (!owns(term) || !same(entry, latest()) || now() - at >= 5500) return false
    const votes = 1 + responses.filter((r) => r?.term === term && r.ack).length
    if (votes < required) return false
    if (at >= confirmed) acknowledgements = votes
    confirmed = Math.max(confirmed, at)
    if (hard.pending && entry.term === term) {
      save({ commit: entry, pending: null })
      await install()
      if (owns(term)) await round()
    }
    return owns(term) && ready() && same(entry, hard.commit)
  }
  async function campaign() {
    const term = hard.term + 1,
      previous = latest()
    follow(term)
    candidate = true
    save({ vote: name })
    const votes = await Promise.all(peers.map((p) => ask(p, { op: 'vote', term, entry: previous })))
    if (
      !candidate ||
      !active() ||
      fault ||
      term !== hard.term ||
      votes.filter((r) => r?.term === term && r.vote).length + 1 < required
    )
      return
    // Carry forward the most recent accepted snapshot, including a possible
    // majority decision whose commit notification was lost.
    save({ pending: { id: previous.id, index: previous.index + 1, term } })
    leader = name
    candidate = false
    remember(name)
    await round()
  }
  async function tick() {
    if (polling || !active() || fault) return
    polling = true
    try {
      await install()
      if (leader === name) {
        if (!(await round()) && leader === name && now() - confirmed >= 5500 && now() >= deadline)
          follow(hard.term)
        else if (writable()) reset()
        return
      }
      const replies = await Promise.all(peers.map((p) => ask(p, { op: 'ping' })))
      if (!hard.started) {
        if (!replies.some((r) => r?.started) && !replies.every(Boolean)) return
        save({ started: true })
        deadline = now() + (members[0].name === name ? 2200 : 6500 + random() * 4000)
      }
      if (now() >= deadline && active()) {
        leader = null
        if (1 + replies.filter(Boolean).length >= required) await campaign()
      }
    } finally {
      polling = false
    }
  }
  function guard(term, id) {
    if (!writable() || term !== hard.term || id !== hard.commit.id) throw denied()
  }
  async function confirm(term, id) {
    guard(term, id)
    if (!(await round())) throw denied()
    guard(term, id)
  }
  async function change(build) {
    if (writing) throw Error('Eine Clusteränderung läuft bereits.')
    const { term, commit } = hard
    guard(term, commit.id)
    writing = true
    try {
      const value = await build(read(commit.id))
      if (!value) return
      await confirm(term, commit.id)
      guard(term, commit.id)
      const id = stage(null, value, [commit.id])
      save({ pending: { term, index: commit.index + 1, id } })
      if (!(await round())) throw Error('Bestätigung ausstehend. Stand nach der Wahl prüfen.')
    } finally {
      writing = false
    }
  }
  function state() {
    const fresh = leader === name ? writable() : now() - confirmed < 5500
    const master = fresh ? leader : null
    return {
      required,
      acknowledgements: fresh ? acknowledgements : 0,
      count: members.length,
      term: hard.term,
      master,
      candidate,
      started: hard.started,
      writable: writable(),
      lastMaster: hard.lastMaster,
      elected: hard.elected,
      revision: hard.commit.index,
      busy: writing || applying,
      nodes: members.map((p) => {
        const self = p.name === name,
          info = self ? report() : seen.get(p.name),
          online = self || recent(p.name)
        return {
          ...p,
          online,
          seen: self ? now() : (info?.at ?? 0),
          version: info?.version,
          missing: info?.missing,
          reachable: online ? info?.reachable : [],
          current: !!(online && info?.applied && same(info.commit, hard.commit)),
          revision: info?.commit.index,
        }
      }),
    }
  }
  return {
    receive,
    tick,
    install,
    state,
    change,
    confirm,
    writable,
    guard,
    get term() {
      return hard.term
    },
    get id() {
      return hard.commit.id
    },
    get leader() {
      return leader
    },
    get started() {
      return hard.started
    },
  }
}
