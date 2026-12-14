import type { IconName } from '../../Icon'

export type Difficulty = 'easy' | 'medium' | 'hard'

export const DIFFICULTY_CONFIG: Record<Difficulty, { label: string; multiplier: number; description: string }> = {
  easy: { label: 'Easy', multiplier: 1, description: 'Simple questions. 20 seconds each.' },
  medium: { label: 'Medium', multiplier: 2, description: 'Mixed questions. 15 seconds each.' },
  hard: { label: 'Hard', multiplier: 3, description: 'Tricky questions. 10 seconds each.' },
}

export type PowerUp = 'freeze' | 'stepBack' | 'steal' | 'halfTime' | 'shield' | 'swap'

/** What each power-up does, as shown to the player who wins one. */
export const POWER_UPS: Record<PowerUp, { label: string; icon: IconName; blurb: string; needsTarget: boolean; rare?: boolean }> = {
  freeze: { label: 'Freeze', icon: 'snowflake', blurb: 'The target cannot answer the next question.', needsTarget: true },
  stepBack: { label: 'Step Back', icon: 'downArrow', blurb: 'The target drops one step.', needsTarget: true },
  steal: { label: 'Steal a Step', icon: 'moneyBag', blurb: 'Take one step from the target.', needsTarget: true },
  halfTime: { label: 'Half Time', icon: 'hourglass', blurb: 'The target gets half the time on the next question.', needsTarget: true },
  shield: { label: 'Shield', icon: 'shield', blurb: 'Blocks the next sabotage against you.', needsTarget: false },
  swap: { label: 'Swap Places', icon: 'swapArrows', blurb: 'You and the target swap step counts.', needsTarget: true, rare: true },
}

export const isPowerUp = (id: string): id is PowerUp => id in POWER_UPS

/** One multiplayer game. The correct answers stay on the server until a round is over. */
export interface SessionGame {
  gameId: string
  difficulty: Difficulty
  total: number
  players: number
  summit: number
  rounds: Array<{ question: string; category: string; choices: string[] }>
}

export async function playPowerUp(code: string, playerId: string, power: PowerUp, target?: string) {
  const res = await fetch(`/api/sessions/${code}/sabotage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(target ? { playerId, power, target } : { playerId, power }),
  })
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string }
    throw new Error(data.error ?? 'Could not play the power-up')
  }
}
