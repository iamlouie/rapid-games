import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Icon } from '../Icon'
import { getSessionLeaderboard } from '../sessions'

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

function SessionView() {
  const { code } = useParams<{ code: string }>()
  const location = useLocation()
  const navigate = useNavigate()
  const [playerState] = useState<SessionPlayerState | null>(location.state)
  const [leaderboard, setLeaderboard] = useState<SessionLeaderboardEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!code) return
    const interval = setInterval(() => {
      getSessionLeaderboard(code)
        .then(setLeaderboard)
        .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load leaderboard'))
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

  return (
    <div className="session">
      <header className="session-header">
        <div>
          <h1>
            <Icon name={game.icon as any} size={32} /> {game.title}
          </h1>
          <p className="session-code">Code: {code}</p>
        </div>
        <button type="button" onClick={() => navigate(`/games/${playerState.gameId}`, { state: playerState })}>
          Play Game
        </button>
      </header>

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
              <li key={entry.name} style={{ opacity: entry.name === playerState.name ? 1 : 0.8 }}>
                <span className="rank">
                  {i === 0 ? <Icon name="trophy" size={20} /> : i === 1 ? <Icon name="crown" size={20} /> : `${i + 1}.`}
                </span>
                <span className="name">
                  {entry.name}
                  {entry.name === playerState.name && <span style={{ marginLeft: '8px', fontSize: '0.8rem' }}>(you)</span>}
                </span>
                <span className="score">
                  <Icon name="glowingStar" size={18} /> {entry.score}
                </span>
              </li>
            ))}
          </ol>
        )}
        {!loading && leaderboard.length === 0 && <p>No scores yet. Start playing!</p>}
      </section>
    </div>
  )
}

export default SessionView
