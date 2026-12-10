import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import { MULTIPLIER } from './catalog.js'
import { shuffle } from './game.js'

export const ROUNDS = 10
// `max` is the highest number on the field (the field shows 1..max) and the highest possible answer.
// Easy shows the number to find. Medium and hard show a basic sum whose answer is the number to find.
export const LEVELS = {
  easy: { max: 20, seconds: 20, ops: null },
  medium: { max: 50, seconds: 25, ops: ['+', '−'] },
  hard: { max: 100, seconds: 30, ops: ['+', '−', '×', '÷'] },
}
const GAME_TTL_MS = 2 * 60 * 60 * 1000
const MAX_GAMES = 2000
const BASE_POINTS = 10
const MAX_TIME_BONUS = 10
// Like multiplayer rounds: three guesses per number, and each wrong one deducts points (never below a zero score).
export const MAX_ATTEMPTS = 3
const WRONG_TAP_PENALTY = 4
// Network latency allowance for a tap sent just before the timer expires.
const TAP_GRACE_MS = 3000

const int = (min, max) => min + Math.floor(Math.random() * (max - min + 1))
const pick = (list) => list[Math.floor(Math.random() * list.length)]

// Each builder returns a basic sum whose answer is `t`, or null when `t` cannot be made that way.
const SUMS = {
  '+': (t) => {
    if (t < 2) return null
    const a = int(1, t - 1)
    return `${a} + ${t - a}`
  },
  '−': (t) => {
    const b = int(1, 50)
    return `${t + b} − ${b}`
  },
  '×': (t) => {
    const pairs = []
    for (let f = 2; f <= 12; f++) if (t % f === 0 && t / f >= 2 && t / f <= 12) pairs.push(f)
    if (pairs.length === 0) return null
    const f = pick(pairs)
    return `${f} × ${t / f}`
  },
  '÷': (t) => {
    const divisors = []
    for (let d = 2; d <= 9; d++) if (t * d <= 150) divisors.push(d)
    if (divisors.length === 0) return null
    const d = pick(divisors)
    return `${t * d} ÷ ${d}`
  },
}

/** A basic sum that equals `target`; subtraction always works, so a sum can always be built. */
export function makeSum(target, ops) {
  const sums = ops.map((op) => SUMS[op](target)).filter(Boolean)
  return pick(sums)
}

/** The prompt for one round. Only a plain number reveals its own answer; a sum must be solved. */
function makeQuestion(difficulty, target) {
  const { ops } = LEVELS[difficulty]
  return ops ? { kind: 'equation', question: makeSum(target, ops) } : { kind: 'number', question: String(target) }
}

/** Faster finds earn more; harder levels multiply the result. Wrong taps are deducted separately. */
export function pointsFor(difficulty, elapsedSec) {
  const bonus = Math.round(MAX_TIME_BONUS * Math.max(0, 1 - elapsedSec / LEVELS[difficulty].seconds))
  return (BASE_POINTS + bonus) * MULTIPLIER[difficulty]
}

const maxScoreFor = (difficulty) => (BASE_POINTS + MAX_TIME_BONUS) * MULTIPLIER[difficulty] * ROUNDS

const httpError = (status, message) => Object.assign(new Error(message), { status })

/** Ten different numbers to look for, drawn from the level's range. */
function pickTargets(difficulty) {
  const { max } = LEVELS[difficulty]
  return shuffle(Array.from({ length: max }, (_, i) => i + 1)).slice(0, ROUNDS)
}

export class FindNumberStore {
  constructor() {
    this.games = new Map()
  }

  sweep() {
    const now = Date.now()
    for (const [id, g] of this.games) if (g.expires < now) this.games.delete(id)
  }

  build(difficulty) {
    this.sweep()
    if (this.games.size >= MAX_GAMES) throw httpError(503, 'Server busy')
    const rounds = pickTargets(difficulty).map((target) => ({
      target,
      ...makeQuestion(difficulty, target),
      wrong: 0,
      resolved: false,
      startedAt: 0,
    }))
    rounds[0].startedAt = Date.now()
    const id = randomUUID()
    const game = { difficulty, rounds, index: 0, score: 0, correct: 0, expires: Date.now() + GAME_TTL_MS }
    this.games.set(id, game)
    return { id, game }
  }

  create(difficulty) {
    const { id, game } = this.build(difficulty)
    return {
      gameId: id,
      difficulty,
      total: game.rounds.length,
      max: LEVELS[difficulty].max,
      timeLimit: LEVELS[difficulty].seconds,
      maxScore: maxScoreFor(difficulty),
      round: this.publicRound(game),
    }
  }

  /** One game for a whole session. A round carries only its question; the answer stays on the server. Each player scatters the numbers on their own screen. */
  createShared(difficulty) {
    const { id, game } = this.build(difficulty)
    return {
      gameId: id,
      difficulty,
      total: game.rounds.length,
      max: LEVELS[difficulty].max,
      rounds: game.rounds.map(({ kind, question }) => ({ kind, question })),
    }
  }

  publicRound(game) {
    const { kind, question } = game.rounds[game.index]
    return { index: game.index, kind, question }
  }

  get(id) {
    const game = this.games.get(id)
    if (!game || game.expires < Date.now()) throw httpError(404, 'Game not found')
    return game
  }

  round(id, index) {
    const round = this.get(id).rounds[index]
    if (!round) throw httpError(404, 'Round not found')
    return round
  }

  answer(id, index) {
    return String(this.round(id, index).target)
  }

  size(id) {
    return this.get(id).rounds.length
  }

  isCorrect(id, index, guess) {
    return Number(guess) === this.round(id, index).target
  }

  current(id) {
    const game = this.get(id)
    return { game, round: game.rounds[game.index] }
  }

  finishState(game) {
    return { score: game.score, finished: game.index >= game.rounds.length - 1 }
  }

  tap(id, number) {
    const { game, round } = this.current(id)
    if (round.resolved) throw httpError(409, 'Round already finished')
    const elapsedMs = Date.now() - round.startedAt
    if (elapsedMs > LEVELS[game.difficulty].seconds * 1000 + TAP_GRACE_MS) throw httpError(409, 'Time is up')

    if (number !== round.target) {
      round.wrong += 1
      const penalty = Math.min(game.score, WRONG_TAP_PENALTY * MULTIPLIER[game.difficulty])
      game.score -= penalty
      const attemptsLeft = MAX_ATTEMPTS - round.wrong
      if (attemptsLeft > 0) return { correct: false, penalty, attemptsLeft, score: game.score }
      // Out of guesses: the round ends with no points and the answer is shown.
      round.resolved = true
      return { correct: false, penalty, attemptsLeft: 0, target: round.target, correctCount: game.correct, ...this.finishState(game) }
    }
    const points = pointsFor(game.difficulty, elapsedMs / 1000)
    round.resolved = true
    game.score += points
    game.correct += 1
    return { correct: true, points, correctCount: game.correct, ...this.finishState(game) }
  }

  skip(id) {
    const { game, round } = this.current(id)
    if (round.resolved) throw httpError(409, 'Round already finished')
    round.resolved = true
    return { target: round.target, correctCount: game.correct, ...this.finishState(game) }
  }

  next(id) {
    const { game, round } = this.current(id)
    if (!round.resolved) throw httpError(409, 'Finish the current round first')
    if (game.index >= game.rounds.length - 1) throw httpError(409, 'Game finished')
    game.index += 1
    game.rounds[game.index].startedAt = Date.now()
    return { round: this.publicRound(game) }
  }
}

/** API routes for solo Find the Number; scoring and timing are decided here, not in the browser. */
export function createFindNumberRouter(store = new FindNumberStore()) {
  const router = Router()
  const wrap = (fn) => (req, res, next) => {
    try {
      res.json(fn(req))
    } catch (e) {
      next(e)
    }
  }

  router.post('/games', (req, res, next) => {
    try {
      const { difficulty } = req.body ?? {}
      if (!Object.hasOwn(LEVELS, difficulty)) return res.status(400).json({ error: 'Invalid difficulty' })
      res.status(201).json(store.create(difficulty))
    } catch (e) {
      next(e)
    }
  })

  router.post(
    '/games/:id/tap',
    wrap((req) => {
      const { number } = req.body ?? {}
      if (!Number.isInteger(number) || number < 1 || number > 100) throw httpError(400, 'Invalid number')
      return store.tap(req.params.id, number)
    }),
  )
  router.post('/games/:id/skip', wrap((req) => store.skip(req.params.id)))
  router.post('/games/:id/next', wrap((req) => store.next(req.params.id)))

  return router
}
