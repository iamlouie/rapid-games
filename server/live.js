const TICK_MS = 500
const PING_EVERY_TICKS = 30
const MAX_SUBSCRIBERS = 2000
const MAX_PER_SESSION = 300

/**
 * Server-sent events for sessions. Clients get the current state on connect and again whenever it changes, so
 * joins, starts, answers and round changes show up immediately instead of on the next poll.
 *
 * Changes caused by requests are pushed right away through `notify`. Changes caused only by time (a clue unlocking,
 * a round running out) are caught by a light tick that only runs while someone is connected.
 */
export class LiveHub {
  /**
   * @param {object} deps
   * @param {(sessionId: string, playerId?: string) => object | null} deps.buildState public state, or null if the session is gone
   * @param {(sessionId: string) => unknown[]} deps.buildParticipants public participant list
   */
  constructor({ buildState, buildParticipants }) {
    this.buildState = buildState
    this.buildParticipants = buildParticipants
    this.subscribers = new Map()
    this.count = 0
    this.timer = null
    this.ticks = 0
  }

  /** Returns false when the connection was refused because the server is at capacity. */
  subscribe(sessionId, { playerId, withParticipants = false }, req, res) {
    const group = this.subscribers.get(sessionId) ?? new Set()
    if (this.count >= MAX_SUBSCRIBERS || group.size >= MAX_PER_SESSION) return false

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // Stops reverse proxies from buffering the stream.
      'X-Accel-Buffering': 'no',
    })
    res.write('retry: 2000\n\n')

    const sub = { res, playerId, withParticipants, lastState: null, lastParticipants: null }
    group.add(sub)
    this.subscribers.set(sessionId, group)
    this.count += 1
    this.start()

    req.on('close', () => {
      if (!group.delete(sub)) return
      this.count -= 1
      if (group.size === 0 && this.subscribers.get(sessionId) === group) this.subscribers.delete(sessionId)
      if (this.count === 0) this.stop()
    })

    this.push(sessionId, sub)
    return true
  }

  /** Pushes the latest state to everyone watching a session. */
  notify(sessionId) {
    for (const sub of this.subscribers.get(sessionId) ?? []) this.push(sessionId, sub)
  }

  tick() {
    this.ticks += 1
    const ping = this.ticks % PING_EVERY_TICKS === 0
    for (const [sessionId, group] of this.subscribers) {
      for (const sub of group) {
        this.push(sessionId, sub)
        if (ping) this.write(sub, 'event: ping\ndata: 1\n\n')
      }
    }
  }

  push(sessionId, sub) {
    let state
    try {
      state = this.buildState(sessionId, sub.playerId)
    } catch {
      return
    }
    if (!state) {
      this.write(sub, 'event: gone\ndata: 1\n\n')
      sub.res.end()
      return
    }
    // The server clock changes on every call, so it is left out of the change check.
    const { serverNow, ...stable } = state
    const key = JSON.stringify(stable)
    if (key !== sub.lastState) {
      sub.lastState = key
      this.write(sub, `event: state\ndata: ${JSON.stringify(state)}\n\n`)
    }
    if (sub.withParticipants) {
      const list = JSON.stringify(this.buildParticipants(sessionId))
      if (list !== sub.lastParticipants) {
        sub.lastParticipants = list
        this.write(sub, `event: participants\ndata: ${list}\n\n`)
      }
    }
  }

  write(sub, chunk) {
    if (!sub.res.writableEnded && !sub.res.destroyed) sub.res.write(chunk)
  }

  start() {
    if (this.timer) return
    this.timer = setInterval(() => this.tick(), TICK_MS)
    this.timer.unref()
  }

  stop() {
    clearInterval(this.timer)
    this.timer = null
  }

  close() {
    this.stop()
    for (const group of this.subscribers.values()) for (const sub of group) sub.res.end()
    this.subscribers.clear()
    this.count = 0
  }
}
