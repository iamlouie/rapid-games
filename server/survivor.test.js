import request from 'supertest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from './app.js'
import { LEVELS, MAX_QUESTIONS, MAX_STRIKES, MIN_PLAYERS } from './survivor.js'
import { QUESTIONS } from './survivor-catalog.js'

const app = () => createApp({ resolvePreview: async () => 'https://audio-ssl.itunes.apple.com/x.m4a' })

describe('survivor quiz questions', () => {
  it('has enough well-formed questions for every level', () => {
    for (const [level, list] of Object.entries(QUESTIONS)) {
      expect(list.length).toBeGreaterThanOrEqual(MAX_QUESTIONS)
      expect(LEVELS[level].seconds).toBeGreaterThan(0)
      for (const q of list) {
        expect(q.options).toHaveLength(4)
        expect(new Set(q.options).size).toBe(4)
        expect(q.options).toContain(q.answer)
        for (const o of q.options) expect(o.length).toBeLessThanOrEqual(80)
      }
      expect(new Set(list.map((q) => q.question)).size).toBe(list.length)
    }
  })
})

describe('survivor quiz sessions', () => {
  afterEach(() => vi.useRealTimers())

  async function setup(names = ['Ann', 'Bob', 'Cy'], difficulty = 'easy') {
    const server = app()
    const { body: created } = await request(server).post('/api/sessions').send({ gameId: 'survivor-quiz', difficulty })
    const { code, hostToken } = created
    const host = (req) => req.set('X-Host-Token', hostToken)
    const url = (path) => `/api/sessions/${code}${path}`
    const players = []
    for (const name of names) {
      const joined = await request(server).post(url('/join')).send({ name })
      players.push({ name, playerId: joined.body.playerId })
    }
    const start = () => host(request(server).post(url('/start'))).send({ difficulty })
    const started = names.length >= MIN_PLAYERS ? await start() : null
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
      start,
      started,
      state,
      game,
      options,
      answer: (p, choice) => request(server).post(url('/guess')).send({ playerId: p.playerId, guess: choice }),
      startRound: () => host(request(server).post(url('/round-start'))),
      next: () => host(request(server).post(url('/next-round'))),
      reveal: () => host(request(server).post(url('/reveal'))).send({}),
    }
  }

  it('needs at least two players to start', async () => {
    const solo = await setup(['Ann'])
    expect(solo.started).toBeNull()
    const refused = await solo.start()
    expect(refused.status).toBe(409)
    expect(refused.body.error).toMatch(/at least 2/)

    const pair = await setup(['Ann', 'Bob'])
    expect(pair.started.status).toBe(200)
  })

  it('keeps the answers out of the game and the round state until the round is over', async () => {
    const { game, state, startRound, players, options, answer } = await setup(['Ann', 'Bob'])
    expect(JSON.stringify(await game())).not.toMatch(/"answer"|"correct"/)
    await startRound()
    expect((await state(players[0])).correct).toBeUndefined()

    const { right } = await options()
    await answer(players[0], right)
    // One of two has answered, so the round is still running and the answer is still hidden.
    const mid = await state(players[0])
    expect(mid.roundOver).toBe(false)
    expect(mid.correct).toBeUndefined()
    expect(mid.standings).toBeUndefined()
  })

  it('gives a wrong answer a strike, keeps a correct one, and shows the answer once everyone still in has answered', async () => {
    const { state, startRound, players, options, answer } = await setup(['Ann', 'Bob'])
    const [ann, bob] = players
    await startRound()
    const { right, wrong } = await options()
    expect((await answer(ann, right)).body).toMatchObject({ correct: true })
    expect((await answer(bob, wrong)).body).toMatchObject({ correct: false })

    const annView = await state(ann)
    const bobView = await state(bob)
    expect(annView).toMatchObject({ roundOver: true, correct: right, alive: true, maxStrikes: MAX_STRIKES })
    expect(annView.survivors).toHaveLength(2)
    expect(bobView).toMatchObject({ alive: true, out: {}, struck: [bobView.me.id] })
    expect(bobView.strikes).toEqual({ [bobView.me.id]: 1 })
    expect(JSON.stringify(annView)).not.toContain(ann.playerId)
  })

  it('knocks a player out on the third wrong answer and ends the game when one player is left', async () => {
    const { state, startRound, players, options, answer, next } = await setup(['Ann', 'Bob'])
    const [ann, bob] = players
    for (let round = 0; round < MAX_STRIKES; round++) {
      if (round > 0) await next()
      await startRound()
      const { right, wrong } = await options()
      await answer(ann, right)
      await answer(bob, wrong)
      const view = await state(bob)
      expect(view.strikes[view.me.id]).toBe(round + 1)
      expect(view.alive).toBe(round + 1 < MAX_STRIKES)
    }
    const over = await state(bob)
    expect(over.out).toEqual({ [over.me.id]: MAX_STRIKES - 1 })
    expect(over.survivors).toHaveLength(1)

    const advanced = await next()
    expect(advanced.body.finished).toBe(true)
    expect(await state(ann)).toMatchObject({ finished: true, alive: true })

    const late = await answer(bob, 'anything')
    expect(late.status).toBe(409)
    expect(late.body.error).toMatch(/out/)
  })

  it('gives no strikes when everybody misses', async () => {
    const { state, startRound, players, options, answer, next } = await setup(['Ann', 'Bob'])
    await startRound()
    const { wrong } = await options()
    for (const p of players) await answer(p, wrong)
    const view = await state(players[0])
    expect(view).toMatchObject({ roundOver: true, out: {}, strikes: {}, struck: [], alive: true })
    expect(view.survivors).toHaveLength(2)

    const advanced = await next()
    expect(advanced.body).toMatchObject({ currentRound: 1, finished: false })
  })

  it('gives a strike to players who do not answer before time runs out', async () => {
    const { state, startRound, players, options, answer } = await setup(['Ann', 'Bob'])
    const [ann, bob] = players
    vi.useFakeTimers({ toFake: ['Date'] })
    const t0 = Date.now()
    await startRound()
    const { right } = await options()
    await answer(ann, right)
    expect((await state()).roundOver).toBe(false)

    vi.setSystemTime(t0 + LEVELS.easy.seconds * 1000 + 1)
    const over = await state(bob)
    expect(over).toMatchObject({ roundOver: true, alive: true, out: {} })
    expect(over.strikes).toEqual({ [over.me.id]: 1 })
    expect(over.survivors).toHaveLength(2)
    // The timed-out player cannot answer after the round has ended.
    expect((await answer(bob, right)).status).toBe(409)
  })

  it('lets people who join after the start watch but not answer, and does not wait for them', async () => {
    const { server, url, code, startRound, players, options, answer, state } = await setup(['Ann', 'Bob'])
    const joined = await request(server).post(`/api/sessions/${code}/join`).send({ name: 'Late' })
    const late = { playerId: joined.body.playerId }
    await startRound()
    const { right } = await options()

    const blocked = await answer(late, right)
    expect(blocked.status).toBe(409)
    expect((await state(late)).alive).toBe(false)

    // The round ends once the two original players have answered.
    await answer(players[0], right)
    await answer(players[1], right)
    expect((await state()).roundOver).toBe(true)
    expect((await request(server).get(url('/state'))).body.survivors).toHaveLength(2)
  })

  it('rejects forged players and host-only actions from players', async () => {
    const { server, url, startRound, options, answer } = await setup(['Ann', 'Bob'])
    await startRound()
    const { right } = await options()
    expect((await answer({ playerId: 'forged' }, right)).status).toBe(403)
    for (const action of ['round-start', 'next-round', 'reveal']) {
      expect((await request(server).post(url(`/${action}`))).status).toBe(403)
    }
  })

  it('lets the Game Master end a round early, giving a strike to those who have not answered', async () => {
    const { state, startRound, players, options, answer, reveal } = await setup(['Ann', 'Bob'])
    await startRound()
    const { right } = await options()
    await answer(players[0], right)
    await reveal()
    const view = await state(players[1])
    expect(view).toMatchObject({ roundOver: true, alive: true, correct: right, struck: [view.me.id] })
    expect(view.strikes).toEqual({ [view.me.id]: 1 })
  })
})
