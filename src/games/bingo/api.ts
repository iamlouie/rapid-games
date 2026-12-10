import { hostHeaders } from '../../sessions'

export type Difficulty = 'easy' | 'medium' | 'hard'

export const DIFFICULTY_CONFIG: Record<Difficulty, { label: string; multiplier: number; description: string }> = {
  easy: { label: 'Easy', multiplier: 1, description: 'Complete a line: a row, a column or a diagonal.' },
  medium: { label: 'Medium', multiplier: 2, description: 'Lines, four corners, the plus and the X.' },
  hard: { label: 'Hard', multiplier: 3, description: 'Blackout: mark every square on your card.' },
}

export const LETTERS = ['B', 'I', 'N', 'G', 'O'] as const
export const SIZE = 5
export const FREE_INDEX = 12

/** The column letter a number is called under (B 1-15, I 16-30, N 31-45, G 46-60, O 61-75). */
export const letterFor = (n: number) => LETTERS[Math.floor((n - 1) / 15)]

export const PATTERN_HELP: Record<string, string> = {
  line: 'Mark five in a row: across, down or diagonal.',
  row: 'Mark five in a row across.',
  column: 'Mark five in a column, top to bottom.',
  corners: 'Mark all four corners.',
  x: 'Mark both diagonals to make an X.',
  plus: 'Mark the middle row and the middle column.',
  frame: 'Mark the whole outer edge of the card.',
  blackout: 'Mark every square on the card.',
}

/** One round of a multiplayer game. Only the pattern is public; draw orders and cards stay on the server. */
export interface SessionGame {
  gameId: string
  difficulty: Difficulty
  total: number
  callMs: number
  calls: number
  rounds: Array<{ pattern: string; label: string; examples: number[][] }>
}

export interface CardOffer {
  seed: number
  cells: number[]
}

async function send<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Something went wrong')
  return data as T
}

const post = <T>(url: string, body: unknown) =>
  send<T>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** Game Master: starts rolling the next ball. */
export const rollBall = (code: string) =>
  send<{ rolling: boolean }>(`/api/sessions/${code}/bingo/roll`, { method: 'POST', headers: hostHeaders(code) })

/** Game Master: stops the roll; the server lands the next ball. */
export const stopBall = (code: string) =>
  send<{ drawn: number }>(`/api/sessions/${code}/bingo/stop`, { method: 'POST', headers: hostHeaders(code) })

/** Game Master: turns continuous draw on or off. */
export const setAutoDraw = (code: string, on: boolean) =>
  send<{ auto: boolean }>(`/api/sessions/${code}/bingo/auto`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...hostHeaders(code) },
    body: JSON.stringify({ on }),
  })

export const offerCards = (code: string, playerId: string) =>
  post<{ cards: CardOffer[]; shufflesLeft: number }>(`/api/sessions/${code}/bingo/offer`, { playerId })

export const chooseCard = (code: string, playerId: string, seed: number) =>
  post<{ cells: number[] }>(`/api/sessions/${code}/bingo/choose`, { playerId, seed })

/** The player's card, or null while they are still choosing. */
export const fetchCard = (code: string, playerId: string) =>
  send<{ cells: number[] | null }>(`/api/sessions/${code}/bingo/card?playerId=${encodeURIComponent(playerId)}`)
