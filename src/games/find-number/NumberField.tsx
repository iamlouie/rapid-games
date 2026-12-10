import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { QuestionKind } from './api'

interface Cell {
  n: number
  left: number
  top: number
  w: number
  h: number
  size: number
  dx: number
  dy: number
  rot: number
  color: string
}

const COLORS = ['#0b1d3a', '#8f1621', '#14602a', '#7a5200', '#3b5cb8', '#5e35b1']
const PHONE_QUERY = '(max-width: 600px)'

/** Small seeded generator so a layout is a pure function of its seed. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Scatters 1..max over the field. Every number gets its own cell of a grid, so nothing overlaps and every tap target
 * is large, but each number sits at a random offset, size, tilt and colour so the field looks hand-scattered.
 */
function scatter(max: number, portrait: boolean, seed: number): Cell[] {
  const random = rng(seed)
  // Width divided by height of the field; it matches the CSS aspect ratio.
  const aspect = portrait ? 3 / 4 : 4 / 3
  const cols = Math.ceil(Math.sqrt(max * aspect))
  const rows = Math.ceil(max / cols)
  const cellW = 100 / cols
  const cellH = 100 / rows
  // Cell height expressed in the same unit as its width (1% of the field width).
  const cellHInWidth = cellH / aspect

  const slots = Array.from({ length: cols * rows }, (_, i) => i)
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[slots[i], slots[j]] = [slots[j], slots[i]]
  }

  return Array.from({ length: max }, (_, i) => {
    const n = i + 1
    const slot = slots[i]
    const digits = String(n).length
    const base = Math.min(cellW, cellHInWidth) * 0.5 * (digits >= 3 ? 0.8 : 1)
    return {
      n,
      left: (slot % cols) * cellW,
      top: Math.floor(slot / cols) * cellH,
      w: cellW,
      h: cellH,
      size: base * (0.8 + random() * 0.4),
      dx: (random() - 0.5) * 30,
      dy: (random() - 0.5) * 30,
      rot: (random() - 0.5) * 40,
      color: COLORS[Math.floor(random() * COLORS.length)],
    }
  })
}

const subscribePhone = (onChange: () => void) => {
  const query = window.matchMedia(PHONE_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}
const isPhone = () => window.matchMedia(PHONE_QUERY).matches

interface NumberFieldProps {
  /** The field shows every number from 1 to max. */
  max: number
  onPick: (n: number) => void
  disabled?: boolean
  /** Seeds the first layout; a new seed (e.g. per round) gives a new layout. */
  seed: number
  /** Changing this re-scatters the numbers, e.g. after a wrong tap. */
  shuffleToken?: number
  /** Re-scatters the numbers on this interval (milliseconds) while the field is active. */
  moveEveryMs?: number
  /** A number to ring, used to show the answer once a round is over. */
  highlight?: number | null
}

/** What the player has to do this round: spot a shown number, or solve a sum and spot its answer. */
export function QuestionBanner({ kind, question }: { kind: QuestionKind; question: string }) {
  return kind === 'number' ? (
    <>
      Find <strong>{question}</strong>
    </>
  ) : (
    <>
      Solve <strong>{question} = ?</strong>
      <span className="target-sub">then find the answer</span>
    </>
  )
}

/** A play area with the numbers 1..max scattered at random; each player's own screen gets its own layout. */
export function NumberField({ max, onPick, disabled = false, seed, shuffleToken = 0, moveEveryMs, highlight = null }: NumberFieldProps) {
  const portrait = useSyncExternalStore(subscribePhone, isPhone, () => false)
  const [moves, setMoves] = useState(0)

  useEffect(() => {
    if (!moveEveryMs || disabled) return
    const id = setInterval(() => setMoves((m) => m + 1), moveEveryMs)
    return () => clearInterval(id)
  }, [moveEveryMs, disabled])

  const layout = useMemo(
    () => scatter(max, portrait, seed + shuffleToken * 7919 + moves * 104729),
    [max, portrait, seed, shuffleToken, moves],
  )

  return (
    <div className="number-field" role="group" aria-label={`Numbers 1 to ${max}`}>
      {layout.map((c) => (
        <button
          key={c.n}
          type="button"
          className={`field-num ${highlight === c.n ? 'found' : ''}`}
          style={{ left: `${c.left}%`, top: `${c.top}%`, width: `${c.w}%`, height: `${c.h}%`, fontSize: `${c.size}cqw`, color: c.color }}
          disabled={disabled}
          aria-label={`Number ${c.n}`}
          onClick={() => onPick(c.n)}
        >
          <span style={{ transform: `translate(${c.dx}%, ${c.dy}%) rotate(${c.rot}deg)` }}>{c.n}</span>
        </button>
      ))}
    </div>
  )
}
