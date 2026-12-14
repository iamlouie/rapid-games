import { randomUUID } from 'node:crypto'
import { shuffle } from './game.js'
import { QUESTIONS } from './survivor-catalog.js'

export const MAX_ROUNDS = 20
export const MIN_PLAYERS = 2
// Steps a player must climb to reach the top and win.
export const SUMMIT = 10
export const OFFER_SIZE = 3
export const LEVELS = {
  easy: { seconds: 20 },
  medium: { seconds: 15 },
  hard: { seconds: 10 },
}
// A higher weight shows up more often in the three options a round winner is offered; swap is deliberately rare.
export const POWER_UPS = {
  freeze: { weight: 5, target: true },
  stepBack: { weight: 5, target: true },
  steal: { weight: 4, target: true },
  halfTime: { weight: 4, target: true },
  shield: { weight: 4, target: false },
  swap: { weight: 1, target: true },
}
const GAME_TTL_MS = 2 * 60 * 60 * 1000
const MAX_GAMES = 2000

const httpError = (status, message) => Object.assign(new Error(message), { status })

export class SabotageStore {
  constructor({ random = Math.random } = {}) {
    this.games = new Map()
    this.random = random
  }

  sweep() {
    const now = Date.now()
    for (const [id, g] of this.games) if (g.expires < now) this.games.delete(id)
  }

  /** One game for a whole session. Every correct answer is a step up; the answers stay on the server. */
  createShared(difficulty, playerIds) {
    this.sweep()
    if (this.games.size >= MAX_GAMES) throw httpError(503, 'Server busy')
    const picked = shuffle(QUESTIONS[difficulty]).slice(0, MAX_ROUNDS)
    const rounds = picked.map((q) => ({ ...q, options: shuffle(q.options) }))
    const id = randomUUID()
    this.games.set(id, {
      difficulty,
      roundMs: LEVELS[difficulty].seconds * 1000,
      rounds,
      steps: new Map(playerIds.map((p) => [p, 0])),
      shields: new Set(),
      // Per round: who is frozen, who has half the time, who answered correctly first, who was offered what.
      frozen: new Map(),
      squeezed: new Map(),
      first: new Map(),
      offers: new Map(),
      effects: new Map(),
      settled: new Set(),
      expires: Date.now() + GAME_TTL_MS,
    })
    return {
      gameId: id,
      difficulty,
      total: rounds.length,
      players: playerIds.length,
      summit: SUMMIT,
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

  /** The first correct claim of a round is remembered; it earns that player the round's power-up. */
  isCorrect(id, index, guess, playerId) {
    const game = this.get(id)
    const correct = guess === this.round(id, index).answer
    if (correct && !game.first.has(index)) game.first.set(index, playerId)
    return correct
  }

  /** Frozen players sit the round out, so they are neither allowed to answer nor waited for. */
  canPlay(id, playerId, round) {
    return !this.get(id).frozen.get(round)?.has(playerId)
  }

  /** Why a player may not answer right now, or null. A half-time player loses the second half of the round. */
  canGuess(id, playerId, round, elapsedMs = 0) {
    const game = this.get(id)
    if (game.settled.has(round)) return 'Round is over'
    if (!this.canPlay(id, playerId, round)) return 'You are frozen this round'
    if (game.squeezed.get(round)?.has(playerId) && elapsedMs > game.roundMs / 2) return 'Your time was cut in half'
    return null
  }

  isSqueezed(id, playerId, round) {
    return !!this.get(id).squeezed.get(round)?.has(playerId)
  }

  isShielded(id, playerId) {
    return this.get(id).shields.has(playerId)
  }

  stepsOf(id, playerId) {
    return this.get(id).steps.get(playerId) ?? 0
  }

  /** Whoever has reached the top ends the game once the round is over. */
  isDecided(id) {
    return [...this.get(id).steps.values()].some((n) => n >= SUMMIT)
  }

  /**
   * Closes a finished round: everyone who answered correctly climbs one step, and the first of them is offered
   * power-ups unless the game is over or no round is left to use them in. Safe to call more than once.
   */
  settle(id, index, correctIds) {
    const game = this.get(id)
    this.round(id, index)
    if (game.settled.has(index)) return
    game.settled.add(index)
    for (const p of correctIds) game.steps.set(p, (game.steps.get(p) ?? 0) + 1)
    const holder = game.first.get(index)
    if (holder && correctIds.has(holder) && !this.isDecided(id) && index + 1 < game.rounds.length) {
      game.offers.set(index, { holder, options: this.draw(), used: false })
    }
  }

  /** Picks distinct power-ups, favouring the common ones. */
  draw(count = OFFER_SIZE) {
    const pool = Object.keys(POWER_UPS)
    const picked = []
    while (picked.length < count && pool.length > 0) {
      let roll = this.random() * pool.reduce((sum, p) => sum + POWER_UPS[p].weight, 0)
      let at = pool.findIndex((p) => (roll -= POWER_UPS[p].weight) < 0)
      if (at < 0) at = pool.length - 1
      picked.push(pool.splice(at, 1)[0])
    }
    return picked
  }

  offerFor(id, round) {
    return this.get(id).offers.get(round)
  }

  /** The sabotage that applies to the given round, if one was played. */
  effectFor(id, round) {
    return this.get(id).effects.get(round)
  }

  /**
   * Plays the power-up won in `round` against a player (already checked to be in the session). It takes effect in
   * the next round or at once, depending on the power-up. A shield on the target blocks it and is used up.
   */
  use(id, { round, playerId, power, targetId }) {
    const game = this.get(id)
    const offer = game.offers.get(round)
    if (!offer || offer.holder !== playerId) throw httpError(403, 'You have no power-up to play')
    if (offer.used) throw httpError(409, 'You already used your power-up')
    const def = POWER_UPS[power]
    if (!def || !offer.options.includes(power)) throw httpError(400, 'That power-up was not offered')
    if (def.target && (!targetId || targetId === playerId)) throw httpError(400, 'Pick another player')

    offer.used = true
    const next = round + 1
    const effect = { round: next, by: playerId, power, target: def.target ? targetId : undefined, blocked: false, fizzled: false }
    const add = (map, member) => map.set(next, (map.get(next) ?? new Set()).add(member))

    if (power === 'shield') {
      game.shields.add(playerId)
    } else if (game.shields.has(targetId)) {
      game.shields.delete(targetId)
      effect.blocked = true
    } else if (power === 'freeze') {
      add(game.frozen, targetId)
    } else if (power === 'halfTime') {
      add(game.squeezed, targetId)
    } else if (power === 'stepBack') {
      const from = this.stepsOf(id, targetId)
      effect.fizzled = from === 0
      game.steps.set(targetId, Math.max(0, from - 1))
    } else if (power === 'steal') {
      const from = this.stepsOf(id, targetId)
      effect.fizzled = from === 0
      if (from > 0) {
        game.steps.set(targetId, from - 1)
        game.steps.set(playerId, this.stepsOf(id, playerId) + 1)
      }
    } else if (power === 'swap') {
      const mine = this.stepsOf(id, playerId)
      game.steps.set(playerId, this.stepsOf(id, targetId))
      game.steps.set(targetId, mine)
    }
    game.effects.set(next, effect)
    return effect
  }
}
