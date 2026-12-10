import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { WORDS, isValidAnswer, pointsFor, scramble } from './scramble.js'

const app = createApp({ resolvePreview: async () => 'https://audio-ssl.itunes.apple.com/x.m4a' })
const api = (path, body = {}) => request(app).post(`/api/scramble${path}`).send(body)
const sorted = (w) => [...w].sort().join('')

/** Finds the answer for a scrambled round by matching letters against the public word list. */
const solve = (difficulty, letters) => WORDS[difficulty].find((w) => sorted(w.word) === sorted(letters)).word

describe('scramble rules', () => {
  it('never returns the original word', () => {
    for (let i = 0; i < 50; i++) expect(scramble('SNOW')).not.toBe('SNOW')
  })

  it('accepts the word or a listed anagram, case-insensitively', () => {
    expect(isValidAnswer('SNOW', ' snow ')).toBe(true)
    expect(isValidAnswer('SNOW', 'GIFT')).toBe(false)
    expect(isValidAnswer('SNOW', 'SNO')).toBe(false)
  })

  it('rewards speed and difficulty and penalises hints', () => {
    expect(pointsFor('easy', 'SNOW', 0, 0)).toBeGreaterThan(pointsFor('easy', 'SNOW', 45, 0))
    expect(pointsFor('hard', 'SNOW', 10, 0)).toBeGreaterThan(pointsFor('easy', 'SNOW', 10, 0))
    expect(pointsFor('easy', 'SNOW', 10, 1)).toBeLessThan(pointsFor('easy', 'SNOW', 10, 0))
  })
})

describe('scramble API', () => {
  it('does not leak words and plays a full game', async () => {
    const created = await api('/games', { difficulty: 'easy' })
    expect(created.status).toBe(201)
    const { gameId, total } = created.body
    const text = JSON.stringify(created.body)
    for (const w of WORDS.easy) expect(text).not.toContain(`"${w.word}"`)

    let round = created.body.round
    for (let i = 0; i < total; i++) {
      expect((await api(`/games/${gameId}/guess`, { guess: 'ZZZZ' })).body).toEqual({ correct: false })
      const hint = await api(`/games/${gameId}/hint`)
      expect(hint.body.hintsUsed).toBe(1)

      const win = await api(`/games/${gameId}/guess`, { guess: solve('easy', round.letters) })
      expect(win.body.correct).toBe(true)
      expect(win.body.points).toBeGreaterThan(0)
      expect((await api(`/games/${gameId}/guess`, { guess: 'ZZZZ' })).status).toBe(409)

      if (win.body.finished) break
      round = (await api(`/games/${gameId}/next`)).body.round
    }
    expect((await api(`/games/${gameId}/next`)).status).toBe(409)
  })

  it('keeps 20 distinct words per level, with no two sharing the same letters, and plays 10 rounds', async () => {
    for (const [difficulty, words] of Object.entries(WORDS)) {
      expect(new Set(words.map((w) => sorted(w.word))).size).toBe(20)
      expect(words).toHaveLength(20)
      expect((await api('/games', { difficulty })).body.total).toBe(10)
    }
  })

  it('requires resolving a round before next, and skip reveals the word', async () => {
    const { body } = await api('/games', { difficulty: 'medium' })
    expect((await api(`/games/${body.gameId}/next`)).status).toBe(409)
    const skipped = await api(`/games/${body.gameId}/skip`)
    expect(sorted(skipped.body.word)).toBe(sorted(body.round.letters))
    expect((await api(`/games/${body.gameId}/next`)).status).toBe(200)
  })

  it('validates input', async () => {
    expect((await api('/games', { difficulty: 'toString' })).status).toBe(400)
    const { body } = await api('/games', { difficulty: 'easy' })
    expect((await api(`/games/${body.gameId}/guess`, { guess: '<script>' })).status).toBe(400)
    expect((await api('/games/nope/guess', { guess: 'abc' })).status).toBe(404)
  })
})
