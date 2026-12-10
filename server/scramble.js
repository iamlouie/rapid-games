import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import { MULTIPLIER } from './catalog.js'
import { shuffle, maskTitle } from './game.js'

export const ROUNDS = 10
const TIME_LIMITS = { easy: 45, medium: 60, hard: 75 }
const GAME_TTL_MS = 2 * 60 * 60 * 1000
const MAX_GAMES = 2000
const MAX_HINTS = 3
const MAX_TIME_BONUS = 5

// Words are chosen to have no common alternative anagram. Theme is shown as a free clue.
export const WORDS = {
  easy: [
    { word: 'SNOW', theme: 'Winter' },
    { word: 'GIFT', theme: 'Christmas' },
    { word: 'BELLS', theme: 'Christmas' },
    { word: 'TREE', theme: 'Christmas' },
    { word: 'CARD', theme: 'Christmas' },
    { word: 'SLED', theme: 'Winter' },
    { word: 'CAKE', theme: 'Party' },
    { word: 'JOLLY', theme: 'Christmas' },
    { word: 'MERRY', theme: 'Christmas' },
    { word: 'HOLLY', theme: 'Christmas' },
    { word: 'CANDY', theme: 'Treats' },
    { word: 'TEAM', theme: 'Work' },
    { word: 'GAME', theme: 'Fun' },
    { word: 'PARTY', theme: 'Fun' },
    { word: 'SLEIGH', theme: 'Christmas' },
    { word: 'WINTER', theme: 'Winter' },
    { word: 'COOKIE', theme: 'Treats' },
    { word: 'CANDLE', theme: 'Decorations' },
    { word: 'RIBBON', theme: 'Decorations' },
    { word: 'COCOA', theme: 'Treats' },
  ],
  medium: [
    { word: 'REINDEER', theme: 'Christmas' },
    { word: 'SNOWMAN', theme: 'Winter' },
    { word: 'CHIMNEY', theme: 'Christmas' },
    { word: 'STOCKING', theme: 'Christmas' },
    { word: 'LANTERN', theme: 'Decorations' },
    { word: 'WREATH', theme: 'Decorations' },
    { word: 'ORNAMENT', theme: 'Decorations' },
    { word: 'KEYBOARD', theme: 'Tech' },
    { word: 'BROWSER', theme: 'Tech' },
    { word: 'TEAMWORK', theme: 'Work' },
    { word: 'PROJECT', theme: 'Work' },
    { word: 'FESTIVE', theme: 'Christmas' },
    { word: 'SNOWBALL', theme: 'Winter' },
    { word: 'CALENDAR', theme: 'Work' },
    { word: 'FESTIVAL', theme: 'Fun' },
    { word: 'SANDWICH', theme: 'Food' },
    { word: 'SOFTWARE', theme: 'Tech' },
    { word: 'DEADLINE', theme: 'Work' },
    { word: 'FEEDBACK', theme: 'Work' },
    { word: 'SCHEDULE', theme: 'Work' },
  ],
  hard: [
    { word: 'MISTLETOE', theme: 'Christmas' },
    { word: 'GINGERBREAD', theme: 'Treats' },
    { word: 'FIREPLACE', theme: 'Christmas' },
    { word: 'SNOWFLAKES', theme: 'Winter' },
    { word: 'CHRISTMAS', theme: 'Holiday' },
    { word: 'CELEBRATION', theme: 'Fun' },
    { word: 'DECORATIONS', theme: 'Christmas' },
    { word: 'COLLABORATION', theme: 'Work' },
    { word: 'DEVELOPMENT', theme: 'Tech' },
    { word: 'ARCHITECTURE', theme: 'Tech' },
    { word: 'PRODUCTIVITY', theme: 'Work' },
    { word: 'WONDERLAND', theme: 'Winter' },
    { word: 'PEPPERMINT', theme: 'Treats' },
    { word: 'NUTCRACKER', theme: 'Christmas' },
    { word: 'EVERGREEN', theme: 'Christmas' },
    { word: 'CANDLELIGHT', theme: 'Decorations' },
    { word: 'FRIENDSHIP', theme: 'Holiday' },
    { word: 'GENEROSITY', theme: 'Holiday' },
    { word: 'CHOCOLATE', theme: 'Treats' },
    { word: 'PROGRAMMING', theme: 'Tech' },
  ],
}

const ALL_WORDS = Object.values(WORDS).flat()
const sortLetters = (w) => [...w].sort().join('')

/** Scrambles letters, retrying so the result never equals the answer. */
export function scramble(word) {
  for (let i = 0; i < 20; i++) {
    const s = shuffle([...word]).join('')
    if (s !== word) return s
  }
  return [...word].reverse().join('')
}

/** Accepts the answer or any other listed word made from exactly the same letters. */
export function isValidAnswer(word, guess) {
  const g = guess.trim().toUpperCase()
  if (g === word) return true
  const key = sortLetters(word)
  return g.length === word.length && ALL_WORDS.some((w) => w.word === g && sortLetters(w.word) === key)
}

/** Faster, hint-free solves and harder levels earn more points. */
export function pointsFor(difficulty, word, elapsedSec, hints) {
  const limit = TIME_LIMITS[difficulty]
  const bonus = Math.round(MAX_TIME_BONUS * Math.max(0, 1 - elapsedSec / limit))
  return Math.max(1, word.length * 2 + bonus - hints * 3) * MULTIPLIER[difficulty]
}

function maxScoreFor(difficulty, rounds) {
  return rounds.reduce((sum, r) => sum + (r.word.length * 2 + MAX_TIME_BONUS) * MULTIPLIER[difficulty], 0)
}

const httpError = (status, message) => Object.assign(new Error(message), { status })

export class ScrambleStore {
  constructor() {
    this.games = new Map()
  }

  sweep() {
    const now = Date.now()
    for (const [id, g] of this.games) if (g.expires < now) this.games.delete(id)
  }

  publicRound(game) {
    const r = game.rounds[game.index]
    return {
      index: game.index,
      letters: r.letters,
      theme: r.theme,
      hint: this.hintFor(r),
    }
  }

  hintFor(r) {
    return r.word
      .split('')
      .map((c, i) => (i < r.hints ? c : '_'))
      .join(' ')
  }

  create(difficulty) {
    this.sweep()
    if (this.games.size >= MAX_GAMES) throw httpError(503, 'Server busy')

    const rounds = shuffle(WORDS[difficulty])
      .slice(0, ROUNDS)
      .map((w) => ({ ...w, letters: scramble(w.word), hints: 0, resolved: false, startedAt: 0 }))
    rounds[0].startedAt = Date.now()

    const id = randomUUID()
    const game = { difficulty, rounds, index: 0, score: 0, correct: 0, expires: Date.now() + GAME_TTL_MS }
    this.games.set(id, game)
    return {
      gameId: id,
      difficulty,
      total: rounds.length,
      timeLimit: TIME_LIMITS[difficulty],
      maxScore: maxScoreFor(difficulty, rounds),
      round: this.publicRound(game),
    }
  }

  /** Builds one game for a whole session: every round's scrambled letters are public, answers stay on the server. */
  createShared(difficulty) {
    const base = this.create(difficulty)
    const game = this.games.get(base.gameId)
    return {
      gameId: base.gameId,
      difficulty,
      total: base.total,
      rounds: game.rounds.map((r) => ({ letters: r.letters, hint: maskTitle(r.word) })),
    }
  }

  round(id, index) {
    const round = this.get(id).rounds[index]
    if (!round) throw httpError(404, 'Round not found')
    return round
  }

  answer(id, index) {
    return this.round(id, index).word
  }

  theme(id, index) {
    return this.round(id, index).theme
  }

  size(id) {
    return this.get(id).rounds.length
  }

  isCorrect(id, index, guess) {
    return isValidAnswer(this.round(id, index).word, guess)
  }

  get(id) {
    const game = this.games.get(id)
    if (!game || game.expires < Date.now()) throw httpError(404, 'Game not found')
    return game
  }

  current(id) {
    const game = this.get(id)
    return { game, round: game.rounds[game.index] }
  }

  finishState(game) {
    return { score: game.score, finished: game.index >= game.rounds.length - 1 }
  }

  guess(id, guess) {
    const { game, round } = this.current(id)
    if (round.resolved) throw httpError(409, 'Round already finished')
    if (!isValidAnswer(round.word, guess)) return { correct: false }

    const elapsed = (Date.now() - round.startedAt) / 1000
    const points = pointsFor(game.difficulty, round.word, elapsed, round.hints)
    round.resolved = true
    game.score += points
    game.correct += 1
    return { correct: true, word: round.word, points, correctCount: game.correct, ...this.finishState(game) }
  }

  skip(id) {
    const { game, round } = this.current(id)
    if (round.resolved) throw httpError(409, 'Round already finished')
    round.resolved = true
    return { word: round.word, correctCount: game.correct, ...this.finishState(game) }
  }

  hint(id) {
    const { round } = this.current(id)
    if (round.resolved) throw httpError(409, 'Round already finished')
    const max = Math.min(MAX_HINTS, round.word.length - 3)
    if (round.hints < max) round.hints += 1
    return { hint: this.hintFor(round), hintsUsed: round.hints, maxHints: max }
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

/** API routes for Word Scramble; answers stay on the server until a round is resolved. */
export function createScrambleRouter(store = new ScrambleStore()) {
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
      if (!Object.hasOwn(WORDS, difficulty)) return res.status(400).json({ error: 'Invalid difficulty' })
      res.status(201).json(store.create(difficulty))
    } catch (e) {
      next(e)
    }
  })

  router.post(
    '/games/:id/guess',
    wrap((req) => {
      const { guess } = req.body ?? {}
      if (typeof guess !== 'string' || !/^[A-Za-z]{1,20}$/.test(guess.trim())) {
        throw httpError(400, 'Invalid guess')
      }
      return store.guess(req.params.id, guess)
    }),
  )
  router.post('/games/:id/hint', wrap((req) => store.hint(req.params.id)))
  router.post('/games/:id/skip', wrap((req) => store.skip(req.params.id)))
  router.post('/games/:id/next', wrap((req) => store.next(req.params.id)))

  return router
}
