import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar } from '../Avatar'
import { AVATARS } from '../avatars'
import { Icon } from '../Icon'
import { joinSession } from '../sessions'

function JoinSession() {
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  // Empty means "surprise me": the server picks one.
  const [avatar, setAvatar] = useState('')
  const [step, setStep] = useState<'input' | 'joining'>('input')
  const [error, setError] = useState('')
  const codeInputRef = useRef<HTMLInputElement>(null)
  const nameInputRef = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmedCode = code.trim().toUpperCase()
    const trimmedName = name.trim()

    if (!trimmedCode || !trimmedName) {
      setError('Please enter both code and name')
      return
    }

    setStep('joining')
    setError('')

    try {
      const result = await joinSession(trimmedCode, trimmedName, avatar || undefined)
      navigate(`/session/${result.code}`, { state: result })
    } catch (e) {
      setStep('input')
      setError(e instanceof Error ? e.message : 'Failed to join session')
    }
  }

  return (
    <section aria-labelledby="join-title" className="plain-page">
      <div style={{ textAlign: 'center', marginBottom: '16px' }}>
        <Icon name="handRaised" size={56} />
      </div>
      <h2 id="join-title">Join Game Session</h2>
      <p style={{ textAlign: 'center', marginBottom: '20px' }}>Enter the session code and your name</p>

      <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: '12px' }}>
        <div>
          <label htmlFor="sessionCode" style={{ fontWeight: 700 }}>
            Session Code
          </label>
          <input
            id="sessionCode"
            ref={codeInputRef}
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="e.g., MUSIC-XY12"
            maxLength={20}
            disabled={step === 'joining'}
            autoComplete="off"
            autoFocus
            style={{ width: '100%', marginTop: '6px', textTransform: 'uppercase' }}
          />
        </div>

        <div>
          <label htmlFor="playerName" style={{ fontWeight: 700 }}>
            Your Name
          </label>
          <input
            id="playerName"
            ref={nameInputRef}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Alice"
            maxLength={100}
            disabled={step === 'joining'}
            autoComplete="name"
            style={{ width: '100%', marginTop: '6px' }}
          />
        </div>

        <fieldset className="avatar-picker" disabled={step === 'joining'}>
          <legend>Your avatar</legend>
          <div role="radiogroup" aria-label="Choose your avatar" className="avatar-options">
            {AVATARS.map((a) => (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={avatar === a.id}
                aria-label={a.label}
                className={`avatar-option${avatar === a.id ? ' selected' : ''}`}
                onClick={() => setAvatar(avatar === a.id ? '' : a.id)}
              >
                <Avatar id={a.id} size={44} />
              </button>
            ))}
          </div>
          <p className="hint">{avatar ? `You picked the ${AVATARS.find((a) => a.id === avatar)?.label}.` : 'Pick one, or we will surprise you.'}</p>
        </fieldset>

        {error && (
          <p role="alert" className="feedback bad">
            {error}
          </p>
        )}

        <button type="submit" className="primary" disabled={step === 'joining'}>
          {step === 'joining' ? 'Joining…' : 'Join Session'}
        </button>
      </form>
    </section>
  )
}

export default JoinSession
