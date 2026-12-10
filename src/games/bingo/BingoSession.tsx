import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon, type IconName } from '../../Icon'
import { advanceRound, endSession, revealSessionAnswer, startSessionGame, startSessionRound, submitSessionGuess } from '../../sessions'
import { Standings } from '../../sessionKit'
import { useLiveSession, useSharedGame, type LiveSession, type SessionState } from '../../sessionHooks'
import { BingoCard, CalledBoard, PatternDiagram } from './BingoCard'
import {
  DIFFICULTY_CONFIG,
  PATTERN_HELP,
  chooseCard,
  fetchCard,
  letterFor,
  offerCards,
  rollBall,
  setAutoDraw,
  stopBall,
  type CardOffer,
  type Difficulty,
  type SessionGame,
} from './api'

const LEVEL_ICONS: Record<Difficulty, IconName> = { easy: 'wrappedGift', medium: 'bell', hard: 'crown' }
const RECENT_CALLS = 8

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

/** A ball that flickers through numbers while it rolls; the real number only appears when the Game Master stops it. */
function RollingBall() {
  const [n, setN] = useState(1)
  useEffect(() => {
    const timer = setInterval(() => setN(1 + Math.floor(Math.random() * 75)), 70)
    return () => clearInterval(timer)
  }, [])
  return (
    <div className="ball rolling" role="status" aria-label="Drawing the next ball">
      <span aria-hidden="true">{letterFor(n)}</span>
      <strong aria-hidden="true">{n}</strong>
    </div>
  )
}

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

interface PickerProps {
  code: string
  playerId: string
  onChosen: (cells: number[]) => void
  /** Present when the player already holds a card and may keep it instead. */
  onKeep?: () => void
}

/** Shows a few dealt cards; the player takes one or asks for a new set. The server only accepts a card it dealt. */
function CardPicker({ code, playerId, onChosen, onKeep }: PickerProps) {
  const [offers, setOffers] = useState<CardOffer[]>([])
  const [shufflesLeft, setShufflesLeft] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const asked = useRef(false)

  const deal = async () => {
    setBusy(true)
    setError('')
    try {
      const r = await offerCards(code, playerId)
      setOffers(r.cards)
      setShufflesLeft(r.shufflesLeft)
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  const keep = async (seed: number) => {
    setBusy(true)
    setError('')
    try {
      onChosen((await chooseCard(code, playerId, seed)).cells)
    } catch (e) {
      setError(errMsg(e))
      setBusy(false)
    }
  }

  // The ref stops React StrictMode's double effect run from dealing twice.
  useEffect(() => {
    if (asked.current) return
    asked.current = true
    void deal()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div>
      <h3>Choose your card</h3>
      <p className="hint">Pick the card you like best. Once the Game Master starts the round, your card is locked.</p>
      <div className="offers">
        {offers.map((o, i) => (
          <div key={o.seed} className="offer">
            <BingoCard cells={o.cells} small label={`Card ${i + 1}`} />
            <button type="button" className="primary" disabled={busy} onClick={() => void keep(o.seed)}>
              Play with card {i + 1}
            </button>
          </div>
        ))}
      </div>
      <div className="actions">
        <button type="button" disabled={busy || shufflesLeft === 0} onClick={() => void deal()}>
          <Icon name="shuffle" size={20} /> Deal new cards{shufflesLeft !== null && ` (${shufflesLeft} left)`}
        </button>
        {onKeep && (
          <button type="button" disabled={busy} onClick={onKeep}>
            Keep my current card
          </button>
        )}
      </div>
      <p role="status" aria-live="polite" className={`feedback ${error ? 'bad' : ''}`}>
        {error || (busy && offers.length === 0 ? 'Dealing cards…' : '')}
      </p>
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
  cells: number[] | null
  /** Whether the server has been asked for the player's card for this round yet. */
  cardLoaded: boolean
  onChosen: (cells: number[]) => void
}

type Outcome = { points: number }

/** One bingo round. The Game Master draws the balls; the server alone decides whether a claim is valid. */
function SessionRound({ game, index, isLast, isGameMaster, sessionState, live, cells, cardLoaded, onChosen }: RoundProps) {
  const session = live.state
  const { pattern, label, examples } = game.rounds[index]
  const [marked, setMarked] = useState<ReadonlySet<number>>(new Set())
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [miss, setMiss] = useState<{ penalty: number; left: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const nextRef = useRef<HTMLButtonElement>(null)

  const calledList = useMemo(() => session?.called ?? [], [session?.called])
  const calledSet = useMemo(() => new Set(calledList), [calledList])
  const last = calledList[calledList.length - 1]
  const auto = !!session?.auto
  const rolling = !!session?.rolling
  // A ball drawn with Next ball rolls in; continuous draw shows balls without animation. The ball already out on load stays still.
  const [firstBall] = useState(last)
  const rollIn = !auto && last !== undefined && last !== firstBall
  const me = session?.me
  const roundOver = !!session?.roundOver
  const winners = session?.winners ?? []
  const maxAttempts = session?.maxAttempts ?? 3
  const attemptsLeft = miss ? miss.left : Math.max(0, maxAttempts - (me?.attempts ?? 0))
  const iWon = !!outcome || !!me?.roundCorrect
  const locked = iWon || !!me?.answered
  const roundStarted = session?.roundStartedAt != null
  const canClaim = !isGameMaster && roundStarted && !roundOver && !locked && !!cells && !busy
  // Drawing stops at the first win, and when every ball is out.
  const noMoreBalls = calledList.length >= game.calls || winners.length > 0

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

  const toggle = (i: number) =>
    setMarked((prev) => {
      const next = new Set(prev)
      if (!next.delete(i)) next.add(i)
      return next
    })

  const claim = async () => {
    setBusy(true)
    setError('')
    try {
      const r = await submitSessionGuess(sessionState.code, sessionState.playerId, 'BINGO')
      if (r.correct) setOutcome({ points: r.points })
      else setMiss({ penalty: r.penalty, left: r.attemptsLeft })
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
      live.refresh()
    }
  }

  let message = error
  if (!message) {
    if (iWon) message = `BINGO! You won this round${outcome ? ` +${outcome.points} points` : ''}${winners.length > 1 ? ` (shared with ${winners.length - 1} other${winners.length > 2 ? 's' : ''})` : ''}.`
    else if (winners.length && !roundOver) message = `${winners.join(' and ')} got BINGO! If your card completes the pattern too, call it now.`
    else if (winners.length) message = `${winners.join(' and ')} won this round.`
    else if (roundOver) message = 'Nobody got BINGO this round.'
    else if (miss) {
      const cost = miss.penalty > 0 ? `${miss.penalty} points deducted.` : 'No points deducted.'
      message = `Not yet: your card does not match the pattern with the numbers called so far. ${cost} ${miss.left} ${miss.left === 1 ? 'attempt' : 'attempts'} left.`
    }
  }
  const good = iWon
  const bad = !good && (!!error || !!miss)
  const standings = session?.standings
  const [changing, setChanging] = useState(false)
  const choosing = !isGameMaster && !roundStarted && cardLoaded && (!cells || changing)

  return (
    <section aria-labelledby="round-title" className="card">
      <div className="hud">
        <span className="pill">
          Round {index + 1}/{game.total}
        </span>
        {!isGameMaster && (
          <span className="pill score">
            <Icon name="glowingStar" size={20} /> {me?.total ?? 0}
          </span>
        )}
        {roundStarted && (
          <span className="pill">
            Called {calledList.length}/{game.calls}
          </span>
        )}
      </div>
      <div className="progress" role="progressbar" aria-label="Game progress" aria-valuemin={0} aria-valuemax={game.total} aria-valuenow={index}>
        <div style={{ width: `${(index / game.total) * 100}%` }} />
      </div>

      <h2 id="round-title" className="bingo-pattern">
        Pattern to fill: <strong>{label}</strong>
      </h2>
      <PatternDiagram examples={examples} label={label} />
      <p className="hint" style={{ textAlign: 'center' }}>
        {PATTERN_HELP[pattern]} Be first to complete it and call BINGO. Claims made within a few seconds of the first winner share the win.
      </p>

      {roundStarted && (last !== undefined || rolling) && (
        <div className="call-area">
          {rolling ? (
            <RollingBall />
          ) : (
            last !== undefined && (
              <div key={last} className={`ball${rollIn ? ' roll-in' : ''}`} role="status" aria-live="polite" aria-label={`Latest number ${letterFor(last)} ${last}`}>
                <span>{letterFor(last)}</span>
                <strong>{last}</strong>
              </div>
            )
          )}
          <ol className="recent" aria-label="Previous numbers">
            {(rolling ? calledList : calledList.slice(0, -1))
              .slice(-RECENT_CALLS)
              .reverse()
              .map((n) => (
                <li key={n}>
                  {letterFor(n)} {n}
                </li>
              ))}
          </ol>
        </div>
      )}

      <p role="status" aria-live="polite" className={`feedback ${good ? 'good' : bad ? 'bad' : ''}`}>
        {message}
      </p>

      {!roundStarted && (
        <p className="hint" style={{ textAlign: 'center', fontWeight: 'bold' }}>
          {isGameMaster
            ? 'Press Start Round when everyone has chosen a card.'
            : cells
              ? index > 0
                ? 'Keep your card or choose a different one before the Game Master starts the round.'
                : 'Your card is ready. Waiting for the Game Master to start the round…'
              : ''}
        </p>
      )}

      {roundStarted && !roundOver && !rolling && calledList.length === 0 && (
        <p className="hint" style={{ textAlign: 'center', fontWeight: 'bold' }}>
          {isGameMaster ? 'Press Next ball to roll the first ball, then Stop to land it. Or switch on Continuous draw.' : 'Waiting for the first ball…'}
        </p>
      )}

      {isGameMaster && !roundStarted && (
        <div className="actions">
          <button type="button" className="primary" onClick={() => void run(() => startSessionRound(sessionState.code))}>
            Start Round
          </button>
        </div>
      )}

      {choosing && (
        <CardPicker
          code={sessionState.code}
          playerId={sessionState.playerId}
          onChosen={(c) => {
            onChosen(c)
            setChanging(false)
          }}
          onKeep={cells ? () => setChanging(false) : undefined}
        />
      )}
      {!isGameMaster && !cells && !choosing && <p role="status">{roundStarted ? 'Dealing your card…' : 'Loading your card…'}</p>}

      {!isGameMaster && cells && !choosing && (
        <>
          {!roundStarted && (
            <div className="actions" style={{ justifyContent: 'center' }}>
              <button type="button" onClick={() => setChanging(true)}>
                <Icon name="shuffle" size={20} /> Choose a different card
              </button>
            </div>
          )}
          <BingoCard cells={cells} marked={marked} called={calledSet} onToggle={roundStarted && !roundOver ? toggle : undefined} />
          <div className="actions" style={{ justifyContent: 'center' }}>
            <button type="button" className="primary bingo-call" disabled={!canClaim} onClick={() => void claim()}>
              BINGO!
            </button>
          </div>
          {roundStarted && !roundOver && !locked && (
            <p className="hint" style={{ textAlign: 'center' }}>
              Tap a square to mark it: green if its ball is out, red if not yet. Attempts left: {attemptsLeft} of {maxAttempts}. A false BINGO deducts points.
            </p>
          )}
        </>
      )}

      {isGameMaster && roundStarted && <CalledBoard called={calledSet} />}

      {isGameMaster && roundStarted && !roundOver && (
        <div className="actions" style={{ justifyContent: 'center' }}>
          {rolling ? (
            <button type="button" className="primary stop-roll" onClick={() => void run(() => stopBall(sessionState.code))}>
              Stop
            </button>
          ) : (
            <button
              type="button"
              className="primary"
              disabled={noMoreBalls || auto}
              onClick={() => void run(() => rollBall(sessionState.code))}
            >
              Next ball
            </button>
          )}
          <button
            type="button"
            aria-pressed={auto}
            disabled={rolling || (noMoreBalls && !auto)}
            onClick={() => void run(() => setAutoDraw(sessionState.code, !auto))}
          >
            {auto ? 'Pause continuous draw' : 'Continuous draw'}
          </button>
          <button
            type="button"
            onClick={() => void run(() => revealSessionAnswer(sessionState.code))}
            style={{ background: '#1565c0', color: '#fff', borderColor: '#0d47a1', boxShadow: '0 4px 0 #0d47a1' }}
          >
            End Round Now
          </button>
        </div>
      )}

      {isGameMaster && roundStarted && !roundOver && calledList.length >= game.calls && winners.length === 0 && (
        <p className="hint" style={{ textAlign: 'center' }}>
          Every ball has been drawn and nobody has called BINGO. End the round when you are ready.
        </p>
      )}

      {isGameMaster && roundOver && (
        <div className="actions" style={{ justifyContent: 'center' }}>
          <button type="button" onClick={() => void run(() => endSession(sessionState.code))}>
            End Session
          </button>
          <button ref={nextRef} type="button" className="primary" onClick={() => void run(() => advanceRound(sessionState.code))}>
            {isLast ? 'See results' : 'Next Round'}
          </button>
        </div>
      )}

      {!isGameMaster && roundOver && (
        <p role="status" className="hint" style={{ textAlign: 'center' }}>
          Round over. Waiting for the Game Master to continue…
        </p>
      )}

      {roundOver && !!standings?.length && <Standings rows={standings} meId={me?.id} title="Round Scores" showRound />}
    </section>
  )
}

/** Multiplayer Bingo: everyone chooses a card, the Game Master draws the balls, and the first correct BINGO wins the round. */
function BingoSession({ sessionState }: { sessionState: SessionState }) {
  const isGameMaster = sessionState.name === 'Game Master'
  const live = useLiveSession(sessionState, isGameMaster)
  const navigate = useNavigate()
  const state = live.state
  const { game, error: loadError } = useSharedGame<SessionGame>(sessionState.code, state?.gameId)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [dealt, setDealt] = useState<{ gameId: string; round: number; cells: number[] | null } | null>(null)

  const gameId = state?.gameId ?? null
  const total = game?.total ?? 0
  const index = Math.min(state?.currentRound ?? 0, Math.max(0, total - 1))
  // The card is looked up for every round: it carries over unless the player picks another before the round starts.
  const slot = dealt && dealt.gameId === gameId && dealt.round === index ? dealt : null
  const cells = slot?.cells ?? null
  const cardLoaded = !!slot
  const started = state?.roundStartedAt != null
  const finished = !!state?.finished
  const sessionEnded = !!state?.sessionEnded
  const haveCard = !!cells

  // Before a round starts this is the card the player holds (if any); once it starts the server fixes it, dealing one to anyone without.
  useEffect(() => {
    if (isGameMaster || !gameId || haveCard) return
    let cancelled = false
    const load = () =>
      fetchCard(sessionState.code, sessionState.playerId)
        .then((r) => {
          if (!cancelled) setDealt({ gameId, round: index, cells: r.cells })
        })
        .catch(() => {})
    void load()
    const timer = started ? setInterval(() => void load(), 1500) : undefined
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [isGameMaster, gameId, index, haveCard, started, sessionState.code, sessionState.playerId])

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
          <Icon name="gameDie" size={44} /> Bingo
        </h1>
        <p className="tagline">Mark your card and call BINGO first</p>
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
          cells={cells}
          cardLoaded={cardLoaded}
          onChosen={(c) => gameId && setDealt({ gameId, round: index, cells: c })}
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
                {busy ? 'Shuffling the balls…' : actionError}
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

export default BingoSession
