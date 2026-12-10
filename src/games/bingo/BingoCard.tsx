import { FREE_INDEX, LETTERS, letterFor } from './api'

interface CardProps {
  cells: number[]
  /** Card positions the player has marked; the free centre is always marked. */
  marked?: ReadonlySet<number>
  /** Numbers drawn so far; a tapped square is green when its number is out and red when it is not yet. */
  called?: ReadonlySet<number>
  onToggle?: (index: number) => void
  small?: boolean
  label?: string
}

/** A 5x5 bingo card. With `onToggle` the player taps any square to mark or unmark it; without it the card is just shown. */
export function BingoCard({ cells, marked, called, onToggle, small, label = 'Your bingo card' }: CardProps) {
  return (
    <div className={`bingo-card${small ? ' small' : ''}`} role="group" aria-label={label}>
      {LETTERS.map((l) => (
        <span key={l} className="bingo-head" aria-hidden="true">
          {l}
        </span>
      ))}
      {cells.map((n, i) => {
        const free = i === FREE_INDEX
        const tapped = !!marked?.has(i)
        // A square tapped too early turns green by itself once its ball comes out.
        const early = tapped && !free && !called?.has(n)
        const on = free || (tapped && !early)
        const canTap = !!onToggle && !free
        const text = free ? 'Free' : `${letterFor(n)} ${n}`
        return (
          <button
            key={i}
            type="button"
            className={`bingo-cell${on ? ' on' : ''}${early ? ' early' : ''}${free ? ' free' : ''}`}
            disabled={!canTap}
            aria-pressed={on || early}
            aria-label={`${text}${on ? ', marked' : ''}${early ? ', not called yet' : ''}`}
            onClick={() => onToggle?.(i)}
          >
            {free ? 'FREE' : n}
          </button>
        )
      })}
    </div>
  )
}

/** Small card diagrams of the squares to fill; several are shown when any one of them wins. */
export function PatternDiagram({ examples, label }: { examples: number[][]; label: string }) {
  return (
    <div className="pattern-diagram" role="img" aria-label={`Squares to fill for ${label}`}>
      {examples.map((shape, k) => (
        <div key={k} className="pattern-item">
          {k > 0 && <span className="or">or</span>}
          <div className="mini">
            {Array.from({ length: 25 }, (_, i) => (
              <span key={i} className={shape.includes(i) ? 'fill' : i === FREE_INDEX ? 'free' : ''} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Master board of all 75 numbers, lit as they are called. */
export function CalledBoard({ called }: { called: ReadonlySet<number> }) {
  return (
    <div className="called-board" role="group" aria-label="Numbers called so far">
      {LETTERS.map((l, row) => (
        <div key={l} className="called-row">
          <strong aria-hidden="true">{l}</strong>
          {Array.from({ length: 15 }, (_, i) => {
            const n = row * 15 + i + 1
            return (
              <span key={n} className={called.has(n) ? 'hit' : ''} aria-label={`${l} ${n}${called.has(n) ? ', called' : ''}`}>
                {n}
              </span>
            )
          })}
        </div>
      ))}
    </div>
  )
}
