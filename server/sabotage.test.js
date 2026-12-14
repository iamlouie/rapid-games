import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { AVATAR_IDS } from './avatars.js'
import { MAX_ROUNDS, MIN_PLAYERS, OFFER_SIZE, POWER_UPS, SUMMIT, SabotageStore } from './sabotage.js'
import { QUESTIONS } from './survivor-catalog.js'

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
    const half = store.get(id).roundMs / 2
    expect(store.isSqueezed(id, 'bob', 1)).toBe(true)
    expect(store.canGuess(id, 'bob', 1, half - 1)).toBeNull()
    expect(store.canGuess(id, 'bob', 1, half + 1)).toMatch(/half/)
    expect(store.canGuess(id, 'cy', 1, half + 1)).toBeNull()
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

describe('sabotage rush sessions', () => {
  async function setup(names = ['Ann', 'Bob', 'Cy'], difficulty = 'easy') {
    const server = app(() => 0)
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
      const { answer } = QUESTIONS[difficulty].find((q) => q.question === round.question)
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
