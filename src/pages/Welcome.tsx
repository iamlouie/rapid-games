import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../Icon'

interface WelcomeProps {
  onConfirm: (name: string) => void
  current: string | null
}

function Welcome({ onConfirm, current }: WelcomeProps) {
  const [name, setName] = useState(current || '')
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Please enter your name')
      return
    }
    if (trimmed.length > 100) {
      setError('Name is too long')
      return
    }
    setError('')
    onConfirm(trimmed)
    navigate('/')
  }

  return (
    <section aria-labelledby="welcome" className="card">
      <div style={{ textAlign: 'center', marginBottom: '16px' }}>
        <Icon name="gameDie" size={56} />
      </div>
      <h1 id="welcome">Welcome to Rapid Team Games</h1>
      <p style={{ textAlign: 'center', marginBottom: '20px' }}>Enter your name to start playing and climb the leaderboard!</p>

      <form onSubmit={(e) => void submit(e)} style={{ display: 'grid', gap: '12px' }}>
        <div>
          <label htmlFor="playerName" style={{ fontWeight: 700 }}>
            Your name
          </label>
          <input
            id="playerName"
            ref={inputRef}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            autoComplete="name"
            style={{ width: '100%', marginTop: '6px' }}
          />
        </div>
        {error && (
          <p role="alert" className="feedback bad">
            {error}
          </p>
        )}
        <button type="submit" className="primary">
          Let's play!
        </button>
      </form>

      {current && (
        <p style={{ textAlign: 'center', marginTop: '12px', fontSize: '0.9rem', color: '#666' }}>
          Playing as <strong>{current}</strong>. Click "Let's play!" to continue or enter a different name.
        </p>
      )}
    </section>
  )
}

export default Welcome
