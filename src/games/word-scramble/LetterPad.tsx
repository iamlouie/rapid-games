import { useMemo, useState, type ReactNode, type RefObject } from 'react'
import { Icon } from '../../Icon'

interface LetterPadProps {
  letters: string
  answer: string
  onAnswer: (value: string) => void
  onSubmit: () => void
  /** Blocks typing and submitting (for example before the round starts or after answering). */
  disabled: boolean
  busy: boolean
  submitLabel?: string
  inputRef?: RefObject<HTMLInputElement | null>
  /** Shows only the scrambled letters, for the Game Master who doesn't answer. */
  readOnly?: boolean
  /** Extra buttons placed after Delete / Clear / Shuffle. */
  children?: ReactNode
}

/** Letter tiles plus a typed-answer form. Remount it (via `key`) for each new word so the tiles reset. */
export function LetterPad({ letters, answer, onAnswer, onSubmit, disabled, busy, submitLabel = 'Check', inputRef, readOnly, children }: LetterPadProps) {
  const [tiles, setTiles] = useState(() => [...letters].map((ch, id) => ({ id, ch })))

  // A tile counts as used when its letter appears in the answer, so typing and clicking stay in sync.
  const usedIds = useMemo(() => {
    const used = new Set<number>()
    for (const ch of answer) {
      const tile = tiles.find((t) => t.ch === ch && !used.has(t.id))
      if (tile) used.add(tile.id)
    }
    return used
  }, [answer, tiles])

  const shuffleTiles = () => {
    const copy = [...tiles]
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[copy[i], copy[j]] = [copy[j], copy[i]]
    }
    setTiles(copy)
  }

  return (
    <>
      <div className="tiles" role="group" aria-label={`Scrambled letters: ${tiles.map((t) => t.ch).join(' ')}`}>
        {tiles.map((t) => (
          <button
            key={t.id}
            type="button"
            className="tile"
            disabled={readOnly || disabled || usedIds.has(t.id)}
            onClick={() => onAnswer(answer + t.ch)}
            aria-label={`Letter ${t.ch}`}
          >
            {t.ch}
          </button>
        ))}
      </div>

      {!readOnly && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              onSubmit()
            }}
            className="guess-form"
          >
            <label htmlFor="answer">Your answer</label>
            <input
              id="answer"
              ref={inputRef}
              value={answer}
              onChange={(e) => onAnswer(e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, letters.length))}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={letters.length}
              disabled={disabled}
            />
            <button type="submit" className="primary" disabled={busy || disabled || answer.length === 0}>
              {submitLabel}
            </button>
          </form>
          <div className="actions">
            <button type="button" onClick={() => onAnswer(answer.slice(0, -1))} disabled={disabled || !answer}>
              Delete
            </button>
            <button type="button" onClick={() => onAnswer('')} disabled={disabled || !answer}>
              Clear
            </button>
            <button type="button" onClick={shuffleTiles}>
              <Icon name="shuffle" size={20} /> Shuffle
            </button>
            {children}
          </div>
        </>
      )}
    </>
  )
}
