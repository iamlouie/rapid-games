import { randomUUID } from 'node:crypto'
import { shuffle } from './game.js'
import { BANK, toRound } from './sabotage-catalog.js'

// How many questions of each type a game has; a type never appears twice in a row.
export const QUOTAS = { classic: 7, tf: 4, word: 2, fill: 2, emoji: 2, unscramble: 1, odd: 1, riddle: 1 }
export const MAX_ROUNDS = Object.values(QUOTAS).reduce((sum, n) => sum + n, 0)
export const MIN_PLAYERS = 2
export const OFFER_SIZE = 3

// What makes each level harder. Easy is the plain race; Medium adds bonus questions and a handicap for the leader;
// Hard adds a shrinking clock, a cost for wrong answers, fewer and timed power-ups, and chaos questions.
export const LEVELS = {
  easy: { seconds: 20, summit: 10, offers: 3, wrongPenalty: 0, bonus: false, leaderMs: 0, chaos: false, powerMs: 0, shrinkSeconds: 0, floorSeconds: 0 },
  medium: { seconds: 15, summit: 12, offers: 3, wrongPenalty: 0, bonus: true, leaderMs: 2000, chaos: false, powerMs: 0, shrinkSeconds: 0, floorSeconds: 0 },
  hard: { seconds: 10, summit: 15, offers: 2, wrongPenalty: 1, bonus: true, leaderMs: 2000, chaos: true, powerMs: 10000, shrinkSeconds: 0.5, floorSeconds: 5 },
}
// Question numbers 5, 10, 15 and 20 are worth two steps; chaos questions fall on 4, 9, 14 and 19 so the two never collide.
export const BONUS_ROUNDS = [4, 9, 14, 19]
export const CHAOS_ROUNDS = [3, 8, 13, 18]
export const CHAOS_EVENTS = ['double', 'blackout', 'podium']
// Only this many correct answers climb in a podium round.
export const PODIUM_SIZE = 3
// The leader's clock never drops below this, and a custom deadline gets a little slack for network delay.
export const LEADER_FLOOR_MS = 3000
export const DEADLINE_GRACE_MS = 500

/** Seconds on the clock for a question; Hard shrinks it a little every question, down to a floor. */
export function secondsForRound(difficulty, round) {
  const level = LEVELS[difficulty]
  return level.shrinkSeconds > 0 ? Math.max(level.floorSeconds, level.seconds - level.shrinkSeconds * round) : level.seconds
}
// A higher weight shows up more often in the three options a round winner is offered; swap is deliberately rare.
// New power-ups go at the end so the existing draw order stays the same.
export const POWER_UPS = {
  freeze: { weight: 5, target: true },
  stepBack: { weight: 5, target: true },
  steal: { weight: 4, target: true },
  halfTime: { weight: 4, target: true },
  shield: { weight: 4, target: false },
  swap: { weight: 1, target: true },
  slow: { weight: 4, target: true },
  reflect: { weight: 3, target: false },
}
// A slowed player has to wait this share of the round before they may answer.
export const SLOW_START_SHARE = 0.3
const GAME_TTL_MS = 2 * 60 * 60 * 1000
const MAX_GAMES = 2000

const httpError = (status, message) => Object.assign(new Error(message), { status })

const isBonusRound = (level, round) => level.bonus && BONUS_ROUNDS.includes(round)

/** Draws each type's share of questions and orders them so that no type comes up twice in a row. */
export function pickRounds(difficulty) {
  const picked = Object.entries(QUOTAS).flatMap(([type, count]) => shuffle(BANK[difficulty][type]).slice(0, count))
  const apart = (list) => list.every((q, i) => i === 0 || q.type !== list[i - 1].type)
  for (let attempt = 0; attempt < 500; attempt++) {
    const order = shuffle(picked)
    if (apart(order)) return order.map(toRound)
  }
  // A shuffle that works is overwhelmingly likely; otherwise deal the largest remaining type first.
  const left = Object.fromEntries(Object.keys(QUOTAS).map((type) => [type, picked.filter((q) => q.type === type)]))
  const order = []
  while (order.length < picked.length) {
    const last = order.at(-1)?.type
    const open = Object.entries(left).filter(([type, list]) => list.length > 0 && type !== last)
    const [, list] = (open.length > 0 ? open : Object.entries(left).filter(([, l]) => l.length > 0)).sort((a, b) => b[1].length - a[1].length)[0]
    order.push(list.pop())
  }
  return order.map(toRound)
}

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
    const level = LEVELS[difficulty]
    const rounds = pickRounds(difficulty)
    const id = randomUUID()
    // Chaos events are drawn up front but only shown when their question comes up.
    const chaos = new Map()
    if (level.chaos) {
      const events = shuffle([...CHAOS_EVENTS, ...shuffle(CHAOS_EVENTS)]).slice(0, CHAOS_ROUNDS.length)
      CHAOS_ROUNDS.forEach((round, i) => round < rounds.length && chaos.set(round, events[i]))
    }
    this.games.set(id, {
      difficulty,
      level,
      rounds,
      chaos,
      steps: new Map(playerIds.map((p) => [p, 0])),
      shields: new Set(),
      reflectors: new Set(),
      // Per round: who is frozen, who has half the time, who must wait to answer, who answered first, who was offered what.
      frozen: new Map(),
      squeezed: new Map(),
      delayed: new Map(),
      first: new Map(),
      order: new Map(),
      offers: new Map(),
      effects: new Map(),
      deltas: new Map(),
      settled: new Set(),
      expires: Date.now() + GAME_TTL_MS,
    })
    return {
      gameId: id,
      difficulty,
      total: rounds.length,
      players: playerIds.length,
      summit: level.summit,
      rules: {
        summit: level.summit,
        offers: level.offers,
        wrongPenalty: level.wrongPenalty,
        bonus: level.bonus,
        leaderSeconds: level.leaderMs / 1000,
        chaos: level.chaos,
        powerSeconds: level.powerMs / 1000,
        shrinking: level.shrinkSeconds > 0,
      },
      rounds: rounds.map((r, i) => ({
        type: r.type,
        question: r.question,
        category: r.category,
        display: r.display,
        choices: r.options,
        bonus: isBonusRound(level, i),
      })),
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
    if (correct) {
      if (!game.first.has(index)) game.first.set(index, playerId)
      game.order.set(index, [...(game.order.get(index) ?? []), playerId])
    }
    return correct
  }

  /** Frozen players sit the round out, so they are neither allowed to answer nor waited for. */
  canPlay(id, playerId, round) {
    return !this.get(id).frozen.get(round)?.has(playerId)
  }

  /** The clock for a question, in ms (Hard shrinks it as the game goes on). */
  roundMs(id, round) {
    return secondsForRound(this.get(id).difficulty, round) * 1000
  }

  /**
   * Players in front get a shorter clock. A tie for the lead counts, but not when everyone is level, and nobody leads
   * before anyone has climbed.
   */
  leaders(id) {
    const game = this.get(id)
    if (game.level.leaderMs === 0) return []
    const best = Math.max(0, ...game.steps.values())
    const front = [...game.steps].filter(([, n]) => n === best).map(([p]) => p)
    return best > 0 && front.length < game.steps.size ? front : []
  }

  isHandicapped(id, playerId) {
    return this.leaders(id).includes(playerId)
  }

  /** How long this player has to answer: the full clock, less for the leader, and half of it with Half Time. */
  limitMs(id, playerId, round) {
    const full = this.roundMs(id, round)
    const leader = this.isHandicapped(id, playerId) ? Math.max(LEADER_FLOOR_MS, full - this.get(id).level.leaderMs) : full
    return Math.min(leader, this.isSqueezed(id, playerId, round) ? full / 2 : full)
  }

  /** Why a player may not answer right now, or null. A short clock closes late; a slow start holds the first part back. */
  canGuess(id, playerId, round, elapsedMs = 0) {
    const game = this.get(id)
    if (game.settled.has(round)) return 'Round is over'
    if (!this.canPlay(id, playerId, round)) return 'You are frozen this round'
    const limit = this.limitMs(id, playerId, round)
    if (limit < this.roundMs(id, round) && elapsedMs > limit + DEADLINE_GRACE_MS) return 'Your time is up'
    if (this.isDelayed(id, playerId, round) && elapsedMs < this.slowMs(id, round)) return 'Slow start: your answers unlock shortly'
    return null
  }

  isSqueezed(id, playerId, round) {
    return !!this.get(id).squeezed.get(round)?.has(playerId)
  }

  isDelayed(id, playerId, round) {
    return !!this.get(id).delayed.get(round)?.has(playerId)
  }

  /** How long a slowed player waits at the start of a round. */
  slowMs(id, round) {
    return Math.round(this.roundMs(id, round) * SLOW_START_SHARE)
  }

  isShielded(id, playerId) {
    return this.get(id).shields.has(playerId)
  }

  isReflecting(id, playerId) {
    return this.get(id).reflectors.has(playerId)
  }

  stepsOf(id, playerId) {
    return this.get(id).steps.get(playerId) ?? 0
  }

  summitOf(id) {
    return this.get(id).level.summit
  }

  /** Whether the question is worth two steps. */
  isBonus(id, round) {
    return isBonusRound(this.get(id).level, round)
  }

  /** The chaos event of a question: double, blackout or podium. */
  chaosOf(id, round) {
    return this.get(id).chaos.get(round)
  }

  /** What the player's steps changed by when the round closed (0 until then). */
  deltaFor(id, round, playerId) {
    return this.get(id).deltas.get(round)?.get(playerId) ?? 0
  }

  /** Whoever has reached the top ends the game once the round is over. */
  isDecided(id) {
    const game = this.get(id)
    return [...game.steps.values()].some((n) => n >= game.level.summit)
  }

  /**
   * Closes a finished round: right answers climb (two steps on a bonus question, only the first three on a podium
   * round) and, where the level has a cost for it, wrong answers lose steps. The first correct player is offered
   * power-ups unless the game is over, no round is left, or the question is a blackout. Safe to call more than once.
   */
  settle(id, index, correctIds, wrongIds = new Set()) {
    const game = this.get(id)
    this.round(id, index)
    if (game.settled.has(index)) return
    game.settled.add(index)
    const chaos = game.chaos.get(index)
    const doubled = chaos === 'double' ? 2 : 1
    const gain = (this.isBonus(id, index) ? 2 : 1) * doubled
    const loss = game.level.wrongPenalty * doubled
    const deltas = new Map()
    const climbers = chaos === 'podium' ? (game.order.get(index) ?? []).filter((p) => correctIds.has(p)).slice(0, PODIUM_SIZE) : [...correctIds]
    for (const p of climbers) {
      game.steps.set(p, (game.steps.get(p) ?? 0) + gain)
      deltas.set(p, gain)
    }
    for (const p of wrongIds) {
      const before = game.steps.get(p) ?? 0
      game.steps.set(p, Math.max(0, before - loss))
      deltas.set(p, Math.max(0, before - loss) - before)
    }
    game.deltas.set(index, deltas)
    const holder = game.first.get(index)
    if (holder && correctIds.has(holder) && chaos !== 'blackout' && !this.isDecided(id) && index + 1 < game.rounds.length) {
      const { powerMs, offers } = game.level
      game.offers.set(index, { holder, options: this.draw(offers), used: false, expiresAt: powerMs > 0 ? Date.now() + powerMs : null })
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

  /** An offer can still be played: not used yet, and, where the level times it, not out of time. */
  isOpen(offer) {
    return !!offer && !offer.used && (offer.expiresAt === null || offer.expiresAt === undefined || Date.now() < offer.expiresAt)
  }

  /** The sabotage that applies to the given round, if one was played. */
  effectFor(id, round) {
    return this.get(id).effects.get(round)
  }

  /**
   * Plays the power-up won in `round` against a player (already checked to be in the session). It takes effect in
   * the next round or at once, depending on the power-up. A shield on the target blocks it and is used up; a
   * reflector turns it back on whoever played it, where their own shield can still block it.
   */
  use(id, { round, playerId, power, targetId }) {
    const game = this.get(id)
    const offer = game.offers.get(round)
    if (!offer || offer.holder !== playerId) throw httpError(403, 'You have no power-up to play')
    if (offer.used) throw httpError(409, 'You already used your power-up')
    if (!this.isOpen(offer)) throw httpError(409, 'Your power-up timer ran out')
    const def = POWER_UPS[power]
    if (!def || !offer.options.includes(power)) throw httpError(400, 'That power-up was not offered')
    if (def.target && (!targetId || targetId === playerId)) throw httpError(400, 'Pick another player')

    offer.used = true
    const next = round + 1
    const effect = { round: next, by: playerId, power, target: def.target ? targetId : undefined, blocked: false, fizzled: false, reflected: false }
    const add = (map, member) => map.set(next, (map.get(next) ?? new Set()).add(member))

    if (power === 'shield') {
      game.shields.add(playerId)
    } else if (power === 'reflect') {
      game.reflectors.add(playerId)
    } else {
      // Who is hit, and who gains from a steal or swap.
      let victim = targetId
      let thief = playerId
      if (game.shields.has(victim)) {
        game.shields.delete(victim)
        effect.blocked = true
      } else if (game.reflectors.has(victim)) {
        game.reflectors.delete(victim)
        effect.reflected = true
        victim = playerId
        thief = targetId
        if (game.shields.has(victim)) {
          game.shields.delete(victim)
          effect.blocked = true
        }
      }
      if (!effect.blocked) {
        if (power === 'freeze') {
          add(game.frozen, victim)
        } else if (power === 'halfTime') {
          add(game.squeezed, victim)
        } else if (power === 'slow') {
          add(game.delayed, victim)
        } else if (power === 'stepBack') {
          const from = this.stepsOf(id, victim)
          effect.fizzled = from === 0
          game.steps.set(victim, Math.max(0, from - 1))
        } else if (power === 'steal') {
          const from = this.stepsOf(id, victim)
          effect.fizzled = from === 0
          if (from > 0) {
            game.steps.set(victim, from - 1)
            game.steps.set(thief, this.stepsOf(id, thief) + 1)
          }
        } else if (power === 'swap') {
          const mine = this.stepsOf(id, thief)
          game.steps.set(thief, this.stepsOf(id, victim))
          game.steps.set(victim, mine)
        }
      }
    }
    game.effects.set(next, effect)
    return effect
  }
}
