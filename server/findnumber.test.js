import request from 'supertest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from './app.js'
import { LEVELS, makeSum } from './findnumber.js'

const app = createApp({ resolvePreview: async () => 'https://audio-ssl.itunes.apple.com/x.m4a' })
const api = (path, body = {}) => request(app).post(`/api/findnumber${path}`).send(body)

/** Solves a public question such as "12 + 7" or "84 ÷ 4". */
function solve(question) {
  const [, a, op, b] = question.match(/^(\d+) ([+−×÷]) (\d+)$/)
  const [x, y] = [Number(a), Number(b)]
  return { '+': x + y, '−': x - y, '×': x * y, '÷': x / y }[op]
}

describe('find the number sums', () => {
  it('builds a basic sum for every possible answer using only the level\'s operations', () => {
    for (const [difficulty, { max, ops }] of Object.entries(LEVELS)) {
      if (!ops) continue
      for (let target = 1; target <= max; target++) {
        for (let i = 0; i < 20; i++) {
          const sum = makeSum(target, ops)
          expect(solve(sum)).toBe(target)
          expect(ops).toContain(sum.split(' ')[1])
          // Operands stay small enough to do in your head.
          const [a, , b] = sum.split(' ').map((p) => (/\d/.test(p) ? Number(p) : p))
          expect(Math.max(a, b)).toBeLessThanOrEqual(difficulty === 'hard' ? 150 : 100)
        }
      }
    }
  })

  it('shows the number itself on easy, and only a sum on medium and hard', async () => {
    const easy = (await api('/games', { difficulty: 'easy' })).body
    expect(easy.round.kind).toBe('number')
    expect(Number(easy.round.question)).toBeLessThanOrEqual(LEVELS.easy.max)

    for (const difficulty of ['medium', 'hard']) {
      const game = (await api('/games', { difficulty })).body
      expect(game.round.kind).toBe('equation')
      expect(solve(game.round.question)).toBeGreaterThanOrEqual(1)
      expect(solve(game.round.question)).toBeLessThanOrEqual(LEVELS[difficulty].max)
      expect(JSON.stringify(game)).not.toContain('target')
    }
  })

  it('gives three guesses per number, deducts points for each wrong one and never goes below zero', async () => {
    const game = (await api('/games', { difficulty: 'hard' })).body
    const answer = solve(game.round.question)
    const wrong = (answer % 100) + 1
    const tap = (number) => api(`/games/${game.gameId}/tap`, { number })

    // Nothing to deduct from yet, so the score stays at zero.
    expect((await tap(wrong)).body).toMatchObject({ correct: false, penalty: 0, attemptsLeft: 2, score: 0 })
    expect((await tap(wrong)).body).toMatchObject({ correct: false, attemptsLeft: 1 })
    const last = await tap(wrong)
    expect(last.body).toMatchObject({ correct: false, attemptsLeft: 0, target: answer, score: 0 })
    expect((await tap(answer)).status).toBe(409)
  })

  it('deducts a wrong guess from points already earned', async () => {
    const game = (await api('/games', { difficulty: 'easy' })).body
    const won = await api(`/games/${game.gameId}/tap`, { number: Number(game.round.question) })
    expect(won.body.score).toBeGreaterThan(0)

    const next = (await api(`/games/${game.gameId}/next`)).body.round
    const answer = Number(next.question)
    const miss = await api(`/games/${game.gameId}/tap`, { number: answer === 1 ? 2 : 1 })
    // Easy has a x1 multiplier, so a wrong guess costs 4 points.
    expect(miss.body).toMatchObject({ correct: false, penalty: 4, attemptsLeft: 2, score: won.body.score - 4 })
  })

  it('scores the tap on the answer to the sum and rejects other numbers', async () => {
    const game = (await api('/games', { difficulty: 'hard' })).body
    const answer = solve(game.round.question)
    const wrongNumber = answer === 1 ? 2 : 1

    expect((await api(`/games/${game.gameId}/tap`, { number: wrongNumber })).body).toMatchObject({ correct: false, attemptsLeft: 2 })
    const win = await api(`/games/${game.gameId}/tap`, { number: answer })
    expect(win.body.correct).toBe(true)
    expect(win.body.points).toBeGreaterThan(0)
    expect((await api(`/games/${game.gameId}/tap`, { number: answer })).status).toBe(409)
  })

  it('validates input', async () => {
    expect((await api('/games', { difficulty: 'nightmare' })).status).toBe(400)
    const game = (await api('/games', { difficulty: 'easy' })).body
    expect((await api(`/games/${game.gameId}/tap`, { number: 'x' })).status).toBe(400)
    expect((await api(`/games/${game.gameId}/tap`, { number: 0 })).status).toBe(400)
    expect((await api('/games/nope/tap', { number: 1 })).status).toBe(404)
  })
})

describe('find the number sessions', () => {
  afterEach(() => vi.restoreAllMocks())

  it('starts session codes with a word for the game that was chosen', async () => {
    const prefixes = { 'christmas-song': 'MUSIC', 'word-scramble': 'WORDS', 'find-number': 'NUMBER' }
    // Several of each, since the prefix used to depend on how many sessions already existed.
    for (let i = 0; i < 4; i++) {
      for (const [gameId, prefix] of Object.entries(prefixes)) {
        const { body } = await request(app).post('/api/sessions').send({ gameId, difficulty: 'easy' })
        expect(body.code).toMatch(new RegExp(`^${prefix}-[A-Z0-9]{4}$`))
      }
    }
  })

  async function startSession(difficulty) {
    const { body } = await request(app).post('/api/sessions').send({ gameId: 'find-number', difficulty })
    const host = { 'X-Host-Token': body.hostToken }
    const joined = await request(app).post(`/api/sessions/${body.code}/join`).send({ name: 'Ann' })
    await request(app).post(`/api/sessions/${body.code}/start`).set(host).send({ difficulty })
    return { code: body.code, host, playerId: joined.body.playerId }
  }

  it('keeps answers off the wire and gives each difficulty its own time limit', async () => {
    for (const difficulty of ['easy', 'medium', 'hard']) {
      const { code } = await startSession(difficulty)
      const game = (await request(app).get(`/api/sessions/${code}/game`)).body
      expect(game.rounds).toHaveLength(10)
      expect(game.rounds.every((r) => !('target' in r))).toBe(true)

      const state = (await request(app).get(`/api/sessions/${code}/state`)).body
      expect(state).toMatchObject({ roundSeconds: LEVELS[difficulty].seconds, maxClues: 1 })
    }
  })

  it('ends the round when that difficulty\'s own time runs out', async () => {
    const { code, host } = await startSession('medium')
    const t0 = Date.now()
    await request(app).post(`/api/sessions/${code}/round-start`).set(host)
    const roundOverAt = async (seconds) => {
      vi.spyOn(Date, 'now').mockReturnValue(t0 + seconds * 1000)
      return (await request(app).get(`/api/sessions/${code}/state`)).body.roundOver
    }
    expect(await roundOverAt(LEVELS.medium.seconds - 2)).toBe(false)
    expect(await roundOverAt(LEVELS.medium.seconds + 1)).toBe(true)
  })

  it('accepts only the answer as a correct tap', async () => {
    const { code, host, playerId } = await startSession('easy')
    await request(app).post(`/api/sessions/${code}/round-start`).set(host)
    const game = (await request(app).get(`/api/sessions/${code}/game`)).body
    const answer = Number(game.rounds[0].question)
    const tapNumber = (n) => request(app).post(`/api/sessions/${code}/guess`).send({ playerId, guess: String(n) })

    expect((await tapNumber(answer === 1 ? 2 : 1)).body.correct).toBe(false)
    expect((await tapNumber(answer)).body).toMatchObject({ correct: true })
  })
})
