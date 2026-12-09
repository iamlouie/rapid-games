import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { CATALOG } from './catalog.js'
import { isCorrect, maskTitle, scoreFor } from './game.js'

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
