import { Link } from 'react-router-dom'
import { Icon } from '../../Icon'
import type { SessionState } from '../../sessionHooks'
import SurvivorQuizSession from './SurvivorQuizSession'

/** Survivor Quiz needs a Game Master and several players, so there is no solo mode. */
function SurvivorQuizGame({ sessionState }: { participant?: string; sessionState?: SessionState }) {
  if (sessionState) return <SurvivorQuizSession sessionState={sessionState} />
  return (
    <div className="game">
      <header>
        <Link to="/" className="back-link">
          ← All games
        </Link>
        <h1>
          <Icon name="fire" size={44} /> Survivor Quiz
        </h1>
      </header>
      <section className="card" style={{ textAlign: 'center' }}>
        <p>Survivor Quiz is played in a session with at least two players. Create one as the Game Master, or join one with a code.</p>
        <div className="actions" style={{ justifyContent: 'center' }}>
          <Link to="/create-session?game=survivor-quiz" className="nav-link green">
            Create Session
          </Link>
          <Link to="/join-session" className="nav-link blue">
            Join Session
          </Link>
        </div>
      </section>
    </div>
  )
}

export default SurvivorQuizGame
