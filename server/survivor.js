import { randomUUID } from 'node:crypto'
import { shuffle } from './game.js'
import { QUESTIONS } from './survivor-catalog.js'

export const MAX_QUESTIONS = 15
export const MIN_PLAYERS = 2
export const MAX_STRIKES = 3
export const LEVELS = {
  easy: { seconds: 20 },
  medium: { seconds: 15 },
  hard: { seconds: 10 },
}
const GAME_TTL_MS = 2 * 60 * 60 * 1000
const MAX_GAMES = 2000

const httpError = (status, message) => Object.assign(new Error(message), { status })

export class SurvivorStore {
  constructor() {
    this.games = new Map()
  }

  sweep() {
    const now = Date.now()
    for (const [id, g] of this.games) if (g.expires < now) this.games.delete(id)
  }

  /** One game for a whole session. Only players present now are in the running; later joiners watch. Answers stay on the server. */
  createShared(difficulty, playerIds) {
    this.sweep()
    if (this.games.size >= MAX_GAMES) throw httpError(503, 'Server busy')
    const picked = shuffle(QUESTIONS[difficulty]).slice(0, MAX_QUESTIONS)
    const rounds = picked.map((q) => ({ ...q, options: shuffle(q.options), settled: false, struck: new Set() }))
    const id = randomUUID()
    this.games.set(id, { difficulty, rounds, active: new Set(playerIds), out: new Map(), strikes: new Map(), expires: Date.now() + GAME_TTL_MS })
    return {
      gameId: id,
      difficulty,
      total: rounds.length,
      players: playerIds.length,
      rounds: rounds.map((r) => ({ question: r.question, category: r.category, choices: r.options })),
    }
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

  size(id) {
    return this.get(id).rounds.length
  }

  answer(id, index) {
    return this.round(id, index).answer
  }

  isCorrect(id, index, guess) {
    return guess === this.round(id, index).answer
  }

  isActive(id, playerId) {
    return this.get(id).active.has(playerId)
  }

  /**
   * Closes a finished round: active players who did not answer correctly get a strike and are out on their third,
   * unless everyone left missed, in which case nobody is penalised. Safe to call more than once for the same round.
   */
  settle(id, index, correctIds) {
    const game = this.get(id)
    const round = this.round(id, index)
    if (round.settled) return
    round.settled = true
    const missed = [...game.active].filter((p) => !correctIds.has(p))
    if (missed.length === game.active.size) return
    for (const p of missed) {
      const strikes = (game.strikes.get(p) ?? 0) + 1
      game.strikes.set(p, strikes)
      round.struck.add(p)
      if (strikes >= MAX_STRIKES) {
        game.active.delete(p)
        game.out.set(p, index)
      }
    }
  }

  isSettled(id, index) {
    return this.round(id, index).settled
  }

  /** Players who took a strike in the given round. */
  struckIn(id, index) {
    return [...this.round(id, index).struck]
  }

  /** Strikes so far for every player who has any; the app turns the ids into public ones. */
  strikes(id) {
    return [...this.get(id).strikes]
  }

  remaining(id) {
    return this.get(id).active.size
  }

  survivors(id) {
    return [...this.get(id).active]
  }

  /** Who is out and in which round; the app turns the ids into public ones. */
  eliminations(id) {
    return [...this.get(id).out]
  }
}
