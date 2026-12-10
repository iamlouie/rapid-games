import request from 'supertest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from './app.js'
import { CATALOG } from './catalog.js'
import { isCorrect, maskTitle, scoreFor, shuffle } from './game.js'
import { WORDS } from './scramble.js'
import { SessionStore } from './sessions.js'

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

  it('can reveal only the first letter of each word', () => {
    expect(maskTitle('Last Christmas', true)).toBe('L _ _ _   C _ _ _ _ _ _ _ _')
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

  it('medium games return 4 choices drawn from the medium songs, and hard games none', async () => {
    const medium = await newGame(createApp({ resolvePreview: fakeResolver }), 'medium')
    const titles = new Set(CATALOG.medium.map((s) => s.title))
    for (const r of medium.body.rounds) {
      expect(r.choices).toHaveLength(4)
      expect(new Set(r.choices).size).toBe(4)
      for (const c of r.choices) expect(titles.has(c)).toBe(true)
    }
    const hard = await newGame(createApp({ resolvePreview: fakeResolver }), 'hard')
    expect(hard.body.rounds.every((r) => r.choices === undefined)).toBe(true)
  })

  it('always builds 10 rounds, drawing replacements when some previews are unavailable', async () => {
    const failing = new Set(CATALOG.easy.slice(0, 8).map((s) => s.query))
    const resolver = async (q) => {
      if (failing.has(q)) throw new Error('No preview found')
      return fakeResolver(q)
    }
    for (const difficulty of ['easy', 'medium', 'hard']) {
      const res = await newGame(createApp({ resolvePreview: resolver }), difficulty)
      expect(res.body.rounds).toHaveLength(10)
    }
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

  async function setup(names = ['Ann', 'Bob'], difficulty = 'hard') {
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

  it('pushes participants and state changes over the event stream as they happen', async () => {
    const app = createApp({ resolvePreview: fakeResolver })
    const server = app.listen(0)
    const base = `http://127.0.0.1:${server.address().port}`
    const post = (path, body, headers = {}) =>
      fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })
    const controller = new AbortController()
    try {
      const created = await (await post('/api/sessions', { gameId: 'word-scramble', difficulty: 'easy' })).json()
      const { code, hostToken } = created
      const res = await fetch(`${base}/api/sessions/${code}/events?participants=1`, { signal: controller.signal })
      expect(res.headers.get('content-type')).toContain('text/event-stream')

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let received = ''
      // Reads until the stream has delivered `text`, failing fast instead of hanging.
      const until = async (text) => {
        const deadline = Date.now() + 3000
        while (!received.includes(text)) {
          if (Date.now() > deadline) throw new Error(`Timed out waiting for ${text}\n${received}`)
          const { value } = await Promise.race([reader.read(), new Promise((r) => setTimeout(() => r({}), 500))])
          if (value) received += decoder.decode(value, { stream: true })
        }
      }

      await until('event: state')
      await post(`/api/sessions/${code}/join`, { name: 'Ann' })
      await until('"name":"Ann"')

      await post(`/api/sessions/${code}/start`, { difficulty: 'easy' }, { 'X-Host-Token': hostToken })
      await until('"started":true')
    } finally {
      controller.abort()
      server.close()
    }
  })

  it('refuses event streams for unknown sessions', async () => {
    const res = await request(createApp({ resolvePreview: fakeResolver })).get('/api/sessions/NOPE-0000/events')
    expect(res.status).toBe(404)
  })

  it('looks up every Jingle Guess preview in the background when a session is created', async () => {
    const seen = new Set()
    const app = createApp({ resolvePreview: async (q) => (seen.add(q), fakeResolver(q)) })
    await request(app).post('/api/sessions').send({ gameId: 'word-scramble', difficulty: 'easy' })
    expect(seen.size).toBe(0)

    await request(app).post('/api/sessions').send({ gameId: 'christmas-song', difficulty: 'hard' })
    const total = Object.values(CATALOG).flat().length
    for (let i = 0; i < 50 && seen.size < total; i++) await new Promise((r) => setTimeout(r, 20))
    expect(seen.size).toBe(total)
  })

  it('counts a player as having answered after their first guess, even a wrong one', async () => {
    const { app, code, host, players, guess } = await setup(['Ann', 'Bob'])
    await host(request(app).post(`/api/sessions/${code}/round-start`))
    const stateOf = async () => (await request(app).get(`/api/sessions/${code}/state`)).body
    expect(await stateOf()).toMatchObject({ attempted: 0, answered: 0, total: 2 })

    await guess(players[0], 'definitely not it')
    // Still has attempts left, so the round is not finished for Ann, but the Game Master can see she has tried.
    expect(await stateOf()).toMatchObject({ attempted: 1, answered: 0, roundOver: false })

    await guess(players[1], 'also wrong')
    expect(await stateOf()).toMatchObject({ attempted: 2, answered: 0 })
  })

  it('answers an unchanged state poll with 304 and still reports the server clock', async () => {
    const { app, code, host, players } = await setup()
    const url = `/api/sessions/${code}/state`
    const first = await request(app).get(url)
    expect(first.headers.etag).toBeTruthy()

    const unchanged = await request(app).get(url).set('If-None-Match', first.headers.etag)
    expect(unchanged.status).toBe(304)
    expect(Number(unchanged.headers['x-server-time'])).toBeGreaterThan(0)

    await host(request(app).post(`/api/sessions/${code}/round-start`))
    const changed = await request(app).get(url).set('If-None-Match', first.headers.etag)
    expect(changed.status).toBe(200)
    expect(changed.body.roundStartedAt).not.toBeNull()

    // Each player's view is separate, so one player's tag never validates another's response.
    const mine = await request(app).get(url).query({ playerId: players[0].playerId })
    expect(mine.headers.etag).not.toBe(changed.headers.etag)
  })

  it('gives everyone the same game and scores a correct participant answer as correct', async () => {
    const { app, code, host, players, expected, guess } = await setup()
    const game = await request(app).get(`/api/sessions/${code}/game`)
    expect(game.body.difficulty).toBe('hard')
    for (const s of CATALOG.hard) expect(JSON.stringify(game.body)).not.toContain(s.title)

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
      // Halfway between the fastest answer (2s) and the 20s first-clue deadline: 100 - 30 * 0.5.
      vi.setSystemTime(t0 + 11000)
      expect((await guess(bob, expected.title)).body.points).toBe(85)
      expect(await totalOf(bob)).toBe(85)

      const wrongRound = async () => {
        await nextRound()
        await startRound()
        return (await guess(bob, 'nope')).body.penalty
      }
      for (const expectedTotal of [65, 45, 25, 5]) {
        expect(await wrongRound()).toBe(20)
        expect(await totalOf(bob)).toBe(expectedTotal)
      }
      // Only 5 points were left to lose, then nothing.
      expect(await wrongRound()).toBe(5)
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
      const clue2 = (await request(app).get(`/api/sessions/${code}/state`)).body
      expect(clue2).toMatchObject({ maxPoints: 60, minPoints: 40 })
      // Clue 2 only shows the plain pattern (already in the game payload); the letters stay server-side.
      expect(clue2.hint).toBeUndefined()
      // The clock restarted, yet the best clue-2 answer is still below the worst possible clue-1 answer (70).
      expect((await guess(players[1], expected.title)).body.points).toBe(60)

      await host(request(app).post(`/api/sessions/${code}/clue`))
      const clue3 = (await request(app).get(`/api/sessions/${code}/state`)).body
      expect(clue3.hint).toBe(maskTitle(expected.title, true))
      expect((await guess(players[2], expected.title)).body.points).toBe(30)
    } finally {
      vi.useRealTimers()
    }
  })

  it('still rewards speed within clue 2 and clue 3', async () => {
    const { app, code, host, players, expected, guess } = await setup(['Ann', 'Bob', 'Cy'])
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const t0 = Date.now()
      await host(request(app).post(`/api/sessions/${code}/round-start`))
      await host(request(app).post(`/api/sessions/${code}/clue`))

      // Clue 2 band is 60 down to 40; the clock restarted at t0, so lateness is measured from the first answer.
      vi.setSystemTime(t0 + 2000)
      expect((await guess(players[0], expected.title)).body.points).toBe(60)
      vi.setSystemTime(t0 + 16000)
      expect((await guess(players[1], expected.title)).body.points).toBe(50)
      // Just before the 30s stage ends: 60 - 20 * 27/28, rounded.
      vi.setSystemTime(t0 + 29000)
      expect((await guess(players[2], expected.title)).body.points).toBe(41)
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives free-text rounds three guesses that each cost points, and multiple choice only one', async () => {
    const { app, code, host, players, songs, guess } = await setup(['Ann'], 'hard')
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

  it('restarts the round clock each time a longer clip is unlocked', async () => {
    const { app, code, host, players, expected, guess } = await setup(['Ann', 'Bob'])
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const t0 = Date.now()
      const stateOf = async () => (await request(app).get(`/api/sessions/${code}/state`)).body
      // Unlocked before the clip played: the clue level rises (clue 2) but there is no clock to restart yet.
      await host(request(app).post(`/api/sessions/${code}/clue`))
      expect((await stateOf()).roundStartedAt).toBeNull()

      await host(request(app).post(`/api/sessions/${code}/round-start`))
      expect((await stateOf()).roundStartedAt).toBe(t0)

      vi.setSystemTime(t0 + 20000)
      await host(request(app).post(`/api/sessions/${code}/clue`))
      expect((await stateOf()).roundStartedAt).toBe(t0 + 20000)

      // Two seconds into the new clock this is the fastest answer, worth the top of the clue-3 band (30).
      vi.setSystemTime(t0 + 22000)
      expect((await guess(players[0], expected.title)).body.points).toBe(30)
      // The fresh 30s window (plus grace) has passed.
      vi.setSystemTime(t0 + 54000)
      expect((await guess(players[1], expected.title)).status).toBe(409)
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives the first clue 20 seconds and later clues 30, unlocking each automatically and ending the round after the last', async () => {
    const { app, code, host, players, expected, guess } = await setup(['Ann'])
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const t0 = Date.now()
      const stateOf = async () => (await request(app).get(`/api/sessions/${code}/state`)).body
      await host(request(app).post(`/api/sessions/${code}/round-start`))

      vi.setSystemTime(t0 + 19000)
      expect(await stateOf()).toMatchObject({ clues: 1, roundSeconds: 20, roundOver: false })

      vi.setSystemTime(t0 + 20000)
      const stage2 = await stateOf()
      expect(stage2).toMatchObject({ clues: 2, roundSeconds: 30, roundStartedAt: t0 + 20000, roundOver: false })
      expect(stage2.hint).toBeUndefined()

      vi.setSystemTime(t0 + 51000)
      const stage3 = await stateOf()
      expect(stage3).toMatchObject({ clues: 3, roundStartedAt: t0 + 50000, roundOver: false })
      expect(stage3.hint).toBe(maskTitle(expected.title, true))

      vi.setSystemTime(t0 + 80000)
      expect((await stateOf()).roundOver).toBe(true)
      vi.setSystemTime(t0 + 84000)
      expect((await guess(players[0], expected.title)).status).toBe(409)
    } finally {
      vi.useRealTimers()
    }
  })

  it('moves on to the second clue after 20 seconds instead of closing the round', async () => {
    const { app, code, host, players, expected, guess } = await setup(['Ann', 'Bob'])
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const t0 = Date.now()
      await host(request(app).post(`/api/sessions/${code}/round-start`))
      // Past 20s the second clue has unlocked on its own, with a fresh 30s clock.
      vi.setSystemTime(t0 + 25000)
      expect((await guess(players[0], expected.title)).body.correct).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives medium sessions multiple choice with a single guess', async () => {
    const { app, code, host, players, songs, guess } = await setup(['Ann'], 'medium')
    const game = (await request(app).get(`/api/sessions/${code}/game`)).body
    expect(game.rounds.every((r) => r.choices.length === 4)).toBe(true)
    await host(request(app).post(`/api/sessions/${code}/round-start`))
    expect((await guess(players[0], 'nope')).body).toMatchObject({ correct: false, attemptsLeft: 0 })
    expect((await guess(players[0], songs[0].title)).status).toBe(409)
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

describe('Word Scramble sessions', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shares one game, hides the theme and first letter until their clues unlock, and scores by speed', async () => {
    const app = createApp({ resolvePreview: fakeResolver })
    const { body: created } = await request(app).post('/api/sessions').send({ gameId: 'word-scramble', difficulty: 'easy' })
    const { code, hostToken } = created
    const host = (req) => req.set('X-Host-Token', hostToken)
    const ann = (await request(app).post(`/api/sessions/${code}/join`).send({ name: 'Ann' })).body
    const bob = (await request(app).post(`/api/sessions/${code}/join`).send({ name: 'Bob' })).body

    vi.spyOn(Math, 'random').mockReturnValue(0)
    const answer = shuffle(WORDS.easy)[0].word
    await host(request(app).post(`/api/sessions/${code}/start`)).send({ difficulty: 'easy' })
    vi.restoreAllMocks()

    const game = (await request(app).get(`/api/sessions/${code}/game`)).body
    expect(game.rounds[0].letters).toHaveLength(answer.length)
    expect(JSON.stringify(game)).not.toContain(answer)
    expect(JSON.stringify(game)).not.toContain('theme')

    const guess = (p, text) => request(app).post(`/api/sessions/${code}/guess`).send({ playerId: p.playerId, guess: text })
    expect((await guess(ann, answer)).status).toBe(409)
    await host(request(app).post(`/api/sessions/${code}/round-start`))

    const stateOf = async () => (await request(app).get(`/api/sessions/${code}/state`)).body
    expect(await stateOf()).toMatchObject({ clues: 1 })
    expect((await stateOf()).theme).toBeUndefined()

    await host(request(app).post(`/api/sessions/${code}/clue`))
    const clue2 = await stateOf()
    expect(typeof clue2.theme).toBe('string')
    expect(clue2.hint).toBeUndefined()

    await host(request(app).post(`/api/sessions/${code}/clue`))
    expect((await stateOf()).hint).toBe(maskTitle(answer, true))

    expect((await guess(ann, '123')).status).toBe(400)
    expect((await guess(ann, 'zzzz')).body).toMatchObject({ correct: false, attemptsLeft: 2 })
    const right = await guess(bob, answer.toLowerCase())
    expect(right.body).toMatchObject({ correct: true, title: answer })
    // Clue 3 band tops out at 30 points.
    expect(right.body.points).toBeLessThanOrEqual(30)
    expect(right.body.points).toBeGreaterThanOrEqual(10)
  })
})

describe('ranking players on equal points', () => {
  afterEach(() => vi.restoreAllMocks())

  /** Builds a started round with the given players, each answering after `answerAfterMs` for the same 80 points. */
  function playRound(answers) {
    const store = new SessionStore()
    const { sessionId } = store.createSession('word-scramble', 'easy')
    const players = Object.fromEntries(answers.map(([name]) => [name, store.joinSession(sessionId, name).playerId]))
    const t0 = 1_000_000
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0)
    store.startGame(sessionId)
    store.startRound(sessionId)
    for (const [name, answerAfterMs] of answers) {
      if (answerAfterMs === null) continue
      now.mockReturnValue(t0 + answerAfterMs)
      store.recordGuess(sessionId, players[name], name, true, 80)
    }
    return store.getStandings(sessionId)
  }

  it('puts the faster player first even when the slower one sorts earlier by name', () => {
    const standings = playRound([
      ['Amy', 5400],
      ['Zed', 3100],
    ])
    expect(standings.map((s) => [s.name, s.total, s.totalMs])).toEqual([
      ['Zed', 80, 3100],
      ['Amy', 80, 5400],
    ])
  })

  it('ranks by points first and counts a missed round as the full round length', () => {
    const standings = playRound([
      ['Cy', null],
      ['Bea', 20000],
    ])
    expect(standings.map((s) => s.name)).toEqual(['Bea', 'Cy'])
    // A missed round counts as the full round length (30s per clue stage, 3 stages).
    expect(standings[1].totalMs).toBe(90_000)
  })
})
