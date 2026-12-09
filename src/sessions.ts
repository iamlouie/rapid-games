export async function createSession(gameId: string, difficulty: string) {
  const res = await fetch('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ gameId, difficulty }),
  })
  if (!res.ok) throw new Error('Failed to create session')
  return res.json()
}

export async function joinSession(code: string, name: string) {
  const res = await fetch(`/api/sessions/${code}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
  if (!res.ok) {
    const err = await res.json()
    throw new Error(err.error || 'Failed to join session')
  }
  return res.json()
}

export async function getSessionParticipants(
  code: string,
): Promise<Array<{ playerId: string; name: string; joinedAt: number }>> {
  const res = await fetch(`/api/sessions/${code}/participants`)
  if (!res.ok) throw new Error('Failed to load participants')
  return res.json()
}

export async function startSessionGame(code: string) {
  const res = await fetch(`/api/sessions/${code}/start`, { method: 'POST' })
  if (!res.ok) throw new Error('Failed to start game')
  return res.json()
}

export async function getSessionGameState(code: string): Promise<{ started: boolean; startedAt: number | null; answerRevealed?: string; currentRound?: number; sessionEnded?: boolean }> {
  const res = await fetch(`/api/sessions/${code}/state`)
  if (!res.ok) throw new Error('Failed to load game state')
  return res.json()
}

export async function saveSessionScore(
  code: string,
  playerId: string,
  name: string,
  game: 'christmas-song' | 'word-scramble',
  score: number,
  maxScore: number,
  correct: number,
  total: number,
) {
  const res = await fetch(`/api/sessions/${code}/scores`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId, name, game, score, maxScore, correct, total }),
  })
  if (!res.ok) throw new Error('Failed to save score')
}

export async function getSessionLeaderboard(code: string): Promise<Array<{ name: string; score: number; plays: number }>> {
  const res = await fetch(`/api/sessions/${code}/leaderboard`)
  if (!res.ok) throw new Error('Failed to load leaderboard')
  return res.json()
}

export async function revealSessionAnswer(code: string, answer: string) {
  const res = await fetch(`/api/sessions/${code}/reveal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ answer }),
  })
  if (!res.ok) throw new Error('Failed to reveal answer')
  return res.json()
}

export async function getRoundLeaderboard(code: string): Promise<Array<{ name: string; score: number; maxScore: number; correct: number; total: number }>> {
  const res = await fetch(`/api/sessions/${code}/round-leaderboard`)
  if (!res.ok) throw new Error('Failed to load round leaderboard')
  return res.json()
}

export async function recordRoundAnswer(code: string, playerId: string, name: string, answered: boolean = true) {
  const res = await fetch(`/api/sessions/${code}/answer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId, name, answered }),
  })
  if (!res.ok) throw new Error('Failed to record answer')
  return res.json()
}

export async function getAnswerCount(code: string): Promise<{ answered: number; total: number }> {
  const res = await fetch(`/api/sessions/${code}/answer-count`)
  if (!res.ok) throw new Error('Failed to get answer count')
  return res.json()
}

export async function resetRoundAnswers(code: string) {
  const res = await fetch(`/api/sessions/${code}/reset-round`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  if (!res.ok) throw new Error('Failed to reset round')
  return res.json()
}

export async function advanceRound(code: string) {
  const res = await fetch(`/api/sessions/${code}/next-round`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  if (!res.ok) throw new Error('Failed to advance round')
  return res.json()
}

export async function endSession(code: string) {
  const res = await fetch(`/api/sessions/${code}/end`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  if (!res.ok) throw new Error('Failed to end session')
  return res.json()
}


