export type Difficulty = 'easy' | 'medium' | 'hard'

export const DIFFICULTY_CONFIG: Record<Difficulty, { label: string; multiplier: number; description: string }> = {
  easy: { label: 'Easy', multiplier: 1, description: 'Simple questions. 20 seconds each.' },
  medium: { label: 'Medium', multiplier: 2, description: 'Mixed questions. 15 seconds each.' },
  hard: { label: 'Hard', multiplier: 3, description: 'Tricky questions. 10 seconds each.' },
}

/** One multiplayer game. The correct answers stay on the server until a round is over. */
export interface SessionGame {
  gameId: string
  difficulty: Difficulty
  total: number
  players: number
  rounds: Array<{ question: string; category: string; choices: string[] }>
}
