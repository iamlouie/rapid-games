export type Difficulty = 'easy' | 'medium' | 'hard'

export const MAX_CLUES = 3
/** Seconds each clue lasts; the first, shortest clip gets the least time. */
export const STAGE_SECONDS = [20, 30, 30] as const
/** Seconds of the preview unlocked at each clue level. */
export const SNIPPET_SECONDS = [5, 15, 30] as const

export const DIFFICULTY_CONFIG: Record<Difficulty, { label: string; multiplier: number; description: string }> = {
  easy: { label: 'Easy', multiplier: 1, description: 'Pick from 4 choices. Classic favourites.' },
  medium: { label: 'Medium', multiplier: 2, description: 'Pick from 4 choices. Popular modern & classic hits.' },
  hard: { label: 'Hard', multiplier: 3, description: 'Type the title. Traditional carols & deep cuts.' },
}

export interface RoundData {
  audioUrl: string
  hint: string
  choices?: string[]
}

export interface Game {
  gameId: string
  difficulty: Difficulty
  rounds: RoundData[]
}

export type GuessResult = { correct: false } | { correct: true; title: string; points: number }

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

export const createGame = (difficulty: Difficulty) => post<Game>('/api/games', { difficulty })

export const submitGuess = (g: string, round: number, guess: string, clues: number) =>
  post<GuessResult>(`/api/games/${g}/rounds/${round}/guess`, { guess, clues })

export const giveUp = (g: string, round: number) =>
  post<{ title: string }>(`/api/games/${g}/rounds/${round}/give-up`)

export const fetchHint = (g: string, round: number, clues: number) =>
  post<{ hint: string }>(`/api/games/${g}/rounds/${round}/hint`, { clues })
