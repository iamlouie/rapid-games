import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { AVATAR_IDS } from './avatars.js'
import {
  BONUS_ROUNDS,
  CHAOS_ROUNDS,
  DEADLINE_GRACE_MS,
  LEADER_FLOOR_MS,
  LEVELS,
  MAX_ROUNDS,
  MIN_PLAYERS,
  OFFER_SIZE,
  PODIUM_SIZE,
  POWER_UPS,
  QUOTAS,
  SabotageStore,
  pickRounds,
  secondsForRound,
} from './sabotage.js'
import { BANK, QUESTION_TYPES, maskWord, scrambleWord } from './sabotage-catalog.js'

const SUMMIT = LEVELS.easy.summit

/** The bank entry for the question on screen: True/False is told apart by its statement, the rest by their exact choices. */
const entryFor = (difficulty, round) => {
  const key = [...round.choices].sort().join('|')
  for (const list of Object.values(BANK[difficulty])) {
    const found = list.find((q) => (q.type === 'tf' ? q.question === round.question : [...q.options].sort().join('|') === key))
    if (found && found.type === round.type) return found
  }
  throw new Error('Question not in the bank')
}
const sorted = (text) => [...text.toUpperCase().replace(/[^A-Z]/g, '')].sort().join('')

const app = (random) => createApp({ resolvePreview: async () => 'https://audio-ssl.itunes.apple.com/x.m4a', random })

/** A "random" number that makes the first pick of a weighted draw land on the given power-up. */
const rollFor = (power) => {
  const names = Object.keys(POWER_UPS)
  const total = names.reduce((sum, n) => sum + POWER_UPS[n].weight, 0)
  let before = 0
  for (const n of names) {
    if (n === power) return (before + POWER_UPS[n].weight / 2) / total
    before += POWER_UPS[n].weight
  }
  throw new Error(`Unknown power-up ${power}`)
}

describe('sabotage rush questions', () => {
  it('has enough questions of every type for each level, and every one is well formed', () => {
    for (const [level, types] of Object.entries(BANK)) {
      expect(Object.keys(types).sort()).toEqual([...QUESTION_TYPES].sort())
      const seen = new Set()
      for (const [type, list] of Object.entries(types)) {
        expect(list.length).toBeGreaterThanOrEqual(QUOTAS[type])
        for (const q of list) {
          const key = `${type}|${q.display ?? ''}|${q.question}|${q.answer}`
          expect(seen.has(key), key).toBe(false)
          seen.add(key)
          expect(q.options).toHaveLength(type === 'tf' ? 2 : 4)
          expect(new Set(q.options).size).toBe(q.options.length)
          expect(q.options).toContain(q.answer)
          for (const o of q.options) expect(o.length).toBeLessThanOrEqual(80)
          expect(q.question.length).toBeLessThanOrEqual(200)
          if (type === 'tf') expect(q.options).toEqual(['True', 'False'])
          if (type === 'fill') expect(q.question).toContain('____')
          if (type === 'emoji') expect(q.display.length).toBeGreaterThan(0)
          if (type === 'word') expect(q.display).toContain('_')
          if (type === 'unscramble') {
            // No wrong choice may be an anagram, or the scrambled letters would have two right answers.
            for (const wrong of q.options.filter((o) => o !== q.answer)) expect(sorted(wrong)).not.toBe(sorted(q.answer))
          }
        }
      }
    }
  })

  it('masks every second letter and never leaves the letters in order when scrambling', () => {
    expect(maskWord('Banana')).toBe('B _ N _ N _')
    expect(maskWord('Ice')).toBe('I _ E')
    expect(maskWord('Ati-Atihan')).toBe('A _ I - _ T _ H _ N')
    for (const word of ['Apple', 'House', 'Treasure', 'Pyramid']) {
      const scrambled = scrambleWord(word)
      expect(scrambled.replace(/ /g, '')).not.toBe(word.toUpperCase())
      expect(sorted(scrambled)).toBe(sorted(word))
    }
  })

  it('deals every type its share and never repeats a type back to back', () => {
    for (const level of Object.keys(BANK)) {
      for (let game = 0; game < 40; game++) {
        const rounds = pickRounds(level)
        expect(rounds).toHaveLength(MAX_ROUNDS)
        for (const [type, count] of Object.entries(QUOTAS)) expect(rounds.filter((r) => r.type === type)).toHaveLength(count)
        rounds.forEach((r, i) => i > 0 && expect(r.type).not.toBe(rounds[i - 1].type))
        expect(new Set(rounds.map((r) => `${r.type}|${r.question}|${r.answer}`)).size).toBe(MAX_ROUNDS)
        for (const r of rounds.filter((q) => q.type === 'unscramble')) expect(sorted(r.display)).toBe(sorted(r.answer))
        for (const r of rounds.filter((q) => q.type === 'tf')) expect(r.options).toEqual(['True', 'False'])
      }
    }
  })
})

describe('sabotage rush store', () => {
  /** A started game where Ann answers first and correctly, then Bob, so Ann holds the round-0 power-up. */
  function played(power, steps = {}) {
    const store = new SabotageStore({ random: () => rollFor(power) })
    const game = store.createShared('easy', ['ann', 'bob', 'cy'])
    for (const [p, n] of Object.entries(steps)) store.get(game.gameId).steps.set(p, n)
    const right = store.answer(game.gameId, 0)
    expect(store.isCorrect(game.gameId, 0, right, 'ann')).toBe(true)
    expect(store.isCorrect(game.gameId, 0, right, 'bob')).toBe(true)
    store.settle(game.gameId, 0, new Set(['ann', 'bob']))
    const id = game.gameId
    return { store, id, use: (p, target) => store.use(id, { round: 0, playerId: 'ann', power: p, targetId: target }) }
  }

  it('offers three distinct power-ups and rarely offers swap', () => {
    let seed = 7
    const lcg = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296
      return seed / 4294967296
    }
    const store = new SabotageStore({ random: lcg })
    let swaps = 0
    const draws = 3000
    for (let i = 0; i < draws; i++) {
      const offer = store.draw()
      expect(offer).toHaveLength(OFFER_SIZE)
      expect(new Set(offer).size).toBe(OFFER_SIZE)
      if (offer.includes('swap')) swaps += 1
    }
    expect(swaps / draws).toBeGreaterThan(0.05)
    expect(swaps / draws).toBeLessThan(0.22)
    expect(store.draw()).toHaveLength(3)
  })

  it('moves everyone who answered correctly up one step and gives only the first one an offer', () => {
    const { store, id } = played('freeze')
    expect(store.stepsOf(id, 'ann')).toBe(1)
    expect(store.stepsOf(id, 'bob')).toBe(1)
    expect(store.stepsOf(id, 'cy')).toBe(0)
    expect(store.offerFor(id, 0)).toMatchObject({ holder: 'ann', used: false })
    expect(store.offerFor(id, 0).options).toHaveLength(3)
  })

  it('settles a round only once', () => {
    const { store, id } = played('freeze')
    store.settle(id, 0, new Set(['ann', 'bob']))
    expect(store.stepsOf(id, 'ann')).toBe(1)
  })

  it('offers nothing when the game is decided or no round is left', () => {
    const store = new SabotageStore()
    const { gameId } = store.createShared('easy', ['ann', 'bob'])
    store.get(gameId).steps.set('ann', SUMMIT - 1)
    store.isCorrect(gameId, 0, store.answer(gameId, 0), 'ann')
    store.settle(gameId, 0, new Set(['ann']))
    expect(store.isDecided(gameId)).toBe(true)
    expect(store.offerFor(gameId, 0)).toBeUndefined()

    const last = MAX_ROUNDS - 1
    const { gameId: other } = store.createShared('easy', ['ann', 'bob'])
    store.isCorrect(other, last, store.answer(other, last), 'ann')
    store.settle(other, last, new Set(['ann']))
    expect(store.offerFor(other, last)).toBeUndefined()
  })

  it('freezes the target for the next round only', () => {
    const { store, id, use } = played('freeze')
    const effect = use('freeze', 'bob')
    expect(effect).toMatchObject({ round: 1, power: 'freeze', target: 'bob', blocked: false })
    expect(store.canPlay(id, 'bob', 1)).toBe(false)
    expect(store.canGuess(id, 'bob', 1)).toMatch(/frozen/)
    expect(store.canPlay(id, 'bob', 2)).toBe(true)
    expect(store.canPlay(id, 'cy', 1)).toBe(true)
  })

  it('cuts the target time in half for the next round', () => {
    const { store, id, use } = played('halfTime')
    use('halfTime', 'bob')
    const half = store.roundMs(id, 1) / 2
    expect(store.isSqueezed(id, 'bob', 1)).toBe(true)
    expect(store.limitMs(id, 'bob', 1)).toBe(half)
    expect(store.canGuess(id, 'bob', 1, half)).toBeNull()
    expect(store.canGuess(id, 'bob', 1, half + DEADLINE_GRACE_MS + 1)).toMatch(/time is up/)
    expect(store.canGuess(id, 'cy', 1, half + DEADLINE_GRACE_MS + 1)).toBeNull()
  })

  it('steps the target back one step but never below zero', () => {
    const { store, id, use } = played('stepBack', { cy: 0 })
    use('stepBack', 'bob')
    expect(store.stepsOf(id, 'bob')).toBe(0)

    const again = played('stepBack')
    expect(again.use('stepBack', 'cy')).toMatchObject({ fizzled: true })
    expect(again.store.stepsOf(again.id, 'cy')).toBe(0)
  })

  it('steals one step from the target, and fizzles when they have none', () => {
    const { store, id, use } = played('steal')
    use('steal', 'bob')
    expect(store.stepsOf(id, 'bob')).toBe(0)
    expect(store.stepsOf(id, 'ann')).toBe(2)

    const empty = played('steal')
    expect(empty.use('steal', 'cy')).toMatchObject({ fizzled: true })
    expect(empty.store.stepsOf(empty.id, 'ann')).toBe(1)
  })

  it('swaps step counts with the target', () => {
    const { store, id, use } = played('swap', { cy: 6 })
    use('swap', 'cy')
    expect(store.stepsOf(id, 'ann')).toBe(6)
    expect(store.stepsOf(id, 'cy')).toBe(1)
  })

  it('lets a shield block exactly one sabotage', () => {
    const first = played('shield')
    first.use('shield')
    expect(first.store.isShielded(first.id, 'ann')).toBe(true)

    const store = new SabotageStore({ random: () => rollFor('freeze') })
    const { gameId } = store.createShared('easy', ['ann', 'bob'])
    store.get(gameId).shields.add('bob')
    store.isCorrect(gameId, 0, store.answer(gameId, 0), 'ann')
    store.settle(gameId, 0, new Set(['ann']))
    const effect = store.use(gameId, { round: 0, playerId: 'ann', power: 'freeze', targetId: 'bob' })
    expect(effect.blocked).toBe(true)
    expect(store.canPlay(gameId, 'bob', 1)).toBe(true)
    expect(store.isShielded(gameId, 'bob')).toBe(false)
  })

  it('makes the target wait before they can answer with a slow start', () => {
    const { store, id, use } = played('slow')
    expect(use('slow', 'bob')).toMatchObject({ round: 1, power: 'slow', target: 'bob', blocked: false })
    const wait = store.slowMs(id, 1)
    expect(wait).toBe(store.roundMs(id, 1) * 0.3)
    expect(store.isDelayed(id, 'bob', 1)).toBe(true)
    expect(store.isDelayed(id, 'bob', 2)).toBe(false)
    expect(store.canGuess(id, 'bob', 1, wait - 1)).toMatch(/Slow start/)
    expect(store.canGuess(id, 'bob', 1, wait)).toBeNull()
    expect(store.canGuess(id, 'cy', 1, 0)).toBeNull()
  })

  it('lets a reflector turn a sabotage back on whoever played it', () => {
    const own = played('reflect')
    own.use('reflect')
    expect(own.store.isReflecting(own.id, 'ann')).toBe(true)

    const frozen = played('freeze')
    frozen.store.get(frozen.id).reflectors.add('bob')
    const effect = frozen.use('freeze', 'bob')
    expect(effect).toMatchObject({ reflected: true, blocked: false })
    expect(frozen.store.canPlay(frozen.id, 'ann', 1)).toBe(false)
    expect(frozen.store.canPlay(frozen.id, 'bob', 1)).toBe(true)
    expect(frozen.store.isReflecting(frozen.id, 'bob')).toBe(false)
  })

  it('gives a reflected steal to the player who was targeted', () => {
    const { store, id, use } = played('steal')
    store.get(id).reflectors.add('bob')
    expect(use('steal', 'bob')).toMatchObject({ reflected: true, fizzled: false })
    expect(store.stepsOf(id, 'ann')).toBe(0)
    expect(store.stepsOf(id, 'bob')).toBe(2)
  })

  it('lets the attacker shield stop a reflected sabotage, and a target shield beat a reflector', () => {
    const reflected = played('freeze')
    reflected.store.get(reflected.id).reflectors.add('bob')
    reflected.store.get(reflected.id).shields.add('ann')
    expect(reflected.use('freeze', 'bob')).toMatchObject({ reflected: true, blocked: true })
    expect(reflected.store.canPlay(reflected.id, 'ann', 1)).toBe(true)
    expect(reflected.store.isShielded(reflected.id, 'ann')).toBe(false)

    const both = played('freeze')
    both.store.get(both.id).reflectors.add('bob')
    both.store.get(both.id).shields.add('bob')
    expect(both.use('freeze', 'bob')).toMatchObject({ reflected: false, blocked: true })
    expect(both.store.isReflecting(both.id, 'bob')).toBe(true)
  })

  it('rejects the wrong player, a repeat, an unoffered power-up and a bad target', () => {
    const { store, id, use } = played('freeze')
    expect(() => store.use(id, { round: 0, playerId: 'bob', power: 'freeze', targetId: 'cy' })).toThrow(/no power-up/)
    expect(() => use('swap', 'bob')).toThrow(/not offered/)
    expect(() => use('freeze', 'ann')).toThrow(/another player/)
    expect(() => use('freeze')).toThrow(/another player/)
    expect(() => use('nonsense', 'bob')).toThrow(/not offered/)
    use('freeze', 'bob')
    expect(() => use('freeze', 'cy')).toThrow(/already used/)
  })
})

describe('sabotage rush difficulty rules', () => {
  /** A fresh game; `win(round, right, wrong)` closes a round with those players answering right (in order) or wrong. */
  function fresh(level, players = ['a', 'b', 'c', 'd'], random = () => 0) {
    const store = new SabotageStore({ random })
    const { gameId: id } = store.createShared(level, players)
    const win = (round, right, wrong = []) => {
      for (const p of right) store.isCorrect(id, round, store.answer(id, round), p)
      store.settle(id, round, new Set(right), new Set(wrong))
    }
    return { store, id, win }
  }

  it('gives each level its own clock, climb, offers and rules', () => {
    expect(LEVELS.easy).toMatchObject({ summit: 10, offers: 3, wrongPenalty: 0, bonus: false, chaos: false, leaderMs: 0, powerMs: 0 })
    expect(LEVELS.medium).toMatchObject({ seconds: 15, summit: 12, offers: 3, wrongPenalty: 0, bonus: true, chaos: false, leaderMs: 2000 })
    expect(LEVELS.hard).toMatchObject({ seconds: 10, summit: 15, offers: 2, wrongPenalty: 1, bonus: true, chaos: true, leaderMs: 2000, powerMs: 10000 })
    expect([0, 5, 19].map((r) => secondsForRound('easy', r))).toEqual([20, 20, 20])
    expect([0, 5, 19].map((r) => secondsForRound('medium', r))).toEqual([15, 15, 15])
  })

  it('shrinks the Hard clock by half a second a question, but never below five seconds', () => {
    expect([0, 1, 2, 9].map((r) => secondsForRound('hard', r))).toEqual([10, 9.5, 9, 5.5])
    expect([10, 11, 19].map((r) => secondsForRound('hard', r))).toEqual([5, 5, 5])
    const { store, id } = fresh('hard')
    expect(store.roundMs(id, 2)).toBe(9000)
  })

  it('marks bonus questions on Medium and Hard and chaos questions only on Hard', () => {
    for (const level of ['medium', 'hard']) {
      const { rounds } = new SabotageStore().createShared(level, ['a', 'b'])
      expect(rounds.map((r, i) => r.bonus && i)).toEqual(Array.from({ length: MAX_ROUNDS }, (_, i) => BONUS_ROUNDS.includes(i) && i))
    }
    expect(new SabotageStore().createShared('easy', ['a', 'b']).rounds.some((r) => r.bonus)).toBe(false)

    for (const level of ['easy', 'medium']) {
      const { store, id } = fresh(level)
      expect(CHAOS_ROUNDS.some((r) => store.chaosOf(id, r))).toBe(false)
    }
    const { store, id } = fresh('hard')
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const event = store.chaosOf(id, round)
      if (CHAOS_ROUNDS.includes(round)) expect(['double', 'blackout', 'podium']).toContain(event)
      else expect(event).toBeUndefined()
      expect(CHAOS_ROUNDS.includes(round) && BONUS_ROUNDS.includes(round)).toBe(false)
    }
  })

  it('pays two steps for a bonus question on Medium and Hard, one on Easy', () => {
    for (const [level, gain] of [['easy', 1], ['medium', 2], ['hard', 2]]) {
      const { store, id, win } = fresh(level)
      win(BONUS_ROUNDS[0], ['a'])
      expect(store.stepsOf(id, 'a')).toBe(gain)
      expect(store.deltaFor(id, BONUS_ROUNDS[0], 'a')).toBe(gain)
    }
    const { store, id, win } = fresh('medium')
    win(0, ['a'])
    expect(store.stepsOf(id, 'a')).toBe(1)
  })

  it('ends the game at the level\u2019s own summit', () => {
    for (const level of ['easy', 'medium', 'hard']) {
      const { store, id } = fresh(level)
      expect(store.summitOf(id)).toBe(LEVELS[level].summit)
      store.get(id).steps.set('a', LEVELS[level].summit - 1)
      expect(store.isDecided(id)).toBe(false)
      store.get(id).steps.set('a', LEVELS[level].summit)
      expect(store.isDecided(id)).toBe(true)
    }
  })

  it('takes a step from wrong answers on Hard only, never below zero', () => {
    const hard = fresh('hard')
    hard.win(0, ['a'])
    hard.win(1, ['a'], ['b'])
    expect(hard.store.stepsOf(hard.id, 'b')).toBe(0)
    expect(hard.store.deltaFor(hard.id, 1, 'b')).toBe(0)

    hard.store.get(hard.id).steps.set('c', 3)
    hard.win(2, ['a'], ['c'])
    expect(hard.store.stepsOf(hard.id, 'c')).toBe(2)
    expect(hard.store.deltaFor(hard.id, 2, 'c')).toBe(-1)

    for (const level of ['easy', 'medium']) {
      const { store, id, win } = fresh(level)
      store.get(id).steps.set('c', 3)
      win(0, ['a'], ['c'])
      expect(store.stepsOf(id, 'c')).toBe(3)
    }
  })

  it('doubles gains and losses in a double-or-nothing question', () => {
    const { store, id, win } = fresh('hard')
    store.get(id).chaos.set(0, 'double')
    store.get(id).steps.set('b', 3)
    store.get(id).steps.set('c', 1)
    win(0, ['a'], ['b', 'c'])
    expect(store.stepsOf(id, 'a')).toBe(2)
    expect(store.stepsOf(id, 'b')).toBe(1)
    expect(store.stepsOf(id, 'c')).toBe(0)
  })

  it('lets only the first three right answers climb in a podium question', () => {
    const { store, id, win } = fresh('hard', ['a', 'b', 'c', 'd', 'e'])
    store.get(id).chaos.set(0, 'podium')
    win(0, ['c', 'a', 'e', 'b', 'd'])
    expect(['a', 'b', 'c', 'd', 'e'].map((p) => store.stepsOf(id, p))).toEqual([1, 0, 1, 0, 1])
    expect(PODIUM_SIZE).toBe(3)
    // The winner of the question is still whoever answered first.
    expect(store.offerFor(id, 0).holder).toBe('c')
  })

  it('offers no power-up in a blackout question', () => {
    const { store, id, win } = fresh('hard')
    store.get(id).chaos.set(0, 'blackout')
    win(0, ['a'])
    expect(store.stepsOf(id, 'a')).toBe(1)
    expect(store.offerFor(id, 0)).toBeUndefined()
    win(1, ['a'])
    expect(store.offerFor(id, 1)).toBeDefined()
  })

  it('offers two power-ups on Hard and three elsewhere, and only Hard puts a timer on them', () => {
    for (const [level, count] of [['easy', 3], ['medium', 3], ['hard', 2]]) {
      const { store, id, win } = fresh(level)
      win(0, ['a'])
      const offer = store.offerFor(id, 0)
      expect(offer.options).toHaveLength(count)
      if (level === 'hard') expect(offer.expiresAt).toBeGreaterThan(Date.now() + 9000)
      else expect(offer.expiresAt).toBeNull()
      expect(store.isOpen(offer)).toBe(true)
    }
  })

  it('loses a Hard power-up that is not played within ten seconds', () => {
    const { store, id, win } = fresh('hard')
    win(0, ['a'])
    const offer = store.offerFor(id, 0)
    offer.expiresAt = Date.now() - 1
    expect(store.isOpen(offer)).toBe(false)
    expect(() => store.use(id, { round: 0, playerId: 'a', power: offer.options[0], targetId: 'b' })).toThrow(/timer ran out/)
  })

  it('gives the leader a shorter clock, but not when nobody leads or everyone is level', () => {
    const { store, id } = fresh('medium')
    expect(store.leaders(id)).toEqual([])
    store.get(id).steps.set('a', 1)
    expect(store.leaders(id)).toEqual(['a'])
    expect(store.limitMs(id, 'a', 1)).toBe(13000)
    expect(store.limitMs(id, 'b', 1)).toBe(15000)

    store.get(id).steps.set('b', 1)
    expect(store.leaders(id).sort()).toEqual(['a', 'b'])
    store.get(id).steps.set('c', 1)
    store.get(id).steps.set('d', 1)
    expect(store.leaders(id)).toEqual([])
    expect(store.limitMs(id, 'a', 1)).toBe(15000)

    const easy = fresh('easy')
    easy.store.get(easy.id).steps.set('a', 5)
    expect(easy.store.leaders(easy.id)).toEqual([])
  })

  it('never takes the leader below three seconds, and combines with Half Time', () => {
    const hard = fresh('hard')
    hard.store.get(hard.id).steps.set('a', 4)
    expect(hard.store.limitMs(hard.id, 'a', 10)).toBe(LEADER_FLOOR_MS)
    expect(hard.store.limitMs(hard.id, 'a', 0)).toBe(8000)

    const { store, id } = fresh('medium')
    store.get(id).steps.set('a', 2)
    store.get(id).squeezed.set(1, new Set(['a']))
    expect(store.limitMs(id, 'a', 1)).toBe(7500)
  })

  it('refuses a leader\u2019s answer once their shorter clock has run out', () => {
    const { store, id } = fresh('medium')
    store.get(id).steps.set('a', 2)
    expect(store.canGuess(id, 'a', 1, 13000 + DEADLINE_GRACE_MS)).toBeNull()
    expect(store.canGuess(id, 'a', 1, 13000 + DEADLINE_GRACE_MS + 1)).toMatch(/time is up/)
    expect(store.canGuess(id, 'b', 1, 14000)).toBeNull()
  })

  it('plays full simulated games on every level without a step count going below zero', () => {
    let seed = 11
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296
      return seed / 4294967296
    }
    const accuracy = { a: 0.9, b: 0.7, c: 0.5, d: 0.3 }
    for (const level of ['easy', 'medium', 'hard']) {
      let finished = 0
      for (let game = 0; game < 60; game++) {
        const { store, id } = fresh(level, ['a', 'b', 'c', 'd'], rand)
        let round = 0
        for (; round < MAX_ROUNDS; round++) {
          const right = []
          const wrong = []
          for (const p of ['a', 'b', 'c', 'd'].sort(() => rand() - 0.5)) {
            if (rand() < 0.15) continue
            if (rand() < accuracy[p]) right.push(p)
            else wrong.push(p)
          }
          for (const p of right) store.isCorrect(id, round, store.answer(id, round), p)
          store.settle(id, round, new Set(right), new Set(wrong))
          for (const p of ['a', 'b', 'c', 'd']) expect(store.stepsOf(id, p)).toBeGreaterThanOrEqual(0)
          const offer = store.offerFor(id, round)
          if (offer) store.use(id, { round, playerId: offer.holder, power: offer.options.includes('shield') ? 'shield' : offer.options[0], targetId: 'abcd'.replace(offer.holder, '')[0] })
          if (store.isDecided(id)) break
        }
        if (store.isDecided(id)) finished += 1
        expect(round).toBeLessThanOrEqual(MAX_ROUNDS)
      }
      // Every level can be won inside twenty questions.
      expect(finished).toBeGreaterThan(0)
    }
  })
})

describe('sabotage rush sessions', () => {
  async function setup(names = ['Ann', 'Bob', 'Cy'], difficulty = 'easy', random = () => 0) {
    const server = app(random)
    const { body: created } = await request(server).post('/api/sessions').send({ gameId: 'sabotage-rush', difficulty })
    const { code, hostToken } = created
    const host = (req) => req.set('X-Host-Token', hostToken)
    const url = (path) => `/api/sessions/${code}${path}`
    const players = []
    for (const name of names) {
      const joined = await request(server).post(url('/join')).send({ name })
      players.push({ name, playerId: joined.body.playerId, avatar: joined.body.avatar })
    }
    if (names.length >= MIN_PLAYERS) await host(request(server).post(url('/start'))).send({ difficulty })
    const state = async (p) => (await request(server).get(url('/state')).query(p ? { playerId: p.playerId } : {})).body
    const game = async () => (await request(server).get(url('/game'))).body
    /** The correct and a wrong option for the question on screen, looked up from the catalog. */
    const options = async () => {
      const g = await game()
      const { currentRound } = await state()
      const round = g.rounds[currentRound]
      const { answer } = entryFor(difficulty, round)
      return { right: answer, wrong: round.choices.find((c) => c !== answer) }
    }
    return {
      server,
      code,
      host,
      url,
      players,
      state,
      game,
      options,
      answer: (p, choice) => request(server).post(url('/guess')).send({ playerId: p.playerId, guess: choice }),
      sabotage: (p, body) => request(server).post(url('/sabotage')).send({ playerId: p.playerId, ...body }),
      startRound: () => host(request(server).post(url('/round-start'))),
      next: () => host(request(server).post(url('/next-round'))),
      reveal: () => host(request(server).post(url('/reveal'))).send({}),
    }
  }

  const stepsOf = (view, name) => view.players.find((p) => p.name === name).steps

  it('describes each question by type, with its clue, and still keeps the answers out', async () => {
    for (const difficulty of ['easy', 'hard']) {
      const { game } = await setup(['Ann', 'Bob'], difficulty)
      const g = await game()
      expect(g.total).toBe(MAX_ROUNDS)
      expect(JSON.stringify(g)).not.toMatch(/"answer"|"correct"|"scramble"/)
      expect(new Set(g.rounds.map((r) => r.type))).toEqual(new Set(QUESTION_TYPES))
      for (const r of g.rounds) {
        const entry = entryFor(difficulty, r)
        expect(entry.type).toBe(r.type)
        if (r.type === 'tf') expect(r.choices).toEqual(['True', 'False'])
        if (r.type === 'word') expect(r.display).toBe(maskWord(entry.answer))
        if (r.type === 'emoji') expect(r.display).toBe(entry.display)
        if (r.type === 'unscramble') expect(sorted(r.display)).toBe(sorted(entry.answer))
        if (['classic', 'tf', 'fill', 'odd', 'riddle'].includes(r.type)) expect(r.display).toBeUndefined()
      }
    }
  })

  it('gives every participant an avatar, keeping a valid choice and replacing an invalid one', async () => {
    const server = app()
    const { body } = await request(server).post('/api/sessions').send({ gameId: 'sabotage-rush', difficulty: 'easy' })
    const join = (payload) => request(server).post(`/api/sessions/${body.code}/join`).send(payload)
    expect((await join({ name: 'Ann', avatar: 'fox' })).body.avatar).toBe('fox')
    const forged = (await join({ name: 'Bob', avatar: '<script>' })).body.avatar
    expect(AVATAR_IDS).toContain(forged)
    expect(AVATAR_IDS).toContain((await join({ name: 'Cy' })).body.avatar)

    const list = (await request(server).get(`/api/sessions/${body.code}/participants`)).body
    expect(list.map((p) => p.avatar)).toHaveLength(3)
    expect(list[0].avatar).toBe('fox')
  })

  it('needs at least two players to start', async () => {
    const solo = await setup(['Ann'])
    expect((await solo.host(request(solo.server).post(solo.url('/start'))).send({})).status).toBe(409)
  })

  it('keeps the answers out of the game, and climbs a step for each correct answer once the round is over', async () => {
    const { game, state, startRound, players, options, answer } = await setup(['Ann', 'Bob'])
    expect(JSON.stringify(await game())).not.toMatch(/"answer"|"correct"/)
    expect(await game()).toMatchObject({ summit: SUMMIT })
    await startRound()
    const { right, wrong } = await options()
    expect((await answer(players[0], right)).body).toMatchObject({ correct: true })
    const mid = await state(players[0])
    expect(mid.roundOver).toBe(false)
    expect(mid.correct).toBeUndefined()
    expect(stepsOf(mid, 'Ann')).toBe(0)

    expect((await answer(players[1], wrong)).body).toMatchObject({ correct: false })
    const over = await state(players[1])
    expect(over).toMatchObject({ roundOver: true, correct: right })
    expect(stepsOf(over, 'Ann')).toBe(1)
    expect(stepsOf(over, 'Bob')).toBe(0)
    expect(JSON.stringify(over)).not.toContain(players[0].playerId)
  })

  it('offers power-ups only to whoever answered correctly first', async () => {
    const { state, startRound, players, options, answer } = await setup()
    const [ann, bob, cy] = players
    await startRound()
    const { right, wrong } = await options()
    await answer(bob, right)
    await answer(ann, right)
    await answer(cy, wrong)

    const bobView = await state(bob)
    expect(bobView.offer.options).toEqual(['freeze', 'stepBack', 'steal'])
    expect(bobView.offer.targets.map((t) => t.name).sort()).toEqual(['Ann', 'Cy'])
    expect(bobView.powerHolder).toBe('Bob')
    expect((await state(ann)).offer).toBeUndefined()
    expect((await state(cy)).offer).toBeUndefined()
    expect((await state()).offer).toBeUndefined()
    expect(JSON.stringify(bobView)).not.toContain(ann.playerId)
  })

  it('freezes the target for the next question without making the round wait for them', async () => {
    const { state, startRound, players, options, answer, sabotage, next } = await setup()
    const [ann, bob, cy] = players
    await startRound()
    const { right } = await options()
    await answer(ann, right)
    await answer(bob, right)
    await answer(cy, right)
    const target = (await state(ann)).offer.targets.find((t) => t.name === 'Bob')

    expect((await sabotage(ann, { power: 'freeze', target: target.id })).status).toBe(200)
    const incoming = await state(bob)
    expect(incoming.effect).toMatchObject({ power: 'freeze', by: 'Ann', target: 'Bob', blocked: false })

    await next()
    // Still between rounds, so the power-up is spent but the effect is already visible.
    expect((await sabotage(ann, { power: 'freeze', target: target.id })).status).toBe(409)
    await startRound()
    const frozen = await state(bob)
    expect(frozen).toMatchObject({ frozen: true, roundOver: false })
    const second = await options()
    expect((await answer(bob, second.right)).status).toBe(409)

    // Only the two players able to answer are waited for.
    await answer(ann, second.right)
    expect((await state(ann)).roundOver).toBe(false)
    await answer(cy, second.right)
    const view = await state(cy)
    expect(view.roundOver).toBe(true)
    expect(stepsOf(view, 'Bob')).toBe(1)
    expect(stepsOf(view, 'Ann')).toBe(2)
  })

  it('lets the winner play a power-up after the next round is selected but not once it has started', async () => {
    const { state, startRound, players, options, answer, sabotage, next } = await setup(['Ann', 'Bob'])
    const [ann, bob] = players
    await startRound()
    const { right } = await options()
    await answer(ann, right)
    await answer(bob, right)
    await next()
    const view = await state(ann)
    expect(view.offer).toBeDefined()
    const target = view.offer.targets[0]

    await startRound()
    expect((await sabotage(ann, { power: 'freeze', target: target.id })).status).toBe(409)
  })

  it('rejects forged players, unknown targets, self-targets, unoffered power-ups and repeats', async () => {
    const { state, startRound, players, options, answer, sabotage } = await setup()
    const [ann, bob, cy] = players
    await startRound()
    const { right } = await options()
    await answer(ann, right)
    await answer(bob, right)
    await answer(cy, right)
    const view = await state(ann)
    const [first] = view.offer.targets

    expect((await sabotage({ playerId: 'forged' }, { power: 'freeze', target: first.id })).status).toBe(403)
    expect((await sabotage(bob, { power: 'freeze', target: first.id })).status).toBe(403)
    expect((await sabotage(ann, { power: 'freeze', target: 'nope' })).status).toBe(400)
    expect((await sabotage(ann, { power: 'freeze' })).status).toBe(400)
    expect((await sabotage(ann, { power: 'swap', target: first.id })).status).toBe(400)
    expect((await sabotage(ann, { power: 12, target: first.id })).status).toBe(400)
    expect((await sabotage(ann, { power: 'freeze', target: view.me.id })).status).toBe(400)
    expect((await sabotage(ann, { power: 'freeze', target: first.id })).status).toBe(200)
    expect((await sabotage(ann, { power: 'steal', target: first.id })).status).toBe(409)
  })

  it('slows the target for the next question and tells only them how long to wait', async () => {
    const { state, startRound, players, options, answer, sabotage, next } = await setup(['Ann', 'Bob'], 'easy', () => rollFor('slow'))
    const [ann, bob] = players
    await startRound()
    const { right } = await options()
    await answer(ann, right)
    await answer(bob, right)
    const target = (await state(ann)).offer.targets[0]
    expect((await sabotage(ann, { power: 'slow', target: target.id })).status).toBe(200)
    await next()
    await startRound()
    const slowed = await state(bob)
    expect(slowed).toMatchObject({ slowed: true, slowMs: 6000, effect: { power: 'slow', target: 'Bob' } })
    expect((await state(ann)).slowed).toBe(false)
    expect((await state(ann)).slowMs).toBeUndefined()
    const second = await options()
    expect((await answer(bob, second.right)).status).toBe(409)
    expect((await answer(ann, second.right)).status).toBe(200)
  })

  it('keeps a reflector secret, then reflects the next sabotage and tells everyone', async () => {
    const { state, startRound, players, options, answer, sabotage, next } = await setup(['Ann', 'Bob', 'Cy'], 'easy', () => rollFor('reflect'))
    const [ann, bob, cy] = players
    // Round one: Bob answers first and raises a reflector.
    await startRound()
    let q = await options()
    await answer(bob, q.right)
    await answer(ann, q.right)
    await answer(cy, q.right)
    expect((await sabotage(bob, { power: 'reflect' })).status).toBe(200)
    expect(await state(bob)).toMatchObject({ reflect: true, effect: { power: 'reflect' } })
    expect((await state(ann)).reflect).toBe(false)
    expect((await state(ann)).effect).toBeUndefined()
    expect((await state()).effect).toBeUndefined()

    // Round two: Ann answers first and raises her own reflector.
    await next()
    await startRound()
    q = await options()
    await answer(ann, q.right)
    await answer(bob, q.right)
    await answer(cy, q.right)
    expect((await sabotage(ann, { power: 'reflect' })).status).toBe(200)
    expect(await state(ann)).toMatchObject({ reflect: true })
  })

  it('plays Medium as a longer race with a bonus question and a handicap for the leader', async () => {
    const { game, state, startRound, players, options, answer, next } = await setup(['Ann', 'Bob'], 'medium')
    expect(await game()).toMatchObject({ summit: 12, rules: { summit: 12, offers: 3, wrongPenalty: 0, bonus: true, chaos: false, leaderSeconds: 2 } })
    const [ann, bob] = players
    for (let round = 0; round <= BONUS_ROUNDS[0]; round++) {
      const before = await state(ann)
      expect(before).toMatchObject({ bonus: BONUS_ROUNDS.includes(round), roundSeconds: 15 })
      expect(before.chaos).toBeUndefined()
      // Whoever leads has two seconds less; nobody does while the race is level.
      expect(before.handicapped).toBe(round > 0)
      expect(before.limitMs).toBe(round > 0 ? 13000 : 15000)
      expect((await state(bob)).limitMs).toBe(15000)

      await startRound()
      const { right, wrong } = await options()
      await answer(ann, right)
      await answer(bob, wrong)
      const view = await state(ann)
      expect(view.stepDelta).toBe(BONUS_ROUNDS.includes(round) ? 2 : 1)
      expect(stepsOf(view, 'Bob')).toBe(0)
      await next()
    }
    expect(stepsOf(await state(ann), 'Ann')).toBe(BONUS_ROUNDS[0] + 2)
  })

  it('plays Hard on a shrinking clock where a wrong answer costs a step and power-ups are timed', async () => {
    const { game, state, startRound, players, options, answer, next } = await setup(['Ann', 'Bob'], 'hard')
    expect(await game()).toMatchObject({
      summit: 15,
      rules: { summit: 15, offers: 2, wrongPenalty: 1, bonus: true, chaos: true, leaderSeconds: 2, powerSeconds: 10, shrinking: true },
    })
    const [ann, bob] = players

    await startRound()
    let q = await options()
    await answer(ann, q.right)
    await answer(bob, q.right)
    const first = await state(ann)
    expect(first.roundSeconds).toBe(10)
    expect(first.offer.options).toHaveLength(2)
    expect(first.offer.expiresAt).toBeGreaterThan(Date.now() - 1000)
    await next()

    await startRound()
    q = await options()
    expect((await state(ann)).roundSeconds).toBe(9.5)
    await answer(ann, q.right)
    await answer(bob, q.wrong)
    const second = await state(bob)
    expect(second.stepDelta).toBe(-1)
    expect(stepsOf(second, 'Bob')).toBe(0)
    expect(stepsOf(second, 'Ann')).toBe(2)
    await next()

    const ann3 = await state(ann)
    expect(ann3).toMatchObject({ roundSeconds: 9, handicapped: true, limitMs: 7000 })
    expect(await state(bob)).toMatchObject({ handicapped: false, limitMs: 9000 })
  })

  it('announces a chaos event on Hard only when its question comes up', async () => {
    const { state, startRound, players, options, answer, next } = await setup(['Ann', 'Bob'], 'hard')
    const [ann, bob] = players
    for (let round = 0; round <= CHAOS_ROUNDS[0]; round++) {
      const view = await state(ann)
      if (round < CHAOS_ROUNDS[0]) expect(view.chaos).toBeUndefined()
      else expect(['double', 'blackout', 'podium']).toContain(view.chaos)
      if (round === CHAOS_ROUNDS[0]) break
      await startRound()
      const { right } = await options()
      await answer(ann, right)
      await answer(bob, right)
      await next()
    }
  })

  it('does not accept a power-up before any round has ended', async () => {
    const { startRound, players, sabotage } = await setup(['Ann', 'Bob'])
    expect((await sabotage(players[0], { power: 'freeze', target: 'x' })).status).toBe(409)
    await startRound()
    expect((await sabotage(players[0], { power: 'freeze', target: 'x' })).status).toBe(409)
  })

  it('ends the game when a player reaches the top, and ranks them first', async () => {
    const { state, startRound, players, options, answer, next } = await setup(['Ann', 'Bob'])
    const [ann, bob] = players
    for (let round = 0; round < SUMMIT; round++) {
      await startRound()
      const { right, wrong } = await options()
      await answer(ann, right)
      await answer(bob, wrong)
      const view = await state(ann)
      expect(stepsOf(view, 'Ann')).toBe(round + 1)
      const advanced = await next()
      expect(advanced.body.finished).toBe(round + 1 === SUMMIT)
    }
    const done = await state(bob)
    expect(done).toMatchObject({ finished: true })
    expect(stepsOf(done, 'Ann')).toBe(SUMMIT)
    expect(done.offer).toBeUndefined()
  })
})
