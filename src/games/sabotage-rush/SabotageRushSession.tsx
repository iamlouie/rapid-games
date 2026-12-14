import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { Avatar } from '../../Avatar'
import { Icon, type IconName } from '../../Icon'
import { advanceRound, endSession, revealSessionAnswer, startSessionGame, startSessionRound, submitSessionGuess } from '../../sessions'
import { useLiveSession, useSharedGame, type LiveSession, type SessionState } from '../../sessionHooks'
import { DIFFICULTY_CONFIG, CHAOS_TEXT, POWER_UPS, isPowerUp, playPowerUp, type Difficulty, type PowerUp, type SessionGame } from './api'
import { describeEffect } from './effects'
import { PowerUpFx } from './PowerUpFx'
import { RuleChips } from './RuleChips'
import { useSmallScreen } from './useSmallScreen'
import { Skyline } from './Skyline'
import { QuestionPrompt } from './QuestionPrompt'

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

interface PowerUpPanelProps {
  code: string
  playerId: string
  options: string[]
  targets: Array<{ id: string; name: string; avatar?: string }>
  /** When the power-up is lost, in server time; absent where the level does not time it. */
  expiresAt?: number
  /** Server clock minus local clock, so the countdown matches the server. */
  offset: number
  /** On a small screen the panel is a bottom sheet that stays in view, and can be tucked away to see the board. */
  sheet?: boolean
  onPlayed: () => void
}

/** The round winner picks one of their power-ups and, if it needs one, a target. */
function PowerUpPanel({ code, playerId, options, targets, expiresAt, offset, sheet, onPlayed }: PowerUpPanelProps) {
  const [power, setPower] = useState<PowerUp | null>(null)
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [collapsed, setCollapsed] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const def = power ? POWER_UPS[power] : null
  const secondsLeft = expiresAt === undefined ? null : Math.max(0, Math.ceil((expiresAt - (now + offset)) / 1000))
  const ready = !!def && (!def.needsTarget || !!target) && secondsLeft !== 0

  useEffect(() => {
    if (expiresAt === undefined) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [expiresAt])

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
    <section className={`rush-powers${sheet ? ' sheet' : ''}`} aria-labelledby="power-title">
      <div className="power-head">
        <h3 id="power-title">You answered first! Pick a power-up</h3>
        {sheet && (
          <button type="button" className="sheet-toggle" aria-expanded={!collapsed} onClick={() => setCollapsed((c) => !c)}>
            {collapsed ? 'Show' : 'Hide'}
          </button>
        )}
      </div>
      <p className="hint" style={{ margin: 0 }}>
        {secondsLeft === null ? (
          'Play it before the next question starts.'
        ) : (
          <strong className={secondsLeft <= 3 ? 'rush-urgent' : ''}>
            <Icon name="stopwatch" size={18} /> {secondsLeft}s left to play it, or it is lost!
          </strong>
        )}
      </p>
      {!collapsed && (
        <>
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
        </>
      )}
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
  const smallScreen = useSmallScreen()
  const nextRef = useRef<HTMLButtonElement>(null)

  const me = session?.me
  const roundStartedAt = session?.roundStartedAt ?? null
  const started = roundStartedAt !== null
  const frozen = !!session?.frozen
  const squeezed = !!session?.squeezed
  const slowed = !!session?.slowed
  const roundOver = !!session?.roundOver
  // My own clock: the question's time, less for the leader and halved by Half Time (the server works that out).
  const roundSeconds = session?.limitMs !== undefined ? session.limitMs / 1000 : (session?.roundSeconds ?? 20)
  const handicapped = !!session?.handicapped
  const stepDelta = session?.stepDelta ?? 0
  const chaos = session?.chaos
  const wrongCosts = game.rules.wrongPenalty > 0
  const elapsedMs = started ? now + live.offset - roundStartedAt : 0
  const timeLeft = started ? Math.max(0, Math.ceil(roundSeconds - elapsedMs / 1000)) : roundSeconds
  // A slow start holds the answers back for the first part of the round.
  const waitLeft = slowed && started && !roundOver ? Math.max(0, Math.ceil(((session?.slowMs ?? 0) - elapsedMs) / 1000)) : 0
  const correct = session?.correct ?? session?.answerRevealed ?? null
  const players = session?.players ?? []
  const summit = session?.summit ?? game.summit
  const effect = session?.effect
  const offer = session?.offer
  const locked = picked !== null || !!me?.answered
  const canAnswer = !isGameMaster && !frozen && started && !roundOver && !locked && timeLeft > 0 && waitLeft === 0 && !busy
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
    const steps = (n: number) => `${n} step${n === 1 ? '' : 's'}`
    if (frozen && !isGameMaster) message = 'You are frozen this round. Sit this one out!'
    else if (waitLeft > 0 && !isGameMaster) message = `Slow start! Your answers unlock in ${waitLeft}s…`
    else if (roundOver && !isGameMaster) {
      if (stepDelta > 0) message = `Correct! You climb ${steps(stepDelta)}.`
      else if (stepDelta < 0) message = `Wrong answer. You lose ${steps(-stepDelta)}.`
      else if (me?.roundCorrect) message = chaos === 'podium' ? 'Right, but only the first 3 climb this time!' : 'Correct!'
      else if (me?.answered && wrongCosts) message = 'Wrong answer, but you had no steps to lose.'
      else message = 'No step this time.'
    } else if (locked) message = 'Answer locked in. Waiting for the reveal…'
  }

  const status = (choice: string) => {
    if (!roundOver || !correct) return picked === choice ? ' picked' : ''
    if (choice === correct) return ' correct'
    return picked === choice ? ' wrong' : ''
  }

  const banner = effect ? describeEffect(effect, roundOver ? 'the next question' : 'this question') : null
  const waitingFor = !effect && !offer && session?.powerHolder ? session.powerHolder : null
  // On a phone the picker is a sheet fixed to the bottom of the screen, so the winner sees it wherever they have scrolled.
  const panel = offer && !offer.used && (
    <PowerUpPanel
      key={`${game.gameId}-${index}-${offer.options.join()}`}
      code={sessionState.code}
      playerId={sessionState.playerId}
      options={offer.options}
      targets={offer.targets}
      expiresAt={offer.expiresAt}
      offset={live.offset}
      sheet={smallScreen}
      onPlayed={live.refresh}
    />
  )
  const powerPanel = smallScreen && panel ? createPortal(panel, document.body) : panel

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
        {session?.reflect && (
          <span className="pill">
            <Icon name="mirror" size={20} /> Mirror up
          </span>
        )}
        {slowed && (
          <span className="pill danger">
            <Icon name="snail" size={20} /> Slow start
          </span>
        )}
        {handicapped && (
          <span className="pill danger">
            <Icon name="crown" size={20} /> Leader: {game.rules.leaderSeconds}s less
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

      {round.bonus && (
        <p role="status" className="rush-twist bonus">
          <Icon name="star" size={22} /> Bonus question: right answers climb 2 steps!
        </p>
      )}
      {chaos && (
        <p role="status" className="rush-twist chaos">
          <Icon name="gameDie" size={22} /> Chaos! {CHAOS_TEXT[chaos].title} {CHAOS_TEXT[chaos].text}
        </p>
      )}

      {started || isGameMaster ? (
        <QuestionPrompt round={round} />
      ) : (
        <>
          <h2 id="round-title" className="survivor-question">
            Get ready…
          </h2>
          <RuleChips rules={game.rules} />
        </>
      )}

      {banner && (
        <p role="status" className="rush-effect">
          <Icon name={banner.icon} size={22} /> {banner.text}
        </p>
      )}

      <p role="status" aria-live="polite" className={`feedback ${message && (roundOver || error || frozen) ? (stepDelta > 0 && !error ? 'good' : 'bad') : ''}`}>
        {message}
      </p>

      {started && !roundOver && !frozen && (
        <div className="survivor-clock" style={{ color: timeLeft <= 5 ? '#c62828' : '#1b1b1b' }}>
          <Icon name="stopwatch" size={22} /> {timeLeft}s
        </div>
      )}

      {started && !roundOver && (
        <div className={`choices${round.type === 'tf' ? ' tf' : ''}${waitLeft > 0 ? ' held' : ''}`} role="group" aria-label="Answer choices">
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

      {/* Once the round is over the choices give way to the result, so the power-up picker comes up the screen. */}
      {roundOver && correct && (
        <div role="status" className="survivor-reveal">
          The answer was <strong>{correct}</strong>
          {picked && picked !== correct && (
            <>
              {' '}
              · you picked <s>{picked}</s>
            </>
          )}
        </div>
      )}

      {offer && !offer.used && powerPanel}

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
      <PowerUpFx ready={!!state} gameId={state?.gameId} effect={state?.effect} players={players} />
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
