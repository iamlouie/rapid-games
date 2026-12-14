import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Avatar } from '../../Avatar'
import { Icon, type IconName } from '../../Icon'
import { advanceRound, endSession, revealSessionAnswer, startSessionGame, startSessionRound, submitSessionGuess, type SabotageEffect } from '../../sessions'
import { useLiveSession, useSharedGame, type LiveSession, type SessionState } from '../../sessionHooks'
import { DIFFICULTY_CONFIG, POWER_UPS, isPowerUp, playPowerUp, type Difficulty, type PowerUp, type SessionGame } from './api'
import { Skyline } from './Skyline'

const LEVEL_ICONS: Record<Difficulty, IconName> = { easy: 'wrappedGift', medium: 'bell', hard: 'crown' }

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

function LevelPicker({ onPick, disabled }: { onPick: (d: Difficulty) => void; disabled: boolean }) {
  return (
    <div className="levels">
      {(Object.keys(DIFFICULTY_CONFIG) as Difficulty[]).map((d) => (
        <button key={d} type="button" className={`level ${d}`} disabled={disabled} onClick={() => onPick(d)}>
          <span className="level-icon">
            <Icon name={LEVEL_ICONS[d]} size={48} />
          </span>
          <span className="level-text">
            <strong>{DIFFICULTY_CONFIG[d].label}</strong>
            <span>{DIFFICULTY_CONFIG[d].description}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

/** One line for everyone about the sabotage in force; `when` says whether it applies now or to the next question. */
function describeEffect(effect: SabotageEffect, when: string): { icon: IconName; text: string } {
  const power: PowerUp = isPowerUp(effect.power) ? effect.power : 'freeze'
  const icon = POWER_UPS[power].icon
  const { by } = effect
  const target = effect.target ?? 'a player'
  if (power === 'shield') return { icon, text: 'Your shield is up. It blocks the next sabotage against you.' }
  if (effect.blocked) return { icon: 'shield', text: `${target}'s shield blocked ${by}'s ${POWER_UPS[power].label}!` }
  if (effect.fizzled) return { icon, text: `${by} went after ${target}, but they had no steps to take!` }
  switch (power) {
    case 'freeze':
      return { icon, text: `${by} froze ${target} for ${when}!` }
    case 'halfTime':
      return { icon, text: `${by} cut ${target}'s time in half for ${when}!` }
    case 'stepBack':
      return { icon, text: `${by} pushed ${target} back one step!` }
    case 'steal':
      return { icon, text: `${by} stole a step from ${target}!` }
    default:
      return { icon, text: `${by} swapped places with ${target}!` }
  }
}

interface PowerUpPanelProps {
  code: string
  playerId: string
  options: string[]
  targets: Array<{ id: string; name: string; avatar?: string }>
  onPlayed: () => void
}

/** The round winner picks one of their power-ups and, if it needs one, a target. */
function PowerUpPanel({ code, playerId, options, targets, onPlayed }: PowerUpPanelProps) {
  const [power, setPower] = useState<PowerUp | null>(null)
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const def = power ? POWER_UPS[power] : null
  const ready = !!def && (!def.needsTarget || !!target)

  const play = async () => {
    if (!power || !ready) return
    setBusy(true)
    setError('')
    try {
      await playPowerUp(code, playerId, power, def?.needsTarget ? target : undefined)
      onPlayed()
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rush-powers" aria-labelledby="power-title">
      <h3 id="power-title">You answered first! Pick a power-up</h3>
      <p className="hint" style={{ margin: 0 }}>
        Play it before the next question starts.
      </p>
      <div className="power-options" role="radiogroup" aria-label="Power-ups">
        {options.filter(isPowerUp).map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={power === id}
            className={`power-card${power === id ? ' selected' : ''}`}
            disabled={busy}
            onClick={() => {
              setPower(id)
              setTarget('')
            }}
          >
            <strong>
              <Icon name={POWER_UPS[id].icon} size={24} /> {POWER_UPS[id].label}
              {POWER_UPS[id].rare && <span className="power-rare">RARE</span>}
            </strong>
            <small>{POWER_UPS[id].blurb}</small>
          </button>
        ))}
      </div>

      {def?.needsTarget && (
        <>
          <p style={{ margin: '4px 0', fontWeight: 700 }}>Who gets it?</p>
          <div className="target-options" role="radiogroup" aria-label="Target player">
            {targets.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={target === t.id}
                className={`target-option${target === t.id ? ' selected' : ''}`}
                disabled={busy}
                onClick={() => setTarget(t.id)}
              >
                <Avatar id={t.avatar} size={30} /> {t.name}
              </button>
            ))}
          </div>
        </>
      )}

      {error && (
        <p role="alert" className="feedback bad">
          {error}
        </p>
      )}
      <div className="actions" style={{ justifyContent: 'center' }}>
        <button type="button" className="primary" disabled={!ready || busy} onClick={() => void play()}>
          {busy ? 'Playing…' : def ? (def.needsTarget ? `Use ${def.label}` : `Raise ${def.label}`) : 'Choose a power-up'}
        </button>
      </div>
    </section>
  )
}

interface RoundProps {
  game: SessionGame
  index: number
  isLast: boolean
  isGameMaster: boolean
  sessionState: SessionState
  live: LiveSession
}

/** One question. Steps are only awarded when the round ends, so nobody can tell who is ahead early. */
function SessionRound({ game, index, isLast, isGameMaster, sessionState, live }: RoundProps) {
  const session = live.state
  const round = game.rounds[index]
  const [picked, setPicked] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const nextRef = useRef<HTMLButtonElement>(null)

  const me = session?.me
  const roundStartedAt = session?.roundStartedAt ?? null
  const started = roundStartedAt !== null
  const frozen = !!session?.frozen
  const squeezed = !!session?.squeezed
  const roundSeconds = (session?.roundSeconds ?? 20) / (squeezed ? 2 : 1)
  const timeLeft = started ? Math.max(0, Math.ceil(roundSeconds - (now + live.offset - roundStartedAt) / 1000)) : roundSeconds
  const roundOver = !!session?.roundOver
  const correct = session?.correct ?? session?.answerRevealed ?? null
  const players = session?.players ?? []
  const summit = session?.summit ?? game.summit
  const effect = session?.effect
  const offer = session?.offer
  const locked = picked !== null || !!me?.answered
  const canAnswer = !isGameMaster && !frozen && started && !roundOver && !locked && timeLeft > 0 && !busy
  const decided = players.some((p) => p.steps >= summit)
  const mySteps = players.find((p) => p.id === me?.id)?.steps ?? 0

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (isGameMaster && roundOver) nextRef.current?.focus()
  }, [isGameMaster, roundOver])

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action()
      live.refresh()
    } catch (e) {
      setError(errMsg(e))
    }
  }

  const answer = async (choice: string) => {
    if (!canAnswer) return
    setBusy(true)
    setError('')
    setPicked(choice)
    try {
      await submitSessionGuess(sessionState.code, sessionState.playerId, choice)
    } catch (e) {
      setError(errMsg(e))
      setPicked(null)
    } finally {
      setBusy(false)
      live.refresh()
    }
  }

  let message = error
  if (!message) {
    if (frozen && !isGameMaster) message = 'You are frozen this round. Sit this one out!'
    else if (roundOver && !isGameMaster) message = me?.roundCorrect ? 'Correct! You climb one step.' : 'No step this time.'
    else if (locked) message = 'Answer locked in. Waiting for the reveal…'
  }

  const status = (choice: string) => {
    if (!roundOver || !correct) return picked === choice ? ' picked' : ''
    if (choice === correct) return ' correct'
    return picked === choice ? ' wrong' : ''
  }

  const banner = effect ? describeEffect(effect, roundOver ? 'the next question' : 'this question') : null
  const waitingFor = !effect && !offer && session?.powerHolder ? session.powerHolder : null

  return (
    <section aria-labelledby="round-title" className="card">
      <div className="hud">
        <span className="pill">
          Question {index + 1}/{game.total}
        </span>
        {!isGameMaster && (
          <span className="pill score">
            <Icon name="mountain" size={20} /> {mySteps}/{summit} steps
          </span>
        )}
        {session?.shield && (
          <span className="pill">
            <Icon name="shield" size={20} /> Shield up
          </span>
        )}
        {squeezed && (
          <span className="pill danger">
            <Icon name="hourglass" size={20} /> Half time
          </span>
        )}
      </div>
      <div className="progress" aria-hidden="true">
        <div className={roundOver ? '' : 'time-bar'} style={{ width: `${started && !roundOver ? (timeLeft / roundSeconds) * 100 : 0}%` }} />
      </div>

      <p className="hint" style={{ textAlign: 'center', margin: '8px 0 0' }}>
        {round.category}
      </p>
      <h2 id="round-title" className="survivor-question">
        {started || isGameMaster ? round.question : 'Get ready…'}
      </h2>

      {banner && (
        <p role="status" className="rush-effect">
          <Icon name={banner.icon} size={22} /> {banner.text}
        </p>
      )}

      <p role="status" aria-live="polite" className={`feedback ${message && (roundOver || error || frozen) ? (me?.roundCorrect && !error ? 'good' : 'bad') : ''}`}>
        {message}
      </p>

      {started && !roundOver && !frozen && (
        <div className="survivor-clock" style={{ color: timeLeft <= 5 ? '#c62828' : '#1b1b1b' }}>
          <Icon name="stopwatch" size={22} /> {timeLeft}s
        </div>
      )}

      {started && (
        <div className="choices" role="group" aria-label="Answer choices">
          {round.choices.map((c) => (
            <button key={c} type="button" className={`choice${status(c)}`} disabled={!canAnswer} onClick={() => void answer(c)}>
              {c}
            </button>
          ))}
        </div>
      )}

      {!started && (
        <p className="hint" style={{ textAlign: 'center', fontWeight: 'bold' }}>
          {isGameMaster ? 'Press Start Round when everyone is ready.' : 'Waiting for the Game Master to start the round…'}
        </p>
      )}

      {isGameMaster && started && !roundOver && (
        <p className="hint" style={{ textAlign: 'center' }}>
          Answered: {session?.answered ?? 0}/{session?.total ?? 0} players able to answer
        </p>
      )}

      {roundOver && correct && (
        <div role="status" className="survivor-reveal">
          The answer was <strong>{correct}</strong>
        </div>
      )}

      {offer && !offer.used && (
        <PowerUpPanel key={`${game.gameId}-${index}-${offer.options.join()}`} code={sessionState.code} playerId={sessionState.playerId} options={offer.options} targets={offer.targets} onPlayed={live.refresh} />
      )}

      {waitingFor && (
        <p role="status" className="hint" style={{ textAlign: 'center', fontWeight: 'bold' }}>
          {isGameMaster ? `Waiting for ${waitingFor} to choose a power-up. Start the next round when they are done.` : `${waitingFor} answered first and is choosing a power-up…`}
        </p>
      )}

      {players.length > 0 && (
        <div style={{ marginTop: '14px' }}>
          <Skyline players={players} summit={summit} meId={me?.id} effect={effect} compact={!roundOver} />
        </div>
      )}

      {isGameMaster && !started && (
        <div className="actions" style={{ justifyContent: 'center' }}>
          <button type="button" className="primary" onClick={() => void run(() => startSessionRound(sessionState.code))}>
            Start Round
          </button>
        </div>
      )}

      {isGameMaster && started && !roundOver && (
        <div className="actions" style={{ justifyContent: 'center' }}>
          <button
            type="button"
            onClick={() => void run(() => revealSessionAnswer(sessionState.code))}
            style={{ background: '#1565c0', color: '#fff', borderColor: '#0d47a1', boxShadow: '0 4px 0 #0d47a1' }}
          >
            End Round Now
          </button>
        </div>
      )}

      {isGameMaster && roundOver && (
        <div className="actions" style={{ justifyContent: 'center' }}>
          <button type="button" onClick={() => void run(() => endSession(sessionState.code))}>
            End Session
          </button>
          <button ref={nextRef} type="button" className="primary" onClick={() => void run(() => advanceRound(sessionState.code))}>
            {isLast || decided ? 'See results' : 'Next Question'}
          </button>
        </div>
      )}

      {!isGameMaster && roundOver && (
        <p role="status" className="hint" style={{ textAlign: 'center' }}>
          Waiting for the Game Master to continue…
        </p>
      )}
    </section>
  )
}

/** Multiplayer Sabotage Rush: climb a step for every right answer, and use power-ups to hold rivals back. */
function SabotageRushSession({ sessionState }: { sessionState: SessionState }) {
  const isGameMaster = sessionState.name === 'Game Master'
  const live = useLiveSession(sessionState, isGameMaster)
  const navigate = useNavigate()
  const state = live.state
  const { game, error: loadError } = useSharedGame<SessionGame>(sessionState.code, state?.gameId)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')

  const total = game?.total ?? 0
  const index = Math.min(state?.currentRound ?? 0, Math.max(0, total - 1))
  const finished = !!state?.finished
  const sessionEnded = !!state?.sessionEnded

  useEffect(() => {
    if (sessionEnded) navigate('/', { replace: true })
  }, [sessionEnded, navigate])

  const restart = async (d: Difficulty) => {
    setBusy(true)
    setActionError('')
    try {
      await startSessionGame(sessionState.code, d)
      live.refresh()
    } catch (e) {
      setActionError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  const endNow = async () => {
    try {
      await endSession(sessionState.code)
      live.refresh()
    } catch (e) {
      setActionError(errMsg(e))
    }
  }

  const players = state?.players ?? []
  const summit = state?.summit ?? game?.summit ?? 10
  // The server's own standings (points, then speed) settle ties on steps.
  const order = new Map((state?.standings ?? []).map((s, i) => [s.id, i]))
  const ranking = [...players].sort((a, b) => b.steps - a.steps || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0) || a.name.localeCompare(b.name))
  const best = ranking[0]?.steps ?? 0
  const winners = ranking.filter((r) => r.steps === best && best > 0)
  const reachedTop = best >= summit

  return (
    <div className="game">
      <header>
        <Link to="/" className="back-link">
          ← All games
        </Link>
        <h1>
          <Icon name="snowflake" size={44} /> Sabotage Rush
        </h1>
        <p className="tagline">Climb a step for every right answer. Be first to the top!</p>
      </header>

      {!game && (
        <section className="card" style={{ textAlign: 'center' }}>
          <p role="status">{loadError || 'Loading game…'}</p>
        </section>
      )}

      {sessionEnded && (
        <section className="card" style={{ textAlign: 'center' }}>
          <p role="status">The session has ended. Returning home…</p>
        </section>
      )}

      {game && !finished && !sessionEnded && game.rounds[index] && !!state && (
        <SessionRound
          key={`${game.gameId}-${index}`}
          game={game}
          index={index}
          isLast={index + 1 >= total}
          isGameMaster={isGameMaster}
          sessionState={sessionState}
          live={live}
        />
      )}

      {game && finished && !sessionEnded && (
        <section aria-labelledby="done" className="card">
          <h2 id="done">
            {winners.length === 1
              ? reachedTop
                ? `${winners[0].name} reached the top!`
                : `${winners[0].name} climbed the highest!`
              : winners.length > 1
                ? `${winners.map((w) => w.name).join(' and ')} tie for the top!`
                : 'Game over!'}
          </h2>
          <Skyline players={players} summit={summit} meId={state?.me?.id} />
          <ol className="rush-ranking" aria-label="Final ranking">
            {ranking.map((r) => (
              <li key={r.id} className={winners.some((w) => w.id === r.id) ? 'winner' : ''}>
                <span>#{ranking.findIndex((o) => o.steps === r.steps) + 1}</span>
                <Avatar id={r.avatar} size={32} />
                <span className="grow">
                  {r.name}
                  {r.id === state?.me?.id && ' (you)'}
                </span>
                <span>{r.steps} steps</span>
              </li>
            ))}
          </ol>
          {isGameMaster ? (
            <div style={{ marginTop: '24px', paddingTop: '20px', borderTop: '2px solid #ddd' }}>
              <h3 style={{ marginTop: 0 }}>Select difficulty to play again</h3>
              <LevelPicker onPick={(d) => void restart(d)} disabled={busy} />
              <p role="status" aria-live="polite" className={`feedback ${actionError ? 'bad' : ''}`}>
                {busy ? 'Getting questions ready…' : actionError}
              </p>
              <div className="actions">
                <button type="button" onClick={() => void endNow()}>
                  End Session
                </button>
              </div>
            </div>
          ) : (
            <p role="status" style={{ textAlign: 'center', marginTop: '20px' }}>
              Waiting for the Game Master to select the next difficulty…
            </p>
          )}
        </section>
      )}
    </div>
  )
}

export default SabotageRushSession
