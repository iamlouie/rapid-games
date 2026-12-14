import { QUESTION_LABELS, type SessionRound } from './api'

/** The question with its type label and, for clue-based types, the clue in a style that fits it. */
export function QuestionPrompt({ round }: { round: SessionRound }) {
  const label = QUESTION_LABELS[round.type] ?? 'Quiz'
  return (
    <div className="rush-prompt">
      <p className="rush-type">
        <span className={`rush-type-badge ${round.type}`}>{label}</span> {round.category}
      </p>
      <h2 id="round-title" className="survivor-question">
        {round.question}
      </h2>
      {round.display && (
        <p
          className={`rush-display ${round.type}`}
          role="img"
          aria-label={round.type === 'emoji' ? 'Emoji clue' : round.display.replace(/_/g, 'blank')}
        >
          {round.display}
        </p>
      )}
    </div>
  )
}
