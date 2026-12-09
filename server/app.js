import { existsSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import express from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { DIFFICULTIES } from './catalog.js'
import { GameStore, MAX_CLUES } from './game.js'
import { resolvePreview as defaultResolver } from './itunes.js'
import { createScrambleRouter } from './scramble.js'
import { ScoresStore } from './scores.js'
import { SessionStore } from './sessions.js'

const GUESS_MAX_LENGTH = 80
const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist')

const limiter = (windowMs, limit) =>
  rateLimit({ windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many requests' } })

function parseRound(req) {
  const n = Number(req.params.round)
  return Number.isInteger(n) && n >= 0 && n < 50 ? n : -1
}

export function createApp({ resolvePreview = defaultResolver } = {}) {
  const store = new GameStore(resolvePreview)
  const scoresStore = new ScoresStore()
  const sessionStore = new SessionStore()
  const app = express()

  app.disable('x-powered-by')
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          'media-src': ["'self'", 'https://*.apple.com', 'https://*.mzstatic.com'],
        },
      },
    }),
  )
  app.use(express.json({ limit: '1kb' }))
  app.use('/api', limiter(60_000, 120))
  app.post('/api/scramble/games', limiter(60_000, 20))
  app.use('/api/scramble', createScrambleRouter())

  app.get('/api/leaderboard', (req, res) => {
    res.json(scoresStore.getLeaderboard(20))
  })

  app.post('/api/sessions', express.json({ limit: '1kb' }), limiter(60_000, 20), (req, res, next) => {
    try {
      const { gameId, difficulty } = req.body ?? {}
      if (!['christmas-song', 'word-scramble'].includes(gameId)) {
        return res.status(400).json({ error: 'Invalid game' })
      }
      if (!DIFFICULTIES.includes(difficulty)) return res.status(400).json({ error: 'Invalid difficulty' })
      const { code, sessionId } = sessionStore.createSession(gameId, difficulty)
      res.status(201).json({ code, sessionId })
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/join', express.json({ limit: '1kb' }), limiter(60_000, 20), (req, res, next) => {
    try {
      const { name } = req.body ?? {}
      if (typeof name !== 'string' || !name.trim() || name.length > 100) {
        return res.status(400).json({ error: 'Invalid name' })
      }
      const result = sessionStore.joinSession(req.params.code, name)
      if (!result) return res.status(404).json({ error: 'Session not found' })
      const session = sessionStore.getSession(result.sessionId)
      res.status(200).json({ ...result, gameId: session.gameId, difficulty: session.difficulty })
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/scores', express.json({ limit: '1kb' }), limiter(60_000, 20), (req, res, next) => {
    try {
      const { playerId, name, game, score, maxScore, correct, total } = req.body ?? {}
      const sessionId = req.params.code.toLowerCase()
      if (typeof playerId !== 'string' || !playerId.trim()) return res.status(400).json({ error: 'Invalid playerId' })
      if (typeof name !== 'string' || !name.trim() || name.length > 100) return res.status(400).json({ error: 'Invalid name' })
      if (!['christmas-song', 'word-scramble'].includes(game)) return res.status(400).json({ error: 'Invalid game' })
      if (!Number.isInteger(score) || !Number.isInteger(maxScore) || score < 0 || maxScore <= 0) {
        return res.status(400).json({ error: 'Invalid score' })
      }
      const ok = sessionStore.addScore(sessionId, playerId, name, game, score, maxScore, correct, total)
      res.status(ok ? 201 : 404).json({ ok })
    } catch (e) {
      next(e)
    }
  })

  app.get('/api/sessions/:code/participants', (req, res, next) => {
    try {
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })
      res.json(sessionStore.getParticipants(sessionId))
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/start', (req, res, next) => {
    try {
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })
      sessionStore.startGame(sessionId)
      res.json({ started: true })
    } catch (e) {
      next(e)
    }
  })

  app.get('/api/sessions/:code/state', (req, res, next) => {
    try {
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })
      res.json(sessionStore.getGameState(sessionId))
    } catch (e) {
      next(e)
    }
  })

  app.get('/api/sessions/:code/leaderboard', (req, res, next) => {
    try {
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })
      res.json(sessionStore.getLeaderboard(sessionId, 50))
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/reveal', express.json({ limit: '1kb' }), (req, res, next) => {
    try {
      const { answer } = req.body ?? {}
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })
      sessionStore.revealAnswer(sessionId, answer)
      res.json({ revealed: true, answer })
    } catch (e) {
      next(e)
    }
  })

  app.get('/api/sessions/:code/round-leaderboard', (req, res, next) => {
    try {
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })
      res.json(sessionStore.getRoundLeaderboard(sessionId))
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/answer', express.json({ limit: '1kb' }), (req, res, next) => {
    try {
      const { playerId, name, answered } = req.body ?? {}
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })
      if (!playerId || !name) return res.status(400).json({ error: 'Missing playerId or name' })
      sessionStore.recordRoundAnswer(sessionId, playerId, name, answered !== false)
      res.json({ recorded: true })
    } catch (e) {
      next(e)
    }
  })

  app.get('/api/sessions/:code/answer-count', (req, res, next) => {
    try {
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })
      res.json(sessionStore.getAnswerCount(sessionId))
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/reset-round', express.json({ limit: '1kb' }), (req, res, next) => {
    try {
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })
      sessionStore.resetRoundAnswers(sessionId)
      res.json({ reset: true })
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/next-round', express.json({ limit: '1kb' }), (req, res, next) => {
    try {
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })
      const state = sessionStore.advanceRound(sessionId)
      res.json({ currentRound: state.currentRound })
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/end', express.json({ limit: '1kb' }), (req, res, next) => {
    try {
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })
      const state = sessionStore.endSession(sessionId)
      res.json({ sessionEnded: state.sessionEnded })
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/scores', express.json({ limit: '1kb' }), (req, res, next) => {
    try {
      const { name, game, score, maxScore, correct, total } = req.body ?? {}
      if (typeof name !== 'string' || !name.trim() || name.length > 100) return res.status(400).json({ error: 'Invalid name' })
      if (!['christmas-song', 'word-scramble'].includes(game)) return res.status(400).json({ error: 'Invalid game' })
      if (!Number.isInteger(score) || !Number.isInteger(maxScore) || score < 0 || maxScore <= 0) {
        return res.status(400).json({ error: 'Invalid score' })
      }
      scoresStore.addScore({
        name: name.trim(),
        game,
        score,
        maxScore,
        correct,
        total,
        gameId: randomUUID(),
        timestamp: Date.now(),
      })
      res.status(201).json({ ok: true })
    } catch (e) {
      next(e)
    }
  })

  app.get('/api/leaderboard/:name', (req, res) => {
    res.json(scoresStore.getPlayerStats(req.params.name))
  })

  app.post('/api/scramble/games', limiter(60_000, 20))
  app.use('/api/scramble', createScrambleRouter())

  app.post('/api/games', limiter(60_000, 20), async (req, res, next) => {
    try {
      const { difficulty } = req.body ?? {}
      if (!DIFFICULTIES.includes(difficulty)) return res.status(400).json({ error: 'Invalid difficulty' })
      res.status(201).json(await store.create(difficulty))
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/games/:id/rounds/:round/guess', (req, res, next) => {
    try {
      const { guess, clues } = req.body ?? {}
      const round = parseRound(req)
      if (round < 0) return res.status(400).json({ error: 'Invalid round' })
      if (typeof guess !== 'string' || !guess.trim() || guess.length > GUESS_MAX_LENGTH) {
        return res.status(400).json({ error: 'Invalid guess' })
      }
      if (!Number.isInteger(clues) || clues < 1 || clues > MAX_CLUES) {
        return res.status(400).json({ error: 'Invalid clues' })
      }
      res.json(store.guess(req.params.id, round, guess, clues))
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/games/:id/rounds/:round/give-up', (req, res, next) => {
    try {
      const round = parseRound(req)
      if (round < 0) return res.status(400).json({ error: 'Invalid round' })
      res.json(store.giveUp(req.params.id, round))
    } catch (e) {
      next(e)
    }
  })

  app.get('/api/games/:id/rounds/:round/audio', limiter(60_000, 300), async (req, res, next) => {
    try {
      const round = parseRound(req)
      if (round < 0) return res.status(400).json({ error: 'Invalid round' })
      const { round: r } = store.getRound(req.params.id, round)

      // Relayed through the server so the browser never needs to reach Apple's CDN directly.
      const headers = req.headers.range ? { Range: String(req.headers.range) } : {}
      const upstream = await fetch(r.previewUrl, { headers, signal: AbortSignal.timeout(10_000) })
      if (!upstream.ok && upstream.status !== 206) return res.status(502).json({ error: 'Audio unavailable' })

      res.status(upstream.status)
      res.set('Content-Type', 'audio/mp4')
      res.set('Cache-Control', 'private, max-age=3600')
      for (const h of ['content-length', 'content-range', 'accept-ranges']) {
        const v = upstream.headers.get(h)
        if (v) res.set(h, v)
      }
      Readable.fromWeb(upstream.body).on('error', () => res.destroy()).pipe(res)
    } catch (e) {
      next(e)
    }
  })

  if (existsSync(distDir)) {
    app.use(express.static(distDir))
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(distDir, 'index.html')))
  }

  app.use((err, _req, res, _next) => {
    const status = err.status ?? (err.type === 'entity.parse.failed' || err.type === 'entity.too.large' ? 400 : 500)
    if (status === 500) console.error(err)
    res.status(status).json({ error: status === 500 ? 'Internal error' : err.message })
  })

  return app
}
