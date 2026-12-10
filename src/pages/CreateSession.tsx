import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Icon } from '../Icon'
import { GAMES } from '../games/registry'
import { createSession } from '../sessions'

function CreateSession() {
  const [step, setStep] = useState<'game' | 'created'>('game')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const requestedGame = searchParams.get('game')
  const preselectedGame = GAMES.some((g) => g.id === requestedGame) ? requestedGame : null
  const [selectedGame, setSelectedGame] = useState<string | null>(preselectedGame)
  const [code, setCode] = useState<string | null>(null)
  const [copied, setCopied] = useState('')
  const autoCreateStarted = useRef(false)

  const copyCode = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied('Code copied!')
    } catch {
      setCopied('Could not copy. Select the code and copy it manually.')
    }
  }

  const createForGame = async (gameId: string) => {
    try {
      const { code: sessionCode } = await createSession(gameId, 'easy')
      setCode(sessionCode)
      setStep('created')
    } catch {
      setSelectedGame(null)
      setCopied('Could not create the session. Please try again.')
    }
  }

  const handleGameSelect = (gameId: string) => {
    setSelectedGame(gameId)
    void createForGame(gameId)
  }

  // Arriving from a game card on the home page: create the session straight away.
  // The ref keeps React StrictMode's double effect run from creating two sessions.
  useEffect(() => {
    if (!preselectedGame || autoCreateStarted.current) return
    autoCreateStarted.current = true
    void createForGame(preselectedGame)
  }, [preselectedGame])

  if (step === 'game' && selectedGame) {
    return (
      <section aria-labelledby="create-title" className="card">
        <h2 id="create-title">
          <Icon name="partyPopper" size={32} /> Creating session…
        </h2>
        <p role="status" className="loading">
          Setting up {GAMES.find((g) => g.id === selectedGame)?.title}…
        </p>
      </section>
    )
  }

  if (step === 'game') {
    return (
      <section aria-labelledby="create-title" className="card">
        <h2 id="create-title">
          <Icon name="partyPopper" size={32} /> Create Game Session
        </h2>
        <p>Pick a game to start a new session</p>
        <p role="alert" className="feedback bad">
          {copied}
        </p>
        <div style={{ display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 18rem), 1fr))' }}>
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
        <h2 id="created-title" style={{ justifyContent: 'center' }}>
          Session Created!
        </h2>
        <p style={{ textAlign: 'center', marginBottom: '8px' }}>
          <strong>{game?.title}</strong>
        </p>
        <p style={{ textAlign: 'center', marginBottom: '20px' }}>
          Share this code with participants so they can join your game.
        </p>
        <div className="code-box">
          <p className="code-label">Session Code</p>
          <p className="code-value">{code}</p>
        </div>
        <div className="button-row">
          <button type="button" className="primary" onClick={() => void copyCode(code)}>
            Copy Code
          </button>
          <button type="button" onClick={handleStartPlaying}>
            Start Playing
          </button>
        </div>
        <p role="status" aria-live="polite" style={{ textAlign: 'center', minHeight: '1.5em', margin: '12px 0 0', color: '#14602a', fontWeight: 700 }}>
          {copied}
        </p>
      </section>
    )
  }

  return null
}

export default CreateSession
