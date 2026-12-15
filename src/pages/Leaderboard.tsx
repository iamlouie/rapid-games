import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { getLeaderboard } from '../leaderboard'

function Leaderboard() {
  const [scores, setScores] = useState<Array<{ name: string; score: number }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    getLeaderboard()
      .then(setScores)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load leaderboard'))
      .finally(() => setLoading(false))
  }, [])

  return (
    <section aria-labelledby="lb-title" className="plain-page">
      <h2 id="lb-title">
        <Icon name="trophy" size={32} /> Leaderboard
      </h2>

      {loading && <p role="status">Loading scores…</p>}
      {error && (
        <p role="alert" className="feedback bad">
          {error}
        </p>
      )}

      {!loading && scores.length > 0 && (
        <ol className="leaderboard" aria-label="Top scores">
          {scores.map((entry, i) => (
            <li key={entry.name}>
              <span className="rank">
                {i === 0 ? <Icon name="trophy" size={20} /> : i === 1 ? <Icon name="crown" size={20} /> : `${i + 1}.`}
              </span>
              <span className="name">{entry.name}</span>
              <span className="score">
                <Icon name="glowingStar" size={18} /> {entry.score}
              </span>
            </li>
          ))}
        </ol>
      )}

      {!loading && scores.length === 0 && <p>No games played yet. Be the first!</p>}
    </section>
  )
}

export default Leaderboard
