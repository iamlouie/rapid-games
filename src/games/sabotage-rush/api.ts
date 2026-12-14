import type { IconName } from '../../Icon'

export type Difficulty = 'easy' | 'medium' | 'hard'

export const DIFFICULTY_CONFIG: Record<Difficulty, { label: string; multiplier: number; description: string }> = {
  easy: { label: 'Easy', multiplier: 1, description: 'Simple questions. 20 seconds each. Climb 10 steps to win.' },
  medium: { label: 'Medium', multiplier: 2, description: '15 seconds. Climb 12 steps. Bonus questions, and the leader gets 2 seconds less.' },
  hard: {
    label: 'Hard',
    multiplier: 3,
    description: 'A shrinking clock, 15 steps, and wrong answers cost a step. Timed power-ups and chaos questions.',
  },
}

export type PowerUp = 'freeze' | 'stepBack' | 'steal' | 'halfTime' | 'shield' | 'swap' | 'slow' | 'reflect'

export type QuestionType = 'classic' | 'tf' | 'word' | 'fill' | 'emoji' | 'unscramble' | 'odd' | 'riddle'

export const QUESTION_LABELS: Record<QuestionType, string> = {
  classic: 'Quiz',
  tf: 'True or False',
  word: 'Guess the Word',
  fill: 'Fill in the Blank',
  emoji: 'Emoji Guess',
  unscramble: 'Unscramble',
  odd: 'Odd One Out',
  riddle: 'Riddle',
}

/** What each power-up does, as shown to the player who wins one. */
export const POWER_UPS: Record<PowerUp, { label: string; icon: IconName; blurb: string; needsTarget: boolean; rare?: boolean }> = {
  freeze: { label: 'Freeze', icon: 'snowflake', blurb: 'The target cannot answer the next question.', needsTarget: true },
  stepBack: { label: 'Step Back', icon: 'downArrow', blurb: 'The target drops one step.', needsTarget: true },
  steal: { label: 'Steal a Step', icon: 'moneyBag', blurb: 'Take one step from the target.', needsTarget: true },
  halfTime: { label: 'Half Time', icon: 'hourglass', blurb: 'The target gets half the time on the next question.', needsTarget: true },
  shield: { label: 'Shield', icon: 'shield', blurb: 'Blocks the next sabotage against you.', needsTarget: false },
  swap: { label: 'Swap Places', icon: 'swapArrows', blurb: 'You and the target swap step counts.', needsTarget: true, rare: true },
  slow: { label: 'Slow Start', icon: 'snail', blurb: 'The target cannot answer for the first part of the next question.', needsTarget: true },
  reflect: { label: 'Reflect', icon: 'mirror', blurb: 'Bounces the next sabotage against you back at whoever sent it.', needsTarget: false },
}

export const isPowerUp = (id: string): id is PowerUp => id in POWER_UPS

export interface SessionRound {
  type: QuestionType
  question: string
  category: string
  /** The clue shown with the question: emoji, a word with missing letters, or scrambled letters. */
  display?: string
  choices: string[]
  /** A bonus question is worth two steps. */
  bonus?: boolean
}

/** The level's rules, shown before a round starts. */
export interface Rules {
  summit: number
  offers: number
  wrongPenalty: number
  bonus: boolean
  leaderSeconds: number
  chaos: boolean
  powerSeconds: number
  shrinking: boolean
}

export type ChaosEvent = 'double' | 'blackout' | 'podium'

export const CHAOS_TEXT: Record<ChaosEvent, { title: string; text: string }> = {
  double: { title: 'Double or nothing!', text: 'Right answers climb twice as far, and wrong answers lose twice as much.' },
  blackout: { title: 'Blackout!', text: 'No power-up can be won on this question.' },
  podium: { title: 'Podium rush!', text: 'Only the first 3 right answers climb.' },
}

/** One multiplayer game. The correct answers stay on the server until a round is over. */
export interface SessionGame {
  gameId: string
  difficulty: Difficulty
  total: number
  players: number
  summit: number
  rules: Rules
  rounds: SessionRound[]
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
