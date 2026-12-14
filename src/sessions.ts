const HOST_TOKEN_PREFIX = 'host-token:'

/** Host credential returned at session creation; kept per tab so Game Master calls can prove who they are. */
export const hostHeaders = (code: string): Record<string, string> => {
  const token = sessionStorage.getItem(HOST_TOKEN_PREFIX + code.toUpperCase())
  return token ? { 'X-Host-Token': token } : {}
}

export async function createSession(gameId: string, difficulty: string) {
  const res = await fetch('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ gameId, difficulty }),
  })
  if (!res.ok) throw new Error('Failed to create session')
  const data = (await res.json()) as { code: string; sessionId: string; hostToken: string }
  sessionStorage.setItem(HOST_TOKEN_PREFIX + data.code.toUpperCase(), data.hostToken)
  return { code: data.code, sessionId: data.sessionId }
}

async function readError(res: Response, fallback: string): Promise<Error> {
  const data = (await res.json().catch(() => ({}))) as { error?: string }
  return new Error(data.error ?? fallback)
}

export async function joinSession(code: string, name: string, avatar?: string) {
  const res = await fetch(`/api/sessions/${code}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(avatar ? { name, avatar } : { name }),
  })
  if (!res.ok) throw await readError(res, 'Failed to join session')
  return res.json()
}

export async function getSessionParticipants(
  code: string,
): Promise<Array<{ playerId: string; name: string; avatar?: string; joinedAt: number }>> {
  const res = await fetch(`/api/sessions/${code}/participants`)
  if (!res.ok) throw new Error('Failed to load participants')
  return res.json()
}

export type Participant = { playerId: string; name: string; avatar?: string; joinedAt: number }

/** The server sends a ping about every 15 seconds; a silent stream longer than this is treated as dead. */
const LIVE_TIMEOUT_MS = 40_000

export interface SessionWatcher {
  stop: () => void
  /** True while the push stream is delivering; callers poll only when it is not. */
  isLive: () => boolean
}

/**
 * Opens the server's event stream so state changes (and, for the Game Master, the participant list) arrive the
 * moment they happen. If the stream cannot be opened or goes quiet, `isLive()` turns false so callers can poll.
 */
export function watchSession(
  code: string,
  options: { playerId?: string; participants?: boolean },
  handlers: { onState?: (state: SessionGameState) => void; onParticipants?: (list: Participant[]) => void },
): SessionWatcher {
  if (typeof EventSource === 'undefined') return { stop: () => {}, isLive: () => false }

  const params = new URLSearchParams()
  if (options.playerId) params.set('playerId', options.playerId)
  if (options.participants) params.set('participants', '1')
  const source = new EventSource(`/api/sessions/${encodeURIComponent(code)}/events?${params}`)
  let lastMessageAt = 0
  const seen = () => {
    lastMessageAt = Date.now()
  }

  source.addEventListener('state', (e) => {
    seen()
    handlers.onState?.(JSON.parse((e as MessageEvent<string>).data) as SessionGameState)
  })
  source.addEventListener('participants', (e) => {
    seen()
    handlers.onParticipants?.(JSON.parse((e as MessageEvent<string>).data) as Participant[])
  })
  source.addEventListener('ping', seen)
  source.addEventListener('gone', () => source.close())

  return {
    stop: () => source.close(),
    isLive: () => source.readyState === EventSource.OPEN && Date.now() - lastMessageAt < LIVE_TIMEOUT_MS,
  }
}

export async function startSessionGame(code: string, difficulty?: string) {
  const res = await fetch(`/api/sessions/${code}/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...hostHeaders(code) },
    body: JSON.stringify(difficulty ? { difficulty } : {}),
  })
  if (!res.ok) throw await readError(res, 'Failed to start game')
  return res.json()
}

export interface Standing {
  id: string
  name: string
  roundPoints: number
  roundPenalty: number
  roundCorrect: boolean
  answered: boolean
  attempts: number
  total: number
  /** Total response time in milliseconds (missed rounds count in full); ranks players on equal points. */
  totalMs: number
  correct: number
}

export interface SkylinePlayer {
  id: string
  name: string
  avatar?: string
  steps: number
}

export interface SabotageEffect {
  /** The round the sabotage applies to; with the game id it identifies one play. */
  round: number
  power: string
  by: string
  byId: string
  target?: string
  targetId?: string
  blocked: boolean
  fizzled: boolean
  /** The sabotage hit a reflector and went back at the player who sent it. */
  reflected?: boolean
}

export interface SessionGameState {
  started: boolean
  startedAt: number | null
  answerRevealed?: string | null
  /** Names of the players who won the round, in games that run until someone wins. */
  winners?: string[]
  /** Numbers called so far this round (Bingo). */
  called?: number[]
  /** Whether Bingo balls are being drawn continuously. */
  auto?: boolean
  /** Survivor Quiz: public ids of the players still in, who is out and in which round, strikes so far, and whether I am still in. */
  survivors?: string[]
  out?: Record<string, number>
  strikes?: Record<string, number>
  maxStrikes?: number
  /** Survivor Quiz: public ids of players who took a strike this round, sent once it is over. */
  struck?: string[]
  alive?: boolean
  /** Survivor Quiz: the correct option, sent once the round is over. */
  correct?: string
  /** Sabotage Rush: steps to reach the top, every player with their steps, and my own status effects. */
  summit?: number
  players?: SkylinePlayer[]
  frozen?: boolean
  squeezed?: boolean
  /** Sabotage Rush: a slow start holds my answers back for this many ms at the start of the round. */
  slowed?: boolean
  slowMs?: number
  /** My own clock for the question in ms (shorter for the leader), and whether I am being handicapped as the leader. */
  limitMs?: number
  handicapped?: boolean
  /** Bonus question (worth two steps) and the chaos event of this question, if any. */
  bonus?: boolean
  chaos?: 'double' | 'blackout' | 'podium'
  /** How many steps I gained (or lost) when this round closed. */
  stepDelta?: number
  shield?: boolean
  reflect?: boolean
  /** The sabotage coming into force this round (or the next one while a round is over). */
  effect?: SabotageEffect
  /** Who won the right to play a power-up, while it can still be played. */
  powerHolder?: string
  /** Only for that player: the power-ups on offer and who can be targeted. */
  offer?: { options: string[]; used: boolean; expiresAt?: number; targets: Array<{ id: string; name: string; avatar?: string }> }
  /** A ball is rolling and has not landed yet (Bingo). */
  rolling?: boolean
  currentRound?: number
  sessionEnded?: boolean
  finished?: boolean
  difficulty?: string
  /** Identifies the game being played; it changes when the Game Master starts a new one. */
  gameId?: string | null
  roundStartedAt?: number | null
  clues?: number
  /** Range of points a correct answer earns at the current clue level. */
  maxPoints?: number
  minPoints?: number
  /** Guesses each player gets this round: 1 for multiple choice, more for free text. */
  maxAttempts?: number
  /** Title pattern including the first letter; only present once the final clue is unlocked. */
  hint?: string
  /** Category of the answer; only present once clue 2 is unlocked. */
  theme?: string
  roundSeconds?: number
  /** How many clue stages a round has; games without clues report 1. */
  maxClues?: number
  serverNow?: number
  roundOver?: boolean
  answered?: number
  /** Players who have made at least one guess this round, including those who are still trying. */
  attempted?: number
  total?: number
  me?: { id: string; answered: boolean; attempts: number; roundPoints: number; roundPenalty: number; roundCorrect: boolean; total: number }
  standings?: Standing[]
}

const STATE_CACHE_MS = 900
const stateCache = new Map<string, { at: number; request: Promise<SessionGameState> }>()
const stateEtags = new Map<string, { etag: string; state: SessionGameState }>()

/**
 * Concurrent callers (several components polling the same session) share one request; results are reused for
 * under a second. Pass `fresh` to always hit the server. Unchanged state comes back as a 304 and the previous
 * object is returned as is, so callers can detect "nothing changed" by identity.
 */
export function getSessionGameState(code: string, playerId?: string, fresh = false): Promise<SessionGameState> {
  const key = `${code}:${playerId ?? ''}`
  const cached = stateCache.get(key)
  if (!fresh && cached && Date.now() - cached.at < STATE_CACHE_MS) return cached.request

  const query = playerId ? `?playerId=${encodeURIComponent(playerId)}` : ''
  const known = stateEtags.get(key)
  const request = fetch(`/api/sessions/${code}/state${query}`, {
    headers: known ? { 'If-None-Match': known.etag } : {},
  }).then(async (res) => {
    const serverNow = Number(res.headers.get('X-Server-Time')) || undefined
    if (res.status === 304 && known) {
      // Only the clock moved; keep the same object but refresh it for offset calculations.
      if (serverNow) known.state.serverNow = serverNow
      return known.state
    }
    if (!res.ok) throw new Error('Failed to load game state')
    const state = (await res.json()) as SessionGameState
    const etag = res.headers.get('ETag')
    if (etag) stateEtags.set(key, { etag, state })
    else stateEtags.delete(key)
    return state
  })
  stateCache.set(key, { at: Date.now(), request })
  // A failed request must not be served from the cache.
  request.catch(() => {
    if (stateCache.get(key)?.request === request) stateCache.delete(key)
  })
  return request
}

export async function getSessionGame<T>(code: string): Promise<T> {
  const res = await fetch(`/api/sessions/${code}/game`)
  if (!res.ok) throw await readError(res, 'Failed to load game')
  return res.json()
}

export type SessionGuessResult =
  | { correct: false; penalty: number; attemptsLeft: number }
  | { correct: true; title: string; points: number }

export async function submitSessionGuess(code: string, playerId: string, guess: string): Promise<SessionGuessResult> {
  const res = await fetch(`/api/sessions/${code}/guess`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId, guess }),
  })
  if (!res.ok) throw await readError(res, 'Failed to submit answer')
  return res.json()
}

/** Starts the round clock; called by the Game Master when the clip is first played. */
export async function startSessionRound(code: string) {
  const res = await fetch(`/api/sessions/${code}/round-start`, { method: 'POST', headers: hostHeaders(code) })
  if (!res.ok) throw await readError(res, 'Failed to start round')
}

export async function unlockSessionClue(code: string) {
  const res = await fetch(`/api/sessions/${code}/clue`, { method: 'POST', headers: hostHeaders(code) })
  if (!res.ok) throw await readError(res, 'Failed to unlock clue')
}

export async function saveSessionScore(
  code: string,
  playerId: string,
  name: string,
  game: 'christmas-song' | 'word-scramble' | 'find-number',
  score: number,
  maxScore: number,
  correct: number,
  total: number,
) {
  const res = await fetch(`/api/sessions/${code}/scores`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId, name, game, score, maxScore, correct, total }),
  })
  if (!res.ok) throw new Error('Failed to save score')
}

export async function getSessionLeaderboard(code: string): Promise<Array<{ name: string; score: number; plays: number }>> {
  const res = await fetch(`/api/sessions/${code}/leaderboard`)
  if (!res.ok) throw new Error('Failed to load leaderboard')
  return res.json()
}

export async function revealSessionAnswer(code: string, answer?: string): Promise<{ revealed: boolean; answer: string }> {
  const res = await fetch(`/api/sessions/${code}/reveal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...hostHeaders(code) },
    body: JSON.stringify(answer ? { answer } : {}),
  })
  if (!res.ok) throw await readError(res, 'Failed to reveal answer')
  return res.json()
}

export async function getRoundLeaderboard(code: string): Promise<Array<{ name: string; score: number; maxScore: number; correct: number; total: number }>> {
  const res = await fetch(`/api/sessions/${code}/round-leaderboard`)
  if (!res.ok) throw new Error('Failed to load round leaderboard')
  return res.json()
}

export async function recordRoundAnswer(code: string, playerId: string, name: string, answered: boolean = true) {
  const res = await fetch(`/api/sessions/${code}/answer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId, name, answered }),
  })
  if (!res.ok) throw new Error('Failed to record answer')
  return res.json()
}

export async function getAnswerCount(code: string): Promise<{ answered: number; total: number }> {
  const res = await fetch(`/api/sessions/${code}/answer-count`)
  if (!res.ok) throw new Error('Failed to get answer count')
  return res.json()
}

export async function resetRoundAnswers(code: string) {
  const res = await fetch(`/api/sessions/${code}/reset-round`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...hostHeaders(code) },
    body: JSON.stringify({}),
  })
  if (!res.ok) throw new Error('Failed to reset round')
  return res.json()
}

export async function advanceRound(code: string) {
  const res = await fetch(`/api/sessions/${code}/next-round`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...hostHeaders(code) },
    body: JSON.stringify({}),
  })
  if (!res.ok) throw new Error('Failed to advance round')
  return res.json()
}

export async function endSession(code: string) {
  const res = await fetch(`/api/sessions/${code}/end`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...hostHeaders(code) },
    body: JSON.stringify({}),
  })
  if (!res.ok) throw new Error('Failed to end session')
  return res.json()
}


