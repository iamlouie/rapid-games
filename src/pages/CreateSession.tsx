import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../Icon'
import { GAMES } from '../games/registry'
import { createSession } from '../sessions'

function CreateSession() {
  const [step, setStep] = useState<'game' | 'created'>('game')
  const [selectedGame, setSelectedGame] = useState<string | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const navigate = useNavigate()

  const handleGameSelect = async (gameId: string) => {
    setSelectedGame(gameId)
    try {
      const { code: sessionCode } = await createSession(gameId, 'easy')
      setCode(sessionCode)
      setStep('created')
    } catch (e) {
      // Error creating session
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

  if (step === 'created' && code && selectedGame) {
    const game = GAMES.find((g) => g.id === selectedGame)
    const handleStartPlaying = () => {
      const playerState = {
        code,
        sessionId: code.toLowerCase(),
        playerId: `master-${Math.random().toString(36).substring(7)}`,
        name: 'Game Master',
        gameId: selectedGame,
        difficulty: 'easy',
      }
      navigate(`/session/${code}`, { state: playerState })
    }

    return (
      <section aria-labelledby="created-title" className="card">
        <div style={{ textAlign: 'center', marginBottom: '16px' }}>
          <Icon name="glowingStar" size={56} />
        </div>
        <h2 id="created-title">Session Created!</h2>
        <p style={{ textAlign: 'center', marginBottom: '8px' }}>
          <strong>{game?.title}</strong>
        </p>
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
