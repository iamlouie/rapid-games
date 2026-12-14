import type { IconName } from '../../Icon'
import type { SabotageEffect } from '../../sessions'
import { POWER_UPS, isPowerUp, type PowerUp } from './api'

/** One line for everyone about a sabotage; `when` says whether it applies now or to the next question. */
export function describeEffect(effect: SabotageEffect, when: string): { icon: IconName; text: string } {
  const power: PowerUp = isPowerUp(effect.power) ? effect.power : 'freeze'
  const { icon, label } = POWER_UPS[power]
  const { by } = effect
  const target = effect.target ?? 'a player'
  if (power === 'shield') return { icon, text: 'Your shield is up. It blocks the next sabotage against you.' }
  if (power === 'reflect') return { icon, text: 'Your mirror is up. It bounces the next sabotage back at whoever sends it.' }
  if (effect.reflected && effect.blocked) return { icon: 'shield', text: `${target} reflected ${by}'s ${label}, but ${by}'s shield stopped it!` }
  if (effect.blocked) return { icon: 'shield', text: `${target}'s shield blocked ${by}'s ${label}!` }
  if (effect.reflected) return { icon: 'mirror', text: `${target} reflected ${by}'s ${label} right back at them!` }
  if (effect.fizzled) return { icon, text: `${by} went after ${target}, but they had no steps to take!` }
  switch (power) {
    case 'freeze':
      return { icon, text: `${by} froze ${target} for ${when}!` }
    case 'halfTime':
      return { icon, text: `${by} cut ${target}'s time in half for ${when}!` }
    case 'slow':
      return { icon, text: `${by} slowed ${target} down for ${when}!` }
    case 'stepBack':
      return { icon, text: `${by} pushed ${target} back one step!` }
    case 'steal':
      return { icon, text: `${by} stole a step from ${target}!` }
    default:
      return { icon, text: `${by} swapped places with ${target}!` }
  }
}
