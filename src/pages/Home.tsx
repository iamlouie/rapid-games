import { Link } from 'react-router-dom'
import { GAMES } from '../games/registry'
import { Icon } from '../Icon'
import './Home.css'

function Home() {
  return (
    <div className="home">
      <header className="home-header">
        <div className="header-content">
          <h1 className="header-title">
            <Icon name="gameDie" size={48} /> Rapid Cebu Games <Icon name="gameDie" size={48} />
          </h1>
          <p className="tagline">Pick a game and play</p>
        </div>

        <nav className="header-nav">
          <Link to="/leaderboard" className="nav-link gold">
            <Icon name="trophy" size={20} />
            <span>Leaderboard</span>
          </Link>
          <Link to="/create-session" className="nav-link green">
            <Icon name="partyPopper" size={20} />
            <span>Create Session</span>
          </Link>
          <Link to="/join-session" className="nav-link blue">
            <Icon name="handRaised" size={20} />
            <span>Join Session</span>
          </Link>
        </nav>
      </header>

      <section className="games-section">
        <h2 className="section-title">Available Games</h2>
        <ul className="game-list" aria-label="Games">
          {GAMES.map((g) => (
            <li key={g.id}>
              <Link to={`/create-session?game=${encodeURIComponent(g.id)}`} className="game-card">
                <span className="game-card-icon">
                  <Icon name={g.icon} size={56} />
                </span>
                <span className="game-card-body">
                  <strong>{g.title}</strong>
                  <span className="game-description">{g.description}</span>
                  <span className="tags">
                    {g.tags.map((t) => (
                      <span key={t} className="tag">
                        {t}
                      </span>
                    ))}
                  </span>
                </span>
                <span className="game-card-cta">
                  Create Session <Icon name="playButton" size={22} />
                </span>
              </Link>
            </li>
          ))}
          <li className="game-card soon" aria-label="More games coming soon">
            <span className="game-card-icon">
              <Icon name="sparkles" size={56} />
            </span>
            <span className="game-card-body">
              <strong>More games coming soon</strong>
              <span className="game-description">New games will appear here.</span>
              <span className="game-description">Game Dev: Sensie Louie</span>
            </span>
          </li>
        </ul>
      </section>
    </div>
  )
}

export default Home
