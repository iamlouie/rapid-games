import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import {
  DIFFICULTY_CONFIG,
  MAX_CLUES,
  ROUND_SECONDS,
  SNIPPET_SECONDS,
  createGame,
  fetchHint,
  giveUp as apiGiveUp,
  submitGuess,
  type Difficulty,
  type Game,
  type RoundData,
} from './api'
import { Link, useNavigate } from 'react-router-dom'
import { startPolling } from '../../polling'
import { Icon, type IconName } from '../../Icon'
import { saveScore } from '../../leaderboard'
import {
  advanceRound,
  endSession,
  getSessionGame,
  getSessionGameState,
  revealSessionAnswer,
  startSessionGame,
  startSessionRound,
  submitSessionGuess,
  unlockSessionClue,
  type SessionGameState,
  type Standing,
} from '../../sessions'

type Outcome = { correct: boolean; points: number; title: string }

interface SessionState {
  code: string
  sessionId: string
  playerId: string
  name: string
  gameId: string
  difficulty: Difficulty
}

interface ChristmasSongGameProps {
  participant?: string
  sessionState?: SessionState
}

interface LiveSession {
  state: SessionGameState | null
  /** Server clock minus local clock, so countdowns match across devices. */
  offset: number
  refresh: () => void
}

const LEVEL_ICONS: Record<Difficulty, IconName> = { easy: 'wrappedGift', medium: 'bell', hard: 'crown' }

/** Formats points with an explicit sign for gains ("+35"); losses already carry "-". */
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`)

/** Shows points earned this round and, separately, points lost to wrong guesses (e.g. "+35 -20"). */
function roundLabel(p: Standing): string {
  if (p.roundCorrect) return `${signed(p.roundPoints + p.roundPenalty)}${p.roundPenalty ? ` -${p.roundPenalty}` : ''}`
  if (p.roundPenalty > 0) return `-${p.roundPenalty}`
  return p.answered || p.attempts > 0 ? 'wrong' : 'no answer'
}

const SNOWFLAKES = Array.from({ length: 28 }, (_, i) => ({
  left: (i * 37) % 100,
  size: 10 + ((i * 5) % 14),
  duration: 9 + ((i * 3) % 8),
  delay: -((i * 7) % 12),
}))

const CONFETTI_ICONS: IconName[] = ['partyPopper', 'star', 'snowflake', 'christmasTree', 'sparkles']

const CONFETTI = Array.from({ length: 20 }, (_, i) => {
  const angle = (i / 20) * Math.PI * 2
  const dist = 70 + (i % 4) * 25
  return {
    x: Math.round(Math.cos(angle) * dist),
    y: Math.round(Math.sin(angle) * dist),
    icon: CONFETTI_ICONS[i % CONFETTI_ICONS.length],
  }
})

/** Decorative falling snow; hidden from assistive tech and disabled under reduced motion. */
function Snow() {
  return (
    <div className="snow" aria-hidden="true">
      {SNOWFLAKES.map((f, i) => (
        <span
          key={i}
          style={{
            left: `${f.left}%`,
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
          }}
        >
          <Icon name="snowflake" size={f.size} />
        </span>
      ))}
    </div>
  )
}

/** Decorative burst shown on a correct answer. */
function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {CONFETTI.map((c, i) => (
        <span key={i} style={{ '--x': `${c.x}px`, '--y': `${c.y}px` } as CSSProperties}>
          <Icon name={c.icon} size={26} />
        </span>
      ))}
    </div>
  )
}

/**
 * Polls the session once a second and exposes the server's single view of the game.
 * Pauses while the tab is hidden to avoid needless requests.
 */
function useLiveSession(sessionState?: SessionState, isGameMaster?: boolean): LiveSession {
  const code = sessionState?.code
  const playerId = isGameMaster ? undefined : sessionState?.playerId
  const [snapshot, setSnapshot] = useState<{ state: SessionGameState | null; offset: number }>({ state: null, offset: 0 })
  const [tick, setTick] = useState(0)

  // Keeps polling after the game finishes so players notice when the Game Master starts another one.
  useEffect(() => {
    if (!code) return
    return startPolling(async () => {
      const state = await getSessionGameState(code, playerId, true)
      setSnapshot({ state, offset: state.serverNow ? state.serverNow - Date.now() : 0 })
      return !!state.sessionEnded
    }, 1000)
  }, [code, playerId, tick])

  const refresh = useCallback(() => setTick((t) => t + 1), [])
  return { ...snapshot, refresh }
}

interface PlayerProps {
  src: string
  limit: number
  onFirstPlay: () => void
}

/** Plays a preview and loops it at `limit` seconds until paused. Native controls are avoided so the limit can't be scrubbed past. */
function SnippetPlayer({ src, limit, onFirstPlay }: PlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState(false)

  // timeupdate is too coarse to loop precisely, so check often while playing.
  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => {
      const a = audioRef.current
      if (a && a.currentTime >= limit) a.currentTime = 0
    }, 100)
    return () => clearInterval(timer)
  }, [playing, limit])

  const toggle = () => {
    const a = audioRef.current
    if (!a) return
    if (playing) {
      a.pause()
      return
    }
    a.currentTime = 0
    a.play().catch(() => setError(true))
  }

  return (
    <div className="player">
      <audio
        ref={audioRef}
        src={src}
        preload="none"
        loop
        onPlay={() => {
          setPlaying(true)
          onFirstPlay()
        }}
        onPause={() => setPlaying(false)}
        onError={() => setError(true)}
      />
      <button type="button" className="primary play" onClick={toggle} aria-pressed={playing}>
        <Icon name={playing ? 'pauseButton' : 'playButton'} size={26} />
        {playing ? 'Pause' : `Play ${limit}s clip`}
      </button>
      <span className={`bars ${playing ? 'on' : ''}`} aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
      </span>
      {error && (
        <p role="alert" className="feedback bad">
          Couldn't play the audio. Check your connection and try again.
        </p>
      )}
    </div>
  )
}

interface CluePanelProps {
  clues: number
  seconds: number
  pointsRange: [number, number] | null
  pattern: string | null
  patternHasLetters: boolean
}

/** Highlighted clue card shared by the Game Master and players: clue step, clip length, points and title pattern. */
function CluePanel({ clues, seconds, pointsRange, pattern, patternHasLetters }: CluePanelProps) {
  return (
    <section className="clue-panel" aria-label="Current clue">
      <div className="clue-head">
        <ol className="clue-steps" aria-label={`Clue ${clues} of ${MAX_CLUES}`}>
          {Array.from({ length: MAX_CLUES }, (_, i) => i + 1).map((n) => (
            <li key={n} className={`clue-step ${n <= clues ? 'on' : ''} ${n === clues ? 'current' : ''}`} aria-current={n === clues ? 'step' : undefined}>
              {n}
            </li>
          ))}
        </ol>
        <p className="clue-title">
          Clue {clues} of {MAX_CLUES}
        </p>
      </div>
      <p className="clue-detail">
        You can hear the first <strong>{seconds} seconds</strong>.
        {pointsRange && (
          <>
            {' '}
            Correct answers earn <strong>{pointsRange[0]}-{pointsRange[1]} points</strong>.
          </>
        )}
      </p>
      {pattern ? (
        <div key={pattern} className="clue-pattern-box">
          <span className="clue-pattern-label">{patternHasLetters ? 'Title pattern with first letters' : 'Title pattern'}</span>
          <p className="clue-pattern" aria-label={pattern.replace(/_/g, 'blank')}>
            {pattern}
          </p>
        </div>
      ) : (
        <p className="clue-locked">The title pattern unlocks with clue 2.</p>
      )}
    </section>
  )
}

interface StandingsProps {
  rows: Standing[]
  meId?: string
  title: string
  showRound: boolean
}

/** Ranked list of players; the heading labels the list for assistive tech. */
function Standings({ rows, meId, title, showRound }: StandingsProps) {
  const headingId = useId()
  return (
    <section
      aria-labelledby={headingId}
      style={{ background: '#f9f9f9', border: '2px solid #9db8f0', borderRadius: '12px', padding: '16px', marginTop: '16px' }}
    >
      <h3 id={headingId} style={{ marginTop: 0, marginBottom: '12px', textAlign: 'center' }}>
        <Icon name="trophy" size={24} /> {title}
      </h3>
      <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {rows.map((p, idx) => (
          <li
            key={p.id}
            style={{
              padding: '12px 16px',
              background: idx === 0 ? '#fff9e6' : '#fff',
              border: `1px solid ${idx === 0 ? '#ffc107' : '#ddd'}`,
              borderRadius: '8px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
              fontWeight: idx === 0 ? 'bold' : 'normal',
            }}
          >
            <span>
              #{idx + 1} {p.name}
              {p.id === meId && ' (you)'}
            </span>
            <span style={{ color: '#2e7d32', fontWeight: 'bold' }}>
              {showRound && (
                <>
                  {roundLabel(p)} ·{' '}
                </>
              )}
              {p.total} pts
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

interface RoundProps {
  gameId: string
  index: number
  round: RoundData
  total: number
  score: number
  streak: number
  onFinish: (outcome: Outcome) => void
  isLast: boolean
  isGameMaster: boolean
  sessionState?: SessionState
  live: LiveSession
}

function Round({ gameId, index, round, total, score, streak, onFinish, isLast, isGameMaster, sessionState, live }: RoundProps) {
  const inSession = !!sessionState
  const session = live.state
  const [soloClues, setSoloClues] = useState(1)
  const [soloHint, setSoloHint] = useState<string | null>(null)
  const [guess, setGuess] = useState('')
  const [wrong, setWrong] = useState<string[]>([])
  const [lost, setLost] = useState(0)
  const [lastMiss, setLastMiss] = useState<{ penalty: number; left: number } | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [soloStartedAt, setSoloStartedAt] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const inputRef = useRef<HTMLInputElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const startingRound = useRef(false)
  const timedOut = useRef(false)

  const clues = inSession ? (session?.clues ?? 1) : soloClues
  const roundStartedAt = inSession ? (session?.roundStartedAt ?? null) : soloStartedAt
  const roundSeconds = session?.roundSeconds ?? ROUND_SECONDS
  const remaining = roundStartedAt === null ? roundSeconds : roundSeconds - (now + (inSession ? live.offset : 0) - roundStartedAt) / 1000
  const timeLeft = Math.max(0, Math.ceil(remaining))

  const me = session?.me
  const mine: Outcome | null = outcome ?? (me?.answered ? { correct: me.roundCorrect, points: me.roundPoints, title: '' } : null)
  const roundOver = inSession ? !!session?.roundOver : outcome !== null
  const maxAttempts = session?.maxAttempts ?? 1
  const attemptsLeft = lastMiss ? lastMiss.left : Math.max(0, maxAttempts - (me?.attempts ?? 0))
  const revealedTitle = session?.answerRevealed ?? ''
  const allAnswered = inSession && !!session && session.total !== undefined && session.total > 0 && session.answered === session.total
  const canAnswer = !isGameMaster && !busy && !mine && !roundOver && roundStartedAt !== null && timeLeft > 0

  // Mirrors the latest solo state for the timer callback below, which must not close over stale values.
  const soloRef = useRef({ startedAt: soloStartedAt, clues: soloClues, finished: outcome !== null })
  useEffect(() => {
    soloRef.current = { startedAt: soloStartedAt, clues: soloClues, finished: outcome !== null }
  })

  // Coarse tick; the countdown itself is derived from timestamps. In solo play there is no Game Master, so each
  // expired clue unlocks the next one automatically and, after the last, the answer is revealed.
  useEffect(() => {
    const timer = setInterval(() => {
      const t = Date.now()
      setNow(t)
      const solo = soloRef.current
      if (inSession || solo.finished || solo.startedAt === null || t - solo.startedAt < ROUND_SECONDS * 1000) return
      if (solo.clues < MAX_CLUES) {
        soloRef.current = { ...solo, startedAt: t, clues: solo.clues + 1 }
        setSoloClues((c) => Math.min(MAX_CLUES, c + 1))
        setSoloStartedAt(t)
      } else if (!timedOut.current) {
        timedOut.current = true
        apiGiveUp(gameId, index)
          .then(({ title }) => setOutcome({ correct: false, points: 0, title }))
          .catch((e) => setError(e instanceof Error ? e.message : 'Something went wrong'))
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [inSession, gameId, index])

  useEffect(() => {
    if (canAnswer) inputRef.current?.focus()
  }, [canAnswer])

  // The first-letter hint stays on the server until the final clue is reached.
  useEffect(() => {
    if (inSession || soloClues < MAX_CLUES || soloHint) return
    fetchHint(gameId, index, soloClues)
      .then((r) => setSoloHint(r.hint))
      .catch(() => {})
  }, [inSession, soloClues, soloHint, gameId, index])

  useEffect(() => {
    if (isGameMaster && session?.answerRevealed) nextRef.current?.focus()
  }, [isGameMaster, session?.answerRevealed])

  // The round clock starts the first time the clip plays, never before.
  const onFirstPlay = () => {
    if (!sessionState) {
      setSoloStartedAt((t) => t ?? Date.now())
      return
    }
    if (!isGameMaster || roundStartedAt !== null || startingRound.current) return
    startingRound.current = true
    startSessionRound(sessionState.code)
      .then(live.refresh)
      .catch(() => {
        startingRound.current = false
        setError('Could not start the round timer. Press play again.')
      })
  }

  const unlockClue = async () => {
    if (clues >= MAX_CLUES) return
    if (!sessionState) {
      setSoloClues((c) => Math.min(MAX_CLUES, c + 1))
      setSoloStartedAt((t) => (t === null ? t : Date.now()))
      return
    }
    try {
      await unlockSessionClue(sessionState.code)
      live.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    }
  }

  const submit = async (answer: string) => {
    if (!canAnswer || !answer.trim()) return
    setBusy(true)
    setError('')
    try {
      if (sessionState) {
        const result = await submitSessionGuess(sessionState.code, sessionState.playerId, answer)
        if (result.correct) {
          setOutcome({ correct: true, points: result.points, title: result.title })
        } else if (result.attemptsLeft > 0) {
          // Free-text rounds allow several tries, each wrong one costing points.
          setWrong((w) => [...w, answer])
          setGuess('')
          setLost((l) => l + result.penalty)
          setLastMiss({ penalty: result.penalty, left: result.attemptsLeft })
        } else {
          setOutcome({ correct: false, points: -(lost + result.penalty), title: '' })
        }
        live.refresh()
      } else {
        const result = await submitGuess(gameId, index, answer, clues)
        if (result.correct) {
          setOutcome({ correct: true, points: result.points, title: result.title })
        } else {
          setWrong((w) => [...w, answer])
          setGuess('')
          setSoloClues((c) => Math.min(MAX_CLUES, c + 1))
          setSoloStartedAt((t) => (t === null ? t : Date.now()))
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      live.refresh()
    } finally {
      setBusy(false)
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void submit(guess)
  }

  const soloGiveUp = async () => {
    if (busy || outcome) return
    setBusy(true)
    try {
      const { title } = await apiGiveUp(gameId, index)
      setOutcome({ correct: false, points: 0, title })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const reveal = async () => {
    if (!sessionState) return
    try {
      await revealSessionAnswer(sessionState.code)
      live.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    }
  }

  const next = async () => {
    if (!sessionState) {
      if (outcome) onFinish(outcome)
      return
    }
    try {
      await advanceRound(sessionState.code)
      live.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to advance round')
    }
  }

  const end = async () => {
    if (!sessionState) return
    try {
      await endSession(sessionState.code)
      live.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to end session')
    }
  }

  const limit = !inSession && outcome ? SNIPPET_SECONDS[MAX_CLUES - 1] : SNIPPET_SECONDS[clues - 1]
  // Clue 2 shows the title pattern; clue 3 adds the first letter, which only the server knows.
  const hintText = clues >= MAX_CLUES ? (inSession ? (session?.hint ?? round.hint) : (soloHint ?? round.hint)) : round.hint
  const showHint = clues >= 2 && !!hintText

  let message = error
  if (!message) {
    if (mine?.correct) {
      const penalty = Math.max(lost, me?.roundPenalty ?? 0)
      const earned = mine.points + (inSession ? penalty : 0)
      message = `Correct! ${mine.title ? `It's "${mine.title}". ` : ''}${signed(earned)} points${penalty > 0 && inSession ? ` (${penalty} lost on wrong guesses)` : ''}`
    }
    else if (mine && inSession) {
      const lostText = mine.points < 0 ? ` ${Math.abs(mine.points)} points lost this round.` : ' No points deducted.'
      message = `Not this time. No attempts left.${lostText}${revealedTitle ? ` It was "${revealedTitle}".` : ''}`
    } else if (mine) message = `Not this time. It was "${mine.title}".`
    else if (wrong.length > 0 && inSession && lastMiss) {
      const cost = lastMiss.penalty > 0 ? `${lastMiss.penalty} points deducted.` : 'No points deducted.'
      message = `"${wrong[wrong.length - 1]}" isn't right. ${cost} ${lastMiss.left} ${lastMiss.left === 1 ? 'attempt' : 'attempts'} left.`
    } else if (wrong.length > 0) message = `"${wrong[wrong.length - 1]}" isn't right. Try again.`
  }
  const good = !!mine?.correct
  const bad = !good && (!!mine || wrong.length > 0 || !!error)

  const waitingForClip = roundStartedAt === null
  const standings = session?.standings
  const showStandings = inSession && roundOver && !!standings?.length

  return (
    <section aria-labelledby="round-title" className="card">
      <div className="hud">
        <span className="pill">
          Round {index + 1}/{total}
        </span>
        {!inSession && (
          <span className="pill streak" title="Correct answers in a row">
            <Icon name="fire" size={20} /> {streak}
          </span>
        )}
        {!isGameMaster && (
          <span className="pill score">
            <Icon name="glowingStar" size={20} /> {inSession ? (me?.total ?? 0) : score}
          </span>
        )}
      </div>
      <div
        className="progress"
        role="progressbar"
        aria-label="Game progress"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={index}
      >
        <div style={{ width: `${(index / total) * 100}%` }} />
      </div>
      <h2 id="round-title">
        <Icon name="musicalNotes" size={28} /> Name that Christmas tune
      </h2>

      {(isGameMaster || !inSession) && <SnippetPlayer src={round.audioUrl} limit={limit} onFirstPlay={onFirstPlay} />}
      {!isGameMaster && inSession && (
        <p style={{ padding: '12px', background: '#f0f0f0', borderRadius: '8px', textAlign: 'center', color: '#666' }}>
          {waitingForClip ? '🎵 Waiting for the Game Master to play the clip…' : '🎵 Listening to the song…'}
        </p>
      )}
      <CluePanel
        clues={clues}
        seconds={SNIPPET_SECONDS[clues - 1]}
        pointsRange={inSession && session?.maxPoints !== undefined ? [session.minPoints ?? 0, session.maxPoints] : null}
        pattern={showHint ? hintText : null}
        patternHasLetters={clues >= MAX_CLUES}
      />

      {mine?.correct && <Confetti />}

      <p role="status" aria-live="polite" className={`feedback ${good ? 'good' : bad ? 'bad' : ''}`}>
        <span key={wrong.length} className={wrong.length && !mine ? 'shake' : ''}>
          {message}
        </span>
      </p>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
        {waitingForClip ? (
          <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: '#666' }}>
            ⏱️ {isGameMaster || !inSession ? `Timer starts when you play the clip (${roundSeconds}s)` : `Timer starts when the clip plays (${roundSeconds}s)`}
          </div>
        ) : allAnswered && !roundOver ? (
          <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: '#2e7d32' }}>✓ All answered</div>
        ) : roundOver && inSession ? (
          <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: '#2e7d32' }}>✓ Round over</div>
        ) : (
          <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: timeLeft <= 10 ? '#c62828' : '#1b1b1b' }}>
            ⏱️ {clues < MAX_CLUES ? `Next clue in ${timeLeft}s` : `Time left: ${timeLeft}s`}
          </div>
        )}
        {isGameMaster && (
          <div style={{ fontSize: '1rem', fontWeight: 'bold', color: '#666' }}>
            👥 Answered: {session?.answered ?? 0}/{session?.total ?? 0}
          </div>
        )}
        {isGameMaster && !session?.answerRevealed && (
          <button
            type="button"
            onClick={() => void reveal()}
            style={{ padding: '8px 16px', background: '#1565c0', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}
          >
            Reveal Answer
          </button>
        )}
      </div>

      {revealedTitle && (
        <div
          style={{
            padding: '12px 16px',
            background: '#e8f5e9',
            border: '2px solid #4caf50',
            borderRadius: '8px',
            marginBottom: '16px',
            textAlign: 'center',
            fontSize: '1.1rem',
            fontWeight: 'bold',
            color: '#2e7d32',
          }}
        >
          🎵 The answer is: {revealedTitle}
        </div>
      )}

      {!isGameMaster && !roundOver && !mine && (
        <>
          {round.choices ? (
            <div className="choices" role="group" aria-label="Answer choices">
              {round.choices
                .filter((c) => !wrong.includes(c))
                .map((c) => (
                  <button key={c} type="button" className="choice" disabled={!canAnswer} onClick={() => void submit(c)}>
                    {c}
                  </button>
                ))}
            </div>
          ) : (
            <form onSubmit={onSubmit} className="guess-form">
              <label htmlFor="guess">Your guess</label>
              {inSession && (
                <p className="hint" style={{ margin: 0 }}>
                  Attempts left: {attemptsLeft} of {maxAttempts}. Each wrong guess deducts points.
                </p>
              )}
              <input
                id="guess"
                ref={inputRef}
                value={guess}
                onChange={(e) => setGuess(e.target.value)}
                autoComplete="off"
                maxLength={80}
                disabled={!canAnswer}
              />
              <button type="submit" className="primary" disabled={!canAnswer}>
                Guess
              </button>
            </form>
          )}
          {!inSession && !outcome && (
            <div className="actions">
              <button type="button" onClick={() => void soloGiveUp()} disabled={busy}>
                Give up
              </button>
            </div>
          )}
        </>
      )}

      {isGameMaster && !session?.answerRevealed && (
        <div className="actions">
          <button type="button" onClick={() => void unlockClue()} disabled={clues >= MAX_CLUES}>
            Unlock longer clip
          </button>
        </div>
      )}

      {isGameMaster && session?.answerRevealed && (
        <div style={{ marginBottom: '20px', textAlign: 'center', display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void end()}
            style={{
              padding: '12px 24px',
              fontSize: '1rem',
              fontWeight: 'bold',
              background: '#d32f2f',
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
            }}
          >
            End Session
          </button>
          <button
            ref={nextRef}
            type="button"
            className="primary"
            onClick={() => void next()}
            style={{ padding: '12px 24px', fontSize: '1rem', fontWeight: 'bold', background: '#2e7d32' }}
          >
            {isLast ? 'See results' : 'Next Round'}
          </button>
        </div>
      )}

      {!inSession && outcome && (
        <div style={{ marginBottom: '20px', textAlign: 'center' }}>
          <button ref={nextRef} type="button" className="primary" onClick={() => void next()}>
            {isLast ? 'See results' : 'Next Round'}
          </button>
        </div>
      )}

      {inSession && !isGameMaster && (mine || roundOver) && (
        <div
          role="status"
          style={{
            padding: '16px',
            background: '#e3f2fd',
            border: '2px solid #2196F3',
            borderRadius: '8px',
            textAlign: 'center',
            fontSize: '1rem',
            color: '#1565c0',
            marginBottom: '20px',
          }}
        >
          {roundOver ? 'Round over. Waiting for the Game Master to continue…' : 'Answer locked in. Waiting for the other players…'}
        </div>
      )}

      {showStandings && <Standings rows={standings} meId={me?.id} title="Round Scores" showRound />}
    </section>
  )
}

function ChristmasSongGame({ participant, sessionState }: ChristmasSongGameProps) {
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null)
  const [loadedGame, setGame] = useState<Game | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [soloIndex, setSoloIndex] = useState(0)
  const [score, setScore] = useState(0)
  const [correctCount, setCorrectCount] = useState(0)
  const [soloFinished, setSoloFinished] = useState(false)
  const [streak, setStreak] = useState(0)

  const inSession = !!sessionState
  const isGameMaster = sessionState?.name === 'Game Master'
  const live = useLiveSession(sessionState, isGameMaster)
  const navigate = useNavigate()
  const code = sessionState?.code

  // The Game Master can start a fresh game in the same session; the loaded one is then outdated.
  const liveGameId = live.state?.gameId
  const game = inSession && loadedGame && liveGameId && liveGameId !== loadedGame.gameId ? null : loadedGame

  // In a session every player loads the one game the server built, so answers always match what the host plays.
  useEffect(() => {
    if (!code || game) return
    let cancelled = false
    let attempts = 0
    let timer: ReturnType<typeof setTimeout>
    const load = async () => {
      try {
        const g = await getSessionGame<Game>(code)
        if (cancelled) return
        setGame(g)
        setDifficulty(g.difficulty)
      } catch (e) {
        if (cancelled) return
        attempts += 1
        if (attempts >= 20) {
          setLoadError('Could not load the game. Ask the Game Master to start again.')
          return
        }
        setLoadError(e instanceof Error ? e.message : 'Could not load the game')
        timer = setTimeout(load, 1500)
      }
    }
    void load()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [code, game])

  const start = async (d: Difficulty) => {
    setLoading(true)
    setLoadError('')
    try {
      const g = await createGame(d)
      setDifficulty(d)
      setGame(g)
      setSoloIndex(0)
      setScore(0)
      setCorrectCount(0)
      setStreak(0)
      setSoloFinished(false)
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not start the game')
    } finally {
      setLoading(false)
    }
  }

  const backToMenu = () => {
    setDifficulty(null)
    setGame(null)
  }

  const total = game?.rounds.length ?? 0
  const index = inSession ? Math.min(live.state?.currentRound ?? 0, Math.max(0, total - 1)) : soloIndex
  const finished = inSession ? !!live.state?.finished : soloFinished
  const sessionEnded = !!live.state?.sessionEnded

  // The Game Master ending the session sends everyone, host included, back home.
  useEffect(() => {
    if (sessionEnded) navigate('/', { replace: true })
  }, [sessionEnded, navigate])

  const finishRound = (o: Outcome) => {
    setScore((s) => s + o.points)
    if (o.correct) setCorrectCount((c) => c + 1)
    setStreak((s) => (o.correct ? s + 1 : 0))
    if (game && soloIndex + 1 >= game.rounds.length) setSoloFinished(true)
    else setSoloIndex((i) => i + 1)
  }

  const maxScore = difficulty ? MAX_CLUES * DIFFICULTY_CONFIG[difficulty].multiplier * total : 0
  const ratio = total ? correctCount / total : 0
  const rank: { icon: IconName; label: string } =
    ratio === 1
      ? { icon: 'trophy', label: 'Christmas Legend!' }
      : ratio >= 0.66
        ? { icon: 'santaClaus', label: "Santa's Helper" }
        : ratio >= 0.33
          ? { icon: 'deer', label: 'Rising Reindeer' }
          : { icon: 'snowman', label: 'Keep Practicing' }

  /** Game Master picks the next difficulty; the server builds a new shared game and players pick it up on their next poll. */
  const restartSession = async (d: Difficulty) => {
    if (!code) return
    setLoading(true)
    setLoadError('')
    try {
      await startSessionGame(code, d)
      live.refresh()
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not start the next game')
    } finally {
      setLoading(false)
    }
  }

  const endSessionNow = async () => {
    if (!code) return
    try {
      await endSession(code)
      live.refresh()
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Failed to end session')
    }
  }

  const renderLevels = (onPick: (d: Difficulty) => void) => (
    <div className="levels">
      {(Object.keys(DIFFICULTY_CONFIG) as Difficulty[]).map((d) => (
        <button key={d} type="button" className={`level ${d}`} disabled={loading} onClick={() => onPick(d)}>
          <span className="level-icon">
            <Icon name={LEVEL_ICONS[d]} size={48} />
          </span>
          <span className="level-text">
            <strong>{DIFFICULTY_CONFIG[d].label}</strong>
            <span>{DIFFICULTY_CONFIG[d].description}</span>
          </span>
          <span className="level-mult">
            <span aria-hidden="true" className="level-stars">
              {Array.from({ length: DIFFICULTY_CONFIG[d].multiplier }, (_, i) => (
                <Icon key={i} name="star" size={18} />
              ))}
            </span>
            <span>×{DIFFICULTY_CONFIG[d].multiplier} points</span>
          </span>
        </button>
      ))}
    </div>
  )

  return (
    <div className="game">
      <Snow />
      <header>
        <Link to="/" className="back-link">
          ← All games
        </Link>
        <h1>
          <Icon name="christmasTree" size={44} /> Jingle Guess <Icon name="christmasTree" size={44} />
        </h1>
        <p className="tagline">Listen and name the Christmas song</p>
      </header>

      {!game && !inSession && (
        <section aria-labelledby="pick" className="card">
          <h2 id="pick">Choose a difficulty</h2>
          {renderLevels((d) => void start(d))}
          <p role="status" aria-live="polite" className={`feedback ${loadError ? 'bad' : ''}`}>
            {loading ? 'Loading songs…' : loadError}
          </p>
          <p className="hint">
            Each song starts with a 5 second clip. Unlock 15 and 30 second clips for fewer points. Wrong guesses unlock
            the next clip automatically. Turn your sound on!
          </p>
        </section>
      )}

      {!game && inSession && (
        <section className="card" style={{ textAlign: 'center' }}>
          <p role="status">{loadError || 'Loading game…'}</p>
        </section>
      )}

      {sessionEnded && (
        <section className="card" style={{ textAlign: 'center' }}>
          <p role="status">The session has ended. Returning home…</p>
        </section>
      )}

      {game && difficulty && !finished && !sessionEnded && game.rounds[index] && (inSession ? !!live.state : true) && (
        <Round
          key={`${game.gameId}-${index}`}
          gameId={game.gameId}
          index={index}
          round={game.rounds[index]}
          total={total}
          score={score}
          streak={streak}
          isLast={index + 1 >= total}
          isGameMaster={isGameMaster}
          sessionState={sessionState}
          live={live}
          onFinish={finishRound}
        />
      )}

      {game && difficulty && finished && !sessionEnded && inSession && (
        <section aria-labelledby="done" className="card">
          <h2 id="done">Game over!</h2>
          {live.state?.standings && (
            <Standings rows={live.state.standings} meId={live.state.me?.id} title="Final Scores" showRound={false} />
          )}
          {isGameMaster ? (
            <div style={{ marginTop: '24px', paddingTop: '20px', borderTop: '2px solid #ddd' }}>
              <h3 style={{ marginTop: 0 }}>Select difficulty to keep playing</h3>
              {renderLevels((d) => void restartSession(d))}
              <p role="status" aria-live="polite" className={`feedback ${loadError ? 'bad' : ''}`}>
                {loading ? 'Loading songs…' : loadError}
              </p>
              <div className="actions">
                <button type="button" onClick={() => void endSessionNow()}>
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

      {game && difficulty && finished && !inSession && (
        <section aria-labelledby="done" className="card">
          <h2 id="done">Game over!</h2>
          <p className="rank">
            <Icon name={rank.icon} size={36} /> {rank.label}
          </p>
          <p className="big">
            {score} / {maxScore} points
          </p>
          <p>
            You guessed {correctCount} of {total} songs on {DIFFICULTY_CONFIG[difficulty].label}.
          </p>
          <div className="actions">
            <button type="button" className="primary" disabled={loading} onClick={() => void start(difficulty)}>
              Play again
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  if (participant) {
                    await saveScore(participant, 'christmas-song', score, maxScore, correctCount, total)
                  }
                } catch {
                  // Error saving score, but game is finished—don't block
                }
                backToMenu()
              }}
            >
              Change difficulty
            </button>
          </div>

          <div style={{ marginTop: '24px', paddingTop: '20px', borderTop: '2px solid #ddd' }}>
            <h3 style={{ marginTop: 0 }}>Choose Another Difficulty</h3>
            {renderLevels((d) => void start(d))}
          </div>
        </section>
      )}
    </div>
  )
}

export default ChristmasSongGame
