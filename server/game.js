import { randomUUID } from 'node:crypto'
import { CATALOG, MULTIPLIER } from './catalog.js'

export const ROUNDS_PER_GAME = 10
export const MAX_CLUES = 3
// Seconds each clue stage lasts; the first, 5-second clip gets the least time.
export const CLUE_STAGE_SECONDS = [20, 30, 30]
// Easy and medium offer four options to pick from; hard asks for the title to be typed.
const CHOICE_LEVELS = ['easy', 'medium']
const GAME_TTL_MS = 2 * 60 * 60 * 1000
const MAX_GAMES = 2000

/** Lowercases and strips accents, punctuation and a leading "the" for forgiving comparison. */
export function normalize(text) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the /, '')
}

export function isCorrect(song, guess) {
  const g = normalize(guess)
  return g !== '' && [song.title, ...(song.aliases ?? [])].some((t) => normalize(t) === g)
}

/** Fewer clues earn more points; harder levels multiply the score. */
export function scoreFor(difficulty, clues) {
  return Math.max(1, MAX_CLUES + 1 - clues) * MULTIPLIER[difficulty]
}

export function shuffle(items) {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/** Word-length pattern such as "_ _ _ _   _ _ _"; `revealFirst` shows the first letter of every word. */
export function maskTitle(title, revealFirst = false) {
  return title
    .split(' ')
    .map((w) => {
      let first = revealFirst
      return w
        .replace(/[A-Za-z0-9\u00C0-\u024F]/g, (ch) => {
          if (!first) return '_ '
          first = false
          return `${ch} `
        })
        .trim()
    })
    .join('   ')
}

export class GameStore {
  constructor(resolvePreview) {
    this.resolvePreview = resolvePreview
    this.games = new Map()
  }

  sweep() {
    const now = Date.now()
    for (const [id, g] of this.games) if (g.expires < now) this.games.delete(id)
  }

  /** Builds a game from songs whose previews resolve; answers never leave the server. */
  async create(difficulty) {
    this.sweep()
    if (this.games.size >= MAX_GAMES) throw Object.assign(new Error('Server busy'), { status: 503 })

    // Some previews are unavailable, so keep drawing from the shuffled pool until the game has a full set of rounds.
    const pool = shuffle(CATALOG[difficulty])
    const rounds = []
    for (let next = 0; next < pool.length && rounds.length < ROUNDS_PER_GAME; ) {
      const batch = pool.slice(next, next + (ROUNDS_PER_GAME - rounds.length) + 2)
      next += batch.length
      const settled = await Promise.allSettled(batch.map((s) => this.resolvePreview(s.query)))
      settled.forEach((r, i) => {
        if (r.status === 'fulfilled' && rounds.length < ROUNDS_PER_GAME) {
          rounds.push({ song: batch[i], previewUrl: r.value, wrong: 0, clueFloor: 1, done: false })
        }
      })
    }
    if (rounds.length === 0) throw Object.assign(new Error('Music service unavailable'), { status: 502 })

    const id = randomUUID()
    this.games.set(id, { difficulty, rounds, expires: Date.now() + GAME_TTL_MS })

    return {
      gameId: id,
      difficulty,
      rounds: rounds.map((r, i) => ({
        audioUrl: `/api/games/${id}/rounds/${i}/audio`,
        hint: maskTitle(r.song.title),
        choices: CHOICE_LEVELS.includes(difficulty)
          ? shuffle([
              r.song.title,
              ...shuffle(CATALOG[difficulty].filter((s) => s.title !== r.song.title))
                .slice(0, 3)
                .map((s) => s.title),
            ])
          : undefined,
      })),
    }
  }

  getRound(gameId, index) {
    const game = this.games.get(gameId)
    const round = game?.rounds[index]
    if (!game || game.expires < Date.now() || !round) {
      throw Object.assign(new Error('Game or round not found'), { status: 404 })
    }
    return { game, round }
  }

  guess(gameId, index, guess, claimedClues) {
    const { game, round } = this.getRound(gameId, index)
    if (round.done) throw Object.assign(new Error('Round already finished'), { status: 409 })

    // Server-tracked wrong guesses and requested hints set a floor so clients cannot claim fewer clues.
    const clues = Math.min(MAX_CLUES, Math.max(claimedClues, 1 + round.wrong, round.clueFloor))
    if (isCorrect(round.song, guess)) {
      round.done = true
      return { correct: true, title: round.song.title, points: scoreFor(game.difficulty, clues) }
    }
    round.wrong += 1
    return { correct: false }
  }

  /** Stateless check used by sessions, where attempts are tracked per player instead of per round. */
  check(gameId, index, guess, clues) {
    const { game, round } = this.getRound(gameId, index)
    if (!isCorrect(round.song, guess)) return { correct: false }
    return { correct: true, title: round.song.title, points: scoreFor(game.difficulty, clues) }
  }

  title(gameId, index) {
    return this.getRound(gameId, index).round.song.title
  }

  /** Solo hint for the given clue level; asking for the letter hint counts as using that clue. */
  hint(gameId, index, clues) {
    const { round } = this.getRound(gameId, index)
    round.clueFloor = Math.max(round.clueFloor, clues)
    return maskTitle(round.song.title, clues >= MAX_CLUES)
  }

  size(gameId) {
    return this.getRound(gameId, 0).game.rounds.length
  }

  giveUp(gameId, index) {
    const { round } = this.getRound(gameId, index)
    if (round.done) throw Object.assign(new Error('Round already finished'), { status: 409 })
    round.done = true
    return { title: round.song.title }
  }
}
