import { Link } from 'react-router-dom'
import { Icon } from '../../Icon'
import type { SessionState } from '../../sessionHooks'
import BingoSession from './BingoSession'

/** Bingo needs a Game Master to run the session, so there is no solo mode. */
function BingoGame({ sessionState }: { participant?: string; sessionState?: SessionState }) {
  if (sessionState) return <BingoSession sessionState={sessionState} />
  return (
    <div className="game">
      <header>
        <Link to="/" className="back-link">
          ← All games
        </Link>
        <h1>
          <Icon name="gameDie" size={44} /> Bingo
        </h1>
      </header>
      <section className="card" style={{ textAlign: 'center' }}>
        <p>Bingo is played in a session. Create one as the Game Master, or join one with a code.</p>
        <div className="actions" style={{ justifyContent: 'center' }}>
          <Link to="/create-session?game=bingo" className="nav-link green">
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

export default BingoGame
