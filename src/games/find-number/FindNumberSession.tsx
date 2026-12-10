import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon, type IconName } from '../../Icon'
import { advanceRound, endSession, revealSessionAnswer, startSessionGame, startSessionRound, submitSessionGuess } from '../../sessions'
import { Standings } from '../../sessionKit'
import { signed, useLiveSession, useSharedGame, type LiveSession, type SessionState } from '../../sessionHooks'
import { DIFFICULTY_CONFIG, MOVE_EVERY_MS, type Difficulty, type QuestionKind, type SessionGame } from './api'
import { NumberField, QuestionBanner } from './NumberField'

const LEVEL_ICONS: Record<Difficulty, IconName> = { easy: 'wrappedGift', medium: 'bell', hard: 'crown' }

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
const newSeed = () => Math.floor(Math.random() * 1_000_000_000)

type Outcome = { correct: boolean; points: number }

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
  kind: QuestionKind
  question: string
  max: number
  difficulty: Difficulty
  index: number
  total: number
  isLast: boolean
  isGameMaster: boolean
  sessionState: SessionState
  live: LiveSession
}

/** One multiplayer question. Timing, attempts and points are decided by the server; the scatter is private to each screen. */
function SessionRound({ kind, question, max, difficulty, index, total, isLast, isGameMaster, sessionState, live }: RoundProps) {
  const session = live.state
  const [seed] = useState(newSeed)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [found, setFound] = useState<number | null>(null)
  const [wrong, setWrong] = useState(0)
  const [lost, setLost] = useState(0)
  const [lastMiss, setLastMiss] = useState<{ penalty: number; left: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const nextRef = useRef<HTMLButtonElement>(null)

  const clues = session?.clues ?? 1
  const roundStartedAt = session?.roundStartedAt ?? null
  // The server sets the round length for the chosen difficulty and runs it as a single stage.
  const roundSeconds = session?.roundSeconds ?? 30
  const stageLeft = roundStartedAt === null ? roundSeconds : roundSeconds - (now + live.offset - roundStartedAt) / 1000
  const timeLeft = Math.max(0, Math.ceil(stageLeft) + ((session?.maxClues ?? 1) - clues) * roundSeconds)

  const me = session?.me
  const mine: Outcome | null = outcome ?? (me?.answered ? { correct: me.roundCorrect, points: me.roundPoints } : null)
  const roundOver = !!session?.roundOver
  const maxAttempts = session?.maxAttempts ?? 3
  const attemptsLeft = lastMiss ? lastMiss.left : Math.max(0, maxAttempts - (me?.attempts ?? 0))
  const revealed = session?.answerRevealed ?? ''
  const allAnswered = !!session && (session.total ?? 0) > 0 && session.answered === session.total
  const started = roundStartedAt !== null
  const canAnswer = !isGameMaster && !busy && !mine && !roundOver && started && timeLeft > 0

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (isGameMaster && session?.answerRevealed) nextRef.current?.focus()
  }, [isGameMaster, session?.answerRevealed])

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action()
      live.refresh()
    } catch (e) {
      setError(errMsg(e))
    }
  }

  const pick = async (n: number) => {
    if (!canAnswer) return
    setBusy(true)
    setError('')
    try {
      const result = await submitSessionGuess(sessionState.code, sessionState.playerId, String(n))
      if (result.correct) {
        setOutcome({ correct: true, points: result.points })
        setFound(n)
      } else if (result.attemptsLeft > 0) {
        setWrong((w) => w + 1)
        setLost((l) => l + result.penalty)
        setLastMiss({ penalty: result.penalty, left: result.attemptsLeft })
      } else {
        setOutcome({ correct: false, points: -(lost + result.penalty) })
      }
      live.refresh()
    } catch (e) {
      setError(errMsg(e))
      live.refresh()
    } finally {
      setBusy(false)
    }
  }

  let message = error
  if (!message) {
    if (mine?.correct) {
      const penalty = Math.max(lost, me?.roundPenalty ?? 0)
      message = `Found it! ${signed(mine.points + penalty)} points${penalty > 0 ? ` (${penalty} lost on wrong taps)` : ''}`
    } else if (mine) {
      const lostText = mine.points < 0 ? ` ${Math.abs(mine.points)} points lost this round.` : ' No points deducted.'
      message = `Not this time. No attempts left.${lostText}`
    } else if (wrong > 0 && lastMiss) {
      const cost = lastMiss.penalty > 0 ? `${lastMiss.penalty} points deducted.` : 'No points deducted.'
      message = `Not that one. ${cost} ${lastMiss.left} ${lastMiss.left === 1 ? 'attempt' : 'attempts'} left.`
    }
  }
  const good = !!mine?.correct
  const bad = !good && (!!mine || wrong > 0 || !!error)
  const standings = session?.standings
  const showField = !isGameMaster && started && !revealed

  return (
    <section aria-labelledby="round-title" className="card">
      <div className="hud">
        <span className="pill">
          Number {index + 1}/{total}
        </span>
        {!isGameMaster && (
          <span className="pill score">
            <Icon name="glowingStar" size={20} /> {me?.total ?? 0}
          </span>
        )}
      </div>
      <div className="progress" role="progressbar" aria-label="Game progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={index}>
        <div style={{ width: `${(index / total) * 100}%` }} />
      </div>

      <h2 id="round-title" className="target" style={{ display: 'block' }}>
        {started || isGameMaster ? <QuestionBanner kind={kind} question={question} /> : 'Get ready…'}
      </h2>
      {session?.maxPoints !== undefined && started && (
        <p className="clue-info" style={{ textAlign: 'center' }}>
          A correct tap earns <strong>{session.minPoints ?? 0}-{session.maxPoints} points</strong> — faster is better.
        </p>
      )}

      <p role="status" aria-live="polite" className={`feedback ${good ? 'good' : bad ? 'bad' : ''}`}>
        <span key={wrong} className={wrong && !mine ? 'shake' : ''}>
          {message}
        </span>
      </p>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
        {!started ? (
          <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: '#4a4a4a' }}>
            ⏱️ {isGameMaster ? 'Press Start Round when everyone is ready' : 'Waiting for the Game Master to start the round'}
          </div>
        ) : allAnswered && !roundOver ? (
          <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: '#2e7d32' }}>✓ All answered</div>
        ) : roundOver ? (
          <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: '#2e7d32' }}>✓ Round over</div>
        ) : (
          <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: timeLeft <= 10 ? '#c62828' : '#1b1b1b' }}>⏱️ Time left: {timeLeft}s</div>
        )}
        {isGameMaster && (
          <div style={{ fontSize: '1rem', fontWeight: 'bold', color: '#4a4a4a' }}>
            👥 Answered: {session?.attempted ?? 0}/{session?.total ?? 0}
            {(session?.attempted ?? 0) > (session?.answered ?? 0) && ` · ${(session?.attempted ?? 0) - (session?.answered ?? 0)} still trying`}
          </div>
        )}
      </div>

      {revealed && (
        <div
          style={{
            padding: '12px 16px',
            background: '#e8f5e9',
            border: '2px solid #2e7d32',
            borderRadius: '8px',
            marginBottom: '16px',
            textAlign: 'center',
            fontSize: '1.1rem',
            fontWeight: 'bold',
            color: '#1b5e20',
          }}
        >
          📝 The number was {revealed}
        </div>
      )}

      {isGameMaster && !started && (
        <div className="actions">
          <button type="button" className="primary" onClick={() => void run(() => startSessionRound(sessionState.code))}>
            Start Round
          </button>
        </div>
      )}

      {showField && (
        <NumberField
          max={max}
          seed={seed}
          onPick={(n) => void pick(n)}
          disabled={!canAnswer}
          shuffleToken={difficulty === 'easy' ? 0 : wrong}
          moveEveryMs={MOVE_EVERY_MS[difficulty]}
          highlight={found ?? (revealed ? Number(revealed) : null)}
        />
      )}

      {!isGameMaster && started && !mine && !roundOver && (
        <p className="hint" style={{ marginTop: '8px' }}>
          Attempts left: {attemptsLeft} of {maxAttempts}. Each wrong tap deducts points.
        </p>
      )}

      {isGameMaster && !session?.answerRevealed && started && (
        <div className="actions">
          <button
            type="button"
            onClick={() => void run(() => revealSessionAnswer(sessionState.code))}
            style={{ background: '#1565c0', color: '#fff', borderColor: '#0d47a1', boxShadow: '0 4px 0 #0d47a1' }}
          >
            Reveal Answer
          </button>
        </div>
      )}

      {isGameMaster && session?.answerRevealed && (
        <div style={{ marginBottom: '20px', textAlign: 'center', display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void run(() => endSession(sessionState.code))}
            style={{ padding: '12px 24px', fontSize: '1rem', fontWeight: 'bold', background: '#d32f2f', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
          >
            End Session
          </button>
          <button
            ref={nextRef}
            type="button"
            className="primary"
            onClick={() => void run(() => advanceRound(sessionState.code))}
            style={{ padding: '12px 24px', fontSize: '1rem', fontWeight: 'bold', background: '#2e7d32' }}
          >
            {isLast ? 'See results' : 'Next Round'}
          </button>
        </div>
      )}

      {!isGameMaster && (mine || roundOver) && (
        <div
          role="status"
          style={{ padding: '16px', background: '#e3f2fd', border: '2px solid #1565c0', borderRadius: '8px', textAlign: 'center', color: '#0d47a1', marginBottom: '20px' }}
        >
          {roundOver ? 'Round over. Waiting for the Game Master to continue…' : 'Answer locked in. Waiting for the other players…'}
        </div>
      )}

      {roundOver && !!standings?.length && <Standings rows={standings} meId={me?.id} title="Round Scores" showRound />}
    </section>
  )
}

/** Multiplayer Find the Number: everyone looks for the same numbers, each on their own scattered screen. */
function FindNumberSession({ sessionState }: { sessionState: SessionState }) {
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

  // The Game Master ending the session sends everyone, host included, back home.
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

  return (
    <div className="game">
      <header>
        <Link to="/" className="back-link">
          ← All games
        </Link>
        <h1>
          <Icon name="magnifier" size={44} /> Find the Number
        </h1>
        <p className="tagline">Spot the number before everyone else</p>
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
          kind={game.rounds[index].kind}
          question={game.rounds[index].question}
          max={game.max}
          difficulty={game.difficulty}
          index={index}
          total={total}
          isLast={index + 1 >= total}
          isGameMaster={isGameMaster}
          sessionState={sessionState}
          live={live}
        />
      )}

      {game && finished && !sessionEnded && (
        <section aria-labelledby="done" className="card">
          <h2 id="done">Game over!</h2>
          {state?.standings && <Standings rows={state.standings} meId={state.me?.id} title="Final Scores" showRound={false} />}
          {isGameMaster ? (
            <div style={{ marginTop: '24px', paddingTop: '20px', borderTop: '2px solid #ddd' }}>
              <h3 style={{ marginTop: 0 }}>Select difficulty to keep playing</h3>
              <LevelPicker onPick={(d) => void restart(d)} disabled={busy} />
              <p role="status" aria-live="polite" className={`feedback ${actionError ? 'bad' : ''}`}>
                {busy ? 'Getting numbers ready…' : actionError}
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

export default FindNumberSession
