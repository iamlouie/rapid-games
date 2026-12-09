import request from 'supertest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from './app.js'
import { CATALOG } from './catalog.js'
import { isCorrect, maskTitle, scoreFor, shuffle } from './game.js'

const fakeResolver = async (q) => `https://audio-ssl.itunes.apple.com/${encodeURIComponent(q)}.m4a`

async function newGame(app, difficulty = 'medium') {
  const res = await request(app).post('/api/games').send({ difficulty })
  return res
}

describe('game rules', () => {
  it('matches titles and aliases leniently', () => {
    const song = CATALOG.hard[0]
    expect(isCorrect(song, 'adeste fideles')).toBe(true)
    expect(isCorrect(song, '  O come, all ye FAITHFUL ')).toBe(true)
    expect(isCorrect(song, 'jingle bells')).toBe(false)
    expect(isCorrect(song, '')).toBe(false)
  })

  it('scores fewer clues and harder levels higher', () => {
    expect(scoreFor('easy', 1)).toBe(3)
    expect(scoreFor('hard', 1)).toBe(9)
    expect(scoreFor('medium', 3)).toBe(2)
  })

  it('masks titles without leaking letters', () => {
    expect(maskTitle('Last Christmas')).not.toMatch(/[A-Za-z]/)
  })
})

describe('API', () => {
  it('never exposes titles when creating a game', async () => {
    const res = await newGame(createApp({ resolvePreview: fakeResolver }), 'hard')
    expect(res.status).toBe(201)
    const body = JSON.stringify(res.body)
    for (const s of CATALOG.hard) expect(body).not.toContain(s.title)
  })

  it('easy games return 4 choices', async () => {
    const res = await newGame(createApp({ resolvePreview: fakeResolver }), 'easy')
    expect(res.body.rounds.every((r) => r.choices.length === 4)).toBe(true)
  })

  it('rejects invalid difficulty and guesses', async () => {
    const app = createApp({ resolvePreview: fakeResolver })
    expect((await newGame(app, 'nightmare')).status).toBe(400)
    const { gameId } = (await newGame(app)).body
    const url = `/api/games/${gameId}/rounds/0/guess`
    expect((await request(app).post(url).send({ guess: 5, clues: 1 })).status).toBe(400)
    expect((await request(app).post(url).send({ guess: 'x', clues: 9 })).status).toBe(400)
    expect((await request(app).post('/api/games/nope/rounds/0/guess').send({ guess: 'x', clues: 1 })).status).toBe(404)
  })

  it('wrong guesses raise the clue floor and rounds close after giving up', async () => {
    const app = createApp({ resolvePreview: fakeResolver })
    const { gameId } = (await newGame(app, 'easy')).body
    const url = `/api/games/${gameId}/rounds/0`
    const wrong = await request(app).post(`${url}/guess`).send({ guess: 'zzz', clues: 1 })
    expect(wrong.body).toEqual({ correct: false })

    const giveUp = await request(app).post(`${url}/give-up`)
    expect(typeof giveUp.body.title).toBe('string')

    const again = await request(app).post(`${url}/guess`).send({ guess: giveUp.body.title, clues: 1 })
    expect(again.status).toBe(409)

    const win = await request(app)
      .post(`/api/games/${gameId}/rounds/1/guess`)
      .send({ guess: (await request(app).post(`/api/games/${gameId}/rounds/1/give-up`)).body.title, clues: 1 })
    expect(win.status).toBe(409)
  })

  it('awards points with the server-side clue floor', async () => {
    const app = createApp({ resolvePreview: fakeResolver })
    const { gameId } = (await newGame(app, 'easy')).body
    const url = `/api/games/${gameId}/rounds/0/guess`
    await request(app).post(url).send({ guess: 'zzz', clues: 1 })
    // Peek at the answer via a second game is impossible; brute-force the easy catalog instead.
    let result
    for (const s of CATALOG.easy) {
      result = await request(app).post(url).send({ guess: s.title, clues: 1 })
      if (result.body.correct) break
    }
    // One prior wrong guess (plus any wrong brute-force attempts) means at most 2 clues counted.
    expect(result.body.correct).toBe(true)
    expect(result.body.points).toBeLessThanOrEqual(2)
  })
})

describe('multiplayer sessions', () => {
  afterEach(() => vi.restoreAllMocks())

  async function setup(names = ['Ann', 'Bob'], difficulty = 'medium') {
    const app = createApp({ resolvePreview: fakeResolver })
    const { body: created } = await request(app).post('/api/sessions').send({ gameId: 'christmas-song', difficulty: 'easy' })
    const { code, hostToken } = created
    const host = (req) => req.set('X-Host-Token', hostToken)
    const players = []
    for (const name of names) {
      const joined = await request(app).post(`/api/sessions/${code}/join`).send({ name })
      players.push({ name, playerId: joined.body.playerId })
    }
    // A fixed shuffle makes the first round's song predictable for the test.
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const songs = shuffle(CATALOG[difficulty])
    const expected = songs[0]
    await host(request(app).post(`/api/sessions/${code}/start`)).send({ difficulty })
    vi.restoreAllMocks()
    const guess = (p, text) => request(app).post(`/api/sessions/${code}/guess`).send({ playerId: p.playerId, guess: text })
    return { app, code, host, players, expected, songs, guess }
  }

  it('gives everyone the same game and scores a correct participant answer as correct', async () => {
    const { app, code, host, players, expected, guess } = await setup()
    const game = await request(app).get(`/api/sessions/${code}/game`)
    expect(game.body.difficulty).toBe('medium')
    for (const s of CATALOG.medium) expect(JSON.stringify(game.body)).not.toContain(s.title)

    // The clock has not started until the host plays the clip.
    expect((await guess(players[0], expected.title)).status).toBe(409)
    await host(request(app).post(`/api/sessions/${code}/round-start`))

    const right = await guess(players[0], expected.title.toUpperCase())
    expect(right.body).toMatchObject({ correct: true, title: expected.title })
    expect(right.body.points).toBe(100)
    expect((await guess(players[0], expected.title)).status).toBe(409)

    const early = await request(app).get(`/api/sessions/${code}/state`)
    expect(early.body.standings).toBeUndefined()

    // A wrong answer with a zero score deducts nothing.
    // Free text allows three tries; with a zero score nothing is deducted.
    const tries = []
    for (let i = 0; i < 3; i++) tries.push((await guess(players[1], 'definitely not it')).body)
    expect(tries.map((t) => t.attemptsLeft)).toEqual([2, 1, 0])
    expect(tries.every((t) => t.correct === false && t.penalty === 0)).toBe(true)
    expect((await guess(players[1], expected.title)).status).toBe(409)

    // Everyone answered, so the round ends and standings become visible.
    const state = await request(app).get(`/api/sessions/${code}/state`).query({ playerId: players[0].playerId })
    expect(state.body.roundOver).toBe(true)
    expect(state.body.standings.map((s) => [s.name, s.roundPoints, s.total])).toEqual([
      ['Ann', right.body.points, right.body.points],
      ['Bob', 0, 0],
    ])
    expect(state.body.me).toMatchObject({ answered: true, roundCorrect: true })
    expect(JSON.stringify(state.body)).not.toContain(players[0].playerId)
  })

  it('scores by speed (100 for the fastest) and deducts for wrong answers without going below zero', async () => {
    const { app, code, host, players, expected, guess } = await setup(['Ann', 'Bob'])
    const [ann, bob] = players
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const t0 = Date.now()
      const startRound = () => host(request(app).post(`/api/sessions/${code}/round-start`))
      const nextRound = () => host(request(app).post(`/api/sessions/${code}/next-round`))
      const totalOf = async (p) =>
        (await request(app).get(`/api/sessions/${code}/state`).query({ playerId: p.playerId })).body.me.total

      await startRound()
      vi.setSystemTime(t0 + 2000)
      expect((await guess(ann, expected.title)).body.points).toBe(100)
      // Halfway between the fastest answer and the deadline: 100 - 90 * 0.5.
      vi.setSystemTime(t0 + 31000)
      expect((await guess(bob, expected.title)).body.points).toBe(55)
      expect(await totalOf(bob)).toBe(55)

      const wrongRound = async () => {
        await nextRound()
        await startRound()
        return (await guess(bob, 'nope')).body.penalty
      }
      expect(await wrongRound()).toBe(20)
      expect(await totalOf(bob)).toBe(35)
      expect(await wrongRound()).toBe(20)
      expect(await wrongRound()).toBe(15)
      expect(await totalOf(bob)).toBe(0)
      expect(await wrongRound()).toBe(0)
      expect(await totalOf(bob)).toBe(0)
      expect(await totalOf(ann)).toBe(100)
    } finally {
      vi.useRealTimers()
    }
  })

  it('lowers the points for answers given after the host unlocks a longer clip', async () => {
    const { app, code, host, players, expected, guess } = await setup(['Ann', 'Bob', 'Cy'])
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      await host(request(app).post(`/api/sessions/${code}/round-start`))
      expect((await guess(players[0], expected.title)).body.points).toBe(100)

      await host(request(app).post(`/api/sessions/${code}/clue`))
      expect((await request(app).get(`/api/sessions/${code}/state`)).body.clueMultiplier).toBe(0.75)
      expect((await guess(players[1], expected.title)).body.points).toBe(75)

      await host(request(app).post(`/api/sessions/${code}/clue`))
      expect((await guess(players[2], expected.title)).body.points).toBe(50)
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives free-text rounds three guesses that each cost points, and multiple choice only one', async () => {
    const { app, code, host, players, songs, guess } = await setup(['Ann'], 'medium')
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const [ann] = players
      const post = (action) => host(request(app).post(`/api/sessions/${code}/${action}`))
      const stateOf = async () => (await request(app).get(`/api/sessions/${code}/state`).query({ playerId: ann.playerId })).body

      await post('round-start')
      expect((await guess(ann, songs[0].title)).body.points).toBe(100)

      await post('next-round')
      await post('round-start')
      expect((await guess(ann, 'nope')).body).toEqual({ correct: false, penalty: 20, attemptsLeft: 2 })
      expect((await guess(ann, 'nope')).body).toEqual({ correct: false, penalty: 20, attemptsLeft: 1 })
      expect((await stateOf()).me).toMatchObject({ answered: false, attempts: 2, total: 60 })
      // Correct on the last try: 100 earned minus the 40 already lost this round.
      expect((await guess(ann, songs[1].title)).body).toMatchObject({ correct: true, points: 60 })
      expect((await stateOf()).me).toMatchObject({ answered: true, total: 160 })

      await post('next-round')
      await post('round-start')
      for (let i = 0; i < 3; i++) await guess(ann, 'nope')
      expect((await guess(ann, songs[2].title)).status).toBe(409)
      expect((await stateOf()).me.total).toBe(100)
    } finally {
      vi.useRealTimers()
    }

    const easy = await setup(['Bob'], 'easy')
    await easy.host(request(easy.app).post(`/api/sessions/${easy.code}/round-start`))
    expect((await easy.guess(easy.players[0], 'nope')).body.attemptsLeft).toBe(0)
    expect((await easy.guess(easy.players[0], easy.expected.title)).status).toBe(409)
  })

  it('restricts host actions and rejects forged or outside players', async () => {
    const { app, code, players, guess } = await setup(['Ann'])
    const hostOnly = ['start', 'round-start', 'clue', 'next-round', 'end', 'reveal']
    for (const action of hostOnly) {
      expect((await request(app).post(`/api/sessions/${code}/${action}`)).status).toBe(403)
      expect((await request(app).post(`/api/sessions/${code}/${action}`).set('X-Host-Token', 'nope')).status).toBe(403)
    }
    expect((await request(app).post(`/api/sessions/${code}/join`).send({ name: ' game master ' })).status).toBe(400)
    expect((await guess({ playerId: 'forged' }, 'x')).status).toBe(403)
    const list = await request(app).get(`/api/sessions/${code}/participants`)
    expect(list.body[0].playerId).not.toBe(players[0].playerId)
  })

  it('blocks guesses after the host reveals and finishes after the last round', async () => {
    const { app, code, host, players, guess } = await setup(['Ann'])
    await host(request(app).post(`/api/sessions/${code}/round-start`))
    const revealed = await host(request(app).post(`/api/sessions/${code}/reveal`)).send({ answer: 'spoofed' })
    expect(revealed.body.answer).not.toBe('spoofed')
    expect((await guess(players[0], revealed.body.answer)).status).toBe(409)

    const rounds = (await request(app).get(`/api/sessions/${code}/game`)).body.rounds.length
    let last
    for (let i = 0; i < rounds; i++) last = await host(request(app).post(`/api/sessions/${code}/next-round`))
    expect(last.body.finished).toBe(true)
    const state = await request(app).get(`/api/sessions/${code}/state`)
    expect(state.body).toMatchObject({ finished: true, currentRound: rounds - 1 })

    // The host can pick a new difficulty and keep playing in the same session.
    const firstGameId = state.body.gameId
    await host(request(app).post(`/api/sessions/${code}/start`)).send({ difficulty: 'hard' })
    const restarted = await request(app).get(`/api/sessions/${code}/state`)
    expect(restarted.body).toMatchObject({ started: true, finished: false, currentRound: 0, roundStartedAt: null, difficulty: 'hard' })
    expect(restarted.body.gameId).not.toBe(firstGameId)
  })
})
