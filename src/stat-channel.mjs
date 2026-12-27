// Both cluster modes use the same outbound HTTPS connection and credentials.
export function statsTransport(download, origin, name, token, allowPrivate) {
  function request(json, view, detailed, operation, options) {
    const target = new URL('/cluster/v1/stats', origin)
    target.searchParams.set('node', name)
    if (view) target.searchParams.set('view', view)
    if (detailed) target.searchParams.set('details', '1')
    if (operation) target.searchParams.set('operation', operation)
    return download(target, {
      token,
      json,
      allowPrivate,
      timeout: operation === 'dnssec' ? 42000
        : ['lookup', 'history'].includes(operation) ? 30000
          : operation === 'queries' ? 8000 : 4000,
      limit: 1024 * 1024,
      ...options,
    })
  }
  async function exchange(json, view, detailed, operation) {
    return JSON.parse((await request(json, view, detailed, operation)).data)
  }
  exchange.stream = (signal, onJobs) =>
    request({}, '', false, 'stream', {
      signal,
      consume: async (res) => {
        if (res.headers['content-type'] !== 'application/x-ndjson') {
          res.destroy()
          throw Error('Kein Statistikkanal.')
        }
        res.setEncoding('utf8')
        let buffer = ''
        for await (const chunk of res) {
          buffer += chunk
          let end
          while ((end = buffer.indexOf('\n')) >= 0) {
            if (end > 65536) throw Error('Auftrag zu groß.')
            onJobs(JSON.parse(buffer.slice(0, end)).jobs)
            buffer = buffer.slice(end + 1)
          }
          if (buffer.length > 65536) throw Error('Auftrag zu groß.')
        }
      },
    })
  return exchange
}

// A proxy may buffer a successful response indefinitely. Require regular
// complete frames, and fall back to the existing exchange during reconnects.
export function follow(exchange, run) {
  let stopped = false,
    retry,
    watchdog,
    controller,
    ready = false
  async function connect() {
    controller = new AbortController()
    const signal = controller.signal
    function arm(ms) {
      clearTimeout(watchdog)
      watchdog = setTimeout(() => controller.abort(), ms).unref()
    }
    arm(6000)
    try {
      await exchange.stream(signal, (jobs) => {
        if (signal.aborted || stopped) return
        ready = true
        arm(24000)
        if (jobs?.length) void run(jobs).catch(() => {})
      })
    } catch {
      // A proxy can close or buffer this route. Collect outstanding jobs
      // between attempts, even if the primary still sees the old socket.
    } finally {
      clearTimeout(watchdog)
      ready = false
      if (!stopped) {
        retry = setTimeout(connect, 2500 + Math.random() * 1000).unref()
        try {
          const { jobs } = await exchange({}, '', false, 'poll')
          if (!stopped && jobs?.length) await run(jobs)
        } catch {}
      }
    }
  }
  void connect()
  return {
    exchange,
    ready: () => ready,
    stop() {
      stopped = true
      clearTimeout(retry)
      clearTimeout(watchdog)
      controller.abort()
    },
  }
}
