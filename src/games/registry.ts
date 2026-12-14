import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import type { IconName } from '../Icon'
import { DIFFICULTY_CONFIG as jingleLevels } from './christmas-song/api'
import { DIFFICULTY_CONFIG as scrambleLevels } from './word-scramble/api'
import { DIFFICULTY_CONFIG as findNumberLevels } from './find-number/api'
import { DIFFICULTY_CONFIG as bingoLevels } from './bingo/api'
import { DIFFICULTY_CONFIG as survivorLevels } from './survivor-quiz/api'
import { DIFFICULTY_CONFIG as sabotageLevels } from './sabotage-rush/api'

type Difficulty = 'easy' | 'medium' | 'hard'

export interface GameDef {
  /** URL slug; the game is served at /games/<id>. */
  id: string
  title: string
  description: string
  icon: IconName
  tags: string[]
  /** What each difficulty means in this game; shown wherever the Game Master picks one. */
  levels: Record<Difficulty, { label: string; description: string }>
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
    levels: jingleLevels,
    component: lazy(() => import('./christmas-song/ChristmasSongGame')),
  },
  {
    id: 'word-scramble',
    title: 'Word Scramble',
    description: 'Unscramble the letters before the clock runs out. Faster solves and no hints score more.',
    icon: 'inputLetters',
    tags: ['Words', 'Solo', 'Easy / Medium / Hard'],
    levels: scrambleLevels,
    component: lazy(() => import('./word-scramble/WordScrambleGame')),
  },
  {
    id: 'find-number',
    title: 'Find the Number',
    description: 'Numbers are scattered all over the screen. Spot and tap the one you are asked for, as fast as you can.',
    icon: 'magnifier',
    tags: ['Numbers', 'Solo', 'Easy / Medium / Hard'],
    levels: findNumberLevels,
    component: lazy(() => import('./find-number/FindNumberGame')),
  },
  {
    id: 'bingo',
    title: 'Bingo',
    description: 'Choose a card, mark the numbers as they are called, and shout BINGO first. Numbers keep coming until someone wins.',
    icon: 'gameDie',
    tags: ['Numbers', 'Multiplayer', 'Easy / Medium / Hard'],
    levels: bingoLevels,
    component: lazy(() => import('./bingo/BingoGame')),
  },
  {
    id: 'survivor-quiz',
    title: 'Survivor Quiz',
    description: 'Answer before time runs out. Three wrong answers knock you out, and the last player standing wins.',
    icon: 'fire',
    tags: ['Quiz', 'Multiplayer', 'Easy / Medium / Hard'],
    levels: survivorLevels,
    component: lazy(() => import('./survivor-quiz/SurvivorQuizGame')),
  },
  {
    id: 'sabotage-rush',
    title: 'Sabotage Rush',
    description: 'Climb a step for every right answer. The fastest correct player earns a power-up to freeze or sabotage a rival. First to the top wins.',
    icon: 'snowflake',
    tags: ['Quiz', 'Multiplayer', 'Easy / Medium / Hard'],
    levels: sabotageLevels,
    component: lazy(() => import('./sabotage-rush/SabotageRushGame')),
  },
]
