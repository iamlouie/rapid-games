export type Difficulty = 'easy' | 'medium' | 'hard'

export const DIFFICULTY_CONFIG: Record<Difficulty, { label: string; multiplier: number; description: string; max: number }> = {
  easy: { label: 'Easy', multiplier: 1, max: 20, description: 'Find the number you are shown among 1-20. 20 seconds each.' },
  medium: {
    label: 'Medium',
    multiplier: 2,
    max: 50,
    description: 'Solve an add or subtract sum, then find the answer among 1-50. Numbers move after a wrong tap. 25 seconds each.',
  },
  hard: {
    label: 'Hard',
    multiplier: 3,
    max: 100,
    description: 'Solve a sum (+ − × ÷), then find the answer among 1-100. Numbers keep moving. 30 seconds each.',
  },
}

/** A plain number to find (easy) or a sum to solve first (medium and hard). */
export type QuestionKind = 'number' | 'equation'

export interface RoundData {
  index: number
  kind: QuestionKind
  question: string
}

export interface Game {
  gameId: string
  difficulty: Difficulty
  total: number
  max: number
  timeLimit: number
  maxScore: number
  round: RoundData
}

/** One round of a multiplayer game. Only the question is public; the answer stays on the server. */
export interface SessionGame {
  gameId: string
  difficulty: Difficulty
  total: number
  max: number
  rounds: Array<{ kind: QuestionKind; question: string }>
}

/** How often the numbers move on their own, per level. Easy and medium stay still until a wrong tap. */
export const MOVE_EVERY_MS: Record<Difficulty, number | undefined> = { easy: undefined, medium: undefined, hard: 3000 }

interface Progress {
  correctCount: number
  finished: boolean
  score: number
}

/** Guesses per number, matching multiplayer rounds. */
export const MAX_ATTEMPTS = 3

export type TapResult =
  | ({ correct: true; points: number } & Progress)
  // A miss: the final one (no attempts left) also ends the round and reveals the answer.
  | { correct: false; penalty: number; attemptsLeft: number; score: number }
  | ({ correct: false; penalty: number; attemptsLeft: 0; target: number } & Progress)
export type SkipResult = { target: number } & Progress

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

const base = '/api/findnumber/games'

export const createGame = (difficulty: Difficulty) => post<Game>(base, { difficulty })
export const tap = (id: string, number: number) => post<TapResult>(`${base}/${id}/tap`, { number })
export const skip = (id: string) => post<SkipResult>(`${base}/${id}/skip`)
export const next = (id: string) => post<{ round: RoundData }>(`${base}/${id}/next`)
