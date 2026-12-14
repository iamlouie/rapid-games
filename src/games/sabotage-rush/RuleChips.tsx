import { Icon, type IconName } from '../../Icon'
import type { Rules } from './api'

/** The level's special rules in a few words, shown while players wait for a round to start. */
export function RuleChips({ rules }: { rules: Rules }) {
  const chips: Array<{ icon: IconName; text: string }> = [{ icon: 'mountain', text: `${rules.summit} steps to the top` }]
  if (rules.bonus) chips.push({ icon: 'star', text: 'Bonus questions: 2 steps' })
  if (rules.leaderSeconds > 0) chips.push({ icon: 'crown', text: `Leader gets ${rules.leaderSeconds}s less` })
  if (rules.shrinking) chips.push({ icon: 'stopwatch', text: 'The clock shrinks every question' })
  if (rules.wrongPenalty > 0) chips.push({ icon: 'crossMark', text: `Wrong answer: lose ${rules.wrongPenalty} step` })
  if (rules.powerSeconds > 0) chips.push({ icon: 'hourglass', text: `Play a power-up within ${rules.powerSeconds}s` })
  if (rules.chaos) chips.push({ icon: 'gameDie', text: 'Chaos questions' })
  return (
    <ul className="rule-chips" aria-label="Rules for this level">
      {chips.map((c) => (
        <li key={c.text}>
          <Icon name={c.icon} size={18} /> {c.text}
        </li>
      ))}
    </ul>
  )
}
