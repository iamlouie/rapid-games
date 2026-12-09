import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Icon, type IconName } from '../../Icon'
import { saveScore } from '../../leaderboard'
import { saveSessionScore, recordRoundAnswer, getAnswerCount, revealSessionAnswer, getSessionGameState, advanceRound, endSession, getRoundLeaderboard } from '../../sessions'
import {
  DIFFICULTY_CONFIG,
  createGame,
  guess as apiGuess,
  hint as apiHint,
  next as apiNext,
  skip as apiSkip,
  type Difficulty,
  type Game,
  type RoundData,
} from './api'

interface Outcome {
  correct: boolean
  word: string
  points: number
  timeUp: boolean
  finished: boolean
  score: number
  correctCount: number
}

interface WordScrambleGameProps {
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

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

interface RoundProps {
  gameId: string
  round: RoundData
  total: number
  timeLimit: number
  score: number
  isGameMaster?: boolean
  onResolved: (o: Outcome) => void
  onNext: (o: Outcome) => Promise<void>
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

function Round({ gameId, round, total, timeLimit, score, isGameMaster, onResolved, onNext, sessionState, onSessionEnded }: RoundProps) {
  const [tiles, setTiles] = useState(() => [...round.letters].map((ch, id) => ({ id, ch })))
  const [answer, setAnswer] = useState('')
  const [hint, setHint] = useState(round.hint)
  const [hints, setHints] = useState({ used: 0, max: 3 })
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [answerCount, setAnswerCount] = useState({ answered: 0, total: 0 })
  const [wrong, setWrong] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [remaining, setRemaining] = useState(timeLimit)
  const [answerLocked, setAnswerLocked] = useState(false)
  const [answerRevealed, setAnswerRevealed] = useState(false)
  const [revealedWord, setRevealedWord] = useState('')
  const [lastRoundNumber, setLastRoundNumber] = useState(0)
  const [leaderboard, setLeaderboard] = useState<any[]>([])
  const inputRef = useRef<HTMLInputElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const timeUpRef = useRef<() => void>(() => {})

  const resolve = (o: Outcome) => {
    setOutcome(o)
    onResolved(o)
  }

  const skipRound = async (timeUp: boolean) => {
    if (busy && !timeUp) return
    setBusy(true)
    try {
      const r = await apiSkip(gameId)
      resolve({ correct: false, word: r.word, points: 0, timeUp, finished: r.finished, score: r.score, correctCount: r.correctCount })
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    timeUpRef.current = () => void skipRound(true)
  })

  // The server records its own start time for scoring; this countdown only drives the display and the time-up skip.
  // Stop timer when all participants have answered
  const solved = outcome !== null
  useEffect(() => {
    if (solved || (answerCount.answered > 0 && answerCount.answered === answerCount.total)) return
    const deadline = Date.now() + timeLimit * 1000
    const id = setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setRemaining(left)
      if (left <= 0) {
        clearInterval(id)
        setAnswerLocked(true)
        timeUpRef.current()
      }
    }, 250)
    return () => clearInterval(id)
  }, [solved, timeLimit, answerCount.answered, answerCount.total])

  // Sync revealed word to backend when answer is revealed
  useEffect(() => {
    if (revealedWord && sessionState && isGameMaster === false) {
      void revealSessionAnswer(sessionState.code, revealedWord).catch(() => {})
    }
  }, [revealedWord, sessionState, isGameMaster])

  // Poll for revealed answer from Game Master (participants)
  useEffect(() => {
    if (!sessionState || isGameMaster || answerRevealed) return
    const timer = setInterval(async () => {
      try {
        const state = await getSessionGameState(sessionState.code)
        if (state.answerRevealed) {
          setAnswerRevealed(true)
          if (state.answerRevealed !== 'revealed') {
            setRevealedWord(state.answerRevealed)
          }
        }
      } catch {
        // Silently fail
      }
    }, 500)
    return () => clearInterval(timer)
  }, [sessionState, isGameMaster, answerRevealed])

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
          setAnswer('')
          setWrong(0)
          setRemaining(timeLimit)
          setAnswerLocked(false)
          setAnswerRevealed(false)
          setRevealedWord('')
          setError('')
        }
      } catch {
        // Silently fail
      }
    }, 500)
    return () => clearInterval(timer)
  }, [sessionState, isGameMaster, lastRoundNumber, timeLimit, onSessionEnded])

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

  useEffect(() => {
    if (solved) nextRef.current?.focus()
    else inputRef.current?.focus()
  }, [solved])

  const usedIds = useMemo(() => {
    const used = new Set<number>()
    for (const ch of answer) {
      const tile = tiles.find((t) => t.ch === ch && !used.has(t.id))
      if (tile) used.add(tile.id)
    }
    return used
  }, [answer, tiles])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || solved || answer.length === 0 || answerLocked || remaining === 0) return
    setBusy(true)
    setError('')
    try {
      const r = await apiGuess(gameId, answer)
      if (r.correct) {
        resolve({ correct: true, word: r.word, points: r.points, timeUp: false, finished: r.finished, score: r.score, correctCount: r.correctCount })
        setRevealedWord(r.word)
        setAnswerLocked(true)
        // Record when participant answers
        if (!isGameMaster && sessionState?.playerId && sessionState?.name) {
          await recordRoundAnswer(sessionState.code, sessionState.playerId, sessionState.name, true).catch(() => {})
        }
      } else {
        setWrong((w) => w + 1)
        setAnswer('')
        setAnswerLocked(true)
        // Record when participant answers (even if wrong)
        if (!isGameMaster && sessionState?.playerId && sessionState?.name) {
          await recordRoundAnswer(sessionState.code, sessionState.playerId, sessionState.name, true).catch(() => {})
        }
      }
    } catch (e2) {
      setError(errMsg(e2))
    } finally {
      setBusy(false)
    }
  }

  const requestHint = async () => {
    if (busy || solved) return
    setBusy(true)
    try {
      const r = await apiHint(gameId)
      setHint(r.hint)
      setHints({ used: r.hintsUsed, max: r.maxHints })
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  const shuffleTiles = () =>
    setTiles((t) => {
      const copy = [...t]
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[copy[i], copy[j]] = [copy[j], copy[i]]
      }
      return copy
    })

  const goNext = async () => {
    if (!outcome || busy) return
    setBusy(true)
    setError('')
    try {
      await onNext(outcome)
    } catch (e) {
      setError(errMsg(e))
      setBusy(false)
    }
  }

  const message = outcome
    ? outcome.correct
      ? `Correct! +${outcome.points} points`
      : outcome.timeUp
        ? `Time's up! The word was ${outcome.word}.`
        : `The word was ${outcome.word}.`
    : error || (wrong > 0 ? 'Not quite. Try again.' : '')

  return (
    <section aria-labelledby="round-title" className="card">
      <div className="hud">
        <span className="pill">
          Word {round.index + 1}/{total}
        </span>
        <span className={`pill ${remaining <= 10 && !solved ? 'danger' : ''}`} role="timer" aria-live="off">
          <Icon name="stopwatch" size={20} /> {remaining}s
        </span>
        <span className="pill score">
          <Icon name="glowingStar" size={20} /> {score}
        </span>
      </div>
      <div className="progress" aria-hidden="true">
        <div className="time-bar" style={{ width: `${solved ? 0 : (remaining / timeLimit) * 100}%` }} />
      </div>

      <h2 id="round-title">
        <Icon name="inputLetters" size={28} /> Unscramble the word
      </h2>
      <p className="clue-info">
        Theme: <strong>{round.theme}</strong> ({round.letters.length} letters)
      </p>

      <div className="tiles" role="group" aria-label={`Scrambled letters: ${tiles.map((t) => t.ch).join(' ')}`}>
        {tiles.map((t) => (
          <button
            key={t.id}
            type="button"
            className="tile"
            disabled={solved || usedIds.has(t.id) || isGameMaster}
            onClick={() => setAnswer((a) => a + t.ch)}
            aria-label={`Letter ${t.ch}`}
          >
            {t.ch}
          </button>
        ))}
      </div>

      <p className="mask hint-line" aria-label={`Hint: ${hints.used} letters revealed`}>
        {hint}
      </p>

      <p role="status" aria-live="polite" className={`feedback ${outcome ? (outcome.correct ? 'good' : 'bad') : wrong || error ? 'bad' : ''}`}>
        <span key={wrong} className={wrong && !outcome ? 'shake' : ''}>
          {message}
        </span>
      </p>

      {!solved && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
            {answerCount.total === 0 || answerCount.answered < answerCount.total ? (
              <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: remaining <= 10 ? '#d32f2f' : '#333' }}>
                ⏱️ Time: {remaining}s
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
                  if (!answerRevealed && !revealedWord) {
                    // If revealing for first time, get the answer from skip
                    try {
                      const r = await apiSkip(gameId)
                      setRevealedWord(r.word)
                      setAnswerRevealed(true)
                    } catch (e) {
                      setError(errMsg(e))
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

          {answerRevealed && (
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
              {revealedWord ? `📝 The answer is: ${revealedWord}` : 'Answer revealed by Game Master'}
            </div>
          )}

          <form onSubmit={(e) => void submit(e)} className="guess-form">
            <label htmlFor="answer">Your answer</label>
            <input
              id="answer"
              ref={inputRef}
              value={answer}
              onChange={(e) => setAnswer(e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, round.letters.length))}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={round.letters.length}
              disabled={answerLocked || remaining === 0 || isGameMaster}
            />
            <button type="submit" className="primary" disabled={busy || answer.length === 0 || answerLocked || remaining === 0 || isGameMaster}>
              {answerLocked ? '✓ Answer Locked' : 'Check'}
            </button>
          </form>
          <div className="actions">
            <button type="button" onClick={() => setAnswer((a) => a.slice(0, -1))} disabled={!answer}>
              Delete
            </button>
            <button type="button" onClick={() => setAnswer('')} disabled={!answer}>
              Clear
            </button>
            <button type="button" onClick={shuffleTiles}>
              <Icon name="shuffle" size={20} /> Shuffle
            </button>
            {isGameMaster && (
              <button type="button" onClick={() => void requestHint()} disabled={busy || hints.used >= hints.max}>
                <Icon name="lightBulb" size={20} /> Hint ({hints.max - hints.used} left)
              </button>
            )}
            {isGameMaster && (
              <button type="button" onClick={() => void skipRound(false)} disabled={busy}>
                Skip
              </button>
            )}
          </div>
        </>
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

      {isGameMaster && answerRevealed && answerCount.answered === answerCount.total && answerCount.total > 0 && !solved && (
        <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap', marginTop: '16px' }}>
          <button 
            ref={nextRef} 
            type="button" 
            className="primary" 
            disabled={busy}
            onClick={async () => {
              if (sessionState) {
                try {
                  await advanceRound(sessionState.code)
                } catch (e) {
                  console.error('Failed to advance round:', e)
                }
              }
              await goNext()
            }}
            style={{
              padding: '12px 24px',
              fontSize: '1rem',
              fontWeight: 'bold',
              background: '#4caf50',
            }}
          >
            Next Round
          </button>
          <button 
            type="button" 
            onClick={async () => {
              if (sessionState) {
                try {
                  await endSession(sessionState.code)
                  await goNext()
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

      {solved && (
        <>
          {isGameMaster && (
            <button 
              ref={nextRef} 
              type="button" 
              className="primary" 
              disabled={busy}
              onClick={() => void goNext()}
              style={{
                padding: '12px 24px',
                fontSize: '1rem',
                fontWeight: 'bold',
              }}
            >
              {outcome.finished ? 'See results' : 'Next Round'}
            </button>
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
            }}>
              Waiting for Game Master to proceed to next round...
            </div>
          )}
        </>
      )}
    </section>
  )
}

function WordScrambleGame({ participant, sessionState }: WordScrambleGameProps) {
  const [game, setGame] = useState<Game | null>(null)
  const [round, setRound] = useState<RoundData | null>(null)
  const [score, setScore] = useState(0)
  const [correctCount, setCorrectCount] = useState(0)
  const [finished, setFinished] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [sessionEnded, setSessionEnded] = useState(false)

  // Auto-start when joining via session
  useEffect(() => {
    if (sessionState && sessionState.difficulty && !game) {
      void start(sessionState.difficulty as Difficulty)
    }
  }, [sessionState, game])

  // Sync round to server state (participants only)
  useEffect(() => {
    if (!sessionState || sessionState.name === 'Game Master' || !game || !round) return
    const timer = setInterval(async () => {
      try {
        const state = await getSessionGameState(sessionState.code)
        if (state.currentRound !== undefined && state.currentRound !== round.index) {
          // Participant round is out of sync, need to fetch the correct round
          const r = await apiNext(game.gameId)
          setRound(r.round)
        }
      } catch {
        // Silently fail
      }
    }, 500)
    return () => clearInterval(timer)
  }, [sessionState, game, round])

  const start = async (d: Difficulty) => {
    setLoading(true)
    setLoadError('')
    try {
      const g = await createGame(d)
      setGame(g)
      setRound(g.round)
      setScore(0)
      setCorrectCount(0)
      setFinished(false)
    } catch (e) {
      setLoadError(errMsg(e))
    } finally {
      setLoading(false)
    }
  }

  const onResolved = (o: Outcome) => {
    setScore(o.score)
    setCorrectCount(o.correctCount)
  }

  const onNext = async (o: Outcome) => {
    if (!game) return
    if (o.finished) {
      setFinished(true)
      return
    }
    const r = await apiNext(game.gameId)
    setRound(r.round)
  }

  const ratio = game ? correctCount / game.total : 0
  const rank: { icon: IconName; label: string } =
    ratio === 1
      ? { icon: 'trophy', label: 'Word Wizard!' }
      : ratio >= 0.66
        ? { icon: 'crown', label: 'Sharp Speller' }
        : ratio >= 0.33
          ? { icon: 'lightBulb', label: 'Getting There' }
          : { icon: 'snowman', label: 'Keep Practicing' }

  return (
    <div className="game">
      <header>
        <Link to="/" className="back-link">
          ← All games
        </Link>
        <h1>
          <Icon name="inputLetters" size={44} /> Word Scramble
        </h1>
        <p className="tagline">Unscramble the letters before time runs out</p>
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
            {loading ? 'Loading words…' : loadError}
          </p>
          <p className="hint">
            Click the letters or type your answer. Faster solves earn bonus points and each hint costs points. Any valid
            word using all the letters counts.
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

      {game && round && !finished && !sessionEnded && (
        <Round
          key={`${game.gameId}-${round.index}`}
          gameId={game.gameId}
          round={round}
          total={game.total}
          timeLimit={game.timeLimit}
          score={score}
          isGameMaster={sessionState?.name === 'Game Master'}
          onResolved={onResolved}
          onNext={onNext}
          sessionState={sessionState}
          onSessionEnded={setSessionEnded}
        />
      )}

      {game && finished && (
        <section aria-labelledby="done" className="card">
          <h2 id="done">Game over!</h2>
          <p className="rank">
            <Icon name={rank.icon} size={36} /> {rank.label}
          </p>
          <p className="big">
            {score} / {game.maxScore} points
          </p>
          <p>
            You solved {correctCount} of {game.total} words on {DIFFICULTY_CONFIG[game.difficulty].label}.
          </p>
          <div className="actions">
            <button type="button" className="primary" disabled={loading} onClick={() => void start(game.difficulty)}>
              Play again
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  if (sessionState) {
                    await saveSessionScore(sessionState.code, sessionState.playerId, sessionState.name, 'word-scramble', score, game.maxScore, correctCount, game.total)
                  } else if (participant) {
                    await saveScore(participant, 'word-scramble', score, game.maxScore, correctCount, game.total)
                  }
                } catch {
                  // Error saving score, but game is finished—don't block
                }
                setGame(null)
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

export default WordScrambleGame
