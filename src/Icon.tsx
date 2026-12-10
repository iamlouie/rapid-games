import { Icon as Iconify } from '@iconify/react'
import bell from '@iconify-icons/fluent-emoji-flat/bell'
import checkMark from '@iconify-icons/fluent-emoji-flat/check-mark-button'
import christmasTree from '@iconify-icons/fluent-emoji-flat/christmas-tree'
import crossMark from '@iconify-icons/fluent-emoji-flat/cross-mark'
import crown from '@iconify-icons/fluent-emoji-flat/crown'
import deer from '@iconify-icons/fluent-emoji-flat/deer'
import fire from '@iconify-icons/fluent-emoji-flat/fire'
import gameDie from '@iconify-icons/fluent-emoji-flat/game-die'
import glowingStar from '@iconify-icons/fluent-emoji-flat/glowing-star'
import handRaised from '@iconify-icons/fluent-emoji-flat/raised-hand'
import inputLetters from '@iconify-icons/fluent-emoji-flat/input-latin-uppercase'
import lightBulb from '@iconify-icons/fluent-emoji-flat/light-bulb'
import magnifier from '@iconify-icons/fluent-emoji-flat/magnifying-glass-tilted-left'
import musicalNotes from '@iconify-icons/fluent-emoji-flat/musical-notes'
import partyPopper from '@iconify-icons/fluent-emoji-flat/party-popper'
import pauseButton from '@iconify-icons/fluent-emoji-flat/pause-button'
import playButton from '@iconify-icons/fluent-emoji-flat/play-button'
import santaClaus from '@iconify-icons/fluent-emoji-flat/santa-claus'
import shuffle from '@iconify-icons/fluent-emoji-flat/shuffle-tracks-button'
import snowflake from '@iconify-icons/fluent-emoji-flat/snowflake'
import snowman from '@iconify-icons/fluent-emoji-flat/snowman'
import sparkles from '@iconify-icons/fluent-emoji-flat/sparkles'
import star from '@iconify-icons/fluent-emoji-flat/star'
import stopwatch from '@iconify-icons/fluent-emoji-flat/stopwatch'
import trophy from '@iconify-icons/fluent-emoji-flat/trophy'
import wrappedGift from '@iconify-icons/fluent-emoji-flat/wrapped-gift'

// Fluent Emoji Flat (Microsoft, MIT). Static imports keep the bundle to only the icons used.
const ICONS = {
  bell,
  checkMark,
  christmasTree,
  crossMark,
  crown,
  deer,
  fire,
  gameDie,
  glowingStar,
  handRaised,
  inputLetters,
  lightBulb,
  magnifier,
  musicalNotes,
  partyPopper,
  pauseButton,
  playButton,
  santaClaus,
  shuffle,
  snowflake,
  snowman,
  sparkles,
  star,
  stopwatch,
  trophy,
  wrappedGift,
}

export type IconName = keyof typeof ICONS

/** Decorative colored icon; always paired with visible or screen-reader text by the caller. */
export function Icon({ name, size = 24, className }: { name: IconName; size?: number; className?: string }) {
  return <Iconify icon={ICONS[name]} width={size} height={size} className={className} aria-hidden="true" />
}
