import { useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react'
import { Icon } from '../../Icon'
import type { LetterMode } from './api'

/** How often the tiles are re-shuffled when a level asks for it. */
const RESHUFFLE_MS = 3000
/** On the hardest level the letters are hidden for the last second of each cycle, then reappear re-shuffled. */
const VISIBLE_MS = 2000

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
  /** Whether the tiles stay put, re-shuffle on their own, or also hide and reappear. Only runs while the pad is active. */
  mode?: LetterMode
  /** Extra buttons placed after Delete / Clear / Shuffle. */
  children?: ReactNode
}

const shuffled = <T,>(items: T[]): T[] => {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

/** Letter tiles plus a typed-answer form. Remount it (via `key`) for each new word so the tiles reset. */
export function LetterPad({ letters, answer, onAnswer, onSubmit, disabled, busy, submitLabel = 'Check', inputRef, readOnly, mode = 'still', children }: LetterPadProps) {
  const [tiles, setTiles] = useState(() => [...letters].map((ch, id) => ({ id, ch })))
  const [concealed, setConcealed] = useState(false)
  const moving = mode !== 'still' && !disabled

  useEffect(() => {
    if (!moving) return
    const timers: ReturnType<typeof setTimeout>[] = []
    const cycle = () => {
      setTiles((t) => shuffled(t))
      setConcealed(false)
      if (mode === 'shuffle-hide') timers.push(setTimeout(() => setConcealed(true), VISIBLE_MS))
    }
    if (mode === 'shuffle-hide') timers.push(setTimeout(() => setConcealed(true), VISIBLE_MS))
    const interval = setInterval(cycle, RESHUFFLE_MS)
    return () => {
      clearInterval(interval)
      timers.forEach(clearTimeout)
      // Never leave the letters hidden when the cycle stops (for example while an answer is being checked).
      setConcealed(false)
    }
  }, [moving, mode])

  // Letters only hide while the round is live, so they are always visible once it ends.
  const hidden = concealed && moving

  // A tile counts as used when its letter appears in the answer, so typing and clicking stay in sync.
  const usedIds = useMemo(() => {
    const used = new Set<number>()
    for (const ch of answer) {
      const tile = tiles.find((t) => t.ch === ch && !used.has(t.id))
      if (tile) used.add(tile.id)
    }
    return used
  }, [answer, tiles])

  const shuffleTiles = () => setTiles((t) => shuffled(t))

  return (
    <>
      <div className="tiles" role="group" aria-label={hidden ? 'Letters are hidden for a moment' : `Scrambled letters: ${tiles.map((t) => t.ch).join(' ')}`}>
        {tiles.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tile ${hidden ? 'concealed' : ''}`}
            disabled={readOnly || disabled || hidden || usedIds.has(t.id)}
            onClick={() => onAnswer(answer + t.ch)}
            aria-label={hidden ? 'Hidden letter' : `Letter ${t.ch}`}
          >
            {hidden ? '?' : t.ch}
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
