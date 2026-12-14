import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Avatar } from '../../Avatar'
import { Icon } from '../../Icon'
import type { SabotageEffect, SkylinePlayer } from '../../sessions'
import { POWER_UPS, isPowerUp, type PowerUp } from './api'
import { describeEffect } from './effects'

const PLAY_MS = 3400
const PLAY_REFLECTED_MS = 4600

interface PowerUpFxProps {
  /** False until the first state has arrived, so an effect that was already in force is not replayed. */
  ready: boolean
  gameId?: string | null
  effect?: SabotageEffect
  players: SkylinePlayer[]
}

/**
 * A short animation every player sees when a power-up is played: the shot flies from the player who used it to
 * their target, then the hit shows. It plays once per sabotage and never for one already in force when you arrive.
 */
export function PowerUpFx({ ready, gameId, effect, players }: PowerUpFxProps) {
  const [playing, setPlaying] = useState<SabotageEffect | null>(null)
  const seen = useRef<string | null | undefined>(undefined)
  const key = effect ? `${gameId}:${effect.round}:${effect.power}` : null

  useEffect(() => {
    if (!ready) return
    if (seen.current !== undefined && key && key !== seen.current) setPlaying(effect ?? null)
    seen.current = key
  }, [ready, key, effect])

  useEffect(() => {
    if (!playing) return
    // A reflected shot goes there and back, so it needs longer.
    const timer = setTimeout(() => setPlaying(null), playing.reflected ? PLAY_REFLECTED_MS : PLAY_MS)
    return () => clearTimeout(timer)
  }, [playing])

  if (!playing) return null
  const power: PowerUp = isPowerUp(playing.power) ? playing.power : 'freeze'
  const by = players.find((p) => p.id === playing.byId)
  const target = players.find((p) => p.id === playing.targetId)
  const { text } = describeEffect(playing, 'the next question')
  const icon = POWER_UPS[power].icon
  const selfOnly = !POWER_UPS[power].needsTarget
  const classes = ['rush-fx', `fx-${power}`, playing.blocked ? 'fx-blocked' : '', playing.fizzled ? 'fx-fizzled' : '', playing.reflected ? 'fx-reflected' : '']
    .filter(Boolean)
    .join(' ')

  // Drawn on the page itself: inside the game layout it would be pushed into the flow and scroll away with the content.
  return createPortal(
    <div className={classes} key={key} aria-hidden="true">
      <div className="fx-stage">
        <div className="fx-actor fx-by">
          <span className="fx-pad">
            <Avatar id={by?.avatar} size={56} />
            {selfOnly && (
              <span className="fx-bubble">
                <Icon name={icon} size={64} />
              </span>
            )}
            {playing.reflected && (
              <span className="fx-impact fx-impact-back">
                <Icon name={playing.blocked ? 'shield' : icon} size={64} />
              </span>
            )}
          </span>
          <span className="fx-name">{playing.by}</span>
        </div>
        {!selfOnly && (
          <>
            <div className="fx-track">
              <span className="fx-shot">
                <Icon name={icon} size={40} />
              </span>
            </div>
            <div className="fx-actor fx-target">
              <span className="fx-pad">
                <Avatar id={target?.avatar} size={56} />
                <span className="fx-impact">
                  <Icon name={playing.reflected ? 'mirror' : playing.blocked ? 'shield' : icon} size={64} />
                </span>
              </span>
              <span className="fx-name">{playing.target}</span>
            </div>
          </>
        )}
      </div>
      <p className="fx-caption">{text}</p>
    </div>,
    document.body,
  )
}
