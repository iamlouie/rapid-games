import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import {
  DIFFICULTY_CONFIG,
  MAX_CLUES,
  SNIPPET_SECONDS,
  createGame,
  giveUp as apiGiveUp,
  submitGuess,
  type Difficulty,
  type Game,
  type RoundData,
} from './api'
import { Link } from 'react-router-dom'
import { Icon, type IconName } from '../../Icon'
import { saveScore } from '../../leaderboard'
import { saveSessionScore, revealSessionAnswer, getSessionGameState, getRoundLeaderboard, recordRoundAnswer, getAnswerCount, advanceRound, endSession } from '../../sessions'

type Outcome = { correct: boolean; points: number; title: string }

interface ChristmasSongGameProps {
  participant?: string
  sessionState?: {
    code: string
    sessionId: string
    playerId: string
    name: string
    gameId: string
    difficulty: Difficulty
  }
}

const LEVEL_ICONS: Record<Difficulty, IconName> = { easy: 'wrappedGift', medium: 'bell', hard: 'crown' }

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

interface PlayerProps {
  src: string
  limit: number
}

/** Plays a preview but stops it at `limit` seconds. Native controls are avoided so the limit can't be scrubbed past. */
function SnippetPlayer({ src, limit }: PlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState(false)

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
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setError(true)}
        onTimeUpdate={(e) => {
          if (e.currentTarget.currentTime >= limit) e.currentTarget.pause()
        }}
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

interface RoundProps {
  gameId: string
  index: number
  round: RoundData
  total: number
  score: number
  streak: number
  onFinish: (outcome: Outcome) => void
  isLast: boolean
  isGameMaster?: boolean
  onSessionEnded?: (ended: boolean) => void
  sessionState?: {
    code: string
    sessionId: string
    playerId: string
    name: string
    gameId: string
    difficulty: string
  }
}

function Round({ gameId, index, round, total, score, streak, onFinish, isLast, isGameMaster, sessionState, onSessionEnded }: RoundProps) {
  const [revealed, setRevealed] = useState(1)
  const [guess, setGuess] = useState('')
  const [wrong, setWrong] = useState<string[]>([])
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [answerLocked, setAnswerLocked] = useState(false)
  const [timeLeft, setTimeLeft] = useState(60)
  const [answerRevealed, setAnswerRevealed] = useState(false)
  const [revealedTitle, setRevealedTitle] = useState('')
  const [leaderboard, setLeaderboard] = useState<any[]>([])
  const [answerCount, setAnswerCount] = useState({ answered: 0, total: 0 })
  const [lastRoundNumber, setLastRoundNumber] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  // Timer countdown - stop if all participants have answered
  useEffect(() => {
    if (outcome || timeLeft <= 0 || (answerCount.answered > 0 && answerCount.answered === answerCount.total)) return
    const timer = setInterval(() => {
      setTimeLeft((t) => Math.max(0, t - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [outcome, timeLeft, answerCount.answered, answerCount.total])

  // Auto-lock when time runs out
  useEffect(() => {
    if (timeLeft === 0 && !answerLocked && !isGameMaster) {
      setAnswerLocked(true)
    }
  }, [timeLeft, answerLocked, isGameMaster])

  // Sync reveal answer to backend when Game Master reveals or when answer is revealed
  useEffect(() => {
    if (revealedTitle && sessionState && isGameMaster) {
      void revealSessionAnswer(sessionState.code, revealedTitle)
    }
  }, [revealedTitle, sessionState, isGameMaster])

  // Poll for revealed answer from Game Master (participants)
  useEffect(() => {
    if (!sessionState || isGameMaster || answerRevealed) return
    const timer = setInterval(async () => {
      try {
        const state = await getSessionGameState(sessionState.code)
        if (state.answerRevealed) {
          setAnswerRevealed(true)
          if (state.answerRevealed !== 'revealed') {
            setRevealedTitle(state.answerRevealed)
          }
        }
      } catch {
        // Silently fail
      }
    }, 500)
    return () => clearInterval(timer)
  }, [sessionState, isGameMaster, answerRevealed])

  // Load round leaderboard when outcome occurs or when Game Master reveals answer
  useEffect(() => {
    if ((outcome || (isGameMaster && answerRevealed)) && sessionState) {
      void getRoundLeaderboard(sessionState.code).then(setLeaderboard).catch(() => {})
    }
  }, [outcome, answerRevealed, isGameMaster, sessionState])

  // Poll leaderboard for real-time updates (when answer is revealed or outcome exists)
  useEffect(() => {
    if (!sessionState || (!outcome && !(isGameMaster && answerRevealed))) return
    const timer = setInterval(async () => {
      try {
        const board = await getRoundLeaderboard(sessionState.code)
        setLeaderboard(board)
      } catch {
        // Silently fail
      }
    }, 500)
    return () => clearInterval(timer)
  }, [outcome, answerRevealed, isGameMaster, sessionState])

  // Poll answer count for Game Master
  useEffect(() => {
    if (!sessionState || isGameMaster === false || !sessionState.name) return
    const timer = setInterval(async () => {
      try {
        const count = await getAnswerCount(sessionState.code)
        setAnswerCount(count)
      } catch {
        // Silently fail
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [sessionState, isGameMaster])

  // Poll for round advances (participants only)
  useEffect(() => {
    if (!sessionState || isGameMaster) return
    const timer = setInterval(async () => {
      try {
        const state = await getSessionGameState(sessionState.code)
        if (state.sessionEnded) {
          if (onSessionEnded) onSessionEnded(true)
          return
        }
        if (state.currentRound !== undefined && state.currentRound > lastRoundNumber) {
          setLastRoundNumber(state.currentRound)
          // Reset round state for next round
          setOutcome(null)
          setAnswerLocked(false)
          setGuess('')
          setWrong([])
          setTimeLeft(60)
          setAnswerRevealed(false)
          setRevealedTitle('')
          setError('')
        }
      } catch {
        // Silently fail
      }
    }, 500)
    return () => clearInterval(timer)
  }, [sessionState, isGameMaster, lastRoundNumber, onSessionEnded])

  // Record when participant submits answer
  const recordAnswer = async () => {
    if (!sessionState || isGameMaster || !sessionState.playerId || !sessionState.name) return
    try {
      await recordRoundAnswer(sessionState.code, sessionState.playerId, sessionState.name, true)
    } catch {
      // Silently fail
    }
  }

  useEffect(() => {
    if (outcome) nextRef.current?.focus()
    else inputRef.current?.focus()
  }, [outcome])

  const revealNext = () => setRevealed((r) => Math.min(MAX_CLUES, r + 1))

  const submit = async (answer: string) => {
    if (outcome || busy || !answer.trim() || answerLocked || timeLeft === 0) return
    setBusy(true)
    setError('')
    try {
      const result = await submitGuess(gameId, index, answer, revealed)
      if (result.correct) {
        setOutcome({ correct: true, points: result.points, title: result.title })
        setRevealedTitle(result.title)
        setAnswerLocked(true)
        await recordAnswer()
      } else {
        setWrong((w) => [...w, answer])
        setGuess('')
        setAnswerLocked(true)
        await recordAnswer()
        revealNext()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void submit(guess)
  }

  const limit = outcome ? SNIPPET_SECONDS[MAX_CLUES - 1] : SNIPPET_SECONDS[revealed - 1]
  const message = outcome
    ? outcome.correct
      ? `Correct! It's "${outcome.title}". +${outcome.points} points`
      : `Not this time. It was "${outcome.title}".`
    : error ||
      (wrong.length > 0 ? `"${wrong[wrong.length - 1]}" isn't right. Try again.` : '')

  return (
    <section aria-labelledby="round-title" className="card">
      <div className="hud">
        <span className="pill">
          Round {index + 1}/{total}
        </span>
        <span className="pill streak" title="Correct answers in a row">
          <Icon name="fire" size={20} /> {streak}
        </span>
        <span className="pill score">
          <Icon name="glowingStar" size={20} /> {score}
        </span>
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

      {isGameMaster && <SnippetPlayer key={limit} src={round.audioUrl} limit={limit} />}
      {!isGameMaster && (
        <p style={{ padding: '12px', background: '#f0f0f0', borderRadius: '8px', textAlign: 'center', color: '#666' }}>
          🎵 Listening to the song...
        </p>
      )}
      <p className="clue-info">
        Clue {revealed} of {MAX_CLUES}: you can hear the first {SNIPPET_SECONDS[revealed - 1]} seconds.
        {revealed >= MAX_CLUES && !outcome && round.hint && (
          <>
            {' '}
            Title pattern: <span className="mask">{round.hint}</span>
          </>
        )}
      </p>

      {outcome?.correct && <Confetti />}

      <p
        role="status"
        aria-live="polite"
        className={`feedback ${outcome ? (outcome.correct ? 'good' : 'bad') : wrong.length || error ? 'bad' : ''}`}
      >
        <span key={wrong.length} className={wrong.length && !outcome ? 'shake' : ''}>
          {message}
        </span>
      </p>

      {!outcome && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
            {answerCount.total === 0 || answerCount.answered < answerCount.total ? (
              <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: timeLeft <= 10 ? '#d32f2f' : '#333' }}>
                ⏱️ Time: {timeLeft}s
              </div>
            ) : (
              <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: '#4caf50' }}>
                ✓ All answered
              </div>
            )}
            {isGameMaster && (
              <div style={{ fontSize: '1rem', fontWeight: 'bold', color: '#666' }}>
                👥 Answered: {answerCount.answered}/{answerCount.total}
              </div>
            )}
            {isGameMaster && (
              <button
                type="button"
                onClick={async () => {
                  if (!answerRevealed && !revealedTitle) {
                    // If revealing for first time, get the answer from giveUp
                    try {
                      const { title } = await apiGiveUp(gameId, index)
                      setRevealedTitle(title)
                      setAnswerRevealed(true)
                    } catch (e) {
                      setError(e instanceof Error ? e.message : 'Something went wrong')
                    }
                  } else {
                    setAnswerRevealed(!answerRevealed)
                  }
                }}
                style={{
                  padding: '8px 16px',
                  background: answerRevealed ? '#ff9800' : '#2196F3',
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontWeight: 'bold',
                }}
              >
                {answerRevealed ? '✓ Answer Revealed' : 'Reveal Answer'}
              </button>
            )}
          </div>

          {answerRevealed && revealedTitle && (
            <div style={{
              padding: '12px 16px',
              background: '#e8f5e9',
              border: '2px solid #4caf50',
              borderRadius: '8px',
              marginBottom: '16px',
              textAlign: 'center',
              fontSize: '1.1rem',
              fontWeight: 'bold',
              color: '#2e7d32',
            }}>
              🎵 The answer is: {revealedTitle}
            </div>
          )}

          {!answerRevealed && (round.choices ? (
            <div className="choices" role="group" aria-label="Answer choices">
              {round.choices.filter(c => !wrong.includes(c)).map((c) => (
                <button
                  key={c}
                  type="button"
                  className="choice"
                  disabled={busy || answerLocked || timeLeft === 0 || isGameMaster}
                  onClick={() => void submit(c)}
                >
                  {c}
                </button>
              ))}
            </div>
          ) : (
            <form onSubmit={onSubmit} className="guess-form">
              <label htmlFor="guess">Your guess</label>
              <input
                id="guess"
                ref={inputRef}
                value={guess}
                onChange={(e) => setGuess(e.target.value)}
                autoComplete="off"
                maxLength={80}
                disabled={answerLocked || timeLeft === 0 || isGameMaster}
              />
              <button type="submit" className="primary" disabled={busy || answerLocked || timeLeft === 0 || isGameMaster}>
                {answerLocked ? '✓ Answer Locked' : 'Guess'}
              </button>
            </form>
          ))}
          <div className="actions">
            {isGameMaster && !answerRevealed && (
              <button 
                type="button" 
                onClick={revealNext} 
                disabled={revealed >= MAX_CLUES}
              >
                Unlock longer clip
              </button>
            )}
          </div>
        </>
      )}

      {isGameMaster && answerRevealed && (
        <div style={{ marginBottom: '20px', textAlign: 'center', display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button 
            ref={nextRef} 
            type="button" 
            className="primary" 
            onClick={async () => {
              if (sessionState) {
                try {
                  await advanceRound(sessionState.code)
                } catch (e) {
                  console.error('Failed to advance round:', e)
                }
              }
              onFinish({ correct: false, points: 0, title: '' })
            }}
            style={{
              padding: '12px 24px',
              fontSize: '1rem',
              fontWeight: 'bold',
              background: '#4caf50',
            }}
          >
            {isLast ? 'See results' : 'Next Round'}
          </button>
          <button 
            type="button" 
            onClick={async () => {
              if (sessionState) {
                try {
                  await endSession(sessionState.code)
                  onFinish({ correct: false, points: 0, title: '' })
                } catch (e) {
                  console.error('Failed to end session:', e)
                }
              }
            }}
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
        </div>
      )}

      {outcome && (
        <>
          {isGameMaster && (
            <div style={{ marginBottom: '20px', textAlign: 'center' }}>
              <button 
                ref={nextRef} 
                type="button" 
                className="primary" 
                onClick={() => onFinish(outcome)}
                style={{
                  padding: '12px 24px',
                  fontSize: '1rem',
                  fontWeight: 'bold',
                }}
              >
                {isLast ? 'See results' : 'Next Round'}
              </button>
            </div>
          )}

          {!isGameMaster && (
            <div style={{
              padding: '16px',
              background: '#e3f2fd',
              border: '2px solid #2196F3',
              borderRadius: '8px',
              textAlign: 'center',
              fontSize: '1rem',
              color: '#1565c0',
              marginBottom: '20px',
            }}>
              Waiting for Game Master to proceed to next round...
            </div>
          )}

          {(sessionState || isGameMaster) && leaderboard.length > 0 && (
            <section style={{
              background: '#f9f9f9',
              border: '2px solid #9db8f0',
              borderRadius: '12px',
              padding: '16px',
              marginTop: '16px',
            }}>
              <h3 style={{ marginTop: 0, marginBottom: '12px', textAlign: 'center' }}>
                <Icon name="trophy" size={24} /> Round Scores
              </h3>
              <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {leaderboard.map((player, idx) => (
                  <li
                    key={player.name}
                    style={{
                      padding: '12px 16px',
                      background: idx === 0 ? '#fff9e6' : '#fff',
                      border: `1px solid ${idx === 0 ? '#ffc107' : '#ddd'}`,
                      borderRadius: '8px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontWeight: idx === 0 ? 'bold' : 'normal',
                    }}
                  >
                    <span>#{idx + 1} {player.name}</span>
                    <span style={{ color: '#4caf50', fontWeight: 'bold' }}>+{player.score} pts</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}
    </section>
  )
}

function ChristmasSongGame({ participant, sessionState }: ChristmasSongGameProps) {
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null)
  const [game, setGame] = useState<Game | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [index, setIndex] = useState(0)
  const [score, setScore] = useState(0)
  const [correctCount, setCorrectCount] = useState(0)
  const [finished, setFinished] = useState(false)
  const [streak, setStreak] = useState(0)
  const [sessionEnded, setSessionEnded] = useState(false)

  // Auto-start when joining via session
  useEffect(() => {
    if (sessionState && sessionState.difficulty && !game) {
      void start(sessionState.difficulty as Difficulty)
    }
  }, [sessionState])

  // Sync round index to server state (participants only)
  useEffect(() => {
    if (!sessionState || sessionState.name === 'Game Master' || !game) return
    const timer = setInterval(async () => {
      try {
        const state = await getSessionGameState(sessionState.code)
        if (state.currentRound !== undefined && state.currentRound < game.rounds.length) {
          setIndex(state.currentRound)
        }
      } catch {
        // Silently fail
      }
    }, 500)
    return () => clearInterval(timer)
  }, [sessionState, game])

  const start = async (d: Difficulty) => {
    setLoading(true)
    setLoadError('')
    try {
      const g = await createGame(d)
      setDifficulty(d)
      setGame(g)
      setIndex(0)
      setScore(0)
      setCorrectCount(0)
      setStreak(0)
      setFinished(false)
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

  const finishRound = (o: Outcome) => {
    setScore((s) => s + o.points)
    if (o.correct) setCorrectCount((c) => c + 1)
    setStreak((s) => (o.correct ? s + 1 : 0))
    if (game && index + 1 >= game.rounds.length) setFinished(true)
    else setIndex((i) => i + 1)
  }

  const total = game?.rounds.length ?? 0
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

      {!game && !sessionState && (
        <section aria-labelledby="pick" className="card">
          <h2 id="pick">Choose a difficulty</h2>
          <div className="levels">
            {(Object.keys(DIFFICULTY_CONFIG) as Difficulty[]).map((d) => (
              <button key={d} type="button" className={`level ${d}`} disabled={loading} onClick={() => void start(d)}>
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
          <p role="status" aria-live="polite" className={`feedback ${loadError ? 'bad' : ''}`}>
            {loading ? 'Loading songs…' : loadError}
          </p>
          <p className="hint">
            Each song starts with a 5 second clip. Unlock 15 and 30 second clips for fewer points. Wrong guesses unlock
            the next clip automatically. Turn your sound on!
          </p>
        </section>
      )}

      {!game && sessionState && (
        <section className="card" style={{ textAlign: 'center' }}>
          <p role="status">Loading game…</p>
        </section>
      )}

      {sessionEnded && (
        <section aria-labelledby="ended" className="card" style={{ textAlign: 'center', background: '#fff3cd' }}>
          <h2 id="ended">Session Ended</h2>
          <p style={{ fontSize: '1.1rem', color: '#856404' }}>
            The Game Master has ended the session.
          </p>
          <button 
            type="button" 
            onClick={() => window.location.href = '/'}
            style={{
              padding: '12px 24px',
              fontSize: '1rem',
              fontWeight: 'bold',
              background: '#2196F3',
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
            }}
          >
            Back to Home
          </button>
        </section>
      )}

      {game && difficulty && !finished && !sessionEnded && game.rounds[index] && (
        <Round
          key={`${game.gameId}-${index}`}
          gameId={game.gameId}
          index={index}
          round={game.rounds[index]}
          total={total}
          score={score}
          streak={streak}
          isLast={index + 1 >= total}
          isGameMaster={sessionState?.name === 'Game Master'}
          sessionState={sessionState}
          onFinish={finishRound}
          onSessionEnded={setSessionEnded}
        />
      )}

      {game && difficulty && finished && (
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
                  if (sessionState) {
                    await saveSessionScore(sessionState.code, sessionState.playerId, sessionState.name, 'christmas-song', score, maxScore, correctCount, total)
                  } else if (participant) {
                    await saveScore(participant, 'christmas-song', score, maxScore, correctCount, total)
                  }
                } catch {
                  // Error saving score, but game is finished—don't block
                }
                backToMenu()
              }}
            >
              {sessionState ? 'Back to Session' : 'Change difficulty'}
            </button>
          </div>

          <div style={{ marginTop: '24px', paddingTop: '20px', borderTop: '2px solid #ddd' }}>
            <h3 style={{ marginTop: 0 }}>Choose Another Difficulty</h3>
            <div className="levels">
              {(Object.keys(DIFFICULTY_CONFIG) as Difficulty[]).map((d) => (
                <button key={d} type="button" className={`level ${d}`} disabled={loading} onClick={() => void start(d)}>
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
          </div>
        </section>
      )}
    </div>
  )
}

export default ChristmasSongGame
