import { existsSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import express from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { CATALOG, DIFFICULTIES } from './catalog.js'
import { CLUE_STAGE_SECONDS, GameStore, MAX_CLUES, maskTitle } from './game.js'
import { resolvePreview as defaultResolver } from './itunes.js'
import { LiveHub } from './live.js'
import { createScrambleRouter, ScrambleStore } from './scramble.js'
import { createFindNumberRouter, FindNumberStore, LEVELS } from './findnumber.js'
import { BingoStore } from './bingo.js'
import { LEVELS as SURVIVOR_LEVELS, MAX_STRIKES as SURVIVOR_MAX_STRIKES, MIN_PLAYERS as SURVIVOR_MIN_PLAYERS, SurvivorStore } from './survivor.js'
import { LEVELS as SABOTAGE_LEVELS, MIN_PLAYERS as SABOTAGE_MIN_PLAYERS, SabotageStore, secondsForRound } from './sabotage.js'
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

export function createApp({ resolvePreview = defaultResolver, random = Math.random } = {}) {
  const store = new GameStore(resolvePreview)
  const scrambleStore = new ScrambleStore()
  const findNumberStore = new FindNumberStore()
  const bingoStore = new BingoStore()
  const survivorStore = new SurvivorStore()
  const sabotageStore = new SabotageStore({ random })
  const scoresStore = new ScoresStore()
  const sessionStore = new SessionStore()
  const app = express()

  // What the shared session routes need from each game: build one game, and keep the answer on the server.
  const sessionGames = {
    'christmas-song': {
      create: (difficulty) => store.create(difficulty),
      answer: (id, round) => store.title(id, round),
      size: (id) => store.size(id),
      isValidGuess: (guess) => guess.length <= GUESS_MAX_LENGTH,
      isCorrect: (id, round, guess) => store.check(id, round, guess, 1).correct,
      timing: () => ({ roundSeconds: CLUE_STAGE_SECONDS[CLUE_STAGE_SECONDS.length - 1], maxClues: MAX_CLUES, stages: CLUE_STAGE_SECONDS }),
    },
    'word-scramble': {
      create: (difficulty) => scrambleStore.createShared(difficulty),
      answer: (id, round) => scrambleStore.answer(id, round),
      size: (id) => scrambleStore.size(id),
      theme: (id, round) => scrambleStore.theme(id, round),
      isValidGuess: (guess) => /^[A-Za-z]{1,20}$/.test(guess.trim()),
      isCorrect: (id, round, guess) => scrambleStore.isCorrect(id, round, guess),
    },
    'find-number': {
      create: (difficulty) => findNumberStore.createShared(difficulty),
      answer: (id, round) => findNumberStore.answer(id, round),
      size: (id) => findNumberStore.size(id),
      // A guess is the number the player tapped.
      isValidGuess: (guess) => /^\d{1,3}$/.test(guess.trim()),
      isCorrect: (id, round, guess) => findNumberStore.isCorrect(id, round, guess),
      // One stage per round whose length is the level's own time limit; there are no clues to unlock.
      timing: (difficulty) => ({ roundSeconds: LEVELS[difficulty].seconds, maxClues: 1 }),
    },
    bingo: {
      create: (difficulty) => bingoStore.createShared(difficulty),
      // The pattern is public; it is what the reveal shows.
      answer: (id, round) => bingoStore.answer(id, round),
      size: (id) => bingoStore.size(id),
      isValidGuess: (guess) => guess.trim().toUpperCase() === 'BINGO',
      // A claim is judged on the player's own card against the balls drawn so far.
      isCorrect: (id, round, _guess, { playerId }) => bingoStore.isCorrect(id, round, playerId),
      live: (id, round, over) => bingoStore.live(id, round, over),
      stopDrawing: (id, round) => bingoStore.stop(id, round),
      // The Game Master draws the balls, so a round has no clock and no clues.
      timing: () => ({ roundSeconds: 0, maxClues: 1, untimed: true, untilWinner: true }),
    },
    'survivor-quiz': {
      minPlayers: SURVIVOR_MIN_PLAYERS,
      create: (difficulty, { playerIds }) => survivorStore.createShared(difficulty, playerIds),
      answer: (id, round) => survivorStore.answer(id, round),
      size: (id) => survivorStore.size(id),
      isValidGuess: (guess) => guess.length <= GUESS_MAX_LENGTH,
      isCorrect: (id, round, guess) => survivorStore.isCorrect(id, round, guess),
      // Players who are out, and anyone who joined late, can only watch; so does everyone once the round is settled.
      canGuess: (id, playerId, round) => {
        if (!survivorStore.isActive(id, playerId)) return 'You are out of this game'
        return survivorStore.isSettled(id, round) ? 'Round is over' : null
      },
      activeFn: (id) => (playerId) => survivorStore.isActive(id, playerId),
      settle: (id, round, correctIds) => survivorStore.settle(id, round, correctIds),
      isDecided: (id) => survivorStore.remaining(id) <= 1,
      alwaysLive: true,
      // The correct option is only sent once the round is over.
      live: (id, round, over, { sessionId, playerId }) => ({
        survivors: survivorStore.survivors(id).map((pid) => sessionStore.publicId(sessionId, pid)),
        out: Object.fromEntries(survivorStore.eliminations(id).map(([pid, r]) => [sessionStore.publicId(sessionId, pid), r])),
        strikes: Object.fromEntries(survivorStore.strikes(id).map(([pid, n]) => [sessionStore.publicId(sessionId, pid), n])),
        maxStrikes: SURVIVOR_MAX_STRIKES,
        struck: over ? survivorStore.struckIn(id, round).map((pid) => sessionStore.publicId(sessionId, pid)) : undefined,
        alive: playerId ? survivorStore.isActive(id, playerId) : undefined,
        correct: over ? survivorStore.answer(id, round) : undefined,
      }),
      timing: (difficulty) => ({ roundSeconds: SURVIVOR_LEVELS[difficulty].seconds, maxClues: 1 }),
    },
    'sabotage-rush': {
      minPlayers: SABOTAGE_MIN_PLAYERS,
      create: (difficulty, { playerIds }) => sabotageStore.createShared(difficulty, playerIds),
      answer: (id, round) => sabotageStore.answer(id, round),
      size: (id) => sabotageStore.size(id),
      isValidGuess: (guess) => guess.length <= GUESS_MAX_LENGTH,
      isCorrect: (id, round, guess, { playerId }) => sabotageStore.isCorrect(id, round, guess, playerId),
      // Frozen players, players whose clock has run out, and slowed players still waiting cannot answer; nobody can once the round is settled.
      canGuess: (id, playerId, round, { elapsedMs }) => sabotageStore.canGuess(id, playerId, round, elapsedMs),
      // Frozen players are not waited for, so a round still ends as soon as everyone able to answer has.
      activeFn: (id, sessionId) => (playerId) => sabotageStore.canPlay(id, playerId, sessionStore.getGameState(sessionId).currentRound),
      settle: (id, round, correctIds, wrongIds) => sabotageStore.settle(id, round, correctIds, wrongIds),
      isDecided: (id) => sabotageStore.isDecided(id),
      alwaysLive: true,
      live: (id, round, over, { sessionId, playerId }) => {
        const members = sessionStore.getParticipants(sessionId)
        const pub = (pid) => sessionStore.publicId(sessionId, pid)
        const nameOf = (pid) => sessionStore.getParticipant(sessionId, pid)?.name
        const offerAt = powerUpRound(sessionId)
        const found = offerAt === null ? undefined : sabotageStore.offerFor(id, offerAt)
        // A power-up that has been used, or has run out of time, is no longer waiting on anyone.
        const offer = sabotageStore.isOpen(found) ? found : undefined
        // The incoming sabotage is shown once a round is over; during the next round it is the one in force.
        const played = sabotageStore.effectFor(id, over ? round + 1 : round)
        // A shield or reflector is a secret until a sabotage runs into it.
        const effect =
          played && (!['shield', 'reflect'].includes(played.power) || played.by === playerId)
            ? {
                round: played.round,
                power: played.power,
                by: nameOf(played.by),
                byId: pub(played.by),
                target: played.target ? nameOf(played.target) : undefined,
                targetId: played.target ? pub(played.target) : undefined,
                blocked: played.blocked,
                fizzled: played.fizzled,
                reflected: played.reflected,
              }
            : undefined
        return {
          summit: sabotageStore.summitOf(id),
          bonus: sabotageStore.isBonus(id, round),
          chaos: sabotageStore.chaosOf(id, round),
          players: members.map((p) => ({ id: pub(p.playerId), name: p.name, avatar: p.avatar, steps: sabotageStore.stepsOf(id, p.playerId) })),
          frozen: playerId ? !sabotageStore.canPlay(id, playerId, round) : undefined,
          squeezed: playerId ? sabotageStore.isSqueezed(id, playerId, round) : undefined,
          slowed: playerId ? sabotageStore.isDelayed(id, playerId, round) : undefined,
          slowMs: playerId && sabotageStore.isDelayed(id, playerId, round) ? sabotageStore.slowMs(id, round) : undefined,
          // This player's own clock for the question: shorter for the leader, and halved by Half Time.
          limitMs: playerId ? sabotageStore.limitMs(id, playerId, round) : undefined,
          handicapped: playerId ? sabotageStore.isHandicapped(id, playerId) : undefined,
          stepDelta: playerId && over ? sabotageStore.deltaFor(id, round, playerId) : undefined,
          shield: playerId ? sabotageStore.isShielded(id, playerId) : undefined,
          reflect: playerId ? sabotageStore.isReflecting(id, playerId) : undefined,
          effect,
          powerHolder: offer ? nameOf(offer.holder) : undefined,
          // Only the round winner sees their options and the players they may target.
          offer:
            playerId && offer?.holder === playerId
              ? {
                  options: offer.options,
                  used: offer.used,
                  expiresAt: offer.expiresAt ?? undefined,
                  targets: members.filter((p) => p.playerId !== playerId).map((p) => ({ id: pub(p.playerId), name: p.name, avatar: p.avatar })),
                }
              : undefined,
          correct: over ? sabotageStore.answer(id, round) : undefined,
        }
      },
      timing: (difficulty) => ({
        roundSeconds: SABOTAGE_LEVELS[difficulty].seconds,
        maxClues: 1,
        secondsFor: (round) => secondsForRound(difficulty, round),
      }),
    },
  }
  const GAME_IDS = Object.keys(sessionGames)

  /** The round whose power-up can be played now: the one that just ended, until the next round starts. */
  const powerUpRound = (sessionId) => {
    const state = sessionStore.getGameState(sessionId)
    if (!state.started || state.finished || state.sessionEnded) return null
    if (sessionStore.isRoundOver(sessionId)) return state.currentRound
    return state.roundStartedAt === null && state.currentRound > 0 ? state.currentRound - 1 : null
  }

  // Behind a reverse proxy every request would otherwise share the proxy's IP and one rate-limit bucket.
  const proxyHops = Number(process.env.TRUST_PROXY) || (process.env.RAILWAY_ENVIRONMENT ? 1 : 0)
  if (proxyHops > 0) app.set('trust proxy', proxyHops)

  /** Only the session creator holds the host token; it gates every Game Master action. */
  const requireHost = (req, res, next) => {
    const sessionId = req.params.code.toLowerCase()
    if (!sessionStore.getSession(sessionId)) return res.status(404).json({ error: 'Session not found' })
    if (!sessionStore.isHost(sessionId, req.get('x-host-token'))) return res.status(403).json({ error: 'Host only' })
    next()
  }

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

  /** Closes the current round of games with eliminations. Safe to repeat, so any request that sees the round end may call it. */
  const settleRound = (sessionId) => {
    const session = sessionStore.getSession(sessionId)
    const adapter = sessionGames[session?.gameId]
    if (!adapter?.settle || !session.gameInstanceId) return
    const { currentRound } = sessionStore.getGameState(sessionId)
    adapter.settle(
      session.gameInstanceId,
      currentRound,
      sessionStore.correctPlayers(sessionId, currentRound),
      sessionStore.wrongPlayers(sessionId, currentRound),
    )
  }

  /** The public view of a session, as polled or pushed to clients; null when the session does not exist. */
  const buildState = (sessionId, playerId) => {
    const session = sessionStore.getSession(sessionId)
    if (!session) return null
    const snapshot = sessionStore.getPublicState(sessionId, playerId)
    // Clue 2 reveals the theme and clue 3 the first letter; both are held back until their clue unlocks.
    const adapter = sessionGames[session.gameId]
    if (adapter && session.gameInstanceId && snapshot.clues >= 2 && !snapshot.finished) {
      try {
        if (snapshot.clues >= MAX_CLUES) {
          snapshot.hint = maskTitle(adapter.answer(session.gameInstanceId, snapshot.currentRound), true)
        }
        const theme = adapter.theme?.(session.gameInstanceId, snapshot.currentRound)
        if (theme) snapshot.theme = theme
      } catch {
        // The game expired; clients fall back to the plain pattern.
      }
    }
    const running = snapshot.roundStartedAt !== null && !snapshot.finished
    if (adapter?.live && session.gameInstanceId && (running || adapter.alwaysLive)) {
      try {
        const over = running && (snapshot.roundOver || !!snapshot.answerRevealed)
        if (over) settleRound(sessionId)
        Object.assign(snapshot, adapter.live(session.gameInstanceId, snapshot.currentRound, over, { sessionId, playerId }))
      } catch {
        // The game expired; clients simply see no new calls.
      }
    }
    return snapshot
  }

  // playerId doubles as the player's credential, so only an opaque public id is exposed.
  const buildParticipants = (sessionId) =>
    sessionStore
      .getParticipants(sessionId)
      .map((p) => ({ playerId: sessionStore.publicId(sessionId, p.playerId), name: p.name, avatar: p.avatar, joinedAt: p.joinedAt }))

  const live = new LiveHub({ buildState, buildParticipants })

  // Any change made through the session API is pushed to connected clients as soon as the response is sent.
  app.use('/api/sessions/:code', (req, res, next) => {
    // Read the code now: Express clears req.params once this middleware has returned, before the response finishes.
    const sessionId = req.params.code.toLowerCase()
    if (req.method !== 'GET') res.on('finish', () => live.notify(sessionId))
    next()
  })

  app.get('/api/sessions/:code/events', limiter(60_000, 300), (req, res) => {
    const sessionId = req.params.code.toLowerCase()
    if (!sessionStore.getSession(sessionId)) return res.status(404).json({ error: 'Session not found' })
    const playerId = typeof req.query.playerId === 'string' ? req.query.playerId : undefined
    const accepted = live.subscribe(sessionId, { playerId, withParticipants: req.query.participants === '1' }, req, res)
    if (!accepted) res.status(503).json({ error: 'Server busy' })
  })

  // Fallback for clients that cannot hold an event stream open; it has its own generous limit so a classroom behind one IP isn't throttled.
  app.get('/api/sessions/:code/state', limiter(60_000, 6000), (req, res, next) => {
    try {
      const sessionId = req.params.code.toLowerCase()
      const playerId = typeof req.query.playerId === 'string' ? req.query.playerId : undefined
      const snapshot = buildState(sessionId, playerId)
      if (!snapshot) return res.status(404).json({ error: 'Session not found' })
      // The ETag ignores the server clock (it changes every call); the clock travels in a header so 304s still carry it.
      const { serverNow, ...stable } = snapshot
      const etag = `W/"${createHash('sha256').update(JSON.stringify(stable)).digest('base64url').slice(0, 22)}"`
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', etag)
      res.setHeader('X-Server-Time', String(serverNow))
      if (req.get('if-none-match') === etag) return res.status(304).end()
      res.json(snapshot)
    } catch (e) {
      next(e)
    }
  })

  app.use('/api', limiter(60_000, 300))
  app.post('/api/scramble/games', limiter(60_000, 20))
  app.use('/api/scramble', createScrambleRouter(scrambleStore))
  app.post('/api/findnumber/games', limiter(60_000, 20))
  app.use('/api/findnumber', createFindNumberRouter(findNumberStore))

  app.get('/api/leaderboard', (req, res) => {
    res.json(scoresStore.getLeaderboard(20))
  })

  /**
   * Looks up every Jingle Guess preview in the background (cached for hours), so starting a game does not wait on
   * iTunes. Runs when a session is created, while the Game Master is still waiting for players to join.
   */
  let warming = false
  const warmPreviews = (difficulty) => {
    if (warming) return
    warming = true
    const order = [difficulty, ...DIFFICULTIES.filter((d) => d !== difficulty)]
    const queries = order.flatMap((d) => CATALOG[d].map((s) => s.query))
    void (async () => {
      for (let i = 0; i < queries.length; i += 6) {
        await Promise.allSettled(queries.slice(i, i + 6).map((q) => resolvePreview(q)))
      }
    })().finally(() => {
      warming = false
    })
  }

  app.post('/api/sessions', express.json({ limit: '1kb' }), limiter(60_000, 20), (req, res, next) => {
    try {
      const { gameId, difficulty } = req.body ?? {}
      if (!GAME_IDS.includes(gameId)) {
        return res.status(400).json({ error: 'Invalid game' })
      }
      if (!DIFFICULTIES.includes(difficulty)) return res.status(400).json({ error: 'Invalid difficulty' })
      const { code, sessionId, hostToken } = sessionStore.createSession(gameId, difficulty)
      if (gameId === 'christmas-song') warmPreviews(difficulty)
      res.status(201).json({ code, sessionId, hostToken })
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/join', express.json({ limit: '1kb' }), limiter(60_000, 120), (req, res, next) => {
    try {
      const { name, avatar } = req.body ?? {}
      if (typeof name !== 'string' || !name.trim() || name.length > 100) {
        return res.status(400).json({ error: 'Invalid name' })
      }
      // The client treats this name as the host role, so players may not take it.
      if (name.trim().toLowerCase() === 'game master') return res.status(400).json({ error: 'Name is reserved' })
      const result = sessionStore.joinSession(req.params.code, name, typeof avatar === 'string' ? avatar : undefined)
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
      if (!GAME_IDS.includes(game)) return res.status(400).json({ error: 'Invalid game' })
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
      res.json(buildParticipants(sessionId))
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/start', requireHost, async (req, res, next) => {
    try {
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      const { difficulty = session.difficulty } = req.body ?? {}
      if (!DIFFICULTIES.includes(difficulty)) return res.status(400).json({ error: 'Invalid difficulty' })
      const adapter = sessionGames[session.gameId]
      const playerIds = sessionStore.getParticipants(sessionId).map((p) => p.playerId)
      if (adapter.minPlayers && playerIds.length < adapter.minPlayers) {
        return res.status(409).json({ error: `Need at least ${adapter.minPlayers} players to start` })
      }
      // One shared game keeps every player's rounds and answers identical.
      const game = await adapter.create(difficulty, { playerIds })
      sessionStore.setGame(sessionId, game, adapter.timing?.(difficulty), adapter.activeFn?.(game.gameId, sessionId))
      sessionStore.startGame(sessionId)
      res.json({ started: true })
    } catch (e) {
      next(e)
    }
  })

  app.get('/api/sessions/:code/game', (req, res, next) => {
    try {
      const session = sessionStore.getSession(req.params.code.toLowerCase())
      if (!session?.game) return res.status(404).json({ error: 'Game not found' })
      res.json(session.game)
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/round-start', requireHost, (req, res, next) => {
    try {
      sessionStore.startRound(req.params.code.toLowerCase())
      res.json({ ok: true })
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/clue', requireHost, (req, res, next) => {
    try {
      res.json({ clues: sessionStore.unlockClue(req.params.code.toLowerCase()).clues })
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/guess', limiter(60_000, 60), (req, res, next) => {
    try {
      const { playerId, guess } = req.body ?? {}
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })
      const adapter = sessionGames[session.gameId]
      if (typeof guess !== 'string' || !guess.trim() || !adapter.isValidGuess(guess)) {
        return res.status(400).json({ error: 'Invalid guess' })
      }
      // Identity comes from the server-side participant record, never from a client-supplied name.
      const player = typeof playerId === 'string' ? sessionStore.getParticipant(sessionId, playerId) : null
      if (!player) return res.status(403).json({ error: 'Not a participant' })
      if (!session.gameInstanceId) return res.status(409).json({ error: 'Game has not started' })
      const { currentRound, roundStartedAt } = sessionStore.getGameState(sessionId)
      const elapsedMs = roundStartedAt === null ? 0 : Date.now() - roundStartedAt
      const barred = adapter.canGuess?.(session.gameInstanceId, playerId, currentRound, { elapsedMs })
      if (barred) return res.status(409).json({ error: barred })

      const blocked = sessionStore.canGuess(sessionId, playerId)
      if (blocked) return res.status(409).json({ error: blocked })

      const correct = adapter.isCorrect(session.gameInstanceId, currentRound, guess, { playerId })
      // The first correct claim stops the drawing; whoever claims within a short window shares the win.
      if (correct && adapter.stopDrawing) {
        adapter.stopDrawing(session.gameInstanceId, currentRound)
        sessionStore.recordWin(sessionId, player.name)
      }
      // Session points depend on answer speed and clue level, not on any solo-play scoring.
      const points = sessionStore.scoreAnswer(sessionId, playerId, correct)
      const { roundPoints, attemptsLeft } = sessionStore.recordGuess(sessionId, playerId, player.name, correct, points)
      res.json(
        correct
          ? { correct: true, title: adapter.answer(session.gameInstanceId, currentRound), points: roundPoints }
          : { correct: false, penalty: -points, attemptsLeft },
      )
    } catch (e) {
      next(e)
    }
  })

  // The player who answered first correctly plays one of the power-ups they were offered, until the next round starts.
  app.post('/api/sessions/:code/sabotage', express.json({ limit: '1kb' }), limiter(60_000, 30), (req, res, next) => {
    try {
      const { playerId, power, target } = req.body ?? {}
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })
      if (session.gameId !== 'sabotage-rush' || !session.gameInstanceId) return res.status(409).json({ error: 'No power-ups in this game' })
      if (typeof power !== 'string' || (target !== undefined && typeof target !== 'string')) return res.status(400).json({ error: 'Invalid power-up' })
      // Identity comes from the server-side participant record, never from a client-supplied name.
      const player = typeof playerId === 'string' ? sessionStore.getParticipant(sessionId, playerId) : null
      if (!player) return res.status(403).json({ error: 'Not a participant' })
      const round = powerUpRound(sessionId)
      if (round === null) return res.status(409).json({ error: 'Power-ups can only be played between rounds' })
      if (round === sessionStore.getGameState(sessionId).currentRound) settleRound(sessionId)
      const targetMember = target === undefined ? undefined : sessionStore.getParticipants(sessionId).find((p) => sessionStore.publicId(sessionId, p.playerId) === target)
      if (target !== undefined && !targetMember) return res.status(400).json({ error: 'Unknown player' })
      sabotageStore.use(session.gameInstanceId, { round, playerId, power, targetId: targetMember?.playerId })
      res.json({ ok: true })
    } catch (e) {
      next(e)
    }
  })

  /** Game Master draw controls: only while a bingo round is running and nobody has won yet. */
  const runningBingoRound = (req, res) => {
    const sessionId = req.params.code.toLowerCase()
    const session = sessionStore.getSession(sessionId)
    if (session.gameId !== 'bingo' || !session.gameInstanceId) return void res.status(409).json({ error: 'No bingo game running' })
    const state = sessionStore.getGameState(sessionId)
    if (!state.started || state.finished || state.roundStartedAt === null || sessionStore.isRoundOver(sessionId)) {
      return void res.status(409).json({ error: 'Round is not running' })
    }
    return { gameInstanceId: session.gameInstanceId, round: state.currentRound }
  }

  // Manual draw is two steps so the ball can roll for suspense: roll starts it, stop lands the next ball.
  app.post('/api/sessions/:code/bingo/roll', requireHost, limiter(60_000, 120), (req, res, next) => {
    try {
      const r = runningBingoRound(req, res)
      if (!r) return
      bingoStore.startRoll(r.gameInstanceId, r.round)
      res.json({ rolling: true })
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/bingo/stop', requireHost, limiter(60_000, 120), (req, res, next) => {
    try {
      const r = runningBingoRound(req, res)
      if (r) res.json({ drawn: bingoStore.stopRoll(r.gameInstanceId, r.round) })
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/bingo/auto', requireHost, limiter(60_000, 60), (req, res, next) => {
    try {
      if (typeof req.body?.on !== 'boolean') return res.status(400).json({ error: 'Invalid setting' })
      const r = runningBingoRound(req, res)
      if (!r) return
      bingoStore.setAuto(r.gameInstanceId, r.round, req.body.on)
      res.json({ auto: req.body.on })
    } catch (e) {
      next(e)
    }
  })

  /** Players can pick or change their card for a round until the Game Master starts it. */
  const cardsOpen = (sessionId) => {
    const state = sessionStore.getGameState(sessionId)
    return state.started && !state.finished && state.roundStartedAt === null
  }

  /** Finds the bingo game and the calling participant, or answers the request with the reason it cannot continue. */
  const bingoPlayer = (req, res) => {
    const sessionId = req.params.code.toLowerCase()
    const session = sessionStore.getSession(sessionId)
    if (!session) return void res.status(404).json({ error: 'Session not found' })
    if (session.gameId !== 'bingo' || !session.gameInstanceId) return void res.status(409).json({ error: 'No bingo game running' })
    const playerId = req.method === 'GET' ? req.query.playerId : req.body?.playerId
    if (typeof playerId !== 'string' || !sessionStore.getParticipant(sessionId, playerId)) {
      return void res.status(403).json({ error: 'Not a participant' })
    }
    return { sessionId, gameInstanceId: session.gameInstanceId, playerId, round: sessionStore.getGameState(sessionId).currentRound }
  }

  app.post('/api/sessions/:code/bingo/offer', limiter(60_000, 60), (req, res, next) => {
    try {
      const p = bingoPlayer(req, res)
      if (!p) return
      if (!cardsOpen(p.sessionId)) return res.status(409).json({ error: 'Cards are locked' })
      res.json(bingoStore.offer(p.gameInstanceId, p.playerId, p.round))
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/bingo/choose', limiter(60_000, 60), (req, res, next) => {
    try {
      const p = bingoPlayer(req, res)
      if (!p) return
      if (!Number.isInteger(req.body?.seed)) return res.status(400).json({ error: 'Invalid card' })
      if (!cardsOpen(p.sessionId)) return res.status(409).json({ error: 'Cards are locked' })
      res.json({ cells: bingoStore.choose(p.gameInstanceId, p.playerId, p.round, req.body.seed) })
    } catch (e) {
      next(e)
    }
  })

  // Before the round starts a player sees the card they hold (chosen or carried over, if any); once it starts the card is fixed.
  app.get('/api/sessions/:code/bingo/card', (req, res, next) => {
    try {
      const p = bingoPlayer(req, res)
      if (!p) return
      res.setHeader('Cache-Control', 'no-store')
      const cells = cardsOpen(p.sessionId)
        ? bingoStore.preview(p.gameInstanceId, p.playerId, p.round)
        : bingoStore.card(p.gameInstanceId, p.playerId, p.round)
      res.json({ cells })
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
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      if (!session) return res.status(404).json({ error: 'Session not found' })

      let { answer } = req.body ?? {}
      if (session.gameInstanceId) {
        if (!sessionStore.isHost(sessionId, req.get('x-host-token'))) return res.status(403).json({ error: 'Host only' })
        answer = sessionGames[session.gameId].answer(session.gameInstanceId, sessionStore.getGameState(sessionId).currentRound)
      } else if (typeof answer !== 'string' || !answer.trim() || answer.length > 100) {
        return res.status(400).json({ error: 'Invalid answer' })
      }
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
      if (typeof playerId !== 'string' || !sessionStore.getParticipant(sessionId, playerId)) {
        return res.status(403).json({ error: 'Not a participant' })
      }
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

  app.post('/api/sessions/:code/reset-round', requireHost, express.json({ limit: '1kb' }), (req, res, next) => {
    try {
      sessionStore.resetRoundAnswers(req.params.code.toLowerCase())
      res.json({ reset: true })
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/next-round', requireHost, express.json({ limit: '1kb' }), (req, res, next) => {
    try {
      const sessionId = req.params.code.toLowerCase()
      const session = sessionStore.getSession(sessionId)
      const adapter = sessionGames[session.gameId]
      let rounds = session.gameInstanceId ? adapter.size(session.gameInstanceId) : undefined
      if (session.gameInstanceId && sessionStore.isRoundOver(sessionId)) {
        settleRound(sessionId)
        // Elimination games end as soon as one player is left.
        if (adapter.isDecided?.(session.gameInstanceId)) rounds = sessionStore.getGameState(sessionId).currentRound + 1
      }
      const state = sessionStore.advanceRound(sessionId, rounds)
      res.json({ currentRound: state.currentRound, finished: state.finished })
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/sessions/:code/end', requireHost, express.json({ limit: '1kb' }), (req, res, next) => {
    try {
      const state = sessionStore.endSession(req.params.code.toLowerCase())
      res.json({ sessionEnded: state.sessionEnded })
    } catch (e) {
      next(e)
    }
  })

  app.post('/api/scores', express.json({ limit: '1kb' }), (req, res, next) => {
    try {
      const { name, game, score, maxScore, correct, total } = req.body ?? {}
      if (typeof name !== 'string' || !name.trim() || name.length > 100) return res.status(400).json({ error: 'Invalid name' })
      if (!GAME_IDS.includes(game)) return res.status(400).json({ error: 'Invalid game' })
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

  app.post('/api/games/:id/rounds/:round/hint', (req, res, next) => {
    try {
      const round = parseRound(req)
      if (round < 0) return res.status(400).json({ error: 'Invalid round' })
      const { clues } = req.body ?? {}
      if (!Number.isInteger(clues) || clues < 1 || clues > MAX_CLUES) return res.status(400).json({ error: 'Invalid clues' })
      res.json({ hint: store.hint(req.params.id, round, clues) })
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
