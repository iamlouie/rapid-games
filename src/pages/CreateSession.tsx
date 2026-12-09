import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../Icon'
import { GAMES } from '../games/registry'
import { createSession } from '../sessions'
import { DIFFICULTY_CONFIG, type Difficulty } from '../games/christmas-song/api'

function CreateSession() {
  const [step, setStep] = useState<'game' | 'difficulty' | 'created'>('game')
  const [selectedGame, setSelectedGame] = useState<string | null>(null)
  const [selectedDifficulty, setSelectedDifficulty] = useState<Difficulty | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  const handleGameSelect = (gameId: string) => {
    setSelectedGame(gameId)
    setStep('difficulty')
  }

  const handleDifficultySelect = async (difficulty: Difficulty) => {
    if (!selectedGame) return
    setSelectedDifficulty(difficulty)
    setLoading(true)
    try {
      const { code: sessionCode } = await createSession(selectedGame, difficulty)
      setCode(sessionCode)
      setStep('created')
    } catch (e) {
      // Error creating session
    } finally {
      setLoading(false)
    }
  }

  if (step === 'game') {
    return (
      <section aria-labelledby="create-title" className="card">
        <h2 id="create-title">
          <Icon name="partyPopper" size={32} /> Create Game Session
        </h2>
        <p>Pick a game to start a new session</p>
        <div style={{ display: 'grid', gap: '12px' }}>
          {GAMES.map((game) => (
            <button
              key={game.id}
              type="button"
              className="game-select"
              onClick={() => handleGameSelect(game.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '12px 16px',
                border: '2px solid #9db8f0',
                borderRadius: '8px',
                background: '#fff',
                cursor: 'pointer',
              }}
            >
              <Icon name={game.icon} size={32} />
              <div style={{ textAlign: 'left' }}>
                <strong>{game.title}</strong>
                <p style={{ margin: 0, fontSize: '0.9rem', color: '#666' }}>{game.description}</p>
              </div>
            </button>
          ))}
        </div>
      </section>
    )
  }

  if (step === 'difficulty' && selectedGame) {
    const game = GAMES.find((g) => g.id === selectedGame)
    return (
      <section aria-labelledby="diff-title" className="card">
        <h2 id="diff-title">
          <Icon name={game?.icon || 'gameDie'} size={32} /> {game?.title}
        </h2>
        <p>Select a difficulty level</p>
        <div className="levels">
          {(Object.keys(DIFFICULTY_CONFIG) as Difficulty[]).map((d) => (
            <button
              key={d}
              type="button"
              className={`level ${d}`}
              disabled={loading}
              onClick={() => void handleDifficultySelect(d)}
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
        <button type="button" onClick={() => setStep('game')} style={{ marginTop: '12px' }}>
          Back
        </button>
      </section>
    )
  }

  if (step === 'created' && code && selectedGame && selectedDifficulty) {
    const handleStartPlaying = () => {
      const playerState = {
        code,
        sessionId: code.toLowerCase(),
        playerId: `master-${Math.random().toString(36).substring(7)}`,
        name: 'Game Master',
        gameId: selectedGame,
        difficulty: selectedDifficulty,
      }
      navigate(`/session/${code}`, { state: playerState })
    }

    return (
      <section aria-labelledby="created-title" className="card">
        <div style={{ textAlign: 'center', marginBottom: '16px' }}>
          <Icon name="glowingStar" size={56} />
        </div>
        <h2 id="created-title">Session Created!</h2>
        <p style={{ textAlign: 'center', marginBottom: '20px' }}>
          Share this code with participants so they can join your game.
        </p>
        <div
          style={{
            background: '#eef4ff',
            border: '2px solid #9db8f0',
            borderRadius: '12px',
            padding: '24px',
            textAlign: 'center',
            marginBottom: '20px',
          }}
        >
          <p style={{ margin: '0 0 8px 0', fontSize: '0.9rem', color: '#666' }}>Session Code</p>
          <p style={{ margin: 0, fontSize: '32px', fontWeight: '700', fontFamily: 'monospace', letterSpacing: '2px' }}>
            {code}
          </p>
        </div>
        <button
          type="button"
          className="primary"
          onClick={() => {
            navigator.clipboard.writeText(code)
          }}
        >
          Copy Code
        </button>
        <button type="button" onClick={handleStartPlaying} style={{ marginTop: '8px' }}>
          Start Playing
        </button>
      </section>
    )
  }

  return null
}

export default CreateSession
