import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Icon } from '../Icon'
import { getSessionLeaderboard, getSessionParticipants, startSessionGame, getSessionGameState } from '../sessions'

interface SessionPlayerState {
  code: string
  sessionId: string
  playerId: string
  name: string
  gameId: string
  difficulty: string
}

interface SessionLeaderboardEntry {
  name: string
  score: number
  plays: number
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
  const [playerState] = useState<SessionPlayerState | null>(location.state)
  const [participants, setParticipants] = useState<Participant[]>([])
  const [leaderboard, setLeaderboard] = useState<SessionLeaderboardEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [gameStarted, setGameStarted] = useState(false)

  const isGameMaster = playerState?.name === 'Game Master'

  // Auto-redirect participants when game starts
  useEffect(() => {
    if (!code || !playerState || isGameMaster) return
    
    const checkGameStarted = async () => {
      try {
        const state = await getSessionGameState(code)
        if (state.started && !gameStarted) {
          setGameStarted(true)
          navigate(`/games/${playerState.gameId}`, { state: playerState })
        }
      } catch (e) {
        // Silently fail - will retry
      }
    }

    const interval = setInterval(checkGameStarted, 500)
    return () => clearInterval(interval)
  }, [code, playerState, isGameMaster, gameStarted, navigate])

  useEffect(() => {
    if (!code) return
    const interval = setInterval(() => {
      Promise.all([
        getSessionParticipants(code).catch(() => []),
        getSessionLeaderboard(code).catch(() => []),
      ])
        .then(([partList, scores]) => {
          setParticipants(partList)
          setLeaderboard(scores)
        })
        .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load session data'))
        .finally(() => setLoading(false))
    }, 1000)

    return () => clearInterval(interval)
  }, [code])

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

  const handleStartGame = async () => {
    try {
      await startSessionGame(code!)
      navigate(`/games/${playerState.gameId}`, { state: playerState })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to start game')
    }
  }

  return (
    <div className="session">
      <header className="session-header">
        <div>
          <h1>
            <Icon name={game.icon as any} size={32} /> {game.title}
          </h1>
          <p className="session-code">Code: {code}</p>
          <p style={{ fontSize: '0.9rem', color: '#666', marginTop: '4px' }}>
            {isGameMaster ? (
              <span>
                <Icon name="crown" size={16} /> You are the Game Master
              </span>
            ) : (
              <span>Waiting for Game Master to start…</span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={handleStartGame}
          disabled={!isGameMaster}
          title={isGameMaster ? 'Start the game' : 'Only Game Master can start'}
          style={{
            opacity: isGameMaster ? 1 : 0.5,
            cursor: isGameMaster ? 'pointer' : 'not-allowed',
          }}
        >
          {isGameMaster ? 'Start Game' : 'Waiting…'}
        </button>
      </header>

      {isGameMaster && (
        <section className="card">
          <h2>
            <Icon name="peopleGroup" size={28} /> Participants ({participants.length})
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
                  <Icon name="checkmarkCircle" size={20} />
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

      <section className="card">
        <h2>
          <Icon name="trophy" size={28} /> Live Leaderboard
        </h2>
        {loading && <p role="status">Loading scores…</p>}
        {error && (
          <p role="alert" className="feedback bad">
            {error}
          </p>
        )}
        {!loading && leaderboard.length > 0 && (
          <ol className="leaderboard" aria-label="Session scores">
            {leaderboard.map((entry, i) => (
              <li key={entry.name} style={{ opacity: entry.name === playerState?.name ? 1 : 0.8 }}>
                <span className="rank">
                  {i === 0 ? <Icon name="trophy" size={20} /> : i === 1 ? <Icon name="crown" size={20} /> : `${i + 1}.`}
                </span>
                <span className="name">
                  {entry.name}
                  {entry.name === playerState?.name && <span style={{ marginLeft: '8px', fontSize: '0.8rem' }}>(you)</span>}
                  {entry.name === 'Game Master' && <span style={{ marginLeft: '8px', fontSize: '0.8rem' }}>👑</span>}
                </span>
                <span className="score">
                  <Icon name="glowingStar" size={18} /> {entry.score}
                </span>
              </li>
            ))}
          </ol>
        )}
        {!loading && leaderboard.length === 0 && <p>Waiting for participants to join and play…</p>}
      </section>
    </div>
  )
}

export default SessionView
