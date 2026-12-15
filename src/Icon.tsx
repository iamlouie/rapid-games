import { Icon as Iconify } from '@iconify/react'
import bear from '@iconify-icons/fluent-emoji-flat/bear'
import bell from '@iconify-icons/fluent-emoji-flat/bell'
import cat from '@iconify-icons/fluent-emoji-flat/cat-face'
import checkMark from '@iconify-icons/fluent-emoji-flat/check-mark-button'
import christmasTree from '@iconify-icons/fluent-emoji-flat/christmas-tree'
import crossMark from '@iconify-icons/fluent-emoji-flat/cross-mark'
import crown from '@iconify-icons/fluent-emoji-flat/crown'
import deer from '@iconify-icons/fluent-emoji-flat/deer'
import dog from '@iconify-icons/fluent-emoji-flat/dog-face'
import downArrow from '@iconify-icons/fluent-emoji-flat/down-arrow'
import fire from '@iconify-icons/fluent-emoji-flat/fire'
import fox from '@iconify-icons/fluent-emoji-flat/fox'
import frog from '@iconify-icons/fluent-emoji-flat/frog'
import gameDie from '@iconify-icons/fluent-emoji-flat/game-die'
import glowingStar from '@iconify-icons/fluent-emoji-flat/glowing-star'
import handRaised from '@iconify-icons/fluent-emoji-flat/raised-hand'
import hourglass from '@iconify-icons/fluent-emoji-flat/hourglass-not-done'
import inputLetters from '@iconify-icons/fluent-emoji-flat/input-latin-uppercase'
import koala from '@iconify-icons/fluent-emoji-flat/koala'
import lightBulb from '@iconify-icons/fluent-emoji-flat/light-bulb'
import lion from '@iconify-icons/fluent-emoji-flat/lion'
import magnifier from '@iconify-icons/fluent-emoji-flat/magnifying-glass-tilted-left'
import moneyBag from '@iconify-icons/fluent-emoji-flat/money-bag'
import monkey from '@iconify-icons/fluent-emoji-flat/monkey-face'
import mirror from '@iconify-icons/fluent-emoji-flat/mirror'
import mountain from '@iconify-icons/fluent-emoji-flat/snow-capped-mountain'
import musicalNotes from '@iconify-icons/fluent-emoji-flat/musical-notes'
import octopus from '@iconify-icons/fluent-emoji-flat/octopus'
import partyPopper from '@iconify-icons/fluent-emoji-flat/party-popper'
import pauseButton from '@iconify-icons/fluent-emoji-flat/pause-button'
import playButton from '@iconify-icons/fluent-emoji-flat/play-button'
import santaClaus from '@iconify-icons/fluent-emoji-flat/santa-claus'
import shuffle from '@iconify-icons/fluent-emoji-flat/shuffle-tracks-button'
import snowflake from '@iconify-icons/fluent-emoji-flat/snowflake'
import snail from '@iconify-icons/fluent-emoji-flat/snail'
import snowman from '@iconify-icons/fluent-emoji-flat/snowman'
import sparkles from '@iconify-icons/fluent-emoji-flat/sparkles'
import star from '@iconify-icons/fluent-emoji-flat/star'
import stopwatch from '@iconify-icons/fluent-emoji-flat/stopwatch'
import trophy from '@iconify-icons/fluent-emoji-flat/trophy'
import wrappedGift from '@iconify-icons/fluent-emoji-flat/wrapped-gift'
import owl from '@iconify-icons/fluent-emoji-flat/owl'
import panda from '@iconify-icons/fluent-emoji-flat/panda'
import penguin from '@iconify-icons/fluent-emoji-flat/penguin'
import rabbit from '@iconify-icons/fluent-emoji-flat/rabbit-face'
import shield from '@iconify-icons/fluent-emoji-flat/shield'
import swapArrows from '@iconify-icons/fluent-emoji-flat/counterclockwise-arrows-button'
import tiger from '@iconify-icons/fluent-emoji-flat/tiger-face'
import unicorn from '@iconify-icons/fluent-emoji-flat/unicorn'

// Fluent Emoji Flat (Microsoft, MIT). Static imports keep the bundle to only the icons used.
const ICONS = {
  bear,
  bell,
  cat,
  checkMark,
  christmasTree,
  crossMark,
  crown,
  deer,
  dog,
  downArrow,
  fire,
  fox,
  frog,
  gameDie,
  glowingStar,
  handRaised,
  hourglass,
  inputLetters,
  koala,
  lightBulb,
  lion,
  magnifier,
  moneyBag,
  mirror,
  monkey,
  mountain,
  musicalNotes,
  octopus,
  owl,
  panda,
  partyPopper,
  pauseButton,
  penguin,
  playButton,
  rabbit,
  santaClaus,
  shield,
  shuffle,
  snail,
  snowflake,
  snowman,
  sparkles,
  star,
  stopwatch,
  swapArrows,
  tiger,
  trophy,
  unicorn,
  wrappedGift,
}

export type IconName = keyof typeof ICONS

/** Decorative colored icon; always paired with visible or screen-reader text by the caller. */
export function Icon({ name, size = 24, className }: { name: IconName; size?: number; className?: string }) {
  return <Iconify icon={ICONS[name]} width={size} height={size} className={className} aria-hidden="true" />
}
