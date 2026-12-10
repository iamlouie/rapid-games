import { randomInt, randomUUID } from 'node:crypto'

export const SIZE = 5
export const FREE = (SIZE * SIZE - 1) / 2
export const MAX_NUMBER = 75
export const CARD_OFFERS = 3
export const MAX_SHUFFLES = 10
const GAME_TTL_MS = 2 * 60 * 60 * 1000
const MAX_GAMES = 2000
const MAX_PLAYERS_PER_GAME = 300

const cell = (r, c) => r * SIZE + c
const range = (n) => Array.from({ length: n }, (_, i) => i)
const rows = range(SIZE).map((r) => range(SIZE).map((c) => cell(r, c)))
const cols = range(SIZE).map((c) => range(SIZE).map((r) => cell(r, c)))
const diagonals = [range(SIZE).map((i) => cell(i, i)), range(SIZE).map((i) => cell(i, SIZE - 1 - i))]

/**
 * A pattern is a list of alternatives; a card wins when every cell of any one alternative is marked.
 * `examples` are the shapes shown to players so they know what to fill.
 */
export const PATTERNS = {
  line: { label: 'Any line', shapes: [...rows, ...cols, ...diagonals], examples: [rows[0], cols[0], diagonals[0]] },
  row: { label: 'Any row', shapes: rows, examples: [rows[0]] },
  column: { label: 'Any column', shapes: cols, examples: [cols[0]] },
  corners: { label: 'Four corners', shapes: [[0, SIZE - 1, cell(SIZE - 1, 0), cell(SIZE - 1, SIZE - 1)]] },
  x: { label: 'The X', shapes: [[...new Set(diagonals.flat())]] },
  plus: { label: 'The plus', shapes: [[...new Set([...rows[2], ...cols[2]])]] },
  frame: { label: 'The frame', shapes: [range(SIZE * SIZE).filter((i) => i < SIZE || i >= SIZE * (SIZE - 1) || i % SIZE === 0 || i % SIZE === SIZE - 1)] },
  blackout: { label: 'Blackout (every square)', shapes: [range(SIZE * SIZE)] },
}
for (const p of Object.values(PATTERNS)) p.examples ??= p.shapes

// `callMs` is the pace of continuous draw; the Game Master can also draw one ball at a time.
export const LEVELS = {
  easy: { callMs: 3000, patterns: ['line', 'row', 'column', 'line', 'line'] },
  medium: { callMs: 2500, patterns: ['line', 'corners', 'plus', 'x', 'line'] },
  hard: { callMs: 2000, patterns: Array(5).fill('blackout') },
}

const httpError = (status, message) => Object.assign(new Error(message), { status })

/** Small seeded generator so a card is a pure function of its seed. */
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffled(items, random) {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/** Row-major 5x5 card. Column c holds numbers from its own block of 15 (B 1-15 ... O 61-75); the centre is free (0). */
export function cardFromSeed(seed) {
  const random = rng(seed)
  const columns = range(SIZE).map((c) => shuffled(range(15).map((i) => c * 15 + i + 1), random).slice(0, SIZE))
  const cells = range(SIZE * SIZE).map((i) => columns[i % SIZE][Math.floor(i / SIZE)])
  cells[FREE] = 0
  return cells
}

/** Whether the card has completed the pattern using only numbers that have been called. */
export function isWinning(cells, called, patternId) {
  const set = new Set(called)
  const marked = (i) => i === FREE || set.has(cells[i])
  return PATTERNS[patternId].shapes.some((shape) => shape.every(marked))
}

export class BingoStore {
  constructor() {
    this.games = new Map()
  }

  sweep() {
    const now = Date.now()
    for (const [id, g] of this.games) if (g.expires < now) this.games.delete(id)
  }

  /** One game for a whole session. Draw orders stay on the server; clients only learn numbers as they are called. */
  createShared(difficulty) {
    this.sweep()
    if (this.games.size >= MAX_GAMES) throw httpError(503, 'Server busy')
    const level = LEVELS[difficulty]
    const rounds = level.patterns.map((pattern) => ({
      pattern,
      order: shuffled(range(MAX_NUMBER).map((i) => i + 1), Math.random),
      // Balls drawn so far; continuous draw adds one every callMs until `stopped`. `rolling` is a manual draw in progress.
      count: 0,
      auto: false,
      nextAt: 0,
      rolling: false,
      stopped: false,
    }))
    const id = randomUUID()
    this.games.set(id, { difficulty, rounds, players: new Map(), expires: Date.now() + GAME_TTL_MS })
    return {
      gameId: id,
      difficulty,
      total: rounds.length,
      callMs: level.callMs,
      calls: MAX_NUMBER,
      rounds: rounds.map((r) => ({ pattern: r.pattern, label: PATTERNS[r.pattern].label, examples: PATTERNS[r.pattern].examples })),
    }
  }

  get(id) {
    const game = this.games.get(id)
    if (!game || game.expires < Date.now()) throw httpError(404, 'Game not found')
    return game
  }

  round(id, index) {
    const round = this.get(id).rounds[index]
    if (!round) throw httpError(404, 'Round not found')
    return round
  }

  size(id) {
    return this.get(id).rounds.length
  }

  /** The pattern is public, so the reveal and claim responses show it instead of a secret answer. */
  answer(id, index) {
    return PATTERNS[this.round(id, index).pattern].label
  }

  player(id, playerId) {
    const game = this.get(id)
    let p = game.players.get(playerId)
    if (!p) {
      if (game.players.size >= MAX_PLAYERS_PER_GAME) throw httpError(503, 'Server busy')
      p = { rounds: new Map() }
      game.players.set(playerId, p)
    }
    return p
  }

  /** The player's card choices for one round: dealt offers, shuffles used and the seed kept. */
  slot(id, playerId, index) {
    this.round(id, index)
    const p = this.player(id, playerId)
    let s = p.rounds.get(index)
    if (!s) {
      s = { offers: new Set(), shuffles: 0, chosen: null }
      p.rounds.set(index, s)
    }
    return s
  }

  /** The seed of the card the player used in the closest earlier round, which they keep unless they pick another. */
  carriedSeed(id, playerId, index) {
    const p = this.player(id, playerId)
    for (let r = index - 1; r >= 0; r--) {
      const seed = p.rounds.get(r)?.chosen
      if (seed != null) return seed
    }
    return null
  }

  /** A fresh set of cards to choose from; each shuffle replaces the previous offer. */
  offer(id, playerId, index) {
    const s = this.slot(id, playerId, index)
    if (s.shuffles >= MAX_SHUFFLES) throw httpError(429, 'No more shuffles')
    s.shuffles += 1
    s.offers = new Set(Array.from({ length: CARD_OFFERS }, () => randomInt(2 ** 31)))
    return {
      cards: [...s.offers].map((seed) => ({ seed, cells: cardFromSeed(seed) })),
      shufflesLeft: MAX_SHUFFLES - s.shuffles,
    }
  }

  /** Only a seed the server offered can be kept, so players cannot invent a card. */
  choose(id, playerId, index, seed) {
    const s = this.slot(id, playerId, index)
    if (!s.offers.has(seed)) throw httpError(400, 'Not one of your cards')
    s.chosen = seed
    return cardFromSeed(seed)
  }

  /** The card a player would hold now: their pick for this round, else the one carried over, else none. */
  preview(id, playerId, index) {
    const seed = this.slot(id, playerId, index).chosen ?? this.carriedSeed(id, playerId, index)
    return seed === null ? null : cardFromSeed(seed)
  }

  /** The player's card for the round; with no pick they keep their last card, or get a random one the first time. */
  card(id, playerId, index) {
    const s = this.slot(id, playerId, index)
    s.chosen ??= this.carriedSeed(id, playerId, index) ?? randomInt(2 ** 31)
    return cardFromSeed(s.chosen)
  }

  /** Brings a continuously drawing round up to date; each ball is due `callMs` after the previous one. */
  advance(id, round) {
    if (!round.auto || round.stopped) return
    const { callMs } = LEVELS[this.get(id).difficulty]
    const now = Date.now()
    while (round.count < MAX_NUMBER && round.nextAt <= now) {
      round.count += 1
      round.nextAt += callMs
    }
    if (round.count >= MAX_NUMBER) round.auto = false
  }

  /** The Game Master starts rolling the next ball by hand. Nothing is drawn, so nobody can see the number yet. */
  startRoll(id, index) {
    const round = this.round(id, index)
    this.advance(id, round)
    if (round.stopped) throw httpError(409, 'Round is over')
    if (round.auto) throw httpError(409, 'Pause continuous draw first')
    if (round.rolling) throw httpError(409, 'Already rolling')
    if (round.count >= MAX_NUMBER) throw httpError(409, 'Every number has been called')
    round.rolling = true
  }

  /** Stopping the roll lands the next ball from the server's shuffled order. */
  stopRoll(id, index) {
    const round = this.round(id, index)
    if (round.stopped) throw httpError(409, 'Round is over')
    if (!round.rolling) throw httpError(409, 'Not rolling')
    round.rolling = false
    round.count += 1
    return round.count
  }

  /** Turns continuous draw on (the next ball comes right away) or off. */
  setAuto(id, index, on) {
    const round = this.round(id, index)
    this.advance(id, round)
    if (round.stopped) throw httpError(409, 'Round is over')
    if (on && !round.auto) {
      if (round.rolling) throw httpError(409, 'Stop the roll first')
      if (round.count >= MAX_NUMBER) throw httpError(409, 'Every number has been called')
      round.auto = true
      round.nextAt = Date.now()
    } else if (!on) {
      round.auto = false
    }
  }

  /** Ends the drawing for this round, e.g. when someone wins; the balls already called stay as they are. */
  stop(id, index) {
    const round = this.round(id, index)
    this.advance(id, round)
    round.stopped = true
    round.auto = false
    round.rolling = false
  }

  /** Public view of the draw. A round that is over takes no more balls. */
  live(id, index, over) {
    const round = this.round(id, index)
    if (over) this.stop(id, index)
    this.advance(id, round)
    return { called: round.order.slice(0, round.count), auto: round.auto, rolling: round.rolling }
  }

  /** A claim is valid when the player's own card completes the round's pattern with the balls drawn so far. */
  isCorrect(id, index, playerId) {
    const round = this.round(id, index)
    this.advance(id, round)
    return isWinning(this.card(id, playerId, index), round.order.slice(0, round.count), round.pattern)
  }
}
