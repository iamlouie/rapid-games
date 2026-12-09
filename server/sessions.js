export class SessionStore {
  constructor() {
    this.sessions = new Map()
    this.scores = new Map()
    this.participants = new Map()
    this.gameStates = new Map()
    this.roundAnswers = new Map() // Track answers per session per round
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
    this.participants.set(sessionId, new Map())
    this.gameStates.set(sessionId, { started: false, startedAt: null, currentRound: 0 })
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
    const playerId = Math.random().toString(36).substring(7)
    
    // Track participant
    if (!this.participants.has(sessionId)) {
      this.participants.set(sessionId, new Map())
    }
    this.participants.get(sessionId).set(playerId, {
      playerId,
      name: name.trim(),
      joinedAt: Date.now(),
    })
    
    return { sessionId, code, name, playerId }
  }

  startGame(sessionId) {
    if (!this.gameStates.has(sessionId)) {
      this.gameStates.set(sessionId, { started: false, startedAt: null })
    }
    this.gameStates.get(sessionId).started = true
    this.gameStates.get(sessionId).startedAt = Date.now()
  }

  getGameState(sessionId) {
    return this.gameStates.get(sessionId) || { started: false, startedAt: null }
  }

  getParticipants(sessionId) {
    const participants = this.participants.get(sessionId)
    if (!participants) return []
    return Array.from(participants.values())
      .sort((a, b) => a.joinedAt - b.joinedAt)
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

  revealAnswer(sessionId, answer) {
    if (!this.gameStates.has(sessionId)) {
      this.gameStates.set(sessionId, { started: false, startedAt: null })
    }
    this.gameStates.get(sessionId).answerRevealed = answer
  }

  getRoundLeaderboard(sessionId) {
    // Get scores from current round (most recent scores from each player)
    const scores = this.scores.get(sessionId) || []
    const latestByPlayer = new Map()
    
    for (const s of scores) {
      const key = s.name
      if (!latestByPlayer.has(key) || s.timestamp > latestByPlayer.get(key).timestamp) {
        latestByPlayer.set(key, s)
      }
    }
    
    return Array.from(latestByPlayer.values())
      .sort((a, b) => b.score - a.score)
  }

  recordRoundAnswer(sessionId, playerId, name, answered = true) {
    if (!this.roundAnswers.has(sessionId)) {
      this.roundAnswers.set(sessionId, new Map())
    }
    this.roundAnswers.get(sessionId).set(playerId, {
      playerId,
      name: name.trim(),
      answered,
      answeredAt: Date.now(),
    })
  }

  getRoundAnswers(sessionId) {
    const answers = this.roundAnswers.get(sessionId) || new Map()
    return Array.from(answers.values()).map(a => ({
      playerId: a.playerId,
      name: a.name,
      answered: a.answered,
      answeredAt: a.answeredAt,
    }))
  }

  getAnswerCount(sessionId) {
    const answers = this.roundAnswers.get(sessionId) || new Map()
    const participants = this.participants.get(sessionId) || new Map()
    const answered = Array.from(answers.values()).filter(a => a.answered).length
    const total = participants.size
    return { answered, total }
  }

  resetRoundAnswers(sessionId) {
    this.roundAnswers.delete(sessionId)
  }

  advanceRound(sessionId) {
    if (!this.gameStates.has(sessionId)) {
      this.gameStates.set(sessionId, { started: false, startedAt: null, currentRound: 0 })
    }
    const state = this.gameStates.get(sessionId)
    state.currentRound += 1
    state.answerRevealed = null
    this.resetRoundAnswers(sessionId)
    return state
  }

  endSession(sessionId) {
    if (!this.gameStates.has(sessionId)) {
      this.gameStates.set(sessionId, { started: false, startedAt: null, currentRound: 0 })
    }
    const state = this.gameStates.get(sessionId)
    state.sessionEnded = true
    return state
  }

  getSession(sessionId) {
    return this.sessions.get(sessionId)
  }
}

