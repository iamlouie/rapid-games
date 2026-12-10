export type Difficulty = 'easy' | 'medium' | 'hard'

export const DIFFICULTY_CONFIG: Record<Difficulty, { label: string; multiplier: number; description: string }> = {
  easy: { label: 'Easy', multiplier: 1, description: 'Short 4-5 letter words. 45 seconds each.' },
  medium: { label: 'Medium', multiplier: 2, description: '6-8 letter words. Letters re-shuffle every 3 seconds. 60 seconds each.' },
  hard: { label: 'Hard', multiplier: 3, description: 'Long 9-13 letter words. Letters re-shuffle and hide briefly. 75 seconds each.' },
}

/** How the letter tiles behave: stay put, re-shuffle by themselves, or also hide and reappear. */
export type LetterMode = 'still' | 'shuffle' | 'shuffle-hide'

export const LETTER_MODE: Record<Difficulty, LetterMode> = { easy: 'still', medium: 'shuffle', hard: 'shuffle-hide' }

export interface RoundData {
  index: number
  letters: string
  theme: string
  hint: string
}

export interface Game {
  gameId: string
  difficulty: Difficulty
  total: number
  timeLimit: number
  maxScore: number
  round: RoundData
}

/** One round of a multiplayer game; the theme and answer stay on the server until their clue unlocks. */
export interface SessionRound {
  letters: string
  hint: string
}

export interface SessionGame {
  gameId: string
  difficulty: Difficulty
  total: number
  rounds: SessionRound[]
}

interface Progress {
  correctCount: number
  finished: boolean
  score: number
}

export type GuessResult = { correct: false } | ({ correct: true; word: string; points: number } & Progress)
export type SkipResult = { word: string } & Progress
export interface HintResult {
  hint: string
  hintsUsed: number
  maxHints: number
}

async function post<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Something went wrong')
  return data as T
}

const base = '/api/scramble/games'

export const createGame = (difficulty: Difficulty) => post<Game>(base, { difficulty })
export const guess = (id: string, g: string) => post<GuessResult>(`${base}/${id}/guess`, { guess: g })
export const hint = (id: string) => post<HintResult>(`${base}/${id}/hint`)
export const skip = (id: string) => post<SkipResult>(`${base}/${id}/skip`)
export const next = (id: string) => post<{ round: RoundData }>(`${base}/${id}/next`)
