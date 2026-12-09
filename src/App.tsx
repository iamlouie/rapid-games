import { Suspense } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { GAMES } from './games/registry'
import Home from './pages/Home'
import Leaderboard from './pages/Leaderboard'
import CreateSession from './pages/CreateSession'
import JoinSession from './pages/JoinSession'
import SessionView from './pages/SessionView'
import './App.css'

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
  const location = useLocation()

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
          <Route path="/" element={<Home />} />
          <Route path="/leaderboard" element={<Leaderboard />} />
          <Route path="/create-session" element={<CreateSession />} />
          <Route path="/join-session" element={<JoinSession />} />
          <Route path="/session/:code" element={<SessionView />} />
          {GAMES.map((g) => (
            <Route
              key={g.id}
              path={`/games/${g.id}`}
              element={isSessionGame ? <g.component sessionState={sessionState} /> : <g.component />}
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
