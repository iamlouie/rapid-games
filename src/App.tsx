import { Suspense, useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { GAMES } from './games/registry'
import Home from './pages/Home'
import Welcome from './pages/Welcome'
import Leaderboard from './pages/Leaderboard'
import CreateSession from './pages/CreateSession'
import JoinSession from './pages/JoinSession'
import SessionView from './pages/SessionView'
import './App.css'

const PARTICIPANT_KEY = 'participant'

function NotFound() {
  return (
    <section className="card" aria-labelledby="nf">
      <h2 id="nf">Page not found</h2>
      <p>
        <Link to="/">Back to all games</Link>
      </p>
    </section>
  )
}

function App() {
  const [participant, setParticipant] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const location = useLocation()

  useEffect(() => {
    const stored = localStorage.getItem(PARTICIPANT_KEY)
    if (stored) setParticipant(stored)
    setLoaded(true)
  }, [])

  const handleParticipantSet = (name: string) => {
    localStorage.setItem(PARTICIPANT_KEY, name)
    setParticipant(name)
  }

  if (!loaded) return <p style={{ textAlign: 'center', padding: '40px' }}>Loading…</p>

  const sessionState = location.state
  const isSessionGame = !!sessionState && typeof sessionState === 'object' && 'sessionId' in sessionState

  return (
    <main>
      <Suspense
        fallback={
          <p role="status" className="loading">
            Loading…
          </p>
        }
      >
        <Routes>
          <Route path="/" element={participant ? <Home /> : <Welcome onConfirm={handleParticipantSet} current={participant} />} />
          <Route path="/leaderboard" element={<Leaderboard />} />
          <Route path="/create-session" element={<CreateSession />} />
          <Route path="/join-session" element={<JoinSession />} />
          <Route path="/session/:code" element={<SessionView />} />
          {GAMES.map((g) => (
            <Route
              key={g.id}
              path={`/games/${g.id}`}
              element={
                isSessionGame ? (
                  <g.component sessionState={sessionState} />
                ) : participant ? (
                  <g.component participant={participant} />
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
          ))}
          <Route path="/games" element={<Navigate to="/" replace />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </main>
  )
}

export default App
