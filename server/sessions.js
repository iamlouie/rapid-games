import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { pickAvatar } from './avatars.js'

// Seconds each clue stays active; the next clue unlocks automatically when it runs out.
export const ROUND_SECONDS = 30
// Network latency allowance for a guess sent just before the timer expires.
const GUESS_GRACE_MS = 3000
// How long after the first winner others can still claim the same win (calling has stopped by then).
const WIN_WINDOW_MS = 3000
const MAX_CLUES = 3
export const WRONG_PENALTY = 20
export const FREE_TEXT_ATTEMPTS = 3
const DEFAULT_TIMING = { roundSeconds: ROUND_SECONDS, maxClues: MAX_CLUES }
const CODE_PREFIXES = { 'christmas-song': 'MUSIC', 'word-scramble': 'WORDS', 'find-number': 'NUMBER', bingo: 'BINGO', 'survivor-quiz': 'SURVIVOR', 'sabotage-rush': 'RUSH' }
// Points range per clue level. The bands never overlap, so an answer with fewer clues always
// scores higher than any answer after another clip is unlocked, even though the clock restarts.
export const CLUE_BANDS = [
  { max: 100, min: 70 },
  { max: 60, min: 40 },
  { max: 30, min: 10 },
]

const freshGameState = () => ({
  started: false,
  startedAt: null,
  currentRound: 0,
  roundStartedAt: null,
  // When the round first began. Unlike roundStartedAt it is never moved by clue stages, so it measures true response time.
  roundOriginAt: null,
  fastestMs: null,
  clues: 1,
  answerRevealed: null,
  // Games that run until someone wins: whoever claims within a short window of the first winner shares the win.
  winners: [],
  winCloseAt: null,
  sessionEnded: false,
  finished: false,
})

export class SessionStore {
  constructor() {
    this.sessions = new Map()
    this.scores = new Map()
    this.participants = new Map()
    this.gameStates = new Map()
    this.roundAnswers = new Map() // Track answers per session per round
    this.roundResults = new Map() // sessionId -> round -> playerId -> { points, correct }
  }

  createSession(gameId, difficulty) {
    const code = this.generateCode(gameId)
    const sessionId = code.toLowerCase()
    const hostToken = randomUUID()
    this.sessions.set(sessionId, {
      code,
      gameId,
      difficulty,
      hostToken,
      gameInstanceId: null,
      createdAt: Date.now(),
    })
    this.scores.set(sessionId, [])
    this.participants.set(sessionId, new Map())
    this.gameStates.set(sessionId, freshGameState())
    return { code, sessionId, hostToken }
  }

  /** Constant-time check so the host token cannot be probed through timing. */
  isHost(sessionId, token) {
    const expected = this.sessions.get(sessionId)?.hostToken
    if (!expected || typeof token !== 'string') return false
    const a = Buffer.from(expected)
    const b = Buffer.from(token)
    return a.length === b.length && timingSafeEqual(a, b)
  }

  /** Attaches the single server-built game every player in the session plays, with its clock settings. */
  setGame(sessionId, game, timing = DEFAULT_TIMING, isActive = null) {
    const session = this.sessions.get(sessionId)
    session.gameInstanceId = game.gameId
    session.difficulty = game.difficulty
    session.game = game
    session.timing = timing
    // Games with eliminations only wait for, and count, the players still in.
    session.isActive = isActive
  }

  /** Seconds each clue stage lasts and how many stages a round has; games without clues use a single stage. */
  timingOf(sessionId) {
    return this.sessions.get(sessionId)?.timing ?? DEFAULT_TIMING
  }

  /**
   * Length in ms of the stage for a clue level; a game may give early clues less time via `stages`, or give each
   * round its own length via `secondsFor` (the clock of the round being played).
   */
  stageMs(sessionId, clue) {
    const { roundSeconds, stages, secondsFor } = this.timingOf(sessionId)
    if (secondsFor) return secondsFor(this.getGameState(sessionId).currentRound) * 1000
    return (stages?.[clue - 1] ?? roundSeconds) * 1000
  }

  setDifficulty(sessionId, difficulty) {
    this.sessions.get(sessionId).difficulty = difficulty
  }

  getParticipant(sessionId, playerId) {
    return this.participants.get(sessionId)?.get(playerId) ?? null
  }

  /** Public identifier that cannot be used to act as the participant. */
  publicId(sessionId, playerId) {
    return createHash('sha256').update(`${sessionId}:${playerId}`).digest('hex').slice(0, 12)
  }

  /** Codes start with a word for the game, e.g. NUMBER-AB12, and are regenerated if one is already taken. */
  generateCode(gameId) {
    const prefix = CODE_PREFIXES[gameId] ?? 'GAME'
    let code
    do {
      const suffix = Math.random().toString(36).substring(2, 6).toUpperCase().padEnd(4, '0')
      code = `${prefix}-${suffix}`
    } while (this.sessions.has(code.toLowerCase()))
    return code
  }

  joinSession(code, name, avatar) {
    const sessionId = code.toLowerCase()
    if (!this.sessions.has(sessionId)) return null
    if (!name?.trim() || name.length > 100) return null
    const playerId = randomUUID()
    
    // Track participant
    if (!this.participants.has(sessionId)) {
      this.participants.set(sessionId, new Map())
    }
    const members = this.participants.get(sessionId)
    const chosen = pickAvatar(avatar, [...members.values()].map((p) => p.avatar))
    members.set(playerId, {
      playerId,
      name: name.trim(),
      avatar: chosen,
      joinedAt: Date.now(),
    })
    
    return { sessionId, code, name, playerId, avatar: chosen }
  }

  /** Begins (or restarts) the game from round 0 with clean round state. */
  startGame(sessionId) {
    this.gameStates.set(sessionId, { ...freshGameState(), started: true, startedAt: Date.now() })
    this.roundAnswers.delete(sessionId)
    this.roundResults.delete(sessionId)
  }

  getGameState(sessionId) {
    return this.gameStates.get(sessionId) || freshGameState()
  }

  /** The clip starts the round clock; later calls in the same round are ignored. */
  startRound(sessionId) {
    const state = this.getGameState(sessionId)
    if (!state.started || state.finished || state.sessionEnded) return state
    if (state.roundStartedAt === null) state.roundStartedAt = state.roundOriginAt = Date.now()
    return state
  }

  /** Unlocking a longer clip gives players a fresh clock, and the speed bonus restarts for that clue level. */
  unlockClue(sessionId) {
    const state = this.syncClock(sessionId)
    if (!state.started || state.finished || state.answerRevealed || state.clues >= this.timingOf(sessionId).maxClues) return state
    state.clues += 1
    if (state.roundStartedAt !== null) {
      state.roundStartedAt = Date.now()
      state.fastestMs = null
    }
    return state
  }

  allAnswered(sessionId) {
    const { answered, total } = this.getAnswerCount(sessionId)
    return total > 0 && answered >= total
  }

  /**
   * Each clue lasts one stage (the game's stage length). When that time runs out before the last clue, the next clue
   * unlocks on its own and the clock restarts. Evaluated lazily whenever the round is read, so it needs no background timer.
   */
  syncClock(sessionId) {
    const state = this.getGameState(sessionId)
    if (!state.started || state.finished || state.answerRevealed || state.roundStartedAt === null) return state
    if (this.allAnswered(sessionId)) return state
    const { maxClues } = this.timingOf(sessionId)
    while (state.clues < maxClues && Date.now() - state.roundStartedAt >= this.stageMs(sessionId, state.clues)) {
      state.roundStartedAt += this.stageMs(sessionId, state.clues)
      state.clues += 1
      state.fastestMs = null
    }
    return state
  }

  /** True once someone has won and the moment for sharing the win has passed. */
  winWindowClosed(state) {
    return state.winners.length > 0 && Date.now() >= state.winCloseAt
  }

  /** Records a winner of an untilWinner round; the first win starts a short window in which others can share it. */
  recordWin(sessionId, name) {
    const state = this.getGameState(sessionId)
    if (state.winners.length === 0) state.winCloseAt = Date.now() + WIN_WINDOW_MS
    state.winners.push(name)
  }

  isRoundOver(sessionId) {
    const state = this.syncClock(sessionId)
    if (state.answerRevealed || this.winWindowClosed(state)) return true
    if (state.roundStartedAt === null) return false
    if (this.allAnswered(sessionId)) return true
    const { maxClues, untimed } = this.timingOf(sessionId)
    return !untimed && state.clues >= maxClues && Date.now() - state.roundStartedAt >= this.stageMs(sessionId, state.clues)
  }

  /** Free-text rounds allow several tries; multiple-choice rounds (which carry a choices list) allow one. */
  maxAttempts(sessionId) {
    const session = this.sessions.get(sessionId)
    const round = session?.game?.rounds[this.getGameState(sessionId).currentRound]
    return round?.choices ? 1 : FREE_TEXT_ATTEMPTS
  }

  /** Whether a guess may still be accepted from a player for the active round. */
  canGuess(sessionId, playerId) {
    const state = this.syncClock(sessionId)
    if (this.winWindowClosed(state)) return 'Someone already won this round'
    if (!state.started || state.finished || state.sessionEnded || state.answerRevealed) return 'Round is over'
    if (state.roundStartedAt === null) return 'Round has not started'
    const { untimed } = this.timingOf(sessionId)
    if (!untimed && Date.now() - state.roundStartedAt > this.stageMs(sessionId, state.clues) + GUESS_GRACE_MS) return 'Time is up'
    if (this.roundResults.get(sessionId)?.get(state.currentRound)?.get(playerId)?.done) return 'Already answered'
    return null
  }

  /**
   * Correct: the fastest player at the current clue level earns that level's top points; later answers lose points
   * down to the level's minimum at the deadline. Wrong: a fixed penalty, but a score never drops below zero.
   * Must be called once per answer, before recordGuess.
   */
  scoreAnswer(sessionId, playerId, correct) {
    const state = this.getGameState(sessionId)
    if (!correct) return -Math.min(WRONG_PENALTY, this.totalFor(sessionId, playerId))

    const { max, min } = CLUE_BANDS[state.clues - 1]
    // Everyone who wins on the same call earns the same, so speed within that moment gives no edge.
    if (this.timingOf(sessionId).untilWinner) return max
    const elapsed = Math.max(0, Date.now() - state.roundStartedAt)
    if (state.fastestMs === null) state.fastestMs = elapsed
    const span = this.stageMs(sessionId, state.clues) - state.fastestMs
    const lateness = span > 0 ? Math.min(1, Math.max(0, (elapsed - state.fastestMs) / span)) : 1
    return Math.round(max - (max - min) * lateness)
  }

  totalFor(sessionId, playerId) {
    let total = 0
    for (const results of this.roundResults.get(sessionId)?.values() ?? []) total += results.get(playerId)?.points ?? 0
    return total
  }

  /**
   * Adds one guess to the player's round result. The player is done once correct or out of attempts.
   * Returns the round's net points and how many attempts remain.
   */
  recordGuess(sessionId, playerId, name, correct, points) {
    const state = this.getGameState(sessionId)
    const { currentRound } = state
    if (!this.roundResults.has(sessionId)) this.roundResults.set(sessionId, new Map())
    const rounds = this.roundResults.get(sessionId)
    if (!rounds.has(currentRound)) rounds.set(currentRound, new Map())
    const results = rounds.get(currentRound)

    const entry = results.get(playerId) ?? { points: 0, penalty: 0, correct: false, attempts: 0, done: false, answeredMs: null }
    entry.points += points
    if (!correct) entry.penalty += -points
    entry.attempts += 1
    // Response time of the correct answer, kept to rank players who finish on equal points.
    if (correct && !entry.correct && state.roundOriginAt !== null) entry.answeredMs = Date.now() - state.roundOriginAt
    entry.correct = entry.correct || correct
    const attemptsLeft = Math.max(0, this.maxAttempts(sessionId) - entry.attempts)
    entry.done = entry.correct || attemptsLeft === 0
    results.set(playerId, entry)

    if (entry.done) this.recordRoundAnswer(sessionId, playerId, name, true)
    return { roundPoints: entry.points, attemptsLeft }
  }

  /** Per-player points for the active round plus running totals, best first. Equal points are ranked by total response time. */
  getStandings(sessionId) {
    const state = this.getGameState(sessionId)
    const rounds = this.roundResults.get(sessionId) ?? new Map()
    const { maxClues } = this.timingOf(sessionId)
    // A round without a correct answer counts as its full length, so skipping rounds never looks "fast".
    let missedMs = 0
    for (let clue = 1; clue <= maxClues; clue++) missedMs += this.stageMs(sessionId, clue)
    const roundsPlayed = state.currentRound + (state.finished || state.roundStartedAt !== null ? 1 : 0)
    const rows = this.getParticipants(sessionId).map((p) => {
      let total = 0
      let correct = 0
      for (const results of rounds.values()) {
        const r = results.get(p.playerId)
        if (r) {
          total += r.points
          if (r.correct) correct += 1
        }
      }
      let totalMs = 0
      for (let round = 0; round < roundsPlayed; round++) {
        totalMs += rounds.get(round)?.get(p.playerId)?.answeredMs ?? missedMs
      }
      const current = rounds.get(state.currentRound)?.get(p.playerId)
      return {
        id: this.publicId(sessionId, p.playerId),
        name: p.name,
        roundPoints: current?.points ?? 0,
        roundPenalty: current?.penalty ?? 0,
        roundCorrect: current?.correct ?? false,
        answered: current?.done ?? false,
        attempts: current?.attempts ?? 0,
        total,
        totalMs,
        correct,
      }
    })
    return rows.sort((a, b) => b.total - a.total || a.totalMs - b.totalMs || b.roundPoints - a.roundPoints || a.name.localeCompare(b.name))
  }

  /** Snapshot polled by clients; standings are withheld until the round has ended so nobody sees others' results early. */
  getPublicState(sessionId, playerId) {
    const state = this.getGameState(sessionId)
    const session = this.sessions.get(sessionId)
    const { answered, total } = this.getAnswerCount(sessionId)
    const roundOver = this.isRoundOver(sessionId)
    const standings = this.getStandings(sessionId)
    const me = playerId ? standings.find((s) => s.id === this.publicId(sessionId, playerId)) : undefined
    return {
      started: state.started,
      startedAt: state.startedAt,
      currentRound: state.currentRound,
      roundStartedAt: state.roundStartedAt,
      clues: state.clues,
      maxPoints: CLUE_BANDS[state.clues - 1].max,
      minPoints: CLUE_BANDS[state.clues - 1].min,
      answerRevealed: state.answerRevealed,
      winners: state.winners,
      sessionEnded: state.sessionEnded,
      finished: state.finished,
      difficulty: session?.difficulty,
      gameId: session?.gameInstanceId ?? null,
      roundSeconds: this.stageMs(sessionId, state.clues) / 1000,
      maxClues: this.timingOf(sessionId).maxClues,
      serverNow: Date.now(),
      roundOver,
      answered,
      attempted: this.getAttemptedCount(sessionId),
      total,
      maxAttempts: this.maxAttempts(sessionId),
      me: me && {
        id: me.id,
        answered: me.answered,
        attempts: me.attempts,
        roundPoints: me.roundPoints,
        roundPenalty: me.roundPenalty,
        roundCorrect: me.roundCorrect,
        total: me.total,
      },
      standings: roundOver || state.finished ? standings : undefined,
    }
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
    this.getGameState(sessionId).answerRevealed = answer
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
    const isActive = this.sessions.get(sessionId)?.isActive
    const players = [...(this.participants.get(sessionId) || new Map()).keys()].filter((p) => !isActive || isActive(p))
    const answered = players.filter((p) => answers.get(p)?.answered).length
    return { answered, total: players.length }
  }

  /** Players who answered the given round correctly. */
  correctPlayers(sessionId, round) {
    const results = this.roundResults.get(sessionId)?.get(round)
    return new Set([...(results ?? [])].filter(([, r]) => r.correct).map(([playerId]) => playerId))
  }

  /** Players who answered the given round and got it wrong; players who never answered are not included. */
  wrongPlayers(sessionId, round) {
    const results = this.roundResults.get(sessionId)?.get(round)
    return new Set([...(results ?? [])].filter(([, r]) => r.done && !r.correct).map(([playerId]) => playerId))
  }

  /** Players who have submitted at least one guess this round, including those who still have attempts left. */
  getAttemptedCount(sessionId) {
    return this.roundResults.get(sessionId)?.get(this.getGameState(sessionId).currentRound)?.size ?? 0
  }

  resetRoundAnswers(sessionId) {
    this.roundAnswers.delete(sessionId)
  }

  /** Moves to the next round; passing the round count marks the game finished instead of overrunning it. */
  advanceRound(sessionId, totalRounds) {
    if (!this.gameStates.has(sessionId)) this.gameStates.set(sessionId, freshGameState())
    const state = this.gameStates.get(sessionId)
    if (totalRounds && state.currentRound + 1 >= totalRounds) {
      state.finished = true
    } else {
      state.currentRound += 1
    }
    state.answerRevealed = null
    state.winners = []
    state.winCloseAt = null
    state.roundStartedAt = null
    state.roundOriginAt = null
    state.fastestMs = null
    state.clues = 1
    this.resetRoundAnswers(sessionId)
    return state
  }

  endSession(sessionId) {
    if (!this.gameStates.has(sessionId)) this.gameStates.set(sessionId, freshGameState())
    const state = this.gameStates.get(sessionId)
    state.sessionEnded = true
    return state
  }

  getSession(sessionId) {
    return this.sessions.get(sessionId)
  }
}

