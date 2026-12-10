import { useId, type ReactNode } from 'react'
import { Icon } from './Icon'
import type { Standing } from './sessions'
import { signed } from './sessionHooks'

/** Shows points earned this round and, separately, points lost to wrong guesses (e.g. "+35 -20"). */
function roundLabel(p: Standing): string {
  if (p.roundCorrect) return `${signed(p.roundPoints + p.roundPenalty)}${p.roundPenalty ? ` -${p.roundPenalty}` : ''}`
  if (p.roundPenalty > 0) return `-${p.roundPenalty}`
  return p.answered || p.attempts > 0 ? 'wrong' : 'no answer'
}

interface StandingsProps {
  rows: Standing[]
  meId?: string
  title: string
  showRound: boolean
}

/** Ranked list of players; the heading labels the list for assistive tech. */
export function Standings({ rows, meId, title, showRound }: StandingsProps) {
  const headingId = useId()
  return (
    <section
      aria-labelledby={headingId}
      style={{ background: '#f9f9f9', border: '2px solid #9db8f0', borderRadius: '12px', padding: '16px', marginTop: '16px' }}
    >
      <h3 id={headingId} style={{ marginTop: 0, marginBottom: '12px', textAlign: 'center' }}>
        <Icon name="trophy" size={24} /> {title}
      </h3>
      <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {rows.map((p, idx) => (
          <li
            key={p.id}
            style={{
              padding: '12px 16px',
              background: idx === 0 ? '#fff9e6' : '#fff',
              border: `1px solid ${idx === 0 ? '#ffc107' : '#ddd'}`,
              borderRadius: '8px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
              fontWeight: idx === 0 ? 'bold' : 'normal',
            }}
          >
            <span>
              #{idx + 1} {p.name}
              {p.id === meId && ' (you)'}
            </span>
            <span style={{ color: '#2e7d32', fontWeight: 'bold' }}>
              {showRound && <>{roundLabel(p)} · </>}
              {p.total} pts
              <span
                style={{ color: '#666', fontWeight: 'normal', marginLeft: '8px', fontSize: '0.85em' }}
                title="Total answer time. Players on equal points are ranked by the lower time."
              >
                {(p.totalMs / 1000).toFixed(2)}s
              </span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

interface CluePanelProps {
  clues: number
  maxClues: number
  /** Describes what this clue level gives, e.g. the audio length or the unscrambling task. */
  detail: ReactNode
  pointsRange: [number, number] | null
  /** Extra revealed information such as a theme; omitted while still locked. */
  extra?: ReactNode
  pattern: string | null
  patternLabel: string
  lockedText: string
}

/** Highlighted clue card shared by the Game Master and players so the current clue is easy to spot. */
export function CluePanel({ clues, maxClues, detail, pointsRange, extra, pattern, patternLabel, lockedText }: CluePanelProps) {
  return (
    <section className="clue-panel" aria-label="Current clue">
      <div className="clue-head">
        <ol className="clue-steps" aria-label={`Clue ${clues} of ${maxClues}`}>
          {Array.from({ length: maxClues }, (_, i) => i + 1).map((n) => (
            <li key={n} className={`clue-step ${n <= clues ? 'on' : ''} ${n === clues ? 'current' : ''}`} aria-current={n === clues ? 'step' : undefined}>
              {n}
            </li>
          ))}
        </ol>
        <p className="clue-title">
          Clue {clues} of {maxClues}
        </p>
      </div>
      <p className="clue-detail">
        {detail}
        {pointsRange && (
          <>
            {' '}
            Correct answers earn <strong>{pointsRange[0]}-{pointsRange[1]} points</strong>.
          </>
        )}
      </p>
      {extra}
      {pattern ? (
        <div key={pattern} className="clue-pattern-box">
          <span className="clue-pattern-label">{patternLabel}</span>
          <p className="clue-pattern" aria-label={pattern.replace(/_/g, 'blank')}>
            {pattern}
          </p>
        </div>
      ) : (
        <p className="clue-locked">{lockedText}</p>
      )}
    </section>
  )
}
