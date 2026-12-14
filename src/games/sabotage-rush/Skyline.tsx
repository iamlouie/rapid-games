import type { CSSProperties } from 'react'
import { Avatar } from '../../Avatar'
import { AVATARS } from '../../avatars'
import { Icon } from '../../Icon'
import type { SabotageEffect, SkylinePlayer } from '../../sessions'
import './sabotage.css'

interface SkylineProps {
  players: SkylinePlayer[]
  summit: number
  meId?: string
  /** The sabotage in force; a frozen player is marked on their bar. */
  effect?: SabotageEffect
  compact?: boolean
}

/** Every player is a tower: the more steps climbed, the taller it grows toward the top line. */
export function Skyline({ players, summit, meId, effect, compact }: SkylineProps) {
  if (players.length === 0) return null
  const best = Math.max(...players.map((p) => p.steps))
  // Equal steps share a rank.
  const rankOf = (p: SkylinePlayer) => 1 + players.filter((o) => o.steps > p.steps).length
  const frozenId = effect?.power === 'freeze' && !effect.blocked ? effect.targetId : undefined

  return (
    <div className={`skyline${compact ? ' compact' : ''}`} role="group" aria-label={`Race to the top: ${summit} steps to win`}>
      <div className="skyline-top" aria-hidden="true">
        <Icon name="mountain" size={20} /> Top: {summit} steps
      </div>
      <ol className="skyline-bars">
        {players.map((p) => {
          const rank = rankOf(p)
          const leading = p.steps > 0 && p.steps === best
          return (
            <li
              key={p.id}
              className={`tower${p.id === meId ? ' me' : ''}`}
              style={{ '--tower-color': AVATARS.find((a) => a.id === p.avatar)?.color ?? '#c5cae9' } as CSSProperties}
              aria-label={`Rank ${rank}: ${p.name}${p.id === meId ? ' (you)' : ''}, ${p.steps} steps`}
            >
              <span className="tower-rank" aria-hidden="true">
                {leading ? <Icon name="crown" size={18} /> : null}
                {rank}
              </span>
              <span className="tower-avatar" aria-hidden="true">
                <Avatar id={p.avatar} size={compact ? 30 : 38} />
                {p.id === frozenId && (
                  <span className="tower-frozen">
                    <Icon name="snowflake" size={16} />
                  </span>
                )}
              </span>
              <span
                className="tower-bar"
                aria-hidden="true"
                style={{ height: `calc(var(--tower-base) + ${Math.min(p.steps, summit)} * (var(--tower-span) / ${summit}))` }}
              >
                <span className="tower-name">{p.name}</span>
                <span className="tower-steps">{p.steps}</span>
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
