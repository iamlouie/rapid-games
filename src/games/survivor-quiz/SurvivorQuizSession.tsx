import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon, type IconName } from '../../Icon'
import { advanceRound, endSession, revealSessionAnswer, startSessionGame, startSessionRound, submitSessionGuess } from '../../sessions'
import { Standings } from '../../sessionKit'
import { useLiveSession, useSharedGame, type LiveSession, type SessionState } from '../../sessionHooks'
import { DIFFICULTY_CONFIG, type Difficulty, type SessionGame } from './api'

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

interface RoundProps {
  game: SessionGame
  index: number
  isLast: boolean
  isGameMaster: boolean
  sessionState: SessionState
  live: LiveSession
}

/** One question. Whether an answer is right is only revealed when the round ends, so nobody can tell who is out early. */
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
  const roundSeconds = session?.roundSeconds ?? 20
  const timeLeft = started ? Math.max(0, Math.ceil(roundSeconds - (now + live.offset - roundStartedAt) / 1000)) : roundSeconds
  const roundOver = !!session?.roundOver
  const correct = session?.correct ?? session?.answerRevealed ?? null
  const alive = session?.alive
  const survivors = session?.survivors ?? []
  const out = session?.out ?? {}
  const standings = session?.standings
  const myOutRound = me ? out[me.id] : undefined
  const maxStrikes = session?.maxStrikes ?? 3
  const myStrikes = me ? (session?.strikes?.[me.id] ?? 0) : 0
  const struckNow = !!me && !!session?.struck?.includes(me.id)
  const locked = picked !== null || !!me?.answered
  // A player who was already out before this round, or joined after the game began, can only watch.
  const watching = !isGameMaster && (myOutRound !== undefined ? myOutRound < index : alive === false)
  const canAnswer = !isGameMaster && !watching && started && !roundOver && !locked && timeLeft > 0 && !busy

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

  const outNow = (standings ?? []).filter((s) => out[s.id] === index).map((s) => s.name)
  const struckNames = (standings ?? []).filter((s) => session?.struck?.includes(s.id) && out[s.id] !== index).map((s) => s.name)

  let message = error
  if (!message) {
    if (watching) {
      message = myOutRound !== undefined ? `You went out in round ${myOutRound + 1}. Keep watching!` : 'You joined after the game began, so you are watching.'
    } else if (roundOver && !isGameMaster) {
      if (myOutRound === index) message = `Strike ${maxStrikes}! You are out!`
      else if (struckNow) message = `Wrong answer. Strike ${myStrikes} of ${maxStrikes}.`
      else if (me?.roundCorrect) message = 'Correct! You survive to the next round.'
      else message = 'Everyone missed, so nobody gets a strike this round.'
    } else if (locked) {
      message = 'Answer locked in. Waiting for the reveal…'
    }
  }

  const status = (choice: string) => {
    if (!roundOver || !correct) return picked === choice ? ' picked' : ''
    if (choice === correct) return ' correct'
    return picked === choice ? ' wrong' : ''
  }

  return (
    <section aria-labelledby="round-title" className="card">
      <div className="hud">
        <span className="pill">
          Question {index + 1}/{game.total}
        </span>
        <span className="pill">
          <Icon name="fire" size={20} /> {survivors.length} left
        </span>
        {!isGameMaster && !watching && (
          <span className="pill" aria-label={`${myStrikes} of ${maxStrikes} strikes`}>
            ❌ {myStrikes}/{maxStrikes}
          </span>
        )}
        {!isGameMaster && (
          <span className="pill score">
            <Icon name="glowingStar" size={20} /> {me?.total ?? 0}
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

      <p role="status" aria-live="polite" className={`feedback ${message && (roundOver || error) ? (me?.roundCorrect && !error ? 'good' : 'bad') : ''}`}>
        {message}
      </p>

      {started && !roundOver && (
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
          Answered: {session?.answered ?? 0}/{session?.total ?? 0} players still in
        </p>
      )}

      {roundOver && correct && (
        <div role="status" className="survivor-reveal">
          The answer was <strong>{correct}</strong>
          {struckNames.length > 0 && (
            <p style={{ margin: '8px 0 0' }}>
              Strike: <strong>{struckNames.join(', ')}</strong>
            </p>
          )}
          {outNow.length > 0 && (
            <p style={{ margin: '8px 0 0' }}>
              Out this round: <strong>{outNow.join(', ')}</strong>
            </p>
          )}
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
            {isLast || survivors.length <= 1 ? 'See results' : 'Next Question'}
          </button>
        </div>
      )}

      {!isGameMaster && roundOver && (
        <p role="status" className="hint" style={{ textAlign: 'center' }}>
          Waiting for the Game Master to continue…
        </p>
      )}

      {roundOver && !!standings?.length && <Standings rows={standings} meId={me?.id} title="Round Scores" showRound />}
    </section>
  )
}

/** Multiplayer Survivor Quiz: three wrong answers knock a player out, and the last one standing wins. */
function SurvivorQuizSession({ sessionState }: { sessionState: SessionState }) {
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

  const survivors = new Set(state?.survivors ?? [])
  const out = state?.out ?? {}
  const strikes = state?.strikes ?? {}
  // Survivors first (fewest strikes), then whoever lasted longest; points break ties.
  const ranking = [...(state?.standings ?? [])].sort(
    (a, b) =>
      Number(survivors.has(b.id)) - Number(survivors.has(a.id)) ||
      (survivors.has(a.id) ? (strikes[a.id] ?? 0) - (strikes[b.id] ?? 0) : 0) ||
      (out[b.id] ?? -1) - (out[a.id] ?? -1) ||
      b.total - a.total ||
      a.name.localeCompare(b.name),
  )
  const winners = ranking.filter((r) => survivors.has(r.id))

  return (
    <div className="game">
      <header>
        <Link to="/" className="back-link">
          ← All games
        </Link>
        <h1>
          <Icon name="fire" size={44} /> Survivor Quiz
        </h1>
        <p className="tagline">Three wrong answers and you are out</p>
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
          <h2 id="done">{winners.length === 1 ? `${winners[0].name} is the last one standing!` : 'Game over!'}</h2>
          {winners.length > 1 && <p className="rank">Survivors: {winners.map((w) => w.name).join(', ')}</p>}
          <ol className="survivor-ranking" aria-label="Final ranking">
            {ranking.map((r, i) => (
              <li key={r.id} className={survivors.has(r.id) ? 'alive' : ''}>
                <span>
                  #{i + 1} {r.name}
                  {r.id === state?.me?.id && ' (you)'}
                </span>
                <span>{survivors.has(r.id) ? 'Survived' : out[r.id] !== undefined ? `Out in round ${out[r.id] + 1}` : 'Watched'}</span>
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

export default SurvivorQuizSession
