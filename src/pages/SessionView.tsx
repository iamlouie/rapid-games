import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Avatar } from '../Avatar'
import { Icon } from '../Icon'
import { getSessionParticipants, startSessionGame, getSessionGameState, watchSession } from '../sessions'
import { startPolling } from '../polling'
import { DIFFICULTY_CONFIG, type Difficulty } from '../games/christmas-song/api'
import { GAMES } from '../games/registry'

interface SessionPlayerState {
  code: string
  sessionId: string
  playerId: string
  name: string
  gameId: string
  difficulty: string
}

interface Participant {
  playerId: string
  name: string
  avatar?: string
  joinedAt: number
}

function SessionView() {
  const { code } = useParams<{ code: string }>()
  const location = useLocation()
  const navigate = useNavigate()
  const [playerState, setPlayerState] = useState<SessionPlayerState | null>(location.state)
  const [participants, setParticipants] = useState<Participant[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  const [changingDifficulty, setChangingDifficulty] = useState(false)
  const [selectedDifficulty, setSelectedDifficulty] = useState(playerState?.difficulty || 'easy')

  const [copied, setCopied] = useState(false)

  const isGameMaster = playerState?.name === 'Game Master'

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])

  const handleCopyCode = () => {
    navigator.clipboard
      ?.writeText(code ?? '')
      .then(() => setCopied(true))
      .catch(() => undefined)
  }

  const handleSelectDifficulty = (newDifficulty: string) => {
    setSelectedDifficulty(newDifficulty)
  }

  const handleConfirmDifficulty = async () => {
    if (!playerState || starting) return
    const updatedPlayerState = {
      ...playerState,
      difficulty: selectedDifficulty,
    }
    setPlayerState(updatedPlayerState)
    setStarting(true)
    setError('')
    try {
      await startSessionGame(code!, selectedDifficulty)
      navigate(`/games/${playerState.gameId}`, { state: updatedPlayerState })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to start game')
    } finally {
      setStarting(false)
    }
  }

  // Auto-redirect participants when game starts. The event stream delivers the start instantly; polling is the fallback.
  useEffect(() => {
    if (!code || !playerState || isGameMaster) return
    let redirected = false
    const redirect = (difficulty?: string) => {
      if (redirected) return
      redirected = true
      navigate(`/games/${playerState.gameId}`, { state: { ...playerState, difficulty: difficulty ?? playerState.difficulty } })
    }
    const watcher = watchSession(code, {}, { onState: (state) => state.started && redirect(state.difficulty) })
    const stopPolling = startPolling(async () => {
      if (watcher.isLive()) return redirected
      const state = await getSessionGameState(code)
      if (state.started) redirect(state.difficulty)
      return redirected
    }, () => (watcher.isLive() ? 5000 : 3000))
    return () => {
      watcher.stop()
      stopPolling()
    }
  }, [code, playerState, isGameMaster, navigate])

  // Only the Game Master sees the participant list, so only the Game Master subscribes to it.
  useEffect(() => {
    if (!code || !isGameMaster) return
    const watcher = watchSession(
      code,
      { participants: true },
      {
        onParticipants: (list) => {
          setParticipants(list)
          setError('')
          setLoading(false)
        },
      },
    )
    const stopPolling = startPolling(async () => {
      if (watcher.isLive()) return
      try {
        setParticipants(await getSessionParticipants(code))
        setError('')
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load session data')
      } finally {
        setLoading(false)
      }
    }, () => (watcher.isLive() ? 5000 : 3000))
    return () => {
      watcher.stop()
      stopPolling()
    }
  }, [code, isGameMaster])

  if (!playerState || !code) {
    return (
      <section className="card">
        <p role="alert">Invalid session. Please join again.</p>
        <button type="button" onClick={() => navigate('/join-session')}>
          Back to Join
        </button>
      </section>
    )
  }

  const gameDef = GAMES.find((g) => g.id === playerState.gameId)
  const game = { title: gameDef?.title ?? 'Game', icon: gameDef?.icon ?? 'gameDie' }
  const levels = gameDef?.levels ?? DIFFICULTY_CONFIG

  return (
    <div className="session">
      <header className="session-header">
        <div className="session-heading">
          <span className="session-icon">
            <Icon name={game.icon} size={40} />
          </span>
          <div className="session-info">
            <h1>{game.title}</h1>
            <div className="session-chips">
              <button type="button" className="chip chip-code" onClick={handleCopyCode} title="Copy session code">
                <span className="chip-label">Code</span>
                <span className="chip-value">{code}</span>
                <span className="chip-action">{copied ? 'Copied!' : 'Copy'}</span>
              </button>
              <span className="chip">
                <span className="chip-label">Difficulty</span>
                <strong className="chip-value">{playerState?.difficulty?.toUpperCase() || 'N/A'}</strong>
                {isGameMaster && !changingDifficulty && (
                  <button type="button" className="chip-link" onClick={() => setChangingDifficulty(true)}>
                    Change
                  </button>
                )}
              </span>
            </div>
            <p className="session-meta">
              {isGameMaster ? (
                <>
                  <Icon name="crown" size={18} /> You are the Game Master
                </>
              ) : (
                'Waiting for Game Master to start…'
              )}
            </p>
          </div>
        </div>
        {!changingDifficulty && isGameMaster && (
          <button type="button" className="primary start-btn" onClick={() => setChangingDifficulty(true)} title="Start the game">
            <Icon name="playButton" size={22} /> Start Game
          </button>
        )}
        {!isGameMaster && (
          <span className="waiting-badge" role="status">
            <Icon name="hourglass" size={18} /> Waiting…
          </span>
        )}
      </header>

      {isGameMaster && changingDifficulty && (
        <section className="card">
          <h2>Select Difficulty</h2>
          <div className="levels">
            {(Object.keys(DIFFICULTY_CONFIG) as Difficulty[]).map((d) => (
              <button
                key={d}
                type="button"
                className={`level ${d}${selectedDifficulty === d ? ' selected' : ''}`}
                aria-pressed={selectedDifficulty === d}
                onClick={() => handleSelectDifficulty(d)}
              >
                <span className="level-icon">
                  <Icon name={d === 'easy' ? 'wrappedGift' : d === 'medium' ? 'bell' : 'crown'} size={48} />
                </span>
                <span className="level-text">
                  <strong>{levels[d].label}</strong>
                  <span>{levels[d].description}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="picker-actions">
            <button type="button" className="primary" onClick={handleConfirmDifficulty} disabled={starting}>
              {starting ? 'Loading…' : 'Start Game'}
            </button>
            <button type="button" onClick={() => setChangingDifficulty(false)} disabled={starting}>
              Cancel
            </button>
          </div>
        </section>
      )}

      {isGameMaster && (
        <section className="card">
          <div className="participants-head">
            <h2>
              <Icon name="handRaised" size={28} /> Participants
            </h2>
            <span className="pill" aria-label={`${participants.length} participants`}>
              {participants.length}
            </span>
          </div>
          {loading && <p role="status">Loading participants…</p>}
          {error && (
            <p role="alert" className="feedback bad">
              {error}
            </p>
          )}
          {!loading && participants.length > 0 && (
            <ol className="participant-list">
              {participants.map((p) => (
                <li key={p.playerId} className="participant">
                  <Avatar id={p.avatar} size={40} />
                  <span className="participant-name">{p.name}</span>
                  {p.name === playerState?.name && <span className="participant-you">you</span>}
                </li>
              ))}
            </ol>
          )}
          {!loading && !error && participants.length === 0 && (
            <div className="empty-state">
              <Icon name="hourglass" size={40} />
              <p>Waiting for participants to join…</p>
              <p className="hint">
                Share the code <strong>{code}</strong> so players can join.
              </p>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

export default SessionView
