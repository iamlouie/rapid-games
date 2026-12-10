import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon, type IconName } from '../../Icon'
import { saveScore } from '../../leaderboard'
import type { SessionState } from '../../sessionHooks'
import { DIFFICULTY_CONFIG, MAX_ATTEMPTS, MOVE_EVERY_MS, createGame, next as apiNext, skip as apiSkip, tap as apiTap, type Difficulty, type Game, type RoundData } from './api'
import { NumberField, QuestionBanner } from './NumberField'
import FindNumberSession from './FindNumberSession'

interface Outcome {
  correct: boolean
  target: number
  points: number
  timeUp: boolean
  finished: boolean
  score: number
  correctCount: number
}

interface FindNumberGameProps {
  participant?: string
  sessionState?: SessionState
}

const LEVEL_ICONS: Record<Difficulty, IconName> = { easy: 'wrappedGift', medium: 'bell', hard: 'crown' }

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
const newSeed = () => Math.floor(Math.random() * 1_000_000_000)

interface SoloRoundProps {
  game: Game
  round: RoundData
  score: number
  onScore: (score: number) => void
  onResolved: (o: Outcome) => void
  onNext: (o: Outcome) => Promise<void>
}

/** One number of a solo game. The server records its own start time for scoring; this countdown only drives the display. */
function SoloRound({ game, round, score, onScore, onResolved, onNext }: SoloRoundProps) {
  const { gameId, total, timeLimit, max, difficulty } = game
  const [seed] = useState(newSeed)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [wrong, setWrong] = useState(0)
  const [attemptsLeft, setAttemptsLeft] = useState(MAX_ATTEMPTS)
  const [lastPenalty, setLastPenalty] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [remaining, setRemaining] = useState(timeLimit)
  const nextRef = useRef<HTMLButtonElement>(null)
  const timeUpRef = useRef<() => void>(() => {})
  const solved = outcome !== null

  const resolve = (o: Outcome) => {
    setOutcome(o)
    onResolved(o)
  }

  const timeUp = async () => {
    setBusy(true)
    try {
      const r = await apiSkip(gameId)
      resolve({ correct: false, target: r.target, points: 0, timeUp: true, finished: r.finished, score: r.score, correctCount: r.correctCount })
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    timeUpRef.current = () => void timeUp()
  })

  useEffect(() => {
    if (solved) return
    const deadline = Date.now() + timeLimit * 1000
    const id = setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setRemaining(left)
      if (left <= 0) {
        clearInterval(id)
        timeUpRef.current()
      }
    }, 250)
    return () => clearInterval(id)
  }, [solved, timeLimit])

  useEffect(() => {
    if (solved) nextRef.current?.focus()
  }, [solved])

  const pick = async (n: number) => {
    if (busy || solved || remaining === 0) return
    setBusy(true)
    setError('')
    try {
      const r = await apiTap(gameId, n)
      if (r.correct) {
        resolve({ correct: true, target: n, points: r.points, timeUp: false, finished: r.finished, score: r.score, correctCount: r.correctCount })
      } else if ('target' in r) {
        // That was the last guess: the round ends and the answer is shown.
        setWrong((w) => w + 1)
        setAttemptsLeft(0)
        setLastPenalty(r.penalty)
        resolve({ correct: false, target: r.target, points: 0, timeUp: false, finished: r.finished, score: r.score, correctCount: r.correctCount })
      } else {
        setWrong((w) => w + 1)
        setAttemptsLeft(r.attemptsLeft)
        setLastPenalty(r.penalty)
        onScore(r.score)
      }
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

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

  const penaltyText = lastPenalty > 0 ? `${lastPenalty} points deducted.` : 'No points deducted.'
  const message = outcome
    ? outcome.correct
      ? `Found it! +${outcome.points} points`
      : outcome.timeUp
        ? `Time's up! The answer was ${outcome.target}.`
        : `Not that one. No attempts left. ${penaltyText} The answer was ${outcome.target}.`
    : error || (wrong > 0 ? `Not that one. ${penaltyText} ${attemptsLeft} ${attemptsLeft === 1 ? 'attempt' : 'attempts'} left.` : '')

  return (
    <section aria-labelledby="round-title" className="card">
      <div className="hud">
        <span className="pill">
          Number {round.index + 1}/{total}
        </span>
        <span className={`pill ${remaining <= 5 && !solved ? 'danger' : ''}`} role="timer" aria-live="off">
          <Icon name="stopwatch" size={20} /> {remaining}s
        </span>
        <span className="pill score">
          <Icon name="glowingStar" size={20} /> {score}
        </span>
      </div>
      <div className="progress" aria-hidden="true">
        <div className="time-bar" style={{ width: `${solved ? 0 : (remaining / timeLimit) * 100}%` }} />
      </div>

      <h2 id="round-title" className="target" style={{ display: 'block' }}>
        <QuestionBanner kind={round.kind} question={round.question} />
      </h2>

      <p role="status" aria-live="polite" className={`feedback ${outcome ? (outcome.correct ? 'good' : 'bad') : wrong || error ? 'bad' : ''}`}>
        <span key={wrong} className={wrong && !outcome ? 'shake' : ''}>
          {message}
        </span>
      </p>

      <NumberField
        max={max}
        seed={seed}
        onPick={(n) => void pick(n)}
        disabled={solved || remaining === 0}
        // Medium and hard re-scatter after every wrong tap; hard also keeps moving.
        shuffleToken={difficulty === 'easy' ? 0 : wrong}
        moveEveryMs={MOVE_EVERY_MS[difficulty]}
        highlight={outcome ? outcome.target : null}
      />

      {!solved && (
        <p className="hint" style={{ marginTop: '8px' }}>
          Attempts left: {attemptsLeft} of {MAX_ATTEMPTS}. Each wrong tap deducts points.
        </p>
      )}

      {solved && (
        <div style={{ marginTop: '16px', textAlign: 'center' }}>
          <button ref={nextRef} type="button" className="primary" disabled={busy} onClick={() => void goNext()}>
            {outcome.finished ? 'See results' : 'Next Number'}
          </button>
        </div>
      )}
    </section>
  )
}

function FindNumberSolo({ participant }: { participant?: string }) {
  const [game, setGame] = useState<Game | null>(null)
  const [round, setRound] = useState<RoundData | null>(null)
  const [score, setScore] = useState(0)
  const [correctCount, setCorrectCount] = useState(0)
  const [finished, setFinished] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')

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
      ? { icon: 'trophy', label: 'Eagle Eyes!' }
      : ratio >= 0.66
        ? { icon: 'crown', label: 'Sharp Spotter' }
        : ratio >= 0.33
          ? { icon: 'lightBulb', label: 'Getting There' }
          : { icon: 'snowman', label: 'Keep Practicing' }

  const levels = (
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
  )

  return (
    <div className="game">
      <header>
        <Link to="/" className="back-link">
          ← All games
        </Link>
        <h1>
          <Icon name="magnifier" size={44} /> Find the Number
        </h1>
        <p className="tagline">Spot the number in the scatter before time runs out</p>
      </header>

      {!game && (
        <section aria-labelledby="pick" className="card">
          <h2 id="pick">Choose a difficulty</h2>
          {levels}
          <p role="status" aria-live="polite" className={`feedback ${loadError ? 'bad' : ''}`}>
            {loading ? 'Getting numbers ready…' : loadError}
          </p>
          <p className="hint">
            You are given a number to find among many scattered on the screen. On Medium and Hard you first solve a sum
            and then tap its answer. You get 3 guesses per number, quick finds score more, and every wrong guess
            deducts points.
          </p>
        </section>
      )}

      {game && round && !finished && (
        <SoloRound
          key={`${game.gameId}-${round.index}`}
          game={game}
          round={round}
          score={score}
          onScore={setScore}
          onResolved={onResolved}
          onNext={onNext}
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
            You found {correctCount} of {game.total} numbers on {DIFFICULTY_CONFIG[game.difficulty].label}.
          </p>
          <div className="actions">
            <button type="button" className="primary" disabled={loading} onClick={() => void start(game.difficulty)}>
              Play again
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  if (participant) await saveScore(participant, 'find-number', score, game.maxScore, correctCount, game.total)
                } catch {
                  // The game is finished; a failed save shouldn't block the player.
                }
                setGame(null)
              }}
            >
              Change difficulty
            </button>
          </div>

          <div style={{ marginTop: '24px', paddingTop: '20px', borderTop: '2px solid #ddd' }}>
            <h3 style={{ marginTop: 0 }}>Choose Another Difficulty</h3>
            {levels}
          </div>
        </section>
      )}
    </div>
  )
}

function FindNumberGame({ participant, sessionState }: FindNumberGameProps) {
  return sessionState ? <FindNumberSession sessionState={sessionState} /> : <FindNumberSolo participant={participant} />
}

export default FindNumberGame
