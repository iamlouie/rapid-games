import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import type { IconName } from '../Icon'

export interface GameDef {
  /** URL slug; the game is served at /games/<id>. */
  id: string
  title: string
  description: string
  icon: IconName
  tags: string[]
  component: LazyExoticComponent<ComponentType<{ participant?: string; sessionState?: any }>>
}

// To add a game: create src/games/<id>/, then add one entry here. The home page and routes pick it up.
export const GAMES: GameDef[] = [
  {
    id: 'christmas-song',
    title: 'Jingle Guess',
    description: 'Listen to short clips and name the Christmas song. Easy, medium and hard levels.',
    icon: 'christmasTree',
    tags: ['Music', 'Solo', 'Easy / Medium / Hard'],
    component: lazy(() => import('./christmas-song/ChristmasSongGame')),
  },
  {
    id: 'word-scramble',
    title: 'Word Scramble',
    description: 'Unscramble the letters before the clock runs out. Faster solves and no hints score more.',
    icon: 'inputLetters',
    tags: ['Words', 'Solo', 'Easy / Medium / Hard'],
    component: lazy(() => import('./word-scramble/WordScrambleGame')),
  },
]
