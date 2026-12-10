import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon, type IconName } from '../../Icon'
import { saveScore } from '../../leaderboard'
import type { SessionState } from '../../sessionHooks'
import {
  DIFFICULTY_CONFIG,
  LETTER_MODE,
  createGame,
  guess as apiGuess,
  hint as apiHint,
  next as apiNext,
  skip as apiSkip,
  type Difficulty,
  type Game,
  type RoundData,
} from './api'
import { LetterPad } from './LetterPad'
import WordScrambleSession from './WordScrambleSession'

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
  sessionState?: SessionState
}

const LEVEL_ICONS: Record<Difficulty, IconName> = { easy: 'wrappedGift', medium: 'bell', hard: 'crown' }

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

interface SoloRoundProps {
  gameId: string
  difficulty: Difficulty
  round: RoundData
  total: number
  timeLimit: number
  score: number
  onResolved: (o: Outcome) => void
  onNext: (o: Outcome) => Promise<void>
}

/** One word of a solo game. The server records its own start time for scoring; this countdown only drives the display. */
function SoloRound({ gameId, difficulty, round, total, timeLimit, score, onResolved, onNext }: SoloRoundProps) {
  const [answer, setAnswer] = useState('')
  const [hint, setHint] = useState(round.hint)
  const [hints, setHints] = useState({ used: 0, max: 3 })
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [wrong, setWrong] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [remaining, setRemaining] = useState(timeLimit)
  const inputRef = useRef<HTMLInputElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const timeUpRef = useRef<() => void>(() => {})
  const solved = outcome !== null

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
    else inputRef.current?.focus()
  }, [solved])

  const submit = async () => {
    if (busy || solved || answer.length === 0 || remaining === 0) return
    setBusy(true)
    setError('')
    try {
      const r = await apiGuess(gameId, answer)
      if (r.correct) {
        resolve({ correct: true, word: r.word, points: r.points, timeUp: false, finished: r.finished, score: r.score, correctCount: r.correctCount })
      } else {
        setWrong((w) => w + 1)
        setAnswer('')
      }
    } catch (e) {
      setError(errMsg(e))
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

      <p className="mask hint-line" aria-label={`Hint: ${hints.used} letters revealed`}>
        {hint}
      </p>

      <p role="status" aria-live="polite" className={`feedback ${outcome ? (outcome.correct ? 'good' : 'bad') : wrong || error ? 'bad' : ''}`}>
        <span key={wrong} className={wrong && !outcome ? 'shake' : ''}>
          {message}
        </span>
      </p>

      <LetterPad
        letters={round.letters}
        answer={answer}
        onAnswer={setAnswer}
        onSubmit={() => void submit()}
        disabled={solved || remaining === 0}
        busy={busy}
        inputRef={inputRef}
        mode={LETTER_MODE[difficulty]}
      >
        <button type="button" onClick={() => void requestHint()} disabled={busy || solved || hints.used >= hints.max}>
          <Icon name="lightBulb" size={20} /> Hint ({hints.max - hints.used} left)
        </button>
        <button type="button" onClick={() => void skipRound(false)} disabled={busy || solved}>
          Give up
        </button>
      </LetterPad>

      {solved && (
        <div style={{ marginTop: '16px', textAlign: 'center' }}>
          <button ref={nextRef} type="button" className="primary" disabled={busy} onClick={() => void goNext()}>
            {outcome.finished ? 'See results' : 'Next Round'}
          </button>
        </div>
      )}
    </section>
  )
}

function WordScrambleSolo({ participant }: { participant?: string }) {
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
      ? { icon: 'trophy', label: 'Word Wizard!' }
      : ratio >= 0.66
        ? { icon: 'crown', label: 'Sharp Speller' }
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
          <Icon name="inputLetters" size={44} /> Word Scramble
        </h1>
        <p className="tagline">Unscramble the letters before time runs out</p>
      </header>

      {!game && (
        <section aria-labelledby="pick" className="card">
          <h2 id="pick">Choose a difficulty</h2>
          {levels}
          <p role="status" aria-live="polite" className={`feedback ${loadError ? 'bad' : ''}`}>
            {loading ? 'Loading words…' : loadError}
          </p>
          <p className="hint">
            Click the letters or type your answer. Faster solves earn bonus points and each hint costs points. Any valid
            word using all the letters counts.
          </p>
        </section>
      )}

      {game && round && !finished && (
        <SoloRound
          key={`${game.gameId}-${round.index}`}
          gameId={game.gameId}
          difficulty={game.difficulty}
          round={round}
          total={game.total}
          timeLimit={game.timeLimit}
          score={score}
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
                  if (participant) await saveScore(participant, 'word-scramble', score, game.maxScore, correctCount, game.total)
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

function WordScrambleGame({ participant, sessionState }: WordScrambleGameProps) {
  return sessionState ? <WordScrambleSession sessionState={sessionState} /> : <WordScrambleSolo participant={participant} />
}

export default WordScrambleGame
