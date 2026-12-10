import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Icon } from '../Icon'
import { getSessionParticipants, startSessionGame, getSessionGameState, watchSession } from '../sessions'
import { startPolling } from '../polling'
import { DIFFICULTY_CONFIG, type Difficulty } from '../games/christmas-song/api'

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

  const isGameMaster = playerState?.name === 'Game Master'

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

  const GAMES: Record<string, { title: string; icon: string }> = {
    'christmas-song': { title: 'Jingle Guess', icon: 'christmasTree' },
    'word-scramble': { title: 'Word Scramble', icon: 'lightBulb' },
  }
  const game = GAMES[playerState.gameId] || { title: 'Game', icon: 'gameDie' }

  return (
    <div className="session">
      <header className="session-header">
        <div>
          <h1>
            <Icon name={game.icon as any} size={32} /> {game.title}
          </h1>
          <p className="session-code">Code: {code}</p>
          {isGameMaster && !changingDifficulty && (
            <p className="session-meta">
              Difficulty: <strong>{playerState?.difficulty?.toUpperCase() || 'N/A'}</strong>
              <button
                type="button"
                onClick={() => setChangingDifficulty(true)}
                style={{ marginLeft: '12px', padding: '4px 10px', fontSize: '0.9rem', borderWidth: '2px', boxShadow: 'none' }}
              >
                Change
              </button>
            </p>
          )}
          {!isGameMaster && (
            <p className="session-meta">
              Difficulty: <strong>{playerState?.difficulty?.toUpperCase() || 'N/A'}</strong>
            </p>
          )}
          <p className="session-meta">
            {isGameMaster ? (
              <span>
                <Icon name="crown" size={16} /> You are the Game Master
              </span>
            ) : (
              <span>Waiting for Game Master to start…</span>
            )}
          </p>
        </div>
        {!changingDifficulty && isGameMaster && (
          <button type="button" onClick={() => setChangingDifficulty(true)} title="Start the game">
            Start Game
          </button>
        )}
        {!isGameMaster && <span className="waiting-badge">Waiting…</span>}
      </header>

      {isGameMaster && changingDifficulty && (
        <section className="card">
          <h2 style={{ marginBottom: '16px' }}>Select Difficulty</h2>
          <div className="levels">
            {(Object.keys(DIFFICULTY_CONFIG) as Difficulty[]).map((d) => (
              <button
                key={d}
                type="button"
                className={`level ${d}`}
                onClick={() => handleSelectDifficulty(d)}
                style={{
                  cursor: 'pointer',
                  opacity: selectedDifficulty === d ? 1 : 0.6,
                  transform: selectedDifficulty === d ? 'scale(1.02)' : 'scale(1)',
                  boxShadow: selectedDifficulty === d ? '0 0 0 3px rgba(76, 175, 80, 0.5)' : 'none',
                  transition: 'all 0.2s ease',
                }}
              >
                <span className="level-icon">
                  <Icon name={d === 'easy' ? 'wrappedGift' : d === 'medium' ? 'bell' : 'crown'} size={48} />
                </span>
                <span className="level-text">
                  <strong>{DIFFICULTY_CONFIG[d].label}</strong>
                  <span>{DIFFICULTY_CONFIG[d].description}</span>
                </span>
              </button>
            ))}
          </div>
          <div style={{ marginTop: '20px', display: 'flex', gap: '12px', justifyContent: 'center' }}>
            <button
              type="button"
              onClick={handleConfirmDifficulty}
              disabled={starting}
              style={{
                padding: '10px 20px',
                background: '#2e7d32',
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                cursor: starting ? 'wait' : 'pointer',
                fontWeight: 'bold',
              }}
            >
              {starting ? 'Loading songs…' : 'Start Game'}
            </button>
            <button
              type="button"
              onClick={() => setChangingDifficulty(false)}
              style={{
                padding: '10px 20px',
                background: '#e0e0e0',
                color: '#333',
                border: 'none',
                borderRadius: '6px',
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {isGameMaster && (
        <section className="card">
          <h2>
            <Icon name="handRaised" size={28} /> Participants ({participants.length})
          </h2>
          {loading && <p role="status">Loading participants…</p>}
          {error && (
            <p role="alert" className="feedback bad">
              {error}
            </p>
          )}
          {!loading && participants.length > 0 && (
            <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {participants.map((p) => (
                <li
                  key={p.playerId}
                  style={{
                    padding: '12px 16px',
                    background: '#f5f5f5',
                    borderRadius: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                >
                  <Icon name="checkMark" size={20} />
                  <span>
                    <strong>{p.name}</strong>
                    {p.name === playerState?.name && <span style={{ marginLeft: '8px', fontSize: '0.8rem', color: '#666' }}>(you)</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {!loading && participants.length === 0 && <p>Waiting for participants to join…</p>}
        </section>
      )}
    </div>
  )
}

export default SessionView
