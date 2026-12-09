export class SessionStore {
  constructor() {
    this.sessions = new Map()
    this.scores = new Map()
  }

  createSession(gameId, difficulty) {
    const code = this.generateCode()
    const sessionId = code.toLowerCase()
    this.sessions.set(sessionId, {
      code,
      gameId,
      difficulty,
      createdAt: Date.now(),
    })
    this.scores.set(sessionId, [])
    return { code, sessionId }
  }

  generateCode() {
    const games = { 'christmas-song': 'MUSIC', 'word-scramble': 'WORDS' }
    const game = games[this.sessions.size % 2 === 0 ? 'christmas-song' : 'word-scramble'] || 'GAME'
    const suffix = Math.random().toString(36).substring(2, 6).toUpperCase()
    return `${game}-${suffix}`
  }

  joinSession(code, name) {
    const sessionId = code.toLowerCase()
    if (!this.sessions.has(sessionId)) return null
    if (!name?.trim() || name.length > 100) return null
    return { sessionId, code, name, playerId: Math.random().toString(36).substring(7) }
  }

  addScore(sessionId, playerId, name, game, score, maxScore, correct, total) {
    if (!this.scores.has(sessionId)) return false
    this.scores.get(sessionId).push({
      playerId,
      name: name.trim(),
      game,
      score,
      maxScore,
      correct,
      total,
      timestamp: Date.now(),
    })
    return true
  }

  getLeaderboard(sessionId, limit = 50) {
    const scores = this.scores.get(sessionId) || []
    const byPlayer = new Map()
    for (const s of scores) {
      const key = s.name
      if (!byPlayer.has(key)) {
        byPlayer.set(key, { name: s.name, score: 0, plays: 0 })
      }
      const entry = byPlayer.get(key)
      entry.score += s.score
      entry.plays += 1
    }
    return Array.from(byPlayer.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
  }

  getSession(sessionId) {
    return this.sessions.get(sessionId)
  }
}

